import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { arLinks } from './scripts/ar-links.mjs';
import { highlightCode } from './scripts/code-highlight.mjs';
import { loadRoutes, sitemapXml } from './scripts/routes.mjs';
import { labSpeculationRules } from './scripts/speculation.mjs';
import { PHOTO_LIMIT, VIDEO_LIMIT } from './scripts/media-limits.mjs';
import { defineConfig } from 'vite';

const app = ['design-system', 'creative-lab', 'integration'].includes(process.env.APP)
  ? process.env.APP
  : 'landing';
const root = import.meta.dirname;
const isLanding = app === 'landing';
const isLab = app === 'creative-lab';
const isDesign = app === 'design-system';
// Rotas e origens vêm do manifesto (#116).
const manifest = loadRoutes(root);
const labOrigin = manifest.apps['creative-lab'].origin;
const DESIGN_SYSTEM_ORIGIN = manifest.apps['design-system'].origin;
const site = manifest.apps[app] ?? null;
const appRoot = resolve(root, isLanding || isLab ? site.source : 'apps');
// A matriz histórica usa uma montagem conjunta, nunca publicada: o Lab entra sob /lab/.
const pages = new Map(
  isLanding || isLab
    ? site.routes.map((route) => [route.entry, route.entry])
    : (isDesign ? site.routes : manifest.assembly).map((route) => [
        route.integrationEntry,
        route.file.slice('apps/'.length),
      ]),
);

function publicLinks(html) {
  if (isDesign) return html.replaceAll('href="/lab/', 'href="' + labOrigin + '/');
  if (!isLab) return html;
  return html
    .replace(/href="(\/(?:engineering\/)?)(?=["#])/g, 'href="' + DESIGN_SYSTEM_ORIGIN + '$1')
    .replaceAll('href="/lab/', 'href="/')
    .replaceAll(DESIGN_SYSTEM_ORIGIN + '/lab/', labOrigin + '/')
    .replaceAll(DESIGN_SYSTEM_ORIGIN + '/brand/', labOrigin + '/brand/')
    .replaceAll('Cafeína Dev Design System', 'Cafeína Dev')
    .replaceAll(' (/lab/)', '')
    .replaceAll('>/lab/', '>/')
    .replace(
      /(<script type="application\/ld\+json">)([^<]+)(<\/script>)/g,
      (_, start, data, end) => {
        const page = JSON.parse(data);
        if (page.isPartOf?.['@type'] === 'WebSite') {
          page.isPartOf = {
            '@type': 'WebSite',
            '@id': labOrigin + '/#website',
            name: 'Creative Lab',
            url: labOrigin + '/',
          };
        }
        return start + JSON.stringify(page) + end;
      },
    );
}

// O prefetch baixa apenas o documento. O navegador decide se antecipa a navegação
// (inclusive em economia de dados), sem executar os módulos do destino nem baixar mídia.
function labPrefetchPlugin() {
  const routes = manifest.apps['creative-lab'].routes;
  const files = new Set(routes.map(({ file }) => resolve(root, file)));
  const paths = routes.map((route) => (isLab ? route.path : route.integrationPath));
  const rules = JSON.stringify(labSpeculationRules(paths));
  return {
    name: 'cafeina-lab-prefetch',
    transformIndexHtml: {
      order: 'post',
      handler(html, { filename }) {
        if (!files.has(filename)) return html;
        return [{ tag: 'script', attrs: { type: 'speculationrules' }, children: rules }];
      },
    },
  };
}

/** Página de erro com os tokens da marca embutidos, sem depender de nenhum arquivo com hash. */
function notFoundPage() {
  const read = (file) => readFileSync(resolve(root, 'src/shared', file), 'utf8');
  return read('404.html').replace('/* tokens */', () => read('tokens.css'));
}

function siteMetadata() {
  const { origin } = site;
  return {
    name: 'cafeina-site-metadata',
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        // O Vite atualiza o src do vídeo, mas não o href do fallback sem JS.
        if (!isLab || !bundle) return html;
        return html.replace(/href="\.{1,2}\/media\/([^"]+\.mp4)"/g, (_, name) => {
          const video = Object.values(bundle).find(
            (asset) => asset.type === 'asset' && asset.names.includes(name),
          );
          if (!video) throw new Error('Vídeo ausente no build: ' + name);
          return 'href="/' + video.fileName + '"';
        });
      },
    },
    generateBundle() {
      const source = sitemapXml(site.routes.map((route) => route.url));
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source });
      // A Pages só responde 404 quando o site tem um 404.html. O Lab responde pelo Worker.
      if (!isLab) this.emitFile({ type: 'asset', fileName: '404.html', source: notFoundPage() });
      if (isDesign)
        this.emitFile({
          type: 'asset',
          fileName: '_redirects',
          source: `/lab ${labOrigin}/ 301\n/lab/* ${labOrigin}/:splat 301\n`,
        });
    },
    writeBundle() {
      const robots = resolve(root, 'dist', app, 'robots.txt');
      writeFileSync(
        robots,
        readFileSync(resolve(root, 'public/robots.txt'), 'utf8').replace(
          'https://cafeina.dev.br',
          origin,
        ),
      );
    },
  };
}

function htmlPartialsPlugin(partialsDir) {
  const resolveIncludes = (html, fileDir, seen = new Set()) =>
    html.replace(/<!--\s*@include\s+([^\s]+)\s*-->/g, (_, rawTarget) => {
      const targetPath =
        rawTarget.startsWith('./') || rawTarget.startsWith('../')
          ? resolve(fileDir, rawTarget)
          : resolve(partialsDir, rawTarget.replace(/^partials\//, ''));
      if (seen.has(targetPath)) {
        throw new Error(`Ciclo detectado em @include: ${targetPath}`);
      }
      const nextSeen = new Set(seen);
      nextSeen.add(targetPath);
      const partial = readFileSync(targetPath, 'utf8');
      return resolveIncludes(partial, dirname(targetPath), nextSeen);
    });

  return {
    name: 'cafeina-html-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const fileDir = ctx.filename ? dirname(ctx.filename) : appRoot;
        return arLinks(publicLinks(resolveIncludes(html, fileDir)), labOrigin)
          .replaceAll('{{PHOTO_LIMIT}}', PHOTO_LIMIT)
          .replaceAll('{{VIDEO_LIMIT}}', VIDEO_LIMIT);
      },
    },
    configureServer(server) {
      server.watcher.add(partialsDir);
      server.watcher.on('change', (file) => {
        if (file.startsWith(partialsDir)) {
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}

// Remove a indentação entre tags no build (#54). A renderização não muda: um espaço em branco
// antes de uma tag continua sendo um espaço. Blocos sensíveis a espaço ficam intactos.
const PROTECTED_BLOCK = /<(pre|textarea|script|style)\b[\s\S]*?<\/\1>/gi;

export function collapseHtmlIndentation(html) {
  let out = '';
  let last = 0;
  for (const match of html.matchAll(PROTECTED_BLOCK)) {
    out += html
      .slice(last, match.index)
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{2,}/g, '\n');
    out += match[0];
    last = match.index + match[0].length;
  }
  return (
    out +
    html
      .slice(last)
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{2,}/g, '\n')
  );
}

function codeHighlightPlugin() {
  return {
    name: 'cafeina-code-highlight',
    transformIndexHtml: { order: 'pre', handler: highlightCode },
  };
}

function htmlIndentationPlugin() {
  return {
    name: 'cafeina-html-indentation',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: collapseHtmlIndentation },
  };
}

// Retira o prefixo do diretório de fontes do Design System.
function sitePagePaths() {
  const devPageSources = new Map();
  for (const [entry, source] of pages) {
    if (entry === source) continue;
    devPageSources.set(`/${entry}`, `/${source}`);
    devPageSources.set(`/${entry.slice(0, -'index.html'.length)}`, `/${source}`);
  }

  return {
    name: 'cafeina-site-page-paths',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const url = new URL(request.url ?? '/', 'http://localhost');
        const source = devPageSources.get(url.pathname);
        if (source) request.url = source + url.search;
        next();
      });
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const [entry, source] of pages) {
          if (entry === source) continue;
          const page = bundle[source];
          if (!page) this.error(`Página não gerada: ${source}`);
          if (page.type !== 'asset') this.error(`A página não é um asset: ${source}`);
          this.emitFile({ type: 'asset', fileName: entry, source: page.source });
          delete bundle[source];
        }
      },
    },
  };
}

export default defineConfig({
  root: appRoot,
  publicDir: resolve(root, 'public'),
  base: '/',
  define: { 'import.meta.env.STANDALONE_LAB': JSON.stringify(isLab) },
  appType: 'mpa',
  plugins: [
    !isLanding && htmlPartialsPlugin(resolve(root, 'apps/lab/partials')),
    (isLab || app === 'integration') && codeHighlightPlugin(),
    (isLab || app === 'integration') && labPrefetchPlugin(),
    htmlIndentationPlugin(),
    !isLanding && !isLab && sitePagePaths(),
    app !== 'integration' && siteMetadata(),
  ],
  build: {
    outDir: resolve(root, 'dist', app),
    emptyOutDir: true,
    target: 'es2022',
    // Todos os navegadores-alvo têm modulepreload nativo: o polyfill só pesava no JS inicial (#54).
    modulePreload: {
      polyfill: false,
      // Os workers e a métrica de campo resolvem o que importam nos próprios módulos sob demanda,
      // sem acrescentar URLs de chunks ao mapa de preload do JS inicial (#202).
      resolveDependencies(filename, deps, { hostType }) {
        if (/\/(hero-rings|vfx-particles|field-vitals)-/.test(filename)) return [];
        // O menu já vem no HTML de toda página do Lab, e gpu-support e poster-dissolve
        // têm menos de 1 kB: nos mapas de preload do JS inicial, os três só pesariam.
        return hostType === 'js'
          ? deps.filter((dep) => !/\/(menu-button|gpu-support|poster-dissolve)-/.test(dep))
          : deps;
      },
    },
    rolldownOptions: {
      input: [...pages.values()].map((entry) => resolve(appRoot, entry)),
      // Na landing, o Three.js fica num chunk próprio, com o teto do Lab, separado da cena.
      ...(isLanding && {
        output: {
          codeSplitting: {
            groups: [{ name: 'three-runtime', test: /node_modules[\\/]three[\\/]|three-runtime/ }],
          },
        },
      }),
    },
  },
});
