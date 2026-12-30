#!/usr/bin/env node
/**
 * Web Vitals de campo do Lab (#207): p75 de visitantes reais, lidos do Workers Analytics Engine.
 *
 *   npm run vitals:rum                    imprime o p75 dos últimos 28 dias
 *   npm run vitals:rum -- --days 7        muda o período (até 90 dias, a retenção do Analytics Engine)
 *   npm run vitals:rum -- --write         grava o resumo em field-vitals.json e na seção
 *                                         #field-vitals do Engineering
 *   npm run vitals:rum -- --check         confere, sem rede, se a seção bate com o resumo gravado
 *
 * Precisa de CLOUDFLARE_API_TOKEN com a permissão Account Analytics: Read. O dataset vem do
 * wrangler.jsonc do Lab e a ordem das colunas, de toDataPoint() em apps/lab/worker/index.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadRoutes } from './routes.mjs';

const ENGINEERING = 'apps/design-system/engineering/index.html';
const SNAPSHOT = 'apps/design-system/engineering/field-vitals.json';
const START = '<!-- rum:start (gerado por npm run vitals:rum -- --write) -->';
const END = '<!-- rum:end -->';
/** Abaixo disto o p75 é ruído, e o grupo é pequeno demais para publicar. */
export const MIN_VISITS = 20;
const MAX_DAYS = 90;
const METRICS = { lcp: 'double1', cls: 'double2', inp: 'double3' };

/** Consultas de um período. `_sample_interval` corrige a amostragem do Analytics Engine. */
export function buildQueries(dataset, days) {
  if (!/^\w+$/.test(dataset)) throw new Error(`Dataset inválido: ${dataset}`);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)
    throw new Error(`--days precisa ser um inteiro de 1 a ${MAX_DAYS}.`);
  const from = `FROM ${dataset} WHERE timestamp > NOW() - INTERVAL '${days}' DAY AND blob1 = 'creative-lab'`;
  const visits = 'SUM(_sample_interval) AS visits';
  const queries = {
    variants: `SELECT blob8 AS variant, ${visits}, SUM(double4 * _sample_interval) AS cta, SUM(double5 * _sample_interval) AS scene, SUM(double6 * _sample_interval) AS pdf ${from} AND blob8 IN ('A','B') GROUP BY variant`,
    status: `SELECT blob4 AS status, ${visits} ${from} GROUP BY status`,
    gpu: `SELECT blob5 AS backend, blob6 AS reason, ${visits} ${from} GROUP BY backend, reason`,
    motion: `SELECT blob7 AS motion, ${visits} ${from} GROUP BY motion`,
  };
  for (const [scope, columns, group] of [
    ['total', 'blob3 AS viewport', 'viewport'],
    ['route', 'blob2 AS route, blob3 AS viewport', 'route, viewport'],
  ]) {
    queries[`${scope}.visits`] = `SELECT ${columns}, ${visits} ${from} GROUP BY ${group}`;
    // Valor negativo é "não medido": o navegador não oferece a métrica ou não houve interação.
    for (const [metric, column] of Object.entries(METRICS))
      queries[`${scope}.${metric}`] =
        `SELECT ${columns}, ${visits}, quantileExactWeighted(0.75)(${column}, _sample_interval) AS p75 ${from} AND ${column} >= 0 GROUP BY ${group}`;
  }
  return Object.fromEntries(
    Object.entries(queries).map(([name, sql]) => [name, `${sql} FORMAT JSON`]),
  );
}

/** Junta as respostas num resumo publicável: grupos com menos de MIN_VISITS ficam de fora. */
export function summarize(rows, { days, generatedAt, routes }) {
  const number = (value) => Number(value ?? 0);
  const join = (scope) =>
    rows[`${scope}.visits`]
      .map(({ route, viewport, visits }) => {
        const p75 = (metric) => {
          const row = rows[`${scope}.${metric}`].find(
            (item) => item.route === route && item.viewport === viewport,
          );
          return row && number(row.visits) >= MIN_VISITS ? number(row.p75) : null;
        };
        return {
          ...(route === undefined ? {} : { route }),
          viewport,
          visits: number(visits),
          lcpMs: p75('lcp'),
          cls: p75('cls'),
          inpMs: p75('inp'),
        };
      })
      .filter(({ visits }) => visits >= MIN_VISITS)
      .sort(
        (a, b) =>
          routes.indexOf(a.route) - routes.indexOf(b.route) || b.viewport.localeCompare(a.viewport),
      );
  const count = (list) =>
    list
      .map((row) => ({ ...row, visits: number(row.visits) }))
      .filter(({ visits }) => visits > 0)
      .sort((a, b) => b.visits - a.visits);
  const motion = count(rows.motion);
  // Uma visita sem cena aberta não diz nada sobre a GPU, então sai da proporção.
  const scenes = count(rows.gpu).filter(({ backend }) => backend !== 'none');
  const opened = scenes.reduce((sum, { visits }) => sum + visits, 0);
  return {
    schemaVersion: 1,
    kind: 'field',
    generatedAt,
    days,
    minVisits: MIN_VISITS,
    visits: motion.reduce((sum, { visits }) => sum + visits, 0),
    reducedMotion: motion.find((row) => row.motion === 'reduce')?.visits ?? 0,
    variants: count(rows.variants ?? []).filter((row) => row.visits >= MIN_VISITS),
    inpStatus: Object.fromEntries(count(rows.status).map((row) => [row.status, row.visits])),
    total: join('total'),
    routes: join('route'),
    gpu: opened >= MIN_VISITS ? { visits: opened, backends: scenes } : null,
  };
}

const VIEWPORT = { mobile: 'celular', desktop: 'desktop' };
const BACKEND = { software: 'WebGL ou WebGPU sem placa de vídeo', poster: 'pôster estático' };
const REASON = {
  'no-api': 'navegador sem WebGPU',
  'no-adapter': 'sem adaptador de GPU',
  'no-device': 'dispositivo recusado',
  lost: 'dispositivo perdido',
  probe: 'quadro de teste falhou',
  other: 'outro motivo',
};
const decimal = (value, digits) => value.toFixed(digits).replace('.', ',');
const cells = ({ visits, lcpMs, cls, inpMs }) => [
  String(visits),
  lcpMs === null ? '—' : `${decimal(lcpMs / 1000, 2)} s`,
  cls === null ? '—' : decimal(cls, 3),
  inpMs === null ? '—' : `${Math.round(inpMs)} ms`,
];
const label = ({ route, viewport }) => [route ?? 'Todas', VIEWPORT[viewport]];
const gpuLines = ({ visits, backends }) =>
  backends.map(
    ({ backend, reason, visits: part }) =>
      `${BACKEND[backend] ?? backend}${reason ? ` (${REASON[reason]})` : ''}: ${decimal((part / visits) * 100, 1)}%`,
  );

export function renderText(summary) {
  const lines = [
    `Web Vitals de campo do Lab: ${summary.visits} visitas em ${summary.days} dias, p75 com pelo menos ${summary.minVisits} visitas.`,
    '',
    '| Rota | Tela | Visitas | LCP | CLS | INP |',
    '| :--- | :--- | ---: | ---: | ---: | ---: |',
    ...[...summary.total, ...summary.routes].map(
      (row) => `| ${[...label(row), ...cells(row)].join(' | ')} |`,
    ),
    '',
    `INP: ${
      Object.entries(summary.inpStatus)
        .map(([status, visits]) => `${status} ${visits}`)
        .join(', ') || 'sem dados'
    }. Movimento reduzido: ${summary.reducedMotion}.`,
    ...(summary.variants ?? []).map(
      (row) =>
        `Variante ${row.variant}: ${row.visits} visitas, ${row.cta} chegadas pelo CTA, ${row.scene} cenas abertas e ${row.pdf} visitas com PDF.`,
    ),
    summary.gpu
      ? `Backend em ${summary.gpu.visits} visitas com cena aberta: ${gpuLines(summary.gpu).join('; ')}.`
      : 'Backend: visitas com cena aberta abaixo do mínimo.',
  ];
  return `${lines.join('\n')}\n`;
}

/** Bloco do Engineering. Sem resumo, ou com visitas de menos, diz isso em vez de mostrar números. */
export function renderBlock(summary) {
  const lines = [START];
  if (!summary?.total.length) {
    lines.push(
      `<p>Ainda não há visitas suficientes para publicar (mínimo de ${MIN_VISITS} por grupo).</p>`,
    );
  } else {
    const date = new Date(summary.generatedAt).toLocaleDateString('pt-BR', {
      timeZone: 'America/Recife',
    });
    lines.push(
      '<div class="engineering-table-wrap" role="region" aria-labelledby="rum-caption" tabindex="0">',
      '  <table class="engineering-table">',
      `    <caption id="rum-caption">Percentil 75 de visitantes reais, ${summary.days} dias até ${date}. Grupos com menos de ${summary.minVisits} visitas ficam de fora.</caption>`,
      '    <thead><tr><th scope="col">Rota</th><th scope="col">Tela</th><th scope="col">Visitas</th><th scope="col">LCP</th><th scope="col">CLS</th><th scope="col">INP</th></tr></thead>',
      '    <tbody>',
      ...[...summary.total, ...summary.routes].map((row) => {
        const [route, viewport] = label(row);
        const name = row.route ? `<code>${route}</code>` : route;
        return `      <tr><th scope="row">${name}</th><td>${[viewport, ...cells(row)].join('</td><td>')}</td></tr>`;
      }),
      '    </tbody>',
      '  </table>',
      '</div>',
    );
    if (summary.gpu)
      lines.push(
        `<p>Em ${summary.gpu.visits} visitas com cena 3D ou shader aberto: ${gpuLines(summary.gpu).join('; ')}.</p>`,
      );
  }
  return [...lines, END].join('\n        ');
}

export function applyBlock(html, block) {
  const start = html.indexOf(START);
  const end = html.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`${ENGINEERING} sem os marcadores rum:start/end.`);
  return html.slice(0, start) + block + html.slice(end + END.length);
}

function readSnapshot() {
  const summary = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  if (summary !== null && summary.kind !== 'field')
    throw new Error(`${SNAPSHOT}: "${summary.kind}" não é dado de campo.`);
  return summary;
}

async function query(sql, { accountId, token }) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: sql },
  );
  const text = await response.text();
  if (!response.ok) throw new Error(`Analytics Engine ${response.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data;
}

async function main(args) {
  const html = readFileSync(ENGINEERING, 'utf8');
  if (args.includes('--check')) {
    if (applyBlock(html, renderBlock(readSnapshot())) !== html)
      throw new Error(
        `A seção #field-vitals não bate com ${SNAPSHOT}. Rode npm run vitals:rum -- --write.`,
      );
    console.log('✓ Web Vitals de campo do Engineering conferem com o resumo gravado.');
    return;
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token)
    throw new Error('Defina CLOUDFLARE_API_TOKEN com a permissão Account Analytics: Read.');
  const accountId =
    process.env.CLOUDFLARE_ACCOUNT_ID ||
    JSON.parse(readFileSync('apps/lab/media/videos.json', 'utf8')).accountId;
  const dataset = readFileSync('apps/lab/wrangler.jsonc', 'utf8').match(/"dataset": "(\w+)"/)[1];
  const at = args.indexOf('--days');
  const days = at < 0 ? 28 : Number(args[at + 1]);
  const queries = Object.entries(buildQueries(dataset, days));
  const rows = Object.fromEntries(
    await Promise.all(
      queries.map(async ([name, sql]) => [name, await query(sql, { accountId, token })]),
    ),
  );
  const summary = summarize(rows, {
    days,
    generatedAt: new Date().toISOString(),
    routes: loadRoutes().apps['creative-lab'].routes.map(({ path }) => path),
  });
  console.log(renderText(summary));
  if (!args.includes('--write')) return;
  writeFileSync(SNAPSHOT, `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(ENGINEERING, applyBlock(html, renderBlock(summary)));
  console.log(`✓ ${SNAPSHOT} e ${ENGINEERING} atualizados.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main(process.argv.slice(2)).catch((error) => {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  });
}
