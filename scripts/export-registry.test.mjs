import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildRegistry, readEntries, render } from './export-registry.mjs';
import { readSchema, REGISTRY_SCHEMA_VERSION, validate } from './registry-schema.mjs';
import { loadRoutes } from './routes.mjs';

const registry = buildRegistry();

test('lists every MPA entry with a budget and at least one section', () => {
  const entries = readEntries(process.cwd());
  assert.equal(registry.routes.length, entries.length);
  const urls = loadRoutes().integration.map((route) => `${registry.site}${route.integrationPath}`);
  for (const route of registry.routes) {
    assert.ok(route.budget, `sem orçamento: ${route.path}`);
    assert.ok(route.sections.length > 0, `sem seções: ${route.path}`);
    assert.ok(route.title && route.description, `sem título ou descrição: ${route.path}`);
    assert.ok(urls.includes(route.url), `fora do routes.json: ${route.url}`);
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
  assert.equal(registry.typographyTreatments.length, 11);
  assert.ok(registry.typographyTreatments.some((t) => t.id === 'blur-reveal'));
  assert.deepEqual(
    registry.shaders.map((s) => s.id),
    [
      'fbm',
      'ribbed',
      'bayer',
      'bloom',
      'flow-particles',
      'splat-radix-sort',
      'sdf-field',
      'sdf-studio',
    ],
  );
  assert.equal(registry.artDirection.directions.length, 3);
  assert.equal(registry.artDirection.models.find((m) => m.id === 'veo-3-1')?.output, 'video');
  assert.deepEqual(
    registry.agentSkills.map((s) => s.name),
    [
      'cafeina-ai-media-ingest',
      'cafeina-landing-section',
      'cafeina-quality-gate',
      'cafeina-studio-scaffold',
      'cafeina-video',
      'design-taste-frontend',
    ],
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

test('registry.json publicado segue registry.schema.json e declara schemaVersion (#56)', () => {
  const schema = readSchema();
  const published = JSON.parse(readFileSync('public/brand/registry.json', 'utf8'));
  assert.equal(published.schemaVersion, REGISTRY_SCHEMA_VERSION);
  assert.equal(published.$schema, schema.$id);
  assert.deepEqual(validate(schema, published), []);
});

test('o schema recusa campos faltando, extras e tipos errados (#56)', () => {
  const schema = readSchema();
  const broken = structuredClone(registry);
  delete broken.routes[0].budget;
  broken.shaders[0].stage = 'vertex';
  broken.extra = true;
  const errors = validate(schema, broken);
  assert.ok(
    errors.some((e) => e.includes('$.routes[0]: falta "budget"')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.startsWith('$.shaders[0].stage')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('campo extra "extra"')),
    errors.join('\n'),
  );
});

test('cada shader lista linguagem e backend, com WGSL/WebGPU antes do GLSL (#56)', () => {
  for (const shader of registry.shaders.filter((s) => s.stage === 'fragment')) {
    assert.equal(shader.backends.at(-1).language, 'GLSL ES', shader.id);
    if (shader.languages.includes('WGSL (WebGPU)')) {
      assert.deepEqual(shader.backends[0], {
        language: 'WGSL',
        backend: 'WebGPU',
        source:
          shader.id === 'sdf-field' || shader.id === 'sdf-studio'
            ? `apps/lab/${shader.id}-shaders.ts`
            : 'apps/lab/vfx-shaders.ts',
      });
    }
  }
});

test('os compute shaders entram no manifesto só com WGSL/WebGPU (#58, #210)', () => {
  const compute = registry.shaders.filter((s) => s.stage === 'compute');
  assert.deepEqual(
    compute.map((s) => [s.id, s.backends.map((b) => `${b.language}/${b.backend}`)]),
    [
      ['flow-particles', ['WGSL/WebGPU']],
      ['splat-radix-sort', ['WGSL/WebGPU']],
    ],
  );
  const vfx = registry.routes.find((r) => r.path === '/lab/vfx/');
  assert.ok(vfx.sections.some((s) => s.id === 'vfx-particles'));
  const spatial = registry.routes.find((r) => r.path === '/lab/spatial/');
  assert.ok(spatial.sections.some((s) => s.id === 'gaussian-splat'));
});

test('o fundo SDF entra com WGSL/WebGPU e GLSL/WebGL2 na mesma fonte (#75)', () => {
  const sdf = registry.shaders.find((s) => s.id === 'sdf-field');
  assert.equal(sdf.stage, 'fragment');
  assert.deepEqual(
    sdf.backends.map((b) => `${b.language}/${b.backend}`),
    ['WGSL/WebGPU', 'GLSL ES/WebGL2'],
  );
  const vfx = registry.routes.find((r) => r.path === '/lab/vfx/');
  assert.ok(vfx.sections.some((s) => s.id === 'sdf-field'));
});

test('texto SDF e ray marching entram com WGSL/WebGPU e GLSL/WebGL2 na mesma fonte (#67)', () => {
  const studio = registry.shaders.find((s) => s.id === 'sdf-studio');
  assert.equal(studio.stage, 'fragment');
  assert.deepEqual(
    studio.backends.map((b) => `${b.language}/${b.backend}`),
    ['WGSL/WebGPU', 'GLSL ES/WebGL2'],
  );
  const vfx = registry.routes.find((r) => r.path === '/lab/vfx/');
  assert.ok(vfx.sections.some((s) => s.id === 'sdf-studio'));
});

test('a rota imobiliária expõe o estudo de luz e o lançamento (#172)', () => {
  const estate = registry.routes.find((r) => r.path === '/lab/real-estate/');
  assert.ok(estate.sections.some((s) => s.id === 'estudo-de-luz'));
  assert.ok(estate.sections.some((s) => s.id === 'lancamento'));
});
