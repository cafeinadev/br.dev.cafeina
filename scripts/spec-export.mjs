// SPEC.md (#68): as regras ficam escritas à mão, mas todo número vem das fontes de verdade
// (routes.json, scripts/media-limits.mjs e apps/lab/package.json).
// Este script reescreve só o bloco entre spec:start e spec:end; com --check falha se o bloco
// estiver desatualizado (roda no build do Design System e no doctor).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { readBudgets } from './export-registry.mjs';
import { MAX_PHOTO_BYTES, MAX_SVG_BYTES, MAX_VIDEO_BYTES } from './media-limits.mjs';
import { loadRoutes } from './routes.mjs';

const ROOT = resolve('.');
const SPEC = resolve(ROOT, 'SPEC.md');
const START = '<!-- spec:start (gerado por npm run spec:export; não edite à mão) -->';
const END = '<!-- spec:end -->';

const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const kb = (bytes) => `${(bytes / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kB`;
const kib = (bytes) =>
  `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KiB`;

export function buildSpecBlock(root = ROOT) {
  const budgets = readBudgets(root);
  const manifest = loadRoutes(root);
  const pkg = JSON.parse(read('apps/lab/package.json'));
  const landingRoute = manifest.apps.landing.routes.find((route) => route.path === '/');
  const landing = {
    raw: landingRoute.htmlCss.rawBytes,
    gzip: landingRoute.htmlCss.gzipBytes,
  };
  const { scene3d, modelBytes, scrollScene, turntable } = manifest.bundles;
  // Sub-rotas do Lab com teto de JS inicial abaixo do comum (hoje só /lab/showcase/).
  const tighter = manifest.apps['creative-lab'].routes.filter(
    (route) =>
      route.path !== '/' &&
      route.initialJs &&
      route.initialJs.rawBytes < budgets.js.initialSubrouteRawBytes,
  );
  const landingJs = landingRoute.initialJs ?? { rawBytes: 0, gzipBytes: 0 };
  const landingJsLine =
    landingJs.rawBytes === 0
      ? 'a landing tem **zero** JS de módulo.'
      : `na landing, apenas micro-bootstrapper até ${kb(landingJs.rawBytes)} raw (${kb(landingJs.gzipBytes)} gzip) com paridade 0-JS e módulos sob demanda.`;
  const js = budgets.js;
  const vitals = budgets.webVitals.default;

  const lines = [
    START,
    '',
    '### Orçamentos (de `routes.json`)',
    '',
    '| Rota | HTML + CSS raw | HTML + CSS gzip |',
    '| ---- | -------------- | --------------- |',
    ...Object.values(budgets.routes).map(
      (r) => `| \`${r.route}\` | ${kb(r.htmlCssRawBytes)} | ${kb(r.htmlCssGzipBytes)} |`,
    ),
    `| Landing \`/\` | ${kb(landing.raw)} | ${kb(landing.gzip)} |`,
    '',
    `- **JS inicial:** Hub \`/lab/\` até ${kb(js.initialHubRawBytes)} raw (${kb(js.initialHubGzipBytes)} gzip); sub-rotas do Lab até ${kb(js.initialSubrouteRawBytes)} raw (${tighter.map((route) => `\`${route.integrationPath}\` até ${kb(route.initialJs.rawBytes)}`).join(', ')}); ${landingJsLine}`,
    // Uma linha por limite e nenhuma lista que cresce a cada entrega: as listas (cenas 3D, workers,
    // módulos proibidos) ficam só no routes.json. Repetidas aqui, elas faziam todo par de PRs
    // paralelos conflitar neste bloco.
    `- **Módulos sob demanda:** até ${kb(js.lazyModuleRawBytes)} raw (${kb(js.lazyModuleGzipBytes)} gzip) cada.`,
    `- **Módulos de cena 3D:** até ${kb(scene3d.rawBytes)} raw (${kb(scene3d.gzipBytes)} gzip) cada.`,
    '- **Tetos próprios:** cenas 3D, workers, métrica de campo, Three.js, Rive e Basis Universal têm o limite de cada arquivo em `bundles`, no [`routes.json`](routes.json).',
    '- **Proibidos no JS inicial de qualquer rota:** os módulos de `bundles.forbiddenInitialModules`, no [`routes.json`](routes.json).',
    `- **Foto:** até ${kib(MAX_PHOTO_BYTES)}, também na landing.`,
    `- **Cenas da landing por rolagem (abertura e laje):** ${scrollScene.frames} quadros e até ${kb(scrollScene.totalBytes)} por sequência. Da abertura, só o formato da tela é baixado, e a laje só vem quando a seção se aproxima.`,
    `- **Computador da landing em 360°:** ${turntable.frames} quadros e até ${kb(turntable.totalBytes)}, baixados quando a seção se aproxima.`,
    `- **Vídeo:** até ${kib(MAX_VIDEO_BYTES)}.`,
    `- **SVG:** até ${kib(MAX_SVG_BYTES)}.`,
    `- **Modelo \`.glb\`:** até ${kib(modelBytes)}.`,
    '- **Arquivos só no R2** (`.usdz`, `.cspl` e modelos de IA): tetos em [`scripts/media-limits.mjs`](scripts/media-limits.mjs).',
    `- **Web Vitals de laboratório:** LCP ≤ ${vitals.lcpMs} ms, CLS ≤ ${vitals.cls} e INP ≤ ${vitals.inpMs} ms em ${budgets.webVitals.routes.length} rotas (landing e todo o sitemap do Design System).`,
    '',
    '### Dependências de produção (de `apps/lab/package.json`)',
    '',
    ...Object.entries(pkg.dependencies ?? {}).map(([name, version]) => `- \`${name}\` ${version}`),
    '',
    END,
  ];
  return lines.join('\n');
}

async function main() {
  const check = process.argv.includes('--check');
  const spec = readFileSync(SPEC, 'utf8');
  const from = spec.indexOf(START);
  const to = spec.indexOf(END);
  if (from < 0 || to < 0) throw new Error('SPEC.md sem os marcadores spec:start/spec:end');
  // Formatado com o Prettier do projeto: o --check não briga com o formatador.
  const next = await format(
    `${spec.slice(0, from)}${buildSpecBlock()}${spec.slice(to + END.length)}`,
    {
      ...(await resolveConfig(SPEC)),
      filepath: SPEC,
    },
  );
  if (check) {
    if (next !== spec) {
      console.error('✗ SPEC.md desatualizado: rode npm run spec:export.');
      process.exit(1);
    }
    console.log('✓ SPEC.md sincronizado com os orçamentos e as dependências.');
    return;
  }
  writeFileSync(SPEC, next);
  console.log('✓ SPEC.md atualizado.');
}

await main();
