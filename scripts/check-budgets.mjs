import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST_ROOT = resolve('dist/design-system');
const ASSETS_DIR = resolve(DIST_ROOT, 'assets');

const MAX_INITIAL_LAB_RAW = 8_000;
const MAX_INITIAL_LAB_GZIP = 3_500;
const MAX_SUBROUTE_JS_RAW = 5_000;
const MAX_LAZY_MODULE_RAW = 25_000;
const MAX_LAZY_MODULE_GZIP = 9_000;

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
  'showcase-studio',
  'command-palette',
  'interaction-studio',
  'sonic-lab',
  'vfx-studio',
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
    'Nenhuma referência inicial de JS encontrada em dist/design-system/lab/index.html.',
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

console.log('✓ Orçamentos 2.8 aprovados (HTML, CSS e JS):');
for (const line of reportLines) console.log(line);
