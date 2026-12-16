import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { MAX_PHOTO_BYTES, PHOTO_LIMIT } from './media-limits.mjs';

const DIST_ROOT = resolve('dist/integration');
const ASSETS_DIR = resolve(DIST_ROOT, 'assets');

const MAX_INITIAL_LAB_RAW = 8_000;
const MAX_INITIAL_LAB_GZIP = 3_500;
const MAX_SUBROUTE_JS_RAW = 5_000;
const MAX_LAZY_MODULE_RAW = 25_000;
const MAX_LAZY_MODULE_GZIP = 9_000;
// Exceção documentada à regra de zero dependências (#71): o Three.js (build WebGPU, com o
// backend WebGL2 embutido) vive só no chunk three-runtime, compartilhado pelas cenas 3D e baixado sob demanda
// (#71, #73, #74). Nunca na landing nem no JS inicial de rota.
const THREE_CHUNK_PREFIX = 'three-runtime-';
const MAX_THREE_CHUNK_RAW = 960_000;
const MAX_THREE_CHUNK_GZIP = 260_000;
// Exceção documentada (#66): o runtime do Rive (@rive-app/canvas-lite) vive só no chunk
// rive-runtime e no WASM dele, baixados quando a seção #rive-mark do /lab/interaction/ se aproxima.
// Nunca na landing nem no JS inicial de rota.
const RIVE_CHUNK_PREFIX = 'rive-runtime-';
const MAX_RIVE_CHUNK_RAW = 260_000;
const MAX_RIVE_CHUNK_GZIP = 75_000;
const MAX_RIVE_WASM_RAW = 1_000_000;
const MAX_RIVE_WASM_GZIP = 420_000;
// Modelos glTF/GLB comprimidos com meshopt (npm run model:build).
const MAX_MODEL_BYTES = 120 * 1024;

// HTML + CSS por rota (Vite embute o CSS no HTML). Limites calibrados para a arquitetura multi-rota (2.8 / #26).
const ROUTE_BUDGETS = [
  { page: 'index.html', route: '/', maxRaw: 70_000, maxGzip: 14_000 },
  { page: 'lab/index.html', route: '/lab/', maxRaw: 125_000, maxGzip: 26_000 },
  { page: 'lab/imaging/index.html', route: '/lab/imaging/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'lab/spatial/index.html', route: '/lab/spatial/', maxRaw: 45_000, maxGzip: 11_000 },
  { page: 'lab/branding/index.html', route: '/lab/branding/', maxRaw: 115_000, maxGzip: 24_000 },
  { page: 'lab/typography/index.html', route: '/lab/typography/', maxRaw: 60_000, maxGzip: 12_000 },
  { page: 'lab/css/index.html', route: '/lab/css/', maxRaw: 95_000, maxGzip: 18_000 },
  { page: 'lab/automation/index.html', route: '/lab/automation/', maxRaw: 60_000, maxGzip: 13_000 },
  { page: 'lab/showcase/index.html', route: '/lab/showcase/', maxRaw: 85_000, maxGzip: 18_000 },
  {
    page: 'lab/interaction/index.html',
    route: '/lab/interaction/',
    maxRaw: 85_000,
    maxGzip: 18_000,
  },
  { page: 'lab/vfx/index.html', route: '/lab/vfx/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'lab/commerce/index.html', route: '/lab/commerce/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'lab/ai-studio/index.html', route: '/lab/ai-studio/', maxRaw: 85_000, maxGzip: 18_000 },
  // +2 kB / +0,5 kB no 2.9 (#52): metatags OG/Twitter e JSON-LD gerados por og:export.
  // +4 kB / +1 kB no 2.9 (#53): tabela de Web Vitals por rota e preload das fontes.
  { page: 'lab/film/index.html', route: '/lab/film/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'lab/native/index.html', route: '/lab/native/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'lab/cinema/index.html', route: '/lab/cinema/', maxRaw: 85_000, maxGzip: 18_000 },
  { page: 'engineering/index.html', route: '/engineering/', maxRaw: 48_000, maxGzip: 11_500 },
];

// Web Vitals de laboratório por rota (2.9 / #53), medidos por tests/web-vitals.spec.ts com
// PerformanceObserver. Nenhuma rota pode passar do padrão "bom" do Core Web Vitals.
const WEB_VITALS_DEFAULT = { lcpMs: 2_500, cls: 0.1, inpMs: 200 };
const WEB_VITALS_BUDGETS = [
  { app: 'landing', route: '/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/imaging/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/spatial/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/branding/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/typography/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/css/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/native/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/automation/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/showcase/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/interaction/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/vfx/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/commerce/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/ai-studio/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/film/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/lab/cinema/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
  { app: 'design-system', route: '/engineering/', lcpMs: 2_500, cls: 0.1, inpMs: 200 },
];

const FORBIDDEN_INITIAL_MODULES = [
  'gsap',
  'ScrollTrigger',
  'portrait-studio',
  'spatial-studio',
  'automation-studio',
  'motion-branding',
  'motion-lab',
  'scroll-experience',
  'kinetic-typography',
  'kinetic-snippets',
  'kinetic-spatial',
  'native-css',
  'native-frontier',
  'native-glass',
  'art-direction',
  'product-studio',
  'industrial-pilot',
  'graphics',
  'scroll-video',
  'showcase-studio',
  'command-palette',
  'interaction-studio',
  'sonic-lab',
  'symptom-map',
  'vfx-studio',
  'vfx-webgpu',
  'vfx-wgsl',
  'vfx-particles',
  'sdf-field',
  'sdf-studio',
  'before-after',
  'spatial-audio',
  'product-3d',
  'scroll-narrative',
  'studio-3d',
  'three-runtime',
  'rive-runtime',
  'rive-mark',
  'depth-parallax',
  'commerce-studio',
  'ai-matrix',
  'ai-inspector',
];

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(2)} KiB (${(bytes / 1000).toFixed(2)} kB)`;
}

function getInitialJsHrefs(html) {
  const matches = html.matchAll(
    /<(?:script\s+type="module"[^>]+src|link\s+rel="modulepreload"[^>]+href)="([^"]+\.js)"/g,
  );
  return Array.from(matches, (m) => m[1]);
}

function getInitialCssHrefs(html) {
  const matches = html.matchAll(/<link\s+rel="stylesheet"[^>]+href="([^"]+\.css)"/g);
  return Array.from(matches, (m) => m[1]);
}

function measurePageInitial(pagePath) {
  const html = readFileSync(resolve(DIST_ROOT, pagePath), 'utf8');
  const htmlBuf = Buffer.from(html, 'utf8');
  const cssHrefs = getInitialCssHrefs(html);
  const jsHrefs = getInitialJsHrefs(html);

  let cssRaw = 0;
  let cssGzip = 0;
  for (const href of cssHrefs) {
    const buf = readFileSync(resolve(DIST_ROOT, href.replace(/^\//, '')));
    cssRaw += buf.length;
    cssGzip += gzipSync(buf).length;
  }

  let jsRaw = 0;
  let jsGzip = 0;
  for (const href of jsHrefs) {
    const buf = readFileSync(resolve(DIST_ROOT, href.replace(/^\//, '')));
    jsRaw += buf.length;
    jsGzip += gzipSync(buf).length;
  }

  return {
    htmlRaw: htmlBuf.length,
    htmlGzip: gzipSync(htmlBuf).length,
    cssRaw,
    cssGzip,
    jsRaw,
    jsGzip,
    jsHrefs,
    totalRaw: htmlBuf.length + cssRaw + jsRaw,
    totalGzip: gzipSync(htmlBuf).length + cssGzip + jsGzip,
  };
}

const labMetrics = measurePageInitial('lab/index.html');
const typoMetrics = measurePageInitial('lab/typography/index.html');
const initialLabRefs = labMetrics.jsHrefs;

if (initialLabRefs.length === 0) {
  console.error(
    'Nenhuma referência inicial de JS encontrada em dist/integration/lab/index.html.',
  );
  process.exit(1);
}

for (const href of initialLabRefs) {
  const forbiddenMatch = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
  if (forbiddenMatch) {
    console.error(
      `Orçamento violado: módulo opcional "${forbiddenMatch}" foi carregado na entrada inicial de /lab/ (${href}).`,
    );
    process.exit(1);
  }
}

if (labMetrics.jsRaw > MAX_INITIAL_LAB_RAW || labMetrics.jsGzip > MAX_INITIAL_LAB_GZIP) {
  console.error(
    `Orçamento inicial de JS do /lab/ excedido: ${formatKb(labMetrics.jsRaw)} raw / ${formatKb(labMetrics.jsGzip)} gzip (limite ${MAX_INITIAL_LAB_RAW} B raw / ${MAX_INITIAL_LAB_GZIP} B gzip).`,
  );
  process.exit(1);
}

const routeLines = [];
for (const { page, route, maxRaw, maxGzip } of ROUTE_BUDGETS) {
  const metrics = measurePageInitial(page);
  const raw = metrics.htmlRaw + metrics.cssRaw;
  const gzip = metrics.htmlGzip + metrics.cssGzip;

  if (raw > maxRaw || gzip > maxGzip) {
    console.error(
      `Orçamento de HTML + CSS excedido em ${route}: ${formatKb(raw)} raw / ${formatKb(gzip)} gzip (limite ${maxRaw} B raw / ${maxGzip} B gzip).`,
    );
    process.exit(1);
  }

  for (const href of metrics.jsHrefs) {
    const forbidden = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
    if (forbidden) {
      console.error(
        `Orçamento violado: ${page} referencia dependência opcional ${forbidden} no carregamento inicial (${href}).`,
      );
      process.exit(1);
    }
  }

  const maxSubrouteJs = page === 'lab/showcase/index.html' ? 3_500 : MAX_SUBROUTE_JS_RAW;
  if (page.startsWith('lab/') && page !== 'lab/index.html' && metrics.jsRaw > maxSubrouteJs) {
    console.error(
      `Orçamento de JS inicial excedido em ${route}: ${formatKb(metrics.jsRaw)} raw (limite ${maxSubrouteJs} B raw).`,
    );
    process.exit(1);
  }

  routeLines.push(
    `  - ${route}: ${formatKb(raw)} raw (${Math.round((raw / maxRaw) * 100)}% do limite) | ${formatKb(gzip)} gzip (${Math.round((gzip / maxGzip) * 100)}%) | initJS ${formatKb(metrics.jsRaw)}`,
  );
}

const jsFiles = readdirSync(ASSETS_DIR).filter((file) => file.endsWith('.js'));
const reportLines = [
  `Initial /lab/ JS (${initialLabRefs.length} files): ${formatKb(labMetrics.jsRaw)} raw | ${formatKb(labMetrics.jsGzip)} gzip`,
  'Rotas MPA (HTML + CSS + JS inicial):',
  ...routeLines,
  `Route comparison /lab/ -> /lab/typography/: HTML+CSS+initJS ${formatKb(labMetrics.totalRaw)} (${formatKb(labMetrics.totalGzip)} gzip) -> ${formatKb(typoMetrics.totalRaw)} (${formatKb(typoMetrics.totalGzip)} gzip)`,
];

for (const file of jsFiles) {
  const fullPath = join(ASSETS_DIR, file);
  const rawBytes = statSync(fullPath).size;
  const gzipBytes = gzipSync(readFileSync(fullPath)).length;

  const isOptInVendor = file.startsWith('gsap-') || file.startsWith('ScrollTrigger-');
  const isThreeChunk = file.startsWith(THREE_CHUNK_PREFIX);
  const isRiveChunk = file.startsWith(RIVE_CHUNK_PREFIX);
  reportLines.push(
    `  - ${file}: ${formatKb(rawBytes)} raw | ${formatKb(gzipBytes)} gzip${isOptInVendor ? ' [opt-in vendor]' : ''}${isThreeChunk ? ` [Three.js sob demanda, ${Math.round((gzipBytes / MAX_THREE_CHUNK_GZIP) * 100)}% do limite]` : ''}${isRiveChunk ? ` [Rive sob demanda, ${Math.round((gzipBytes / MAX_RIVE_CHUNK_GZIP) * 100)}% do limite]` : ''}`,
  );

  if (isRiveChunk) {
    if (rawBytes > MAX_RIVE_CHUNK_RAW || gzipBytes > MAX_RIVE_CHUNK_GZIP) {
      console.error(
        `Orçamento do chunk Rive excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${MAX_RIVE_CHUNK_RAW} B / ${MAX_RIVE_CHUNK_GZIP} B).`,
      );
      process.exit(1);
    }
    continue;
  }

  if (isThreeChunk) {
    if (rawBytes > MAX_THREE_CHUNK_RAW || gzipBytes > MAX_THREE_CHUNK_GZIP) {
      console.error(
        `Orçamento do chunk Three.js excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${MAX_THREE_CHUNK_RAW} B / ${MAX_THREE_CHUNK_GZIP} B).`,
      );
      process.exit(1);
    }
    continue;
  }

  if (!isOptInVendor && (rawBytes > MAX_LAZY_MODULE_RAW || gzipBytes > MAX_LAZY_MODULE_GZIP)) {
    console.error(
      `Orçamento de módulo excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${MAX_LAZY_MODULE_RAW} B / ${MAX_LAZY_MODULE_GZIP} B).`,
    );
    process.exit(1);
  }
}

// Modelos 3D (#71): cada GLB publicado cabe no teto próprio.
const modelLines = [];
for (const file of readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.glb'))) {
  const bytes = statSync(join(ASSETS_DIR, file)).size;
  if (bytes > MAX_MODEL_BYTES) {
    console.error(`Modelo 3D acima do teto em ${file}: ${bytes} B (limite ${MAX_MODEL_BYTES} B).`);
    process.exit(1);
  }
  modelLines.push(
    `  - ${file}: ${formatKb(bytes)} (${Math.round((bytes / MAX_MODEL_BYTES) * 100)}% do teto de modelo)`,
  );
}
if (modelLines.length) reportLines.push('Modelos glTF (meshopt):', ...modelLines);

// WASM do Rive (#66): teto próprio, e é o único .wasm permitido no build.
for (const file of readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.wasm'))) {
  const buf = readFileSync(join(ASSETS_DIR, file));
  const gzipBytes = gzipSync(buf).length;
  if (!file.startsWith('rive-')) {
    console.error(`WASM fora da exceção do Rive: ${file}.`);
    process.exit(1);
  }
  if (buf.length > MAX_RIVE_WASM_RAW || gzipBytes > MAX_RIVE_WASM_GZIP) {
    console.error(
      `WASM do Rive acima do teto em ${file}: ${buf.length} B raw / ${gzipBytes} B gzip (limite ${MAX_RIVE_WASM_RAW} B / ${MAX_RIVE_WASM_GZIP} B).`,
    );
    process.exit(1);
  }
  reportLines.push(
    `WASM do Rive: ${file}: ${formatKb(buf.length)} raw | ${formatKb(gzipBytes)} gzip (${Math.round((gzipBytes / MAX_RIVE_WASM_GZIP) * 100)}% do teto)`,
  );
}

// Landing (#50): HTML + CSS sem JavaScript de módulo e imagens dentro do teto de mídia.
const LANDING_ROOT = resolve('dist/landing');
const LANDING_BUDGET = { maxRaw: 65_000, maxGzip: 13_000, maxImageBytes: MAX_PHOTO_BYTES };

if (!existsSync(resolve(LANDING_ROOT, 'index.html'))) {
  console.error('dist/landing/index.html não encontrado: rode npm run build antes dos orçamentos.');
  process.exit(1);
}

const landingHtml = readFileSync(resolve(LANDING_ROOT, 'index.html'));
const landingCssBufs = getInitialCssHrefs(landingHtml.toString('utf8')).map((href) =>
  readFileSync(resolve(LANDING_ROOT, href.replace(/^\//, ''))),
);
const landingJs = getInitialJsHrefs(landingHtml.toString('utf8'));
const landingRaw = landingHtml.length + landingCssBufs.reduce((sum, buf) => sum + buf.length, 0);
const landingGzip =
  gzipSync(landingHtml).length + landingCssBufs.reduce((sum, buf) => sum + gzipSync(buf).length, 0);

if (landingJs.length > 0) {
  console.error(`A landing deve funcionar sem JavaScript de módulo: ${landingJs.join(', ')}.`);
  process.exit(1);
}
if (landingRaw > LANDING_BUDGET.maxRaw || landingGzip > LANDING_BUDGET.maxGzip) {
  console.error(
    `Orçamento de HTML + CSS excedido na landing: ${formatKb(landingRaw)} raw / ${formatKb(landingGzip)} gzip (limite ${LANDING_BUDGET.maxRaw} B raw / ${LANDING_BUDGET.maxGzip} B gzip).`,
  );
  process.exit(1);
}

const landingImages = new Set();
for (const match of landingHtml.toString('utf8').matchAll(/(?:src|srcset|poster)="([^"]+)"/g)) {
  for (const candidate of match[1].split(',')) {
    const url = candidate.trim().split(/\s+/)[0];
    if (url.startsWith('/') && /\.(webp|avif|png|jpe?g|gif|svg)$/.test(url)) landingImages.add(url);
  }
}
let landingImageBytes = 0;
for (const url of landingImages) {
  const file = resolve(LANDING_ROOT, url.replace(/^\//, ''));
  if (!existsSync(file)) {
    console.error(`Imagem referenciada pela landing não existe no build: ${url}.`);
    process.exit(1);
  }
  const bytes = statSync(file).size;
  landingImageBytes += bytes;
  if (bytes > LANDING_BUDGET.maxImageBytes) {
    console.error(
      `Imagem da landing acima do teto de ${LANDING_BUDGET.maxImageBytes} B: ${url} (${bytes} B).`,
    );
    process.exit(1);
  }
}

reportLines.push(
  `Landing (/): ${formatKb(landingRaw)} raw (${Math.round((landingRaw / LANDING_BUDGET.maxRaw) * 100)}% do limite) | ${formatKb(landingGzip)} gzip (${Math.round((landingGzip / LANDING_BUDGET.maxGzip) * 100)}%) | JS 0 B | ${landingImages.size} imagens, ${formatKb(landingImageBytes)} (cada uma ≤ ${PHOTO_LIMIT})`,
);

// Web Vitals (#53): toda rota dos sitemaps tem limite, e nenhum limite passa do padrão "bom".
const sitemapRoutes = (file, origin) =>
  Array.from(readFileSync(resolve(file), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g), (m) =>
    m[1].replace(origin, ''),
  );
const vitalsExpected = [
  ...sitemapRoutes('apps/landing/sitemap.xml', 'https://cafeina.dev.br').map((r) => `landing ${r}`),
  ...sitemapRoutes('apps/design-system/sitemap.xml', 'https://design-system.cafeina.dev.br').map(
    (r) => `design-system ${r}`,
  ),
];
const vitalsDeclared = WEB_VITALS_BUDGETS.map(({ app, route }) => `${app} ${route}`);
const vitalsMissing = vitalsExpected.filter((key) => !vitalsDeclared.includes(key));
if (vitalsMissing.length) {
  console.error(`Rotas sem orçamento de Web Vitals: ${vitalsMissing.join(', ')}.`);
  process.exit(1);
}
for (const b of WEB_VITALS_BUDGETS) {
  if (
    b.lcpMs > WEB_VITALS_DEFAULT.lcpMs ||
    b.cls > WEB_VITALS_DEFAULT.cls ||
    b.inpMs > WEB_VITALS_DEFAULT.inpMs
  ) {
    console.error(`Orçamento de Web Vitals de ${b.app} ${b.route} acima do padrão "bom".`);
    process.exit(1);
  }
}
reportLines.push(
  `Web Vitals de laboratório: ${WEB_VITALS_BUDGETS.length} rotas com limites (padrão LCP ≤ ${WEB_VITALS_DEFAULT.lcpMs} ms, CLS ≤ ${WEB_VITALS_DEFAULT.cls}, INP ≤ ${WEB_VITALS_DEFAULT.inpMs} ms), medidos em tests/web-vitals.spec.ts`,
);

console.log('✓ Orçamentos 2.9 aprovados (HTML, CSS, JS e Web Vitals):');
for (const line of reportLines) console.log(line);
