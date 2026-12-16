import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { designSystemEntries, designSystemSource } from './scripts/site-pages.mjs';
import { PHOTO_LIMIT, VIDEO_LIMIT } from './scripts/media-limits.mjs';
import { defineConfig } from 'vite';

const app = ['design-system', 'creative-lab'].includes(process.env.APP) ? process.env.APP : 'landing';
const root = import.meta.dirname;
const isLanding = app === 'landing';
const appRoot = resolve(root, isLanding ? 'apps/landing' : 'apps');
const entries = isLanding ? ['index.html'] : designSystemEntries(root);
const siteEntries =
  app === 'creative-lab' ? entries.filter((entry) => entry.startsWith('lab/')) : entries;
const pages = new Map(
  siteEntries.map((entry) => [entry, isLanding ? entry : designSystemSource(entry)]),
);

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
        return resolveIncludes(html, fileDir)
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

function htmlIndentationPlugin() {
  return {
    name: 'cafeina-html-indentation',
    apply: 'build',
    transformIndexHtml: { order: 'post', handler: collapseHtmlIndentation },
  };
}

// O Design System e o Lab compartilham o domínio. Preserve as URLs públicas ao
// servir e publicar as páginas do Design System que ficam em um diretório próprio.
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
  appType: 'mpa',
  plugins: [
    !isLanding && htmlPartialsPlugin(resolve(root, 'apps/lab/partials')),
    htmlIndentationPlugin(),
    !isLanding && sitePagePaths(),
  ],
  build: {
    outDir: resolve(root, 'dist', app),
    emptyOutDir: true,
    target: 'es2022',
    // Todos os navegadores-alvo têm modulepreload nativo: o polyfill só pesava no JS inicial (#54).
    modulePreload: { polyfill: false },
    rolldownOptions: {
      input: [...pages.values()].map((entry) => resolve(appRoot, entry)),
    },
  },
});
