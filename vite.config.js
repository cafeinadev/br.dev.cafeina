import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'vite';

const app = process.env.APP === 'design-system' ? 'design-system' : 'landing';
const root = import.meta.dirname;
const appRoot = resolve(root, 'src', app);

function htmlPartialsPlugin(baseRoot) {
  const resolveIncludes = (html, fileDir, seen = new Set()) =>
    html.replace(/<!--\s*@include\s+([^\s]+)\s*-->/g, (_, rawTarget) => {
      const targetPath =
        rawTarget.startsWith('./') || rawTarget.startsWith('../')
          ? resolve(fileDir, rawTarget)
          : resolve(baseRoot, rawTarget);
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
        const fileDir = ctx.filename ? dirname(ctx.filename) : baseRoot;
        return resolveIncludes(html, fileDir);
      },
    },
    configureServer(server) {
      const partialsDir = resolve(baseRoot, 'partials');
      server.watcher.add(partialsDir);
      server.watcher.on('change', (file) => {
        if (file.startsWith(partialsDir)) {
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}

export default defineConfig({
  root: appRoot,
  publicDir: resolve(root, 'public'),
  base: '/',
  appType: 'mpa',
  plugins: [htmlPartialsPlugin(appRoot)],
  build: {
    outDir: resolve(root, 'dist', app),
    emptyOutDir: true,
    target: 'es2022',
    rolldownOptions: {
      input: (app === 'design-system'
        ? [
            'index.html',
            'lab/index.html',
            'lab/imaging/index.html',
            'lab/spatial/index.html',
            'lab/branding/index.html',
            'lab/typography/index.html',
            'lab/css/index.html',
            'lab/automation/index.html',
            'lab/showcase/index.html',
            'lab/interaction/index.html',
            'lab/vfx/index.html',
            'lab/commerce/index.html',
            'lab/ai-studio/index.html',
            'lab/film/index.html',
            'engineering/index.html',
          ]
        : ['index.html']
      ).map((entry) => resolve(appRoot, entry)),
    },
  },
});
