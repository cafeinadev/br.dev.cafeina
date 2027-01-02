// CS15 · verifica duas montagens, inclusive a geometria quando ambas exportam GLB.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  compareGlbDescriptors,
  describeGlb,
  loadLock,
  readJson,
  sha256File,
} from './provenance.mjs';

const dirs = process.argv.slice(2);
assert.equal(dirs.length, 2, 'Uso: node scripts/studio-compare.mjs pasta1 pasta2');
const [first, second] = dirs.map((dir) => {
  const m = readJson(join(dir, 'manifesto.json'));
  const result = {
    build: 'cena.blend',
    render: m.recipe.camera + (m.recipe.passes.length > 1 ? '.exr' : '.png'),
    export: 'cena.glb',
  }[m.action];
  assert(result);
  for (const file of ['receita.json', 'objetos.json', 'cena.json', 'tarefa.json', result]) {
    assert.equal(sha256File(join(dir, file)), m.hashes[file], file + ' alterado');
  }
  assert.equal(
    Object.keys(readJson(join(dir, 'objetos.json'))).length,
    m.objetos,
    'Contagem incorreta',
  );
  return m;
});
for (const key of [
  'action',
  'recipe',
  'entradas',
  'tools',
  'blender',
  'device',
  'amostras',
  'semente',
  'objetos',
])
  assert.deepEqual(first[key], second[key], key + ' diverge');
assert.equal(
  first.hashes['objetos.json'],
  second.hashes['objetos.json'],
  'IDs ou matrizes divergentes',
);
console.log(first.objetos + ' objetos com os mesmos IDs e matrizes.');
if (first.action === 'export') {
  const [a, b] = dirs.map((dir) => {
    const file = join(dir, 'cena.glb');
    return describeGlb(readFileSync(file));
  });
  const result = compareGlbDescriptors(a, b, loadLock().tolerance.glb);
  assert(result.ok, result.errors.join(', '));
  console.log(
    a.meshCount +
      ' malhas, ' +
      a.triangles +
      ' triângulos, delta máximo de ' +
      result.maxBoundsDelta +
      ' m.',
  );
}
