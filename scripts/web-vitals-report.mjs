#!/usr/bin/env node
/**
 * Relatório de Web Vitals de laboratório (2.9 / #53).
 *
 *   node scripts/web-vitals-report.mjs           imprime a tabela das medições de test-results/web-vitals/
 *                                                 (e escreve no resumo do job quando há GITHUB_STEP_SUMMARY)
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

export function readResults(root = process.cwd()) {
  const dir = join(root, RESULTS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8')));
}

/** Medições na ordem dos orçamentos; rota sem medição fica com null. */
export function joinResults(budgets, results) {
  return budgets.map((budget) => ({
    budget,
    result: results.find((r) => r.app === budget.app && r.route === budget.route) ?? null,
  }));
}

export function renderMarkdown(rows) {
  const lines = [
    '### Web Vitals de laboratório (#53)',
    '',
    '| Rota | LCP | CLS | INP | Limites (LCP · CLS · INP) |',
    '| :--- | ---: | ---: | ---: | :--- |',
  ];
  for (const { budget, result } of rows) {
    const limits = `${budget.lcpMs} ms · ${budget.cls} · ${budget.inpMs} ms`;
    lines.push(
      result
        ? `| ${labelOf(budget)} | ${result.lcpMs} ms | ${result.cls} | ${result.inpMs} ms | ${limits} |`
        : `| ${labelOf(budget)} | — | — | — | ${limits} |`,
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
    ? [fmtSeconds(result.lcpMs), fmtCls(result.cls), `${result.inpMs} ms`]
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

  const rows = joinResults(budgets, readResults());
  const measured = rows.filter((row) => row.result).length;
  const markdown = renderMarkdown(rows);
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);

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
}
