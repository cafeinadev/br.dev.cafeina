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

const FORBIDDEN_INITIAL_MODULES = [
  'gsap',
  'ScrollTrigger',
  'portrait-studio',
  'spatial-studio',
  'automation-studio',
  'motion-branding',
  'kinetic-typography',
  'kinetic-snippets',
  'kinetic-spatial',
  'art-direction',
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

const labHtml = readFileSync(LAB_HTML, 'utf8');
const initialLabRefs = getInitialJsHrefs(labHtml);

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

for (const pagePath of ['index.html', 'engineering/index.html']) {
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

console.log('✓ JS Budgets 2.7 aprovados:');
for (const line of reportLines) console.log(line);
