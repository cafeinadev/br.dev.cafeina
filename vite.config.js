import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const app = process.env.APP === 'design-system' ? 'design-system' : 'landing';
const root = import.meta.dirname;
const appRoot = resolve(root, 'src', app);

export default defineConfig({
  root: appRoot,
  publicDir: resolve(root, 'public'),
  base: '/',
  appType: 'mpa',
  build: {
    outDir: resolve(root, 'dist', app),
    emptyOutDir: true,
    target: 'es2022',
    rolldownOptions: {
      input: (app === 'design-system'
        ? [
            'index.html',
            'lab/index.html',
            'lab/typography/index.html',
            'lab/css/index.html',
            'engineering/index.html',
          ]
        : ['index.html']
      ).map((entry) => resolve(appRoot, entry)),
    },
  },
});
