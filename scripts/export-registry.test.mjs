import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildRegistry, readEntries, render } from './export-registry.mjs';

const registry = buildRegistry();

test('lists every MPA entry with a budget and at least one section', () => {
  const entries = readEntries(process.cwd());
  assert.equal(registry.routes.length, entries.length);
  const sitemap = readFileSync('src/design-system/sitemap.xml', 'utf8');
  for (const route of registry.routes) {
    assert.ok(route.budget, `sem orçamento: ${route.path}`);
    assert.ok(route.sections.length > 0, `sem seções: ${route.path}`);
    assert.ok(route.title && route.description, `sem título ou descrição: ${route.path}`);
    assert.ok(sitemap.includes(`<loc>${route.url}</loc>`), `fora do sitemap: ${route.url}`);
  }
});

test('captures tokens, treatments, shaders, art directions and skills', () => {
  assert.deepEqual(Object.keys(registry.tokens.groups), [
    'color',
    'typography',
    'spacing',
    'radius',
    'stroke',
    'motion',
  ]);
  assert.ok(registry.tokens.contrastAudit.every((c) => c.ratio >= 4.5));
  assert.equal(registry.typographyTreatments.length, 10);
  assert.deepEqual(
    registry.shaders.map((s) => s.id),
    ['fbm', 'ribbed', 'bayer', 'bloom'],
  );
  assert.equal(registry.artDirection.directions.length, 3);
  assert.equal(registry.artDirection.models.find((m) => m.id === 'veo-3-1')?.output, 'video');
  assert.deepEqual(
    registry.agentSkills.map((s) => s.name),
    ['cafeina-ai-media-ingest', 'cafeina-quality-gate', 'cafeina-studio-scaffold'],
  );
  assert.ok(registry.agentSkills.every((s) => s.description.length > 40));
  assert.ok(registry.components.some((c) => c.id === 'dialog' && c.routes.includes('/')));
  assert.equal(registry.contracts.budgets.js.lazyModuleRawBytes, 25000);
});

test('committed outputs match the source (run npm run registry:export if this fails)', () => {
  for (const [path, content] of Object.entries(render())) {
    assert.equal(readFileSync(path, 'utf8'), content, path);
  }
});

test('llms-full.txt links every route and section', () => {
  const text = render()['public/llms-full.txt'];
  for (const route of registry.routes) {
    assert.ok(text.includes(route.url));
    for (const s of route.sections) assert.ok(text.includes(`${route.url}#${s.id}`));
  }
  assert.match(text, /--cd-color-brand-energy: #fdda0d/);
});
