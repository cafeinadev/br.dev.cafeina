import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { loadRoutes } from './routes.mjs';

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

const { sections } = JSON.parse(readFileSync(resolve(root, 'tests/visual-sections.json'), 'utf8'));

test('as capturas abaixo da dobra apontam para rotas do routes.json e dizem por quê (#121)', () => {
  const paths = new Set(loadRoutes(root).integration.map(({ integrationPath }) => integrationPath));
  assert.ok(sections.length > 0);
  for (const section of sections) {
    assert.match(section.name, /^[a-z0-9-]+$/, `nome inválido: ${section.name}`);
    assert.ok(paths.has(section.path), `${section.name}: ${section.path} não está no routes.json`);
    assert.ok(section.selector && section.reason, `${section.name}: falta selector ou reason`);
  }
  const names = sections.map((section) => section.name);
  assert.equal(new Set(names).size, names.length, 'nomes de seção repetidos');
});

test('há baseline em 390 e 1440 px para a landing, cada rota do routes.json e cada seção (#55, #116, #121)', () => {
  const names = [
    'landing',
    'estate-estar',
    'estate-escritorio',
    ...sections.map((section) => `section-${section.name}`),
    ...loadRoutes(root).integration.map(
      ({ integrationPath }) =>
        integrationPath.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'foundations',
    ),
  ];
  const baselines = new Set(readdirSync(resolve(root, 'tests/visual')));
  const expected = names.flatMap((name) => [`${name}-390.png`, `${name}-1440.png`]);
  const missing = expected.filter((file) => !baselines.has(file));
  assert.deepEqual(missing, [], 'Rode npm run visual:update para gerar as baselines que faltam.');
  const stale = [...baselines].filter((file) => !expected.includes(file));
  assert.deepEqual(stale, [], 'Remova as baselines de rotas que saíram do routes.json.');
});
