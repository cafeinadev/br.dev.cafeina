#!/usr/bin/env node
// Regressão visual (#55) na imagem Docker oficial do Playwright, a mesma do job "Visual diff" da CI.
//   npm run visual:check   → compara as rotas com as baselines de tests/visual/
//   npm run visual:update  → regenera as baselines (revise o diff das PNGs antes do commit)
// Fora do Docker as fontes e o antialias mudam; por isso o projeto "visual" só roda com PW_VISUAL=1.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { version } = JSON.parse(
  readFileSync(resolve(root, 'node_modules/@playwright/test/package.json'), 'utf8'),
);
export const PLAYWRIGHT_IMAGE = `mcr.microsoft.com/playwright:v${version}-noble`;

const update = process.argv.includes('--update');
const inner = [
  'npm ci --no-audit --no-fund',
  'npm run build',
  'npm run build:design-system',
  `PW_VISUAL=1 npx playwright test --project=visual --reporter=line${update ? ' --update-snapshots=all' : ''}`,
].join(' && ');

// Atrás de um proxy corporativo: repassa proxy e CA extra para o npm ci dentro do contêiner.
const proxyArgs = [];
const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
if (proxy) {
  proxyArgs.push('--network=host', '-e', `HTTPS_PROXY=${proxy}`, '-e', `https_proxy=${proxy}`);
  proxyArgs.push('-e', 'NO_PROXY=localhost,127.0.0.1', '-e', 'no_proxy=localhost,127.0.0.1');
}
const extraCa = process.env.NODE_EXTRA_CA_CERTS;
if (extraCa) {
  proxyArgs.push(
    '-v',
    `${extraCa}:/tmp/extra-ca.crt:ro`,
    '-e',
    'NODE_EXTRA_CA_CERTS=/tmp/extra-ca.crt',
  );
}

console.log(`Imagem: ${PLAYWRIGHT_IMAGE}${update ? ' · atualizando baselines' : ''}`);
const result = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '--ipc=host',
    ...proxyArgs,
    '-v',
    `${root}:/work`,
    // node_modules próprio do contêiner: binários nativos do host (macOS, Windows) não servem.
    '-v',
    '/work/node_modules',
    '-w',
    '/work',
    PLAYWRIGHT_IMAGE,
    'bash',
    '-lc',
    inner,
  ],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
