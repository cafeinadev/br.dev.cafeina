// og:export — gera uma imagem Open Graph 1200 × 630 por rota com o Creative Automation
// (buildBrandSvg) e mantém as metatags OG/Twitter e o JSON-LD de cada página.
// Uso: npm run og:export            → renderiza public/brand/og/*.jpg e reescreve os blocos
//      npm run og:export -- --check → só confere blocos, manifesto e imagens (sem navegador)
//      npm run og:export -- --route /lab/<slug>/ → só o bloco e a imagem dessa rota (lab:new)
//
// Cada capa tem o hash do próprio conteúdo no nome (<slug>.<hash>.jpg), então a URL muda junto
// com a imagem e o cache imutável de /brand/og/* nunca serve uma capa antiga (#123). O manifesto
// public/brand/og/manifest.json guarda, por página, o hash da entrada (estado da peça e código do
// renderizador) e o SHA-256 da imagem: o --check recusa uma capa desatualizada, um arquivo trocado
// por outro de mesmas dimensões e sobras de lotes anteriores. A renderização grava numa pasta
// temporária e só troca o lote (imagens, manifesto e metatags) depois de todas as capas passarem.
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadRoutes } from './routes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OG_DIR = resolve(ROOT, 'public/brand/og');
export const MANIFEST_FILE = 'public/brand/og/manifest.json';
// Só slug → arquivo, para o Lab mostrar capas sem levar os hashes do manifesto no chunk.
export const COVERS_FILE = 'apps/lab/og-covers.json';
const coversJson = (pages) =>
  `${JSON.stringify(Object.fromEntries(Object.entries(pages).map(([slug, entry]) => [slug, entry.file])), null, 2)}\n`;
const ROUTES = loadRoutes(ROOT);
const DS_ORIGIN = ROUTES.apps['design-system'].origin;
const LANDING_ORIGIN = ROUTES.apps.landing.origin;
const WIDTH = 1200;
const HEIGHT = 630;
const BLOCK_START = '<!-- og:start (gerado por npm run og:export) -->';
const BLOCK_END = '<!-- og:end -->';
const TEMPLATES = ['editorial', 'spotlight', 'kinetic'];
const THEMES = ['dark', 'deep', 'dark'];
const JPEG_QUALITY = 86;
// Tudo o que muda o desenho de uma capa além do estado da página.
const RENDERER_FILES = [
  'apps/lab/automation-studio.ts',
  'src/shared/token-values.ts',
  'src/shared/tokens.css',
];
const HASH_LENGTH = 10;
/** Nome publicado de uma capa: <slug>.<10 primeiros hex do SHA-256 do JPEG>.jpg. */
export const OG_FILE = /^([a-z0-9-]+)\.([0-9a-f]{10})\.jpg$/;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const ogFileName = (slug, bytes) => `${slug}.${sha256(bytes).slice(0, HASH_LENGTH)}.jpg`;

const version = JSON.parse(readFileSync(resolve(ROOT, 'public/brand/tokens.json'), 'utf8'))
  .$extensions['br.dev.cafeina.meta'].version;

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function escapeAttr(text) {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function hashSeed(text) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return (hash % 97) + 1;
}

function readMeta(html, file) {
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = html.match(/<meta\s+name="description"\s+content="([^"]+)"/)?.[1];
  if (!title || !description)
    throw new Error(`${file}: <title> e meta description são obrigatórios.`);
  return { title: decodeEntities(title.trim()), description: decodeEntities(description.trim()) };
}

/** A landing e as rotas da integração (routes.json), na ordem em que as imagens são geradas. */
export function collectPages() {
  const pages = [
    {
      site: 'landing',
      route: '/',
      slug: 'landing',
      file: 'apps/landing/index.html',
      url: `${LANDING_ORIGIN}/`,
      origin: LANDING_ORIGIN,
    },
    ...ROUTES.integration.map((page) => {
      const route = page.integrationPath;
      const slug =
        route === '/' ? 'design-system' : route.replace(/^\/|\/$/g, '').replace(/\//g, '-');
      return {
        site: 'design-system',
        route,
        slug,
        file: page.file,
        url: `${DS_ORIGIN}${route}`,
        origin: DS_ORIGIN,
      };
    }),
  ];
  return pages.map((page) => {
    const html = readFileSync(resolve(ROOT, page.file), 'utf8');
    const { title, description } = readMeta(html, page.file);
    const headline = title.split(' | ')[0];
    const kicker =
      page.site === 'landing'
        ? 'Cafeína Dev · Creative Developer'
        : page.route.startsWith('/lab/')
          ? `Design System ${version} · Creative Lab`
          : `Design System ${version}`;
    // O modelo sai do slug, não da posição: uma rota nova não muda (nem desatualiza) as outras capas.
    const seed = hashSeed(page.slug);
    return {
      ...page,
      title,
      description,
      alt: `${headline}: ${description}`,
      state: {
        format: 'og',
        template: TEMPLATES[seed % TEMPLATES.length],
        theme: THEMES[seed % THEMES.length],
        seed,
        kicker,
        headline,
        subline: description,
      },
    };
  });
}

/** Hash do que desenha a capa: o estado da peça e o código e os tokens do renderizador. */
export function rendererHash(root = ROOT) {
  const hash = createHash('sha256');
  hash.update(`${WIDTH}x${HEIGHT}@${JPEG_QUALITY}\n`);
  for (const file of RENDERER_FILES)
    hash.update(`${file}\n`).update(readFileSync(resolve(root, file)));
  return hash.digest('hex');
}

export const inputHash = (page, renderer) =>
  sha256(JSON.stringify({ route: page.route, state: page.state, renderer }));

export function readManifest(root = ROOT) {
  const file = resolve(root, MANIFEST_FILE);
  if (!existsSync(file)) return { pages: {} };
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** URL pública da capa da página, com o nome que o manifesto registrou. */
export function imageUrl(page, manifest) {
  const entry = manifest.pages[page.slug];
  return entry ? `${page.origin}/brand/og/${entry.file}` : null;
}

/** Bloco de metatags (e JSON-LD nas rotas do DS) que fica entre os marcadores og:start/og:end. */
export function renderBlock(page) {
  if (!page.image) throw new Error(`${page.slug}: capa sem registro em ${MANIFEST_FILE}.`);
  const lines = [
    BLOCK_START,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Cafeína Dev" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:url" content="${page.url}" />`,
    `<meta property="og:title" content="${escapeAttr(page.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(page.description)}" />`,
    `<meta property="og:image" content="${page.image}" />`,
    `<meta property="og:image:type" content="image/jpeg" />`,
    `<meta property="og:image:width" content="${WIDTH}" />`,
    `<meta property="og:image:height" content="${HEIGHT}" />`,
    `<meta property="og:image:alt" content="${escapeAttr(page.alt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttr(page.title)}" />`,
    `<meta name="twitter:description" content="${escapeAttr(page.description)}" />`,
    `<meta name="twitter:image" content="${page.image}" />`,
    `<meta name="twitter:image:alt" content="${escapeAttr(page.alt)}" />`,
  ];
  if (page.site === 'design-system') {
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type':
        page.route.startsWith('/lab/') && page.route !== '/lab/' ? 'CreativeWork' : 'WebPage',
      '@id': `${page.url}#webpage`,
      url: page.url,
      name: page.title,
      description: page.description,
      inLanguage: 'pt-BR',
      image: page.image,
      isPartOf: {
        '@type': 'WebSite',
        '@id': `${DS_ORIGIN}/#website`,
        name: 'Design System da Cafeína Dev',
        url: `${DS_ORIGIN}/`,
      },
      author: { '@id': `${LANDING_ORIGIN}/#person` },
      publisher: { '@id': `${LANDING_ORIGIN}/#organization` },
    };
    lines.push(
      `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`,
    );
  }
  const steps = {
    'lab-laje': [
      'Informe vão, largura, altura e enchimento.',
      'Confira as camadas e os materiais por cômodo.',
      'Gere a proposta de referência em PDF.',
    ],
    'lab-solar': [
      'Informe a conta de luz e a tarifa.',
      'Defina as dimensões, a orientação e a inclinação do telhado.',
      'Revise os módulos e a economia estimada antes de gerar o PDF.',
    ],
  }[page.slug];
  if (steps || ['lab-commerce', 'lab-real-estate'].includes(page.slug)) {
    const name = page.title.split(' | ')[0];
    const description =
      'Simulação demonstrativa com valores de referência, sem compromisso comercial.';
    const graph = [
      {
        '@type': 'Service',
        name,
        url: page.url,
        offers: { '@type': 'Offer', url: page.url, description },
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          {
            '@type': 'Question',
            name: 'Os valores são definitivos?',
            acceptedAnswer: { '@type': 'Answer', text: description },
          },
        ],
      },
    ];
    if (steps)
      graph.push({
        '@type': 'HowTo',
        name: 'Como simular o projeto de ' + (page.slug === 'lab-laje' ? 'laje' : 'energia solar'),
        step: steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })),
      });
    const data = { '@context': 'https://schema.org', url: page.url, '@graph': graph };
    lines.push(
      `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
    );
  }
  lines.push(BLOCK_END);
  return lines.map((line) => `    ${line}`).join('\n');
}

const OLD_SOCIAL_META = /\n\s*<meta\s+(?:property="og:[^"]+"|name="twitter:[^"]+")[\s\S]*?\/>/g;

/** Remove metatags sociais soltas e grava o bloco gerado antes de </head>. */
export function applyBlock(html, page) {
  const block = renderBlock(page);
  const start = html.indexOf(BLOCK_START);
  if (start !== -1) {
    const end = html.indexOf(BLOCK_END, start) + BLOCK_END.length;
    const lineStart = html.lastIndexOf('\n', start) + 1;
    return html.slice(0, lineStart) + block + html.slice(end);
  }
  const cleaned = html.replace(OLD_SOCIAL_META, '');
  return cleaned.replace(/\n(\s*)<\/head>/, `\n${block}\n$1</head>`);
}

const normalize = (text) => text.replace(/\s+/g, ' ').trim();

function jpegSize(buffer) {
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return null;
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

const COVER_REF = /\/brand\/og\/([a-z0-9-]+?)(?:\.[0-9a-f]{10})?\.jpg/g;

/** Troca, no HTML, citações de capas (<img src>, metatags) pelo nome atual do manifesto. */
export function relinkCovers(html, manifestPages) {
  return html.replace(COVER_REF, (match, slug) =>
    manifestPages[slug] ? `/brand/og/${manifestPages[slug].file}` : match,
  );
}

/** Citações de capas no HTML que não batem com o manifesto. */
export function staleCoverRefs(html, manifestPages) {
  return Array.from(html.matchAll(COVER_REF), ([match, slug]) => ({ match, slug })).filter(
    ({ match, slug }) => match !== `/brand/og/${manifestPages[slug]?.file}`,
  );
}

/** Erros de uma imagem de capa contra o registro do manifesto (nome, bytes e dimensões). */
export function imageErrors(entry, bytes, label) {
  const errors = [];
  const name = OG_FILE.exec(entry.file);
  if (!name) return [`${label}: nome ${entry.file} sem o hash do conteúdo.`];
  const digest = sha256(bytes);
  if (digest !== entry.sha256)
    errors.push(
      `${label}: SHA-256 ${digest.slice(0, 12)}… difere do manifesto (${entry.sha256.slice(0, 12)}…); a imagem foi trocada ou editada.`,
    );
  if (!digest.startsWith(name[2]))
    errors.push(
      `${label}: o hash do nome (${name[2]}) não é o do conteúdo (${digest.slice(0, 10)}).`,
    );
  const size = jpegSize(bytes);
  if (!size || size.width !== WIDTH || size.height !== HEIGHT)
    errors.push(`${label}: não tem ${WIDTH} × ${HEIGHT}.`);
  return errors;
}

/**
 * Erros de sincronia: bloco ausente ou desatualizado, capa sem registro, entrada alterada desde a
 * renderização, imagem trocada, fora de 1200 × 630 ou sem hash no nome, e sobras na pasta.
 */
export function checkPages(
  pages = collectPages(),
  { root = ROOT, manifest = readManifest(root) } = {},
) {
  const errors = [];
  const renderer = rendererHash(root);
  const ogDir = resolve(root, 'public/brand/og');
  for (const page of pages) {
    const entry = manifest.pages[page.slug];
    if (!entry) {
      errors.push(`${page.route}: capa ausente em ${MANIFEST_FILE}.`);
      continue;
    }
    const label = `public/brand/og/${entry.file} (${page.route})`;
    if (OG_FILE.exec(entry.file)?.[1] !== page.slug)
      errors.push(`${label}: o arquivo não é a capa de ${page.slug}.`);
    if (entry.route !== page.route)
      errors.push(`${label}: registrada para ${entry.route}, não para ${page.route}.`);
    if (entry.input !== inputHash(page, renderer))
      errors.push(
        `${label}: capa desatualizada; o título, a descrição, o modelo ou o renderizador mudaram depois da renderização.`,
      );
    const imageFile = resolve(ogDir, entry.file);
    if (!existsSync(imageFile)) errors.push(`${label}: arquivo ausente.`);
    else errors.push(...imageErrors(entry, readFileSync(imageFile), label));

    const html = readFileSync(resolve(root, page.file), 'utf8');
    for (const { match } of staleCoverRefs(html, manifest.pages))
      errors.push(
        `${page.file}: ${match} não é uma capa atual do manifesto (rode npm run og:export).`,
      );
    const start = html.indexOf(BLOCK_START);
    const end = html.indexOf(BLOCK_END);
    if (start === -1 || end === -1) {
      errors.push(`${page.file}: bloco og:start/og:end ausente.`);
    } else if (
      normalize(html.slice(html.lastIndexOf('\n', start) + 1, end + BLOCK_END.length)) !==
      normalize(renderBlock({ ...page, image: imageUrl(page, manifest) }))
    ) {
      errors.push(`${page.file}: metatags OG/JSON-LD desatualizadas.`);
    }
  }
  const coversFile = resolve(root, COVERS_FILE);
  if (!existsSync(coversFile) || readFileSync(coversFile, 'utf8') !== coversJson(manifest.pages))
    errors.push(`${COVERS_FILE}: diferente do manifesto.`);
  const slugs = new Set(pages.map((page) => page.slug));
  for (const slug of Object.keys(manifest.pages))
    if (!slugs.has(slug)) errors.push(`${MANIFEST_FILE}: ${slug} não é mais uma rota.`);
  const expected = new Set(Object.values(manifest.pages).map((entry) => entry.file));
  if (existsSync(ogDir))
    for (const file of readdirSync(ogDir))
      if (file.endsWith('.jpg') && !expected.has(file))
        errors.push(`public/brand/og/${file}: sobra de um lote anterior, fora do manifesto.`);
  return errors;
}

async function bundleAutomation() {
  const { build } = await import('vite');
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: {
        entry: resolve(ROOT, 'apps/lab/automation-studio.ts'),
        formats: ['es'],
        fileName: 'automation',
      },
      // O exportador de vídeo do estúdio é um import dinâmico (#208); aqui o módulo vai num script só.
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  return output.find((chunk) => chunk.type === 'chunk' && chunk.isEntry).code;
}

/** Renderiza as capas em outDir e devolve os bytes de cada uma, sem tocar no lote publicado. */
async function renderImages(pages, outDir) {
  const { chromium } = await import('playwright');
  const moduleCode = await bundleAutomation();
  const brandUrl = pathToFileURL(resolve(ROOT, 'public/brand')).href;
  const tokensCss = readFileSync(resolve(ROOT, 'src/shared/tokens.css'), 'utf8').replaceAll(
    "url('/brand/",
    `url('${brandUrl}/`,
  );
  const workDir = resolve(ROOT, 'node_modules/.cache/og-export');
  mkdirSync(workDir, { recursive: true });
  writeFileSync(
    resolve(workDir, 'index.html'),
    `<!doctype html><html><head><meta charset="utf-8"><style>${tokensCss}
html,body{margin:0;background:#000}#stage{width:${WIDTH}px;height:${HEIGHT}px}</style></head>
<body><div id="stage"></div></body></html>`,
  );

  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const rendered = new Map();
  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    await page.goto(pathToFileURL(resolve(workDir, 'index.html')).href);
    await page.addScriptTag({
      type: 'module',
      content:
        moduleCode.replace(/^export\s*\{[^}]*\};?\s*$/m, '') +
        '\nwindow.__og = { buildBrandSvg, FORMAT_SPECS, readPalette };',
    });
    await page.waitForFunction(() => 'buildBrandSvg' in (window.__og ?? {}));
    await page.evaluate(() =>
      Promise.all(['400', '600', '800'].map((w) => document.fonts.load(`${w} 32px Friends`))),
    );
    for (const item of pages) {
      await page.evaluate((state) => {
        const { buildBrandSvg, FORMAT_SPECS, readPalette } = window.__og;
        document.getElementById('stage').innerHTML = buildBrandSvg(
          FORMAT_SPECS.og,
          state,
          readPalette(),
        );
      }, item.state);
      await page.evaluate(() => document.fonts.ready);
      const bytes = await page.locator('#stage').screenshot({
        path: resolve(outDir, `${item.slug}.jpg`),
        type: 'jpeg',
        quality: JPEG_QUALITY,
      });
      rendered.set(item.slug, bytes);
    }
  } finally {
    await browser.close();
  }
  return rendered;
}

/**
 * Troca o lote: confere as capas novas, move cada uma para o nome com hash, grava o manifesto e as
 * metatags e só então apaga as capas antigas das rotas renderizadas. Se algo falhar antes da troca,
 * o lote anterior fica como estava.
 */
export function commitBatch(
  pages,
  rendered,
  { root = ROOT, tmpDir, prune = false, log = console.log } = {},
) {
  const ogDir = resolve(root, 'public/brand/og');
  const manifest = readManifest(root);
  const renderer = rendererHash(root);
  // Com o lote inteiro (prune), rotas que saíram do routes.json deixam o manifesto.
  const next = prune ? {} : { ...manifest.pages };
  for (const page of pages) {
    const bytes = rendered.get(page.slug);
    if (!bytes) throw new Error(`${page.route}: a capa não foi renderizada.`);
    const entry = {
      route: page.route,
      file: ogFileName(page.slug, bytes),
      sha256: sha256(bytes),
      input: inputHash(page, renderer),
    };
    const problems = imageErrors(entry, bytes, page.route);
    if (problems.length > 0) throw new Error(problems.join('\n'));
    next[page.slug] = entry;
  }
  const replaced = pages
    .map((page) => manifest.pages[page.slug]?.file)
    .filter((file) => file && !pages.some((page) => next[page.slug].file === file));
  mkdirSync(ogDir, { recursive: true });
  for (const page of pages)
    renameSync(resolve(tmpDir, `${page.slug}.jpg`), resolve(ogDir, next[page.slug].file));
  const ordered = Object.fromEntries(
    Object.keys(next)
      .sort()
      .map((slug) => [slug, next[slug]]),
  );
  writeFileSync(
    resolve(root, MANIFEST_FILE),
    `${JSON.stringify({ note: 'Gerado por npm run og:export (#123). Não edite à mão.', pages: ordered }, null, 2)}\n`,
  );
  writeFileSync(resolve(root, COVERS_FILE), coversJson(ordered));
  for (const page of pages) {
    const file = resolve(root, page.file);
    const image = `${page.origin}/brand/og/${next[page.slug].file}`;
    writeFileSync(file, applyBlock(readFileSync(file, 'utf8'), { ...page, image }));
  }
  // Outras páginas também mostram capas (a vitrine do Lab): todas passam a citar o nome novo.
  for (const page of collectPages()) {
    const file = resolve(root, page.file);
    const html = readFileSync(file, 'utf8');
    const relinked = relinkCovers(html, ordered);
    if (relinked !== html) writeFileSync(file, relinked);
  }
  for (const page of pages) {
    log(`  · public/brand/og/${next[page.slug].file} · ${page.state.template}/${page.state.theme}`);
  }
  for (const file of replaced) rmSync(resolve(ogDir, file), { force: true });
  // Capas sem hash do formato anterior (<slug>.jpg) saem quando a rota ganha a nova.
  for (const page of pages) rmSync(resolve(ogDir, `${page.slug}.jpg`), { force: true });
  if (prune) {
    const keep = new Set(Object.values(ordered).map((entry) => entry.file));
    for (const file of readdirSync(ogDir))
      if (file.endsWith('.jpg') && !keep.has(file)) rmSync(resolve(ogDir, file));
  }
  return { pages: ordered };
}

async function main() {
  const pages = collectPages();
  if (process.argv.includes('--check')) {
    const errors = checkPages(pages);
    if (errors.length > 0) {
      console.error(`✗ OG desatualizado (rode npm run og:export):\n  - ${errors.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(
      `✓ ${pages.length} páginas com metatags OG, JSON-LD e capa 1200 × 630 com hash conferido.`,
    );
    return;
  }
  // Com --route, a lista inteira continua definindo o modelo de cada capa; só uma é gravada.
  const index = process.argv.indexOf('--route');
  const only = index === -1 ? null : process.argv[index + 1];
  const selected = only ? pages.filter((page) => page.route === only) : pages;
  if (only && selected.length === 0) {
    console.error(`✗ ${only} não está no routes.json.`);
    process.exit(1);
  }
  const tmpDir = resolve(ROOT, 'node_modules/.cache/og-export/next');
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true });
  try {
    const rendered = await renderImages(selected, tmpDir);
    commitBatch(selected, rendered, { tmpDir, prune: !only });
  } catch (error) {
    console.error(`✗ Renderização falhou; o lote anterior de public/brand/og/ foi mantido.`);
    throw error;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log(`✓ ${selected.length} imagem(ns) OG e bloco(s) de metatags atualizados.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
