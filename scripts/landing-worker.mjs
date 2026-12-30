import { build } from 'vite';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(import.meta.dirname, '../dist/landing');
await build({
  configFile: false,
  publicDir: false,
  build: {
    outDir: dir,
    emptyOutDir: false,
    target: 'es2022',
    lib: {
      entry: resolve(import.meta.dirname, '../apps/landing/worker.ts'),
      formats: ['es'],
      fileName: () => '_worker.js',
    },
  },
});
writeFileSync(
  resolve(dir, '_routes.json'),
  JSON.stringify({ version: 1, include: ['/'], exclude: [] }),
);
