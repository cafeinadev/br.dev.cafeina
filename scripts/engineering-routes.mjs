// Listas de rotas do Engineering (#117): os limites de HTML + CSS por rota e as rotas isoladas do
// Lab saem do routes.json, então uma rota nova (npm run lab:new) entra nas duas sem edição à mão.
//
//   node scripts/engineering-routes.mjs           reescreve os blocos entre os marcadores
//   node scripts/engineering-routes.mjs --check   falha se os blocos estiverem desatualizados
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRoutes } from './routes.mjs';

export const ENGINEERING = 'apps/design-system/engineering/index.html';
const marker = (name, edge) =>
  edge === 'start'
    ? `<!-- routes:${name}:start (gerado por npm run routes:engineering) -->`
    : `<!-- routes:${name}:end -->`;

const kb = (bytes) => `${(bytes / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kB`;
const code = (text) => `<code>${text}</code>`;
const list = (items) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;

/** Os dois blocos gerados, com a indentação dos itens da lista. */
export function renderBlocks(manifest) {
  const routes = manifest.integration;
  const groups = new Map();
  for (const route of routes) {
    const key = `${route.htmlCss.rawBytes}/${route.htmlCss.gzipBytes}`;
    if (!groups.has(key)) groups.set(key, { ...route.htmlCss, paths: [] });
    groups.get(key).paths.push(code(route.integrationPath));
  }
  const lab = manifest.apps['creative-lab'].routes;
  const subroutes = lab.filter((route) => route.path !== '/');
  const common = Math.max(...subroutes.map((route) => route.initialJs?.rawBytes ?? 0));
  const tighter = subroutes.filter((route) => route.initialJs && route.initialJs.rawBytes < common);
  const budgets = [
    `<strong>HTML + CSS por rota</strong>: limites do ${code('routes.json')}, conferidos pelo`,
    `${code('budgets:check')} no build de integração: ${[...groups.values()]
      .map(
        (group) =>
          `${code(kb(group.rawBytes))} (${code(`${kb(group.gzipBytes)} gzip`)}) em ${list(group.paths)}`,
      )
      .join('; ')}.`,
    `JS inicial das sub-rotas do Lab até ${code(kb(common))}${
      tighter.length
        ? ` (${list(tighter.map((route) => `${code(route.integrationPath)} até ${code(kb(route.initialJs.rawBytes))}`))})`
        : ''
    }.`,
  ];
  const isolated = [
    `<strong>Rotas isoladas dos estúdios</strong>: ${list(
      subroutes.map(
        (route) => `<a href="${route.integrationPath}">${code(route.integrationPath)}</a>`,
      ),
    )}`,
    'carregam exclusivamente o CSS e os módulos sob demanda do respectivo estúdio.',
  ];
  return { budgets, isolated };
}

/** Troca o conteúdo entre os marcadores de cada bloco. */
export function applyBlocks(html, blocks) {
  let next = html;
  for (const [name, lines] of Object.entries(blocks)) {
    const start = next.indexOf(marker(name, 'start'));
    const end = next.indexOf(marker(name, 'end'));
    if (start < 0 || end < 0) throw new Error(`${ENGINEERING} sem os marcadores routes:${name}.`);
    const indent = next.slice(next.lastIndexOf('\n', start) + 1, start);
    next =
      next.slice(0, start) +
      [marker(name, 'start'), ...lines, marker(name, 'end')].join(`\n${indent}`) +
      next.slice(end + marker(name, 'end').length);
  }
  return next;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = resolve(ENGINEERING);
  const html = readFileSync(file, 'utf8');
  const next = applyBlocks(html, renderBlocks(loadRoutes()));
  if (process.argv.includes('--check')) {
    if (next !== html) {
      console.error(
        `✗ Listas de rotas do Engineering desatualizadas: rode npm run routes:engineering.`,
      );
      process.exit(1);
    }
    console.log('✓ Listas de rotas do Engineering sincronizadas com o routes.json.');
  } else {
    writeFileSync(file, next);
    console.log(`✓ ${ENGINEERING}: listas de rotas atualizadas.`);
  }
}
