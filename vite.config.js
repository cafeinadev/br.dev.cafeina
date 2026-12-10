import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const app = process.env.APP === 'design-system' ? 'design-system' : 'landing';
const root = import.meta.dirname;

export default defineConfig({
  root: resolve(root, 'src', app),
  publicDir: resolve(root, 'public'),
  base: '/',
  appType: 'mpa',
  build: {
    outDir: resolve(root, 'dist', app),
    emptyOutDir: true,
    target: 'es2022',
  },
});
