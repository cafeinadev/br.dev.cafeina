import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST_ROOT = resolve('dist/design-system');
const LAB_HTML = resolve(DIST_ROOT, 'lab/index.html');
const ASSETS_DIR = resolve(DIST_ROOT, 'assets');

const MAX_INITIAL_LAB_RAW = 15_000;
const MAX_INITIAL_LAB_GZIP = 6_000;
const MAX_LAZY_MODULE_RAW = 25_000;
const MAX_LAZY_MODULE_GZIP = 9_000;

// HTML + CSS per route (CSS is inlined by Vite, so it is measured with the HTML). Limits leave
// ~10% headroom over the 2.7 baseline; raise them on purpose, never silently (#22).
const ROUTE_BUDGETS = [
  { page: 'index.html', route: '/', maxRaw: 70_000, maxGzip: 14_000 },
  // Inclui o piloto industrial #15 e seus @font-face de Barlow Condensed em /lab/.
  { page: 'lab/index.html', route: '/lab/', maxRaw: 265_000, maxGzip: 51_000 },
  { page: 'lab/typography/index.html', route: '/lab/typography/', maxRaw: 60_000, maxGzip: 12_000 },
  { page: 'lab/css/index.html', route: '/lab/css/', maxRaw: 95_000, maxGzip: 18_000 },
  { page: 'engineering/index.html', route: '/engineering/', maxRaw: 40_000, maxGzip: 10_000 },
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
    'Nenhuma referência inicial de JS encontrada em dist/design-system/lab/index.html.',
  );
  process.exit(1);
}

let initialRawSum = 0;
let initialGzipSum = 0;

for (const href of initialLabRefs) {
  const forbiddenMatch = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
  if (forbiddenMatch) {
    console.error(
      `Orçamento violado: módulo opcional "${forbiddenMatch}" foi carregado na entrada inicial de /lab/ (${href}).`,
    );
    process.exit(1);
  }
  const relPath = href.replace(/^\//, '');
  const fullPath = resolve(DIST_ROOT, relPath);
  const content = readFileSync(fullPath);
  initialRawSum += content.length;
  initialGzipSum += gzipSync(content).length;
}

if (initialRawSum > MAX_INITIAL_LAB_RAW || initialGzipSum > MAX_INITIAL_LAB_GZIP) {
  console.error(
    `Orçamento inicial do /lab/ excedido: ${formatKb(initialRawSum)} raw / ${formatKb(initialGzipSum)} gzip (limite ${MAX_INITIAL_LAB_RAW} B raw / ${MAX_INITIAL_LAB_GZIP} B gzip).`,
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
  routeLines.push(
    `  - ${route}: ${formatKb(raw)} raw (${Math.round((raw / maxRaw) * 100)}% do limite) | ${formatKb(gzip)} gzip (${Math.round((gzip / maxGzip) * 100)}%)`,
  );
}

for (const pagePath of [
  'index.html',
  'engineering/index.html',
  'lab/typography/index.html',
  'lab/css/index.html',
]) {
  const html = readFileSync(resolve(DIST_ROOT, pagePath), 'utf8');
  for (const href of getInitialJsHrefs(html)) {
    const forbidden = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
    if (forbidden) {
      console.error(
        `Orçamento violado: ${pagePath} referencia dependência opcional ${forbidden} no carregamento inicial (${href}).`,
      );
      process.exit(1);
    }
  }
}

const jsFiles = readdirSync(ASSETS_DIR).filter((file) => file.endsWith('.js'));
const reportLines = [
  `Initial /lab/ JS (${initialLabRefs.length} files): ${formatKb(initialRawSum)} raw | ${formatKb(initialGzipSum)} gzip`,
  'HTML + CSS por rota:',
  ...routeLines,
  `Route comparison /lab/ -> /lab/typography/: HTML+CSS+initJS ${formatKb(labMetrics.totalRaw)} (${formatKb(labMetrics.totalGzip)} gzip) -> ${formatKb(typoMetrics.totalRaw)} (${formatKb(typoMetrics.totalGzip)} gzip) | HTML ${formatKb(labMetrics.htmlRaw)} -> ${formatKb(typoMetrics.htmlRaw)} | CSS ${formatKb(labMetrics.cssRaw)} -> ${formatKb(typoMetrics.cssRaw)} | initJS ${formatKb(labMetrics.jsRaw)} -> ${formatKb(typoMetrics.jsRaw)}`,
];

for (const file of jsFiles) {
  const fullPath = join(ASSETS_DIR, file);
  const rawBytes = statSync(fullPath).size;
  const gzipBytes = gzipSync(readFileSync(fullPath)).length;

  // Vendor opt-in GSAP + ScrollTrigger (carregados apenas ao ativar #lamp-scroll-toggle)
  const isOptInVendor = file.startsWith('gsap-') || file.startsWith('ScrollTrigger-');
  reportLines.push(
    `  - ${file}: ${formatKb(rawBytes)} raw | ${formatKb(gzipBytes)} gzip${isOptInVendor ? ' [opt-in vendor]' : ''}`,
  );

  if (!isOptInVendor && (rawBytes > MAX_LAZY_MODULE_RAW || gzipBytes > MAX_LAZY_MODULE_GZIP)) {
    console.error(
      `Orçamento de módulo excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${MAX_LAZY_MODULE_RAW} B / ${MAX_LAZY_MODULE_GZIP} B).`,
    );
    process.exit(1);
  }
}

console.log('✓ Orçamentos 2.7 aprovados (HTML, CSS e JS):');
for (const line of reportLines) console.log(line);
