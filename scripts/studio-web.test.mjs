// Cafeína Studio na web (CS14 / #295): níveis de detalhe, teto do conjunto e a página contra os dados.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { studioModels } from './model-atlas.mjs';
import { addLods, readGlb, writeGlb } from './model-lods.mjs';
import { measureSceneSets } from './scene-sets.mjs';

const root = resolve(import.meta.dirname, '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const web = JSON.parse(read('creative/3d/cafeina-studio/web.json'));
const page = read('apps/lab/cafeina-studio/index.html').replace(/\s+/g, ' ');

/** Placa plana de n × n quadrados: dá para tirar quase tudo sem mudar a forma. */
function plate(n, primitives = 1) {
  const position = [];
  const uv = [];
  const index = [];
  for (let y = 0; y <= n; y += 1)
    for (let x = 0; x <= n; x += 1) {
      position.push(x / n, 0, y / n);
      uv.push(x / n, y / n);
    }
  for (let y = 0; y < n; y += 1)
    for (let x = 0; x < n; x += 1) {
      const a = y * (n + 1) + x;
      index.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  const chunks = [new Float32Array(position), new Float32Array(uv), new Uint16Array(index)].map(
    (array) => Buffer.from(array.buffer),
  );
  const count = (n + 1) ** 2;
  let byteOffset = 0;
  const bufferViews = chunks.map(({ length }) => {
    const view = { buffer: 0, byteOffset, byteLength: length };
    byteOffset += Math.ceil(length / 4) * 4;
    return view;
  });
  const primitive = { attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 };
  return writeGlb(
    {
      asset: { version: '2.0' },
      materials: [{ name: 'lisa' }],
      nodes: [{ name: 'placa', mesh: 0 }],
      meshes: [{ primitives: Array.from({ length: primitives }, () => primitive) }],
      bufferViews,
      accessors: [
        { bufferView: 0, componentType: 5126, count, type: 'VEC3' },
        { bufferView: 1, componentType: 5126, count, type: 'VEC2' },
        { bufferView: 2, componentType: 5123, count: index.length, type: 'SCALAR' },
      ],
    },
    chunks,
  );
}

const LODS = { ratio: 0.35, error: 0.02, minimum: 400 };

test('o nó vira grupo com dois níveis, sobre os mesmos vértices', async () => {
  const { glb, report } = await addLods(plate(20), LODS);
  const { gltf, bin } = readGlb(glb);
  assert.equal(glb.readUInt32LE(8), glb.length);
  const [group, near, far] = gltf.nodes;
  assert.deepEqual([group.name, near.name, far.name], ['placa', 'placa-LOD0', 'placa-LOD1']);
  assert.equal(group.mesh, undefined);
  assert.deepEqual(group.children, [1, 2]);
  const [full, low] = [near, far].map((node) => gltf.meshes[node.mesh].primitives[0]);
  assert.deepEqual(full.attributes, low.attributes);
  assert.equal(report[0].lod0, 800);
  assert.ok(report[0].lod1 <= 800 * LODS.ratio, `${report[0].lod1} triângulos`);
  const accessor = gltf.accessors[low.indices];
  const { byteOffset } = gltf.bufferViews[accessor.bufferView];
  for (let i = 0; i < accessor.count; i += 1)
    assert.ok(bin.readUInt32LE(byteOffset + i * 4) < 21 * 21);
  assert.ok(gltf.materials[0].extensions.KHR_materials_unlit);
});

test('malha leve fica com um nível, e dois materiais no mesmo nó são recusados', async () => {
  const { glb, report } = await addLods(plate(4), LODS);
  assert.deepEqual(report, [{ node: 'placa', lod0: 32 }]);
  assert.equal(readGlb(glb).gltf.nodes.length, 1);
  await assert.rejects(addLods(plate(20, 2), LODS), /um material por nó/);
});

test('o conjunto de modelos tem quantidade e soma conferidas', () => {
  const limits = [{ name: 'Cena', filePrefix: 'cena-', files: 2, totalBytes: 100 }];
  const ok = [
    { name: 'cena-a.glb', bytes: 60 },
    { name: 'cena-b.glb', bytes: 40 },
    { name: 'cena-a.webp', bytes: 900 },
  ];
  assert.deepEqual(measureSceneSets(limits, ok).errors, []);
  assert.match(measureSceneSets(limits, ok.slice(1)).errors[0], /1 modelos no build, esperados 2/);
  ok[1].bytes = 41;
  assert.match(measureSceneSets(limits, ok).errors[0], /101 B \(limite 100 B\)/);
});

test('a página traz as câmeras, as peças e os quadros do web.json', () => {
  for (const camera of Object.keys(web.cameras)) {
    assert.ok(page.includes(`name="cst-camera" value="${camera}"`), camera);
    assert.ok(page.includes(`data-still="${camera}"`), camera);
    assert.ok(page.includes(`../media/cafeina-studio-${camera}.webp`), camera);
  }
  for (const [id, { nome, dados }] of Object.entries(web.pecas)) {
    assert.match(page, new RegExp(`data-piece="${id}"`), id);
    assert.ok(page.includes(`<h4>${nome}</h4> <p>${dados}</p>`), id);
  }
  assert.equal(page.match(/data-piece=/g).length, Object.keys(web.pecas).length);
  assert.ok(page.includes('content="noindex, nofollow"'));
});

test('cada câmera lista só ambientes que existem, e todos têm modelo', () => {
  const envs = Object.keys(web.ambientes);
  for (const [camera, needs] of Object.entries(web.cameras))
    for (const env of needs) assert.ok(envs.includes(env), `${camera}: ${env}`);
  assert.deepEqual(
    studioModels.toSorted(),
    envs.map((env) => `cafeina-studio-${env}.glb`).toSorted(),
  );
});
