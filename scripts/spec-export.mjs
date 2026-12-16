// SPEC.md (#68): as regras ficam escritas à mão, mas todo número vem das fontes de verdade
// (scripts/check-budgets.mjs, scripts/media-ingest.mjs, scripts/doctor.mjs e package.json).
// Este script reescreve só o bloco entre spec:start e spec:end; com --check falha se o bloco
// estiver desatualizado (roda no build do Design System e no doctor).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { readBudgets } from './export-registry.mjs';
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES } from './media-ingest.mjs';

const ROOT = resolve('.');
const SPEC = resolve(ROOT, 'SPEC.md');
const START = '<!-- spec:start (gerado por npm run spec:export; não edite à mão) -->';
const END = '<!-- spec:end -->';

const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const num = (source, pattern) => {
  const match = source.match(pattern);
  if (!match) throw new Error(`spec:export não achou ${pattern} nas fontes`);
  // Aceita 65_000 e 90 * 1024.
  return match[1]
    .replaceAll('_', '')
    .split('*')
    .reduce((acc, part) => acc * Number(part.trim()), 1);
};
const kb = (bytes) => `${(bytes / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kB`;
const kib = (bytes) =>
  `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KiB`;

export function buildSpecBlock(root = ROOT) {
  const budgets = readBudgets(root);
  const checks = read('scripts/check-budgets.mjs');
  const doctor = read('scripts/doctor.mjs');
  const pkg = JSON.parse(read('package.json'));
  const landing = {
    raw: num(checks, /LANDING_BUDGET = \{ maxRaw: ([\d_]+)/),
    gzip: num(checks, /LANDING_BUDGET = \{[^}]*maxGzip: ([\d_]+)/),
    image: num(checks, /maxImageBytes: ([\d_ *]+) \}/),
  };
  const three = {
    raw: num(checks, /MAX_THREE_CHUNK_RAW = ([\d_]+)/),
    gzip: num(checks, /MAX_THREE_CHUNK_GZIP = ([\d_]+)/),
    model: num(checks, /MAX_MODEL_BYTES = ([\d_ *]+);/),
  };
  const rive = {
    raw: num(checks, /MAX_RIVE_CHUNK_RAW = ([\d_]+)/),
    gzip: num(checks, /MAX_RIVE_CHUNK_GZIP = ([\d_]+)/),
    wasmRaw: num(checks, /MAX_RIVE_WASM_RAW = ([\d_]+)/),
    wasmGzip: num(checks, /MAX_RIVE_WASM_GZIP = ([\d_]+)/),
  };
  const showcase = num(checks, /lab\/showcase\/index\.html' \? ([\d_]+)/);
  const svg = num(doctor, /MAX_SVG_BYTES = ([\d_ *]+);/);
  const js = budgets.js;
  const vitals = budgets.webVitals.default;

  const lines = [
    START,
    '',
    '### Orçamentos (de `scripts/check-budgets.mjs`)',
    '',
    '| Rota | HTML + CSS raw | HTML + CSS gzip |',
    '| ---- | -------------- | --------------- |',
    ...Object.values(budgets.routes).map(
      (r) => `| \`${r.route}\` | ${kb(r.htmlCssRawBytes)} | ${kb(r.htmlCssGzipBytes)} |`,
    ),
    `| Landing \`/\` | ${kb(landing.raw)} | ${kb(landing.gzip)} |`,
    '',
    `- **JS inicial:** Hub \`/lab/\` até ${kb(js.initialHubRawBytes)} raw (${kb(js.initialHubGzipBytes)} gzip); sub-rotas do Lab até ${kb(js.initialSubrouteRawBytes)} raw (\`/lab/showcase/\` até ${kb(showcase)}); a landing tem **zero** JS de módulo.`,
    `- **Módulos sob demanda:** até ${kb(js.lazyModuleRawBytes)} raw (${kb(js.lazyModuleGzipBytes)} gzip) cada. Exceções com teto próprio: o chunk \`three-runtime\` (${kb(three.raw)} raw / ${kb(three.gzip)} gzip), o chunk \`rive-runtime\` (${kb(rive.raw)} raw / ${kb(rive.gzip)} gzip) com o WASM do Rive (${kb(rive.wasmRaw)} raw / ${kb(rive.wasmGzip)} gzip, único \`.wasm\` permitido) e os vendors opt-in do GSAP.`,
    `- **Proibidos no JS inicial de qualquer rota:** ${js.forbiddenInitialModules.map((m) => `\`${m}\``).join(', ')}.`,
    `- **Mídia:** foto até ${kib(MAX_PHOTO_BYTES)} (também na landing: ${kib(landing.image)}), vídeo até ${kib(MAX_VIDEO_BYTES)}, SVG até ${kib(svg)}, modelo \`.glb\` até ${kib(three.model)}.`,
    `- **Web Vitals de laboratório:** LCP ≤ ${vitals.lcpMs} ms, CLS ≤ ${vitals.cls} e INP ≤ ${vitals.inpMs} ms em ${budgets.webVitals.routes.length} rotas (landing e todo o sitemap do Design System).`,
    '',
    '### Dependências de produção (de `package.json`)',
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
