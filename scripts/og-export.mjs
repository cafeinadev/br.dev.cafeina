// og:export — gera uma imagem Open Graph 1200 × 630 por rota com o Creative Automation
// (buildBrandSvg) e mantém as metatags OG/Twitter e o JSON-LD de cada página.
// Uso: npm run og:export            → renderiza public/brand/og/*.jpg e reescreve os blocos
//      npm run og:export -- --check → só confere blocos e imagens (sem navegador)
//      npm run og:export -- --route /lab/<slug>/ → só o bloco e a imagem dessa rota (lab:new)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EXTENSION_KEY } from './dtcg.mjs';
import { loadRoutes } from './routes.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OG_DIR = resolve(ROOT, 'public/brand/og');
const ROUTES = loadRoutes(ROOT);
const DS_ORIGIN = ROUTES.apps['design-system'].origin;
const LANDING_ORIGIN = ROUTES.apps.landing.origin;
const WIDTH = 1200;
const HEIGHT = 630;
const BLOCK_START = '<!-- og:start (gerado por npm run og:export) -->';
const BLOCK_END = '<!-- og:end -->';
const TEMPLATES = ['editorial', 'spotlight', 'kinetic'];
const THEMES = ['dark', 'deep', 'dark'];

const version = JSON.parse(readFileSync(resolve(ROOT, 'public/brand/tokens.json'), 'utf8'))
  .$extensions[EXTENSION_KEY].version;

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
  return pages.map((page, index) => {
    const html = readFileSync(resolve(ROOT, page.file), 'utf8');
    const { title, description } = readMeta(html, page.file);
    const headline = title.split(' | ')[0];
    const kicker =
      page.site === 'landing'
        ? 'Cafeína Dev · Creative Developer'
        : page.route.startsWith('/lab/')
          ? `Design System ${version} · Creative Lab`
          : `Design System ${version}`;
    return {
      ...page,
      title,
      description,
      image: `${page.origin}/brand/og/${page.slug}.jpg`,
      alt: `${headline}: ${description}`,
      state: {
        format: 'og',
        template: TEMPLATES[index % TEMPLATES.length],
        theme: THEMES[index % THEMES.length],
        seed: hashSeed(page.slug),
        kicker,
        headline,
        subline: description,
      },
    };
  });
}

/** Bloco de metatags (e JSON-LD nas rotas do DS) que fica entre os marcadores og:start/og:end. */
export function renderBlock(page) {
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

/** Erros de sincronia: bloco ausente/desatualizado ou imagem ausente/fora de 1200 × 630. */
export function checkPages(pages = collectPages()) {
  const errors = [];
  for (const page of pages) {
    const html = readFileSync(resolve(ROOT, page.file), 'utf8');
    const start = html.indexOf(BLOCK_START);
    const end = html.indexOf(BLOCK_END);
    if (start === -1 || end === -1) {
      errors.push(`${page.file}: bloco og:start/og:end ausente.`);
    } else if (
      normalize(html.slice(html.lastIndexOf('\n', start) + 1, end + BLOCK_END.length)) !==
      normalize(renderBlock(page))
    ) {
      errors.push(`${page.file}: metatags OG/JSON-LD desatualizadas.`);
    }
    const imageFile = resolve(OG_DIR, `${page.slug}.jpg`);
    if (!existsSync(imageFile)) {
      errors.push(`public/brand/og/${page.slug}.jpg ausente.`);
      continue;
    }
    const size = jpegSize(readFileSync(imageFile));
    if (!size || size.width !== WIDTH || size.height !== HEIGHT) {
      errors.push(`public/brand/og/${page.slug}.jpg não tem ${WIDTH} × ${HEIGHT}.`);
    }
  }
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
    },
  });
  const output = (Array.isArray(result) ? result[0] : result).output;
  return output.find((chunk) => chunk.type === 'chunk' && chunk.isEntry).code;
}

async function renderImages(pages) {
  const { chromium } = await import('playwright');
  const moduleCode = await bundleAutomation();
  const brandUrl = pathToFileURL(resolve(ROOT, 'public/brand')).href;
  const tokensCss = readFileSync(resolve(ROOT, 'src/shared/tokens.css'), 'utf8').replaceAll(
    "url('/brand/",
    `url('${brandUrl}/`,
  );
  mkdirSync(OG_DIR, { recursive: true });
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
      await page.locator('#stage').screenshot({
        path: resolve(OG_DIR, `${item.slug}.jpg`),
        type: 'jpeg',
        quality: 86,
      });
      console.log(
        `  · public/brand/og/${item.slug}.jpg · ${item.state.template}/${item.state.theme}`,
      );
    }
  } finally {
    await browser.close();
  }
}

async function main() {
  const pages = collectPages();
  if (process.argv.includes('--check')) {
    const errors = checkPages(pages);
    if (errors.length > 0) {
      console.error(`✗ OG desatualizado (rode npm run og:export):\n  - ${errors.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`✓ ${pages.length} páginas com metatags OG, JSON-LD e imagem 1200 × 630.`);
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
  for (const page of selected) {
    const file = resolve(ROOT, page.file);
    writeFileSync(file, applyBlock(readFileSync(file, 'utf8'), page));
  }
  await renderImages(selected);
  console.log(`✓ ${selected.length} imagem(ns) OG e bloco(s) de metatags atualizados.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
