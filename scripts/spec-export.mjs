// SPEC.md (#68): as regras ficam escritas à mão, mas todo número vem das fontes de verdade
// (routes.json, scripts/media-limits.mjs e apps/lab/package.json).
// Este script reescreve só o bloco entre spec:start e spec:end; com --check falha se o bloco
// estiver desatualizado (roda no build do Design System e no doctor).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { readBudgets } from './export-registry.mjs';
import {
  MAX_AI_MODEL_BYTES,
  MAX_AR_MODEL_BYTES,
  MAX_SPLAT_BYTES,
  MAX_PHOTO_BYTES,
  MAX_SVG_BYTES,
  MAX_VIDEO_BYTES,
} from './media-limits.mjs';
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
    image: MAX_PHOTO_BYTES,
  };
  const { scene3d, threeRuntime, riveRuntime, riveWasm, basisWasm, basisRuntime, modelBytes } =
    manifest.bundles;
  // Sub-rotas do Lab com teto de JS inicial abaixo do comum (hoje só /lab/showcase/).
  const tighter = manifest.apps['creative-lab'].routes.filter(
    (route) =>
      route.path !== '/' &&
      route.initialJs &&
      route.initialJs.rawBytes < budgets.js.initialSubrouteRawBytes,
  );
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
    `- **JS inicial:** Hub \`/lab/\` até ${kb(js.initialHubRawBytes)} raw (${kb(js.initialHubGzipBytes)} gzip); sub-rotas do Lab até ${kb(js.initialSubrouteRawBytes)} raw (${tighter.map((route) => `\`${route.integrationPath}\` até ${kb(route.initialJs.rawBytes)}`).join(', ')}); a landing tem **zero** JS de módulo.`,
    `- **Módulos sob demanda:** até ${kb(js.lazyModuleRawBytes)} raw (${kb(js.lazyModuleGzipBytes)} gzip) cada. Exceções com teto próprio: os módulos de cena 3D (${kb(scene3d.rawBytes)} raw / ${kb(scene3d.gzipBytes)} gzip cada: ${scene3d.chunkPrefixes.map((prefix) => `\`${prefix.slice(0, -1)}\``).join(', ')}), o chunk \`three-runtime\` (${kb(threeRuntime.rawBytes)} raw / ${kb(threeRuntime.gzipBytes)} gzip), o chunk \`rive-runtime\` (${kb(riveRuntime.rawBytes)} raw / ${kb(riveRuntime.gzipBytes)} gzip) com o WASM do Rive (${kb(riveWasm.rawBytes)} raw / ${kb(riveWasm.gzipBytes)} gzip), o transcoder Basis Universal (JS de ${kb(basisRuntime.rawBytes)} raw / ${kb(basisRuntime.gzipBytes)} gzip e WASM de ${kb(basisWasm.rawBytes)} raw / ${kb(basisWasm.gzipBytes)} gzip) e os vendors opt-in do GSAP.`,
    `- **Workers sob demanda:** ${manifest.bundles.workers.map(({ chunkPrefix, rawBytes, gzipBytes }) => `\`${chunkPrefix.slice(0, -1)}\` até ${kb(rawBytes)} raw / ${kb(gzipBytes)} gzip`).join(', ')}.`,
    `- **Métrica de campo:** \`field-vitals\` com as dependências até ${kb(manifest.bundles.fieldVitals.rawBytes)} raw / ${kb(manifest.bundles.fieldVitals.gzipBytes)} gzip, sob demanda e só no domínio publicado do Lab.`,
    `- **Proibidos no JS inicial de qualquer rota:** ${js.forbiddenInitialModules.map((m) => `\`${m}\``).join(', ')}.`,
    `- **Mídia:** foto até ${kib(MAX_PHOTO_BYTES)} (também na landing: ${kib(landing.image)}), vídeo até ${kib(MAX_VIDEO_BYTES)}, SVG até ${kib(MAX_SVG_BYTES)}, modelo \`.glb\` até ${kib(modelBytes)}, \`.usdz\` no R2 até ${kib(MAX_AR_MODEL_BYTES)}, captura \`.cspl\` no R2 até ${kib(MAX_SPLAT_BYTES)}, modelo de IA no R2 até ${kib(MAX_AI_MODEL_BYTES)}.`,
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
