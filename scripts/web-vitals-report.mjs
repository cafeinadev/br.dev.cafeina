#!/usr/bin/env node
/**
 * Relatório de Web Vitals de laboratório (2.9 / #53, #121).
 *
 *   node scripts/web-vitals-report.mjs           imprime a tabela das medições de test-results/web-vitals/
 *                                                 (e escreve no resumo do job quando há GITHUB_STEP_SUMMARY);
 *                                                 sai com 1 se alguma rota do routes.json ficou sem medição
 *     --record <arquivo>                          grava o registro do commit (SHA, navegador, viewport e
 *                                                 medições de laboratório), guardado como artefato da CI
 *     --baseline <arquivo>                        compara com o registro de referência da main e publica
 *                                                 as diferenças (só informativas: os limites absolutos do
 *                                                 routes.json continuam valendo nos testes)
 *   node scripts/web-vitals-report.mjs --write   grava as medições na tabela do Engineering (#web-vitals)
 *   node scripts/web-vitals-report.mjs --add-pending  acrescenta à tabela do Engineering as rotas ainda sem
 *                                                 medição (—), sem mexer nas medidas (lab:new)
 *   node scripts/web-vitals-report.mjs --check   confere se a tabela do Engineering cobre as rotas e os
 *                                                 limites do routes.json
 */
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBudgets } from './export-registry.mjs';

const RESULTS_DIR = 'test-results/web-vitals';
const ENGINEERING = 'apps/design-system/engineering/index.html';
const START = '<!-- vitals:start (gerado por npm run vitals:report -- --write) -->';
const END = '<!-- vitals:end -->';

const labelOf = ({ app, route }) => (app === 'landing' ? `Landing ${route}` : route);
const fmtCls = (value) => value.toFixed(3).replace('.', ',');
const fmtLimit = (value) => String(value).replace('.', ',');
const fmtSeconds = (ms) => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;

/** Dados de laboratório e de usuários reais nunca se misturam (#121). */
export const KIND = 'lab';
export const RECORD_SCHEMA = 1;

export function readResults(root = process.cwd()) {
  const dir = join(root, RESULTS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')))
    .filter((result) => (result.kind ?? KIND) === KIND);
}

const keyOf = ({ app, route, viewport }) => `${app} ${route} ${viewport ?? '1440x900'}`;

/** Registro de um commit: o que fica guardado como artefato e serve de referência para os PRs. */
export function buildRecord(results, meta = {}) {
  const shas = [...new Set(results.map((r) => r.sha).filter(Boolean))];
  if (shas.length > 1) throw new Error(`Medições de commits diferentes: ${shas.join(', ')}.`);
  const browsers = [...new Set(results.map((r) => r.browser).filter(Boolean))];
  return {
    schemaVersion: RECORD_SCHEMA,
    kind: KIND,
    sha: meta.sha ?? shas[0] ?? null,
    ref: meta.ref ?? null,
    runId: meta.runId ?? null,
    createdAt: meta.createdAt ?? new Date().toISOString(),
    browsers,
    measurements: [...results]
      .map(({ budget, ...rest }) => rest)
      .sort((a, b) => keyOf(a).localeCompare(keyOf(b))),
  };
}

export function readRecord(file) {
  const record = JSON.parse(readFileSync(file, 'utf8'));
  if (record.kind !== KIND)
    throw new Error(
      `${file}: registro "${record.kind}" não é de laboratório; não comparo os dois.`,
    );
  if (record.schemaVersion !== RECORD_SCHEMA)
    throw new Error(`${file}: schemaVersion ${record.schemaVersion} (esperado ${RECORD_SCHEMA}).`);
  return record;
}

// Diferença que merece atenção: piora acima de 20% e acima de um piso absoluto (ruído de laboratório).
const METRICS = [
  { name: 'LCP', field: 'lcpMs', floor: 250, unit: ' ms' },
  { name: 'CLS', field: 'cls', floor: 0.02, unit: '' },
  { name: 'INP', field: 'inpMs', floor: 40, unit: ' ms' },
];

/**
 * Compara as medições de agora com as da referência, rota a rota (aplicativo, caminho e
 * viewport). Rota sem par em um dos lados é sinalizada, nunca ignorada.
 */
export function compareRecords(current, baseline) {
  const now = new Map(current.measurements.map((m) => [keyOf(m), m]));
  const ref = new Map(baseline.measurements.map((m) => [keyOf(m), m]));
  const keys = [...new Set([...now.keys(), ...ref.keys()])].sort();
  const rows = keys.map((key) => {
    const a = now.get(key);
    const b = ref.get(key);
    const base = a ?? b;
    const row = { app: base.app, route: base.route, viewport: base.viewport, now: a, ref: b };
    if (!a) return { ...row, flag: 'ausente nesta medição' };
    if (!b) return { ...row, flag: 'ausente na referência' };
    const worse = METRICS.filter(({ field, floor }) => {
      if (a[field] == null || b[field] == null) return false;
      const delta = a[field] - b[field];
      return delta > floor && delta > Math.abs(b[field]) * 0.2;
    }).map(({ name }) => name);
    const status = a.inpStatus && b.inpStatus && a.inpStatus !== b.inpStatus;
    const flags = [
      ...(worse.length ? [`piorou: ${worse.join(', ')}`] : []),
      ...(status ? [`INP ${b.inpStatus} → ${a.inpStatus}`] : []),
    ];
    return { ...row, flag: flags.join('; ') || null };
  });
  const browserChanged =
    JSON.stringify(current.browsers ?? []) !== JSON.stringify(baseline.browsers ?? []);
  return { rows, browserChanged };
}

const fmtDelta = (a, b, unit, digits = 0) => {
  if (a == null || b == null) return '—';
  const delta = a - b;
  const value = digits ? delta.toFixed(digits) : String(Math.round(delta));
  return `${delta > 0 ? '+' : ''}${value}${unit}`;
};

export function renderComparison(current, baseline, comparison) {
  const short = (sha) => (sha ? sha.slice(0, 7) : '?');
  const lines = [
    `### Web Vitals: ${short(current.sha)} comparado com a main (${short(baseline.sha)})`,
    '',
    `Referência: commit \`${baseline.sha ?? '?'}\`${baseline.runId ? `, execução ${baseline.runId}` : ''}. Diferenças só informativas: os limites absolutos do routes.json continuam valendo.`,
  ];
  if (comparison.browserChanged)
    lines.push(
      '',
      `⚠️ Navegador diferente: ${(baseline.browsers ?? []).join(', ') || '?'} → ${(current.browsers ?? []).join(', ') || '?'}.`,
    );
  lines.push(
    '',
    '| Rota | Viewport | ΔLCP | ΔCLS | ΔINP | Atenção |',
    '| :--- | :--- | ---: | ---: | ---: | :--- |',
  );
  for (const row of comparison.rows) {
    const { now: a, ref: b } = row;
    lines.push(
      `| ${labelOf(row)} | ${row.viewport ?? '—'} | ${fmtDelta(a?.lcpMs, b?.lcpMs, ' ms')} | ${fmtDelta(a?.cls, b?.cls, '', 3)} | ${fmtDelta(a?.inpMs, b?.inpMs, ' ms')} | ${row.flag ? `⚠️ ${row.flag}` : ''} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

/** Medições na ordem dos orçamentos; rota sem medição fica com null. */
export function joinResults(budgets, results) {
  return budgets.map((budget) => ({
    budget,
    result: results.find((r) => r.app === budget.app && r.route === budget.route) ?? null,
  }));
}

const INP_LABEL = {
  measured: (ms) => `${ms} ms`,
  'below-threshold': () => '< 16 ms',
  'no-input': () => 'sem entrada',
};

export function fmtInp(result) {
  const status = result.inpStatus ?? 'measured';
  return INP_LABEL[status]?.(result.inpMs) ?? `${result.inpMs} ms`;
}

function fmtAction(action) {
  if (!action) return '';
  const value =
    action.status === 'measured'
      ? `${action.ms} ms`
      : action.status === 'below-threshold'
        ? '< 16 ms'
        : 'sem entrada';
  return `${action.label}: ${value}`;
}

export function renderMarkdown(rows, meta = {}) {
  const sample = rows.find((row) => row.result)?.result ?? {};
  const lines = [
    '### Web Vitals de laboratório (#53, #121)',
    '',
    `Commit \`${meta.sha ?? sample.sha ?? '?'}\` · ${sample.browser ?? 'navegador ?'} · ${sample.viewport ?? '?'} · dados de laboratório (sem usuários reais).`,
    '',
    '| Rota | LCP | CLS | INP | Ação representativa | Limites (LCP · CLS · INP) |',
    '| :--- | ---: | ---: | ---: | :--- | :--- |',
  ];
  for (const { budget, result } of rows) {
    const limits = `${budget.lcpMs} ms · ${budget.cls} · ${budget.inpMs} ms`;
    lines.push(
      result
        ? `| ${labelOf(budget)} | ${result.lcpMs} ms | ${result.cls} | ${fmtInp(result)} | ${fmtAction(result.action)} | ${limits} |`
        : `| ${labelOf(budget)} | ⚠️ sem medição | — | — | | ${limits} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

const isDefault = (budget, defaults) =>
  budget.lcpMs === defaults.lcpMs && budget.cls === defaults.cls && budget.inpMs === defaults.inpMs;

/** Linha compacta: valores medidos; limites só quando a rota foge do padrão. */
function rowCells(budget, result, defaults) {
  const own = isDefault(budget, defaults)
    ? ''
    : ` <small>(limites ${fmtSeconds(budget.lcpMs)} · ${fmtLimit(budget.cls)} · ${budget.inpMs} ms)</small>`;
  const cells = result
    ? [fmtSeconds(result.lcpMs), fmtCls(result.cls), fmtInp(result).replace('<', '&lt;')]
    : ['—', '—', '—'];
  return `<tr><th scope="row"><code>${labelOf(budget)}</code>${own}</th><td>${cells.join('</td><td>')}</td></tr>`;
}

export function renderTable(rows, defaults, date) {
  return [
    START,
    '        <div class="engineering-table-wrap" role="region" aria-labelledby="vitals-caption" tabindex="0">',
    '          <table class="engineering-table">',
    `            <caption id="vitals-caption">Medição de laboratório em ${date} (Chromium, 1440 × 900). Limites: LCP ≤ ${fmtSeconds(defaults.lcpMs)}, CLS ≤ ${fmtLimit(defaults.cls)} e INP ≤ ${defaults.inpMs} ms.</caption>`,
    '            <thead><tr><th scope="col">Rota</th><th scope="col">LCP</th><th scope="col">CLS</th><th scope="col">INP</th></tr></thead>',
    '            <tbody>',
    ...rows.map(({ budget, result }) => `              ${rowCells(budget, result, defaults)}`),
    '            </tbody>',
    '          </table>',
    '        </div>',
    `        ${END}`,
  ].join('\n');
}

/**
 * Acrescenta, na ordem dos orçamentos, uma linha sem medição (—) para cada rota que ainda não está
 * na tabela. As linhas medidas e a legenda ficam como estão.
 */
export function addPendingRows(html, budgets, defaults) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`${ENGINEERING} sem os marcadores vitals:start/end.`);
  let block = html.slice(start, end);
  const added = [];
  const rowOf = (budget) => block.match(new RegExp(`\\n[^\\n]*<code>${labelOf(budget)}</code>.*`));
  budgets.forEach((budget, index) => {
    if (rowOf(budget)) return;
    const row = `              ${rowCells(budget, null, defaults)}`;
    const previous = budgets.slice(0, index).reverse().map(rowOf).find(Boolean);
    const at = previous
      ? previous.index + previous[0].length
      : block.indexOf('            </tbody>') - 1;
    block = `${block.slice(0, at)}\n${row}${block.slice(at)}`;
    added.push(labelOf(budget));
  });
  return { html: `${html.slice(0, start)}${block}${html.slice(end)}`, added };
}

function replaceBlock(html, block) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`${ENGINEERING} sem os marcadores vitals:start/end.`);
  return `${html.slice(0, start)}${block}${html.slice(end + END.length)}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { routes: budgets, default: defaults } = readBudgets(process.cwd()).webVitals;
  const html = readFileSync(ENGINEERING, 'utf8');

  if (process.argv.includes('--check')) {
    const block = html.slice(html.indexOf(START), html.indexOf(END));
    const missing = budgets.filter((budget) => {
      const row = block.match(new RegExp(`<code>${labelOf(budget)}</code>(.*?)</th>`))?.[1];
      const expected = rowCells(budget, null, defaults).match(/<\/code>(.*?)<\/th>/)?.[1];
      return row === undefined || row !== expected;
    });
    const caption = renderTable([], defaults, '').match(/Limites: [^<]+/)?.[0] ?? '';
    if (missing.length || !block.includes(caption)) {
      console.error(
        `Tabela de Web Vitals do Engineering desatualizada${missing.length ? ` (${missing.map(labelOf).join(', ')})` : ''}. Rode o E2E e npm run vitals:report -- --write.`,
      );
      process.exit(1);
    }
    console.log(`✓ Tabela de Web Vitals do Engineering cobre ${budgets.length} rotas e limites.`);
    process.exit(0);
  }

  if (process.argv.includes('--add-pending')) {
    const result = addPendingRows(html, budgets, defaults);
    writeFileSync(ENGINEERING, result.html);
    console.log(
      result.added.length
        ? `✓ ${ENGINEERING}: linha sem medição para ${result.added.join(', ')}.`
        : `✓ ${ENGINEERING}: todas as rotas já estão na tabela.`,
    );
    process.exit(0);
  }

  const option = (name) => {
    const index = process.argv.indexOf(name);
    return index < 0 ? null : process.argv[index + 1];
  };
  const summary = (text) => {
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  };

  const results = readResults();
  const rows = joinResults(budgets, results);
  const measured = rows.filter((row) => row.result).length;
  const record = buildRecord(results, {
    sha: process.env.VITALS_SHA || undefined,
    ref: process.env.GITHUB_REF || undefined,
    runId: process.env.GITHUB_RUN_ID || undefined,
  });
  summary(renderMarkdown(rows, record));

  const recordFile = option('--record');
  if (recordFile) {
    writeFileSync(recordFile, `${JSON.stringify(record, null, 2)}\n`);
    console.log(`✓ Registro de ${record.measurements.length} medições em ${recordFile}.`);
  }

  const baselineFile = option('--baseline');
  if (baselineFile) {
    if (!existsSync(baselineFile)) {
      summary(
        '\n> Sem registro de referência da main para comparar (primeira medição com SHA ou artefato expirado).\n',
      );
    } else {
      const baseline = readRecord(baselineFile);
      summary(`\n${renderComparison(record, baseline, compareRecords(record, baseline))}`);
    }
  }

  if (process.argv.includes('--write')) {
    if (measured !== rows.length) {
      console.error(
        `Só ${measured} de ${rows.length} rotas medidas. Rode tests/web-vitals.spec.ts.`,
      );
      process.exit(1);
    }
    const date = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Recife' });
    writeFileSync(ENGINEERING, replaceBlock(html, renderTable(rows, defaults, date)));
    console.log(`✓ ${ENGINEERING} atualizado com ${measured} rotas.`);
  }

  const missing = rows.filter((row) => !row.result).map(({ budget }) => labelOf(budget));
  if (missing.length) {
    console.error(
      `::error::Rotas do routes.json sem medição de Web Vitals: ${missing.join(', ')}.`,
    );
    process.exit(1);
  }
}
