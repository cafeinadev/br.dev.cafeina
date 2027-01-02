// Mantém a ficha da CS06 em sincronia com a implantação de CS04 nas máquinas sem Blender.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const data = (file) => JSON.parse(readFileSync('creative/3d/' + file, 'utf8'));
const { cafeinaStudio: spec } = data('blueprint.json');
const { objetos } = data('cafeina-studio/cs06/inventario.json');

test('CS06 · bancada e utensílios mantêm os encaixes do blueprint', () => {
  const { posicao, dimensoes } = spec.pecas.cafe;
  const top = posicao[2] + dimensoes[2];
  assert.deepEqual(objetos['CS06.bancada'].origemXYZ, posicao);
  assert.deepEqual(objetos['CS06.bancada'].dimensoesM, dimensoes);
  for (const key of ['caneca', 'jarra', 'chaleira', 'moedor']) {
    const { pai, origemXYZ } = objetos['CS06.' + key];
    const [x, y, z] = origemXYZ;
    assert.equal(pai, 'CS06.bancada');
    assert.equal(z, top);
    assert.ok(x > posicao[0] && x < posicao[0] + dimensoes[0]);
    assert.ok(y > posicao[1] && y < posicao[1] + dimensoes[1]);
    if (key !== 'moedor') {
      const anchor = key === 'jarra' ? 'koar' : key;
      assert.deepEqual([x, y], spec.apoiosCafe[anchor]);
    }
  }
});

test('CS06 · coador e líquidos acompanham o recipiente ao mover o conjunto', () => {
  const jar = objetos['CS06.jarra'];
  const filter = objetos['CS06.koar'];
  assert.equal(filter.pai, 'CS06.jarra');
  assert.deepEqual(filter.origemXYZ.slice(0, 2), jar.origemXYZ.slice(0, 2));
  assert.ok(Math.abs(filter.origemXYZ[2] - jar.origemXYZ[2] - jar.dimensoesM[2]) < 1e-6);
  for (const key of ['caneca', 'jarra']) {
    const drink = objetos['CS06.cafe.' + key];
    assert.equal(drink.pai, 'CS06.' + key);
    assert.deepEqual(drink.origemXYZ, objetos[drink.pai].origemXYZ);
  }
});
