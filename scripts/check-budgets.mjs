import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { MAX_PHOTO_BYTES, PHOTO_LIMIT } from './media-limits.mjs';
import { loadRoutes } from './routes.mjs';
import { measureSceneSets } from './scene-sets.mjs';

const DIST_ROOT = resolve('dist/integration');
const ASSETS_DIR = resolve(DIST_ROOT, 'assets');

// Limites por rota e dos chunks sob demanda vêm do manifesto routes.json (#116).
const manifest = loadRoutes();
const {
  lazyModule,
  workers,
  fieldVitals,
  scene3d,
  threeRuntime,
  riveRuntime,
  riveWasm,
  basisWasm,
  basisRuntime,
  modelBytes,
  sceneSets,
  optInVendorPrefixes,
  scrollScene,
} = manifest.bundles;
const FORBIDDEN_INITIAL_MODULES = manifest.bundles.forbiddenInitialModules;
const labHub = manifest.integration.find(
  (route) => route.app === 'creative-lab' && route.path === '/',
);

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

const labMetrics = measurePageInitial(labHub.integrationEntry);
const typoMetrics = measurePageInitial('lab/typography/index.html');
const initialLabRefs = labMetrics.jsHrefs;

if (initialLabRefs.length === 0) {
  console.error(
    `Nenhuma referência inicial de JS encontrada em dist/integration/${labHub.integrationEntry}.`,
  );
  process.exit(1);
}

for (const href of initialLabRefs) {
  const forbiddenMatch = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
  if (forbiddenMatch) {
    console.error(
      `Orçamento violado: módulo opcional "${forbiddenMatch}" foi carregado na entrada inicial de ${labHub.integrationPath} (${href}).`,
    );
    process.exit(1);
  }
}

const routeLines = [];
for (const route of manifest.assembly) {
  const page = route.integrationEntry;
  const metrics = measurePageInitial(page);
  const raw = metrics.htmlRaw + metrics.cssRaw;
  const gzip = metrics.htmlGzip + metrics.cssGzip;
  const { rawBytes: maxRaw, gzipBytes: maxGzip } = route.htmlCss;

  if (raw > maxRaw || gzip > maxGzip) {
    console.error(
      `Orçamento de HTML + CSS excedido em ${route.integrationPath}: ${formatKb(raw)} raw / ${formatKb(gzip)} gzip (limite ${maxRaw} B raw / ${maxGzip} B gzip).`,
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

  const js = route.initialJs;
  if (js && (metrics.jsRaw > js.rawBytes || metrics.jsGzip > (js.gzipBytes ?? Infinity))) {
    console.error(
      `Orçamento de JS inicial excedido em ${route.integrationPath}: ${formatKb(metrics.jsRaw)} raw / ${formatKb(metrics.jsGzip)} gzip (limite ${js.rawBytes} B raw${js.gzipBytes === undefined ? '' : ` / ${js.gzipBytes} B gzip`}).`,
    );
    process.exit(1);
  }

  routeLines.push(
    `  - ${route.integrationPath}: ${formatKb(raw)} raw (${Math.round((raw / maxRaw) * 100)}% do limite) | ${formatKb(gzip)} gzip (${Math.round((gzip / maxGzip) * 100)}%) | initJS ${formatKb(metrics.jsRaw)}`,
  );
}

const jsFiles = readdirSync(ASSETS_DIR).filter((file) => file.endsWith('.js'));
const reportLines = [
  `Initial /lab/ JS (${initialLabRefs.length} files): ${formatKb(labMetrics.jsRaw)} raw | ${formatKb(labMetrics.jsGzip)} gzip`,
  'Rotas MPA (HTML + CSS + JS inicial):',
  ...routeLines,
  `Route comparison /lab/ -> /lab/typography/: HTML+CSS+initJS ${formatKb(labMetrics.totalRaw)} (${formatKb(labMetrics.totalGzip)} gzip) -> ${formatKb(typoMetrics.totalRaw)} (${formatKb(typoMetrics.totalGzip)} gzip)`,
];

for (const { chunkPrefix } of workers) {
  if (!jsFiles.some((file) => file.startsWith(chunkPrefix))) {
    console.error(`Worker ausente no build: ${chunkPrefix}.`);
    process.exit(1);
  }
}

// Métrica de campo (#207): conta o módulo e tudo que ele importa de forma estática.
const vitalsEntry = jsFiles.find((file) => file.startsWith(fieldVitals.chunkPrefix));
if (!vitalsEntry) {
  console.error(`Módulo ausente no build: ${fieldVitals.chunkPrefix}.`);
  process.exit(1);
}
const vitalsFiles = new Set([vitalsEntry]);
for (const file of vitalsFiles) {
  const code = readFileSync(join(ASSETS_DIR, file), 'utf8');
  for (const [, name] of code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g))
    vitalsFiles.add(name);
}
const vitalsBufs = [...vitalsFiles].map((file) => readFileSync(join(ASSETS_DIR, file)));
const vitalsRaw = vitalsBufs.reduce((sum, buf) => sum + buf.length, 0);
const vitalsGzip = vitalsBufs.reduce((sum, buf) => sum + gzipSync(buf).length, 0);
if (vitalsRaw > fieldVitals.rawBytes || vitalsGzip >= fieldVitals.gzipBytes) {
  console.error(
    `Métrica de campo acima do teto: ${vitalsRaw} B raw / ${vitalsGzip} B gzip em ${[...vitalsFiles].join(', ')} (limite ${fieldVitals.rawBytes} B / ${fieldVitals.gzipBytes} B).`,
  );
  process.exit(1);
}
reportLines.push(
  `Métrica de campo (${[...vitalsFiles].join(' + ')}): ${formatKb(vitalsRaw)} raw | ${formatKb(vitalsGzip)} gzip`,
);

for (const file of jsFiles) {
  const fullPath = join(ASSETS_DIR, file);
  const rawBytes = statSync(fullPath).size;
  const gzipBytes = gzipSync(readFileSync(fullPath)).length;

  const isOptInVendor = optInVendorPrefixes.some((prefix) => file.startsWith(prefix));
  const isThreeChunk = file.startsWith(threeRuntime.chunkPrefix);
  const isRiveChunk = file.startsWith(riveRuntime.chunkPrefix);
  reportLines.push(
    `  - ${file}: ${formatKb(rawBytes)} raw | ${formatKb(gzipBytes)} gzip${isOptInVendor ? ' [opt-in vendor]' : ''}${isThreeChunk ? ` [Three.js sob demanda, ${Math.round((gzipBytes / threeRuntime.gzipBytes) * 100)}% do limite]` : ''}${isRiveChunk ? ` [Rive sob demanda, ${Math.round((gzipBytes / riveRuntime.gzipBytes) * 100)}% do limite]` : ''}`,
  );

  const worker = workers.find(({ chunkPrefix }) => file.startsWith(chunkPrefix));
  if (worker && (rawBytes > worker.rawBytes || gzipBytes > worker.gzipBytes)) {
    console.error(
      `Worker acima do teto em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${worker.rawBytes} B / ${worker.gzipBytes} B).`,
    );
    process.exit(1);
  }

  if (isRiveChunk) {
    if (rawBytes > riveRuntime.rawBytes || gzipBytes > riveRuntime.gzipBytes) {
      console.error(
        `Orçamento do chunk Rive excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${riveRuntime.rawBytes} B / ${riveRuntime.gzipBytes} B).`,
      );
      process.exit(1);
    }
    continue;
  }

  if (isThreeChunk) {
    if (rawBytes > threeRuntime.rawBytes || gzipBytes > threeRuntime.gzipBytes) {
      console.error(
        `Orçamento do chunk Three.js excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${threeRuntime.rawBytes} B / ${threeRuntime.gzipBytes} B).`,
      );
      process.exit(1);
    }
    continue;
  }

  // Cena 3D (Blender + Three.js) tem teto próprio, maior que o dos outros módulos.
  const isScene3d = scene3d.chunkPrefixes.some((prefix) => file.startsWith(prefix));
  const limit = file.startsWith(basisRuntime.chunkPrefix)
    ? basisRuntime
    : isScene3d
      ? scene3d
      : lazyModule;
  if (!isOptInVendor && (rawBytes > limit.rawBytes || gzipBytes > limit.gzipBytes)) {
    console.error(
      `Orçamento de ${isScene3d ? 'cena 3D' : 'módulo'} excedido em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${limit.rawBytes} B / ${limit.gzipBytes} B).`,
    );
    process.exit(1);
  }
}

// Modelos 3D (#71) e campos de distância (#ray-cafe): cada arquivo cabe no teto próprio.
const modelLines = [];
for (const file of readdirSync(ASSETS_DIR).filter((name) => /\.(glb|sdf)$/.test(name))) {
  const bytes = statSync(join(ASSETS_DIR, file)).size;
  if (bytes > modelBytes) {
    console.error(`Modelo 3D acima do teto em ${file}: ${bytes} B (limite ${modelBytes} B).`);
    process.exit(1);
  }
  modelLines.push(
    `  - ${file}: ${formatKb(bytes)} (${Math.round((bytes / modelBytes) * 100)}% do teto de modelo)`,
  );
}
if (modelLines.length)
  reportLines.push('Modelos glTF (meshopt) e campos de distância:', ...modelLines);

// Cena dividida em vários modelos: o conjunto também tem teto.
const sets = measureSceneSets(
  sceneSets,
  readdirSync(ASSETS_DIR).map((name) => ({ name, bytes: statSync(join(ASSETS_DIR, name)).size })),
);
if (sets.errors.length) {
  for (const error of sets.errors) console.error(error);
  process.exit(1);
}
for (const { name, files, bytes, totalBytes } of sets.sets)
  reportLines.push(
    `Cena ${name}: ${files} modelos, ${formatKb(bytes)} (${Math.round((bytes / totalBytes) * 100)}% do limite do conjunto)`,
  );

// Somente Rive e o transcoder local do KTX2Loader podem emitir WASM.
const wasmFiles = readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.wasm'));
for (const file of wasmFiles) {
  const limit = [riveWasm, basisWasm].find(({ filePrefix }) => file.startsWith(filePrefix));
  if (!limit) throw new Error(`WASM não permitido: ${file}`);
  const buf = readFileSync(join(ASSETS_DIR, file));
  const gzipBytes = gzipSync(buf).length;
  if (buf.length > limit.rawBytes || gzipBytes > limit.gzipBytes)
    throw new Error(
      `WASM acima do teto em ${file}: ${buf.length} B raw / ${gzipBytes} B gzip (limite ${limit.rawBytes} B / ${limit.gzipBytes} B).`,
    );
  reportLines.push(`WASM: ${file}: ${formatKb(buf.length)} raw | ${formatKb(gzipBytes)} gzip`);
}
if (
  !wasmFiles.some((name) => name.startsWith(basisWasm.filePrefix)) ||
  !jsFiles.some((name) => name.startsWith(basisRuntime.chunkPrefix))
)
  throw new Error('Transcoder local KTX2 ausente (JS ou WASM).');

// Landing: paridade 0-JS + micro-bootstrapper sob demanda e imagens dentro do teto de mídia.
const LANDING_ROOT = resolve('dist/landing');
const landingRoute = manifest.apps.landing.routes.find((route) => route.path === '/');
const LANDING_BUDGET = {
  maxRaw: landingRoute.htmlCss.rawBytes,
  maxGzip: landingRoute.htmlCss.gzipBytes,
  maxJsRaw: landingRoute.initialJs?.rawBytes ?? 0,
  maxJsGzip: landingRoute.initialJs?.gzipBytes ?? Infinity,
  maxImageBytes: MAX_PHOTO_BYTES,
};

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

let landingJsRaw = 0;
let landingJsGzip = 0;
for (const href of landingJs) {
  const forbidden = FORBIDDEN_INITIAL_MODULES.find((name) => href.includes(name));
  if (forbidden) {
    console.error(
      `Orçamento violado: landing referencia dependência opcional ${forbidden} no carregamento inicial (${href}).`,
    );
    process.exit(1);
  }
  const buf = readFileSync(resolve(LANDING_ROOT, href.replace(/^\//, '')));
  landingJsRaw += buf.length;
  landingJsGzip += gzipSync(buf).length;
}

if (LANDING_BUDGET.maxJsRaw === 0 && landingJs.length > 0) {
  console.error(`A landing deve funcionar sem JavaScript de módulo: ${landingJs.join(', ')}.`);
  process.exit(1);
}
if (landingJsRaw > LANDING_BUDGET.maxJsRaw || landingJsGzip > LANDING_BUDGET.maxJsGzip) {
  console.error(
    `Orçamento de JS inicial excedido na landing: ${formatKb(landingJsRaw)} raw / ${formatKb(landingJsGzip)} gzip (limite ${LANDING_BUDGET.maxJsRaw} B raw${Number.isFinite(LANDING_BUDGET.maxJsGzip) ? ` / ${LANDING_BUDGET.maxJsGzip} B gzip` : ''}).`,
  );
  process.exit(1);
}
if (landingRaw > LANDING_BUDGET.maxRaw || landingGzip > LANDING_BUDGET.maxGzip) {
  console.error(
    `Orçamento de HTML + CSS excedido na landing: ${formatKb(landingRaw)} raw / ${formatKb(landingGzip)} gzip (limite ${LANDING_BUDGET.maxRaw} B raw / ${LANDING_BUDGET.maxGzip} B gzip).`,
  );
  process.exit(1);
}

const landingAssetsDir = resolve(LANDING_ROOT, 'assets');
if (existsSync(landingAssetsDir)) {
  const initialLandingJs = new Set(landingJs.map((href) => href.replace(/^\//, '')));
  const landingForbiddenVendors = ['rive-runtime', 'gsap'];
  for (const file of readdirSync(landingAssetsDir)) {
    const fullPath = join(landingAssetsDir, file);
    if (!statSync(fullPath).isFile()) continue;
    if (/\.(wasm|sdf)$/i.test(file)) {
      console.error(`Asset proibido na landing (WASM/SDF): ${file}.`);
      process.exit(1);
    }
    // Decisão do Thiago em 02/01/2027: o computador da landing é 3D ao vivo, sob demanda.
    if (/\.glb$/i.test(file)) {
      if (!/^(computador|caneca)-/.test(file) || statSync(fullPath).size > modelBytes) {
        console.error(`Modelo não previsto na landing, ou acima do teto: ${file}.`);
        process.exit(1);
      }
    }
    if (file.endsWith('.js')) {
      const forbiddenVendor = landingForbiddenVendors.find((name) =>
        file.toLowerCase().includes(name),
      );
      if (forbiddenVendor) {
        console.error(`Runtime proibido na landing (${forbiddenVendor}): ${file}.`);
        process.exit(1);
      }
      const isThree = file.startsWith(threeRuntime.chunkPrefix);
      if (isThree) {
        const buf = readFileSync(fullPath);
        if (
          initialLandingJs.has(`assets/${file}`) ||
          buf.length > threeRuntime.rawBytes ||
          gzipSync(buf).length > threeRuntime.gzipBytes
        ) {
          console.error(`Three.js da landing fora do limite ou no JS inicial: ${file}.`);
          process.exit(1);
        }
      }
      if (!isThree && !initialLandingJs.has(`assets/${file}`)) {
        const buf = readFileSync(fullPath);
        const rawBytes = buf.length;
        const gzipBytes = gzipSync(buf).length;
        if (rawBytes > lazyModule.rawBytes || gzipBytes > lazyModule.gzipBytes) {
          console.error(
            `Orçamento de módulo sob demanda excedido na landing em ${file}: ${rawBytes} B raw / ${gzipBytes} B gzip (limite ${lazyModule.rawBytes} B / ${lazyModule.gzipBytes} B).`,
          );
          process.exit(1);
        }
      }
    }
  }
}

// Cenas por rolagem: a abertura tem duas sequências (o visitante baixa só a do formato da tela) e a
// laje tem uma, baixada quando a seção se aproxima.
const sceneLines = [];
const sequences = [...scrollScene.folders.map((folder) => ({ ...scrollScene, folder }))];
for (const { folder, frames: count, totalBytes } of sequences) {
  const frames = readdirSync(resolve(folder)).filter((name) => /\.(webp|avif)$/.test(name));
  const sizes = frames.map((name) => statSync(resolve(folder, name)).size);
  const bytes = sizes.reduce((sum, size) => sum + size, 0);
  if (frames.length !== count || bytes > totalBytes || Math.max(...sizes) > MAX_PHOTO_BYTES) {
    console.error(
      `Cena por rolagem fora do limite em ${folder}: ${frames.length} quadros, ${bytes} B, maior com ${Math.max(...sizes)} B (limite ${count} quadros, ${totalBytes} B e ${MAX_PHOTO_BYTES} B por quadro).`,
    );
    process.exit(1);
  }
  sceneLines.push(
    `  - ${folder}: ${frames.length} quadros, ${formatKb(bytes)} (${Math.round((bytes / totalBytes) * 100)}% do limite)`,
  );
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
  `Landing (/): ${formatKb(landingRaw)} raw (${Math.round((landingRaw / LANDING_BUDGET.maxRaw) * 100)}% do limite) | ${formatKb(landingGzip)} gzip (${Math.round((landingGzip / LANDING_BUDGET.maxGzip) * 100)}%) | initJS ${formatKb(landingJsRaw)} (${formatKb(landingJsGzip)} gzip) | ${landingImages.size} imagens, ${formatKb(landingImageBytes)} (cada uma ≤ ${PHOTO_LIMIT})`,
);

reportLines.push('Abertura da landing por rolagem (só uma é baixada):', ...sceneLines);

// Web Vitals (#53): o routes.json só carrega se toda rota tiver os três limites, nenhum acima do
// padrão "bom" (webVitalsCeiling).
const ceiling = manifest.webVitalsCeiling;
reportLines.push(
  `Web Vitals de laboratório: ${manifest.routes.length} rotas com limites (${Object.values(
    manifest.apps,
  )
    .map((app) => `${app.id} ${app.routes.length}`)
    .join(
      ', ',
    )}; padrão LCP ≤ ${ceiling.lcpMs} ms, CLS ≤ ${ceiling.cls}, INP ≤ ${ceiling.inpMs} ms), medidos em tests/web-vitals.spec.ts`,
);

console.log('✓ Orçamentos 2.9 aprovados (HTML, CSS, JS e Web Vitals):');
for (const line of reportLines) console.log(line);
