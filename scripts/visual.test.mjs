import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '..');
const { version } = JSON.parse(
  readFileSync(resolve(root, 'node_modules/@playwright/test/package.json'), 'utf8'),
);
const image = `mcr.microsoft.com/playwright:v${version}-noble`;

test('o job "Visual diff" usa a imagem do Playwright instalado (#55)', () => {
  const workflow = readFileSync(resolve(root, '.github/workflows/site-production.yml'), 'utf8');
  assert.ok(
    workflow.includes(`image: ${image}`),
    `Atualize a imagem do job visual para ${image} e rode npm run visual:update.`,
  );
});

test('há baseline em 390 e 1440 px para a landing e cada rota do sitemap (#55)', () => {
  const sitemap = readFileSync(resolve(root, 'apps/design-system/sitemap.xml'), 'utf8');
  const names = [
    'landing',
    'estate-estar',
    'estate-escritorio',
    ...[...sitemap.matchAll(/<loc>https:\/\/design-system\.cafeina\.dev\.br(\/[^<]*)<\/loc>/g)].map(
      ([, route]) => route.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'foundations',
    ),
  ];
  const baselines = new Set(readdirSync(resolve(root, 'tests/visual')));
  const expected = names.flatMap((name) => [`${name}-390.png`, `${name}-1440.png`]);
  const missing = expected.filter((file) => !baselines.has(file));
  assert.deepEqual(missing, [], 'Rode npm run visual:update para gerar as baselines que faltam.');
  const stale = [...baselines].filter((file) => !expected.includes(file));
  assert.deepEqual(stale, [], 'Remova as baselines de rotas que saíram do sitemap.');
});
