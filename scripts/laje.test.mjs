// Contas da laje de /lab/laje/: a lista tem de bater com as medidas do blueprint e com a tabela de um
// fabricante, e as peças têm de caber entre as paredes em qualquer vão e largura da página.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  concretePerArea,
  estimateSlab,
  heightHint,
  materialList,
  planSlab,
} from '../apps/lab/laje-math.ts';

const { laje: spec } = JSON.parse(readFileSync('creative/3d/blueprint.json', 'utf8'));
const plan = (span, width, height = 12, filling = 'ceramica') =>
  planSlab(spec, { span, width, height, filling });
const near = (a, b, slack = 1e-6) => assert.ok(Math.abs(a - b) <= slack, `${a} ≠ ${b}`);

test('o exemplo da página dá a lista contada à mão', () => {
  // 3 m de largura: 7 vigotas a cada 42 cm e 8 fileiras; 4 m de vão: 20 lajotas de 20 cm.
  const e = estimateSlab(spec, plan(4, 3));
  assert.deepEqual([e.joists, e.pieces, e.propLines], [7, 160, 2]);
  near(e.joistLength, 4.2);
  near(e.joistMeters, 29.4);
  near(e.mesh, 4.28 * 3.28);
  // Laje cheia até a face das paredes, menos as bases das vigotas e as lajotas, mais 5%.
  const lajotas = (3 - 7 * 0.12) / 0.3;
  const byHand = 4.28 * 3.28 * 0.12 - 7 * 4.2 * 0.0036 - lajotas * 4 * (0.009 + 0.0165 - 0.0004);
  near(e.concrete, byHand * 1.05);
});

test('o concreto por m² fica perto da tabela do fabricante', () => {
  // PRÉ-MOLD RM, m³/m², capa de 4 cm: cerâmica 16 e 20; EPS 12, 16 e 20.
  for (const [filling, height, table] of [
    ['ceramica', 16, 0.059],
    ['ceramica', 20, 0.068],
    ['eps', 12, 0.051],
    ['eps', 16, 0.059],
    ['eps', 20, 0.068],
  ]) {
    const value = concretePerArea(spec, plan(4, 3, height, filling));
    assert.ok(Math.abs(value / table - 1) < 0.08, `${filling} ${height}: ${value} contra ${table}`);
  }
});

test('em todo vão e largura as peças preenchem o espaço sem sobrar nem encavalar', () => {
  const [spanMin, spanMax] = spec.limites.vao;
  const [widthMin, widthMax] = spec.limites.largura;
  for (const filling of ['ceramica', 'eps'])
    for (let span = spanMin; span <= spanMax; span += 10)
      for (let width = widthMin; width <= widthMax; width += 10) {
        const p = plan(span / 100, width / 100, 12, filling);
        const block = spec.enchimentos[filling].largura / 100;
        const covered = p.rows.reduce((sum, row) => sum + row.scale * block, 0);
        near(covered + p.joists.x.length * 0.12, width / 100);
        for (const { scale } of p.rows) assert.ok(scale > 0.2 && scale <= 1 + 1e-6, `${scale}`);
        const long = p.pieces.reduce((sum, piece) => sum + piece.length, 0);
        near(long + p.ribs.length * 0.1, span / 100);
        for (const { length } of p.pieces)
          assert.ok(length > 1e-3 && length <= p.pieceLength + 1e-9);
        const stops = [-span / 200, ...p.props, span / 200];
        for (let i = 1; i < stops.length; i++)
          assert.ok(stops[i] - stops[i - 1] <= spec.enchimentos[filling].escoras / 100 + 1e-6);
      }
});

test('a nervura transversal entra quando o vão passa de 4 m', () => {
  assert.equal(plan(4, 3).ribs.length, 0);
  assert.equal(plan(4.1, 3).ribs.length, 1);
  assert.equal(plan(6, 3).ribs.length, 1);
});

test('a página sugere 16 cm quando 12 cm não é usual para o vão', () => {
  assert.equal(heightHint(plan(4.5, 3)), null);
  assert.equal(heightHint(plan(4.6, 3)), 16);
  assert.equal(heightHint(plan(6, 3, 16)), null);
});

test('a lista sai em português', () => {
  const list = materialList(spec, plan(4, 3));
  assert.deepEqual(
    list.map(([id, , amount]) => [id, amount]),
    [
      ['vigotas', '7 peças'],
      ['enchimento', '160 peças'],
      ['malha', '14,0 m²'],
      ['concreto', '0,90 m³'],
      ['escoras', '2 linhas'],
    ],
  );
  assert.equal(materialList(spec, plan(2, 2, 12, 'eps'))[4][2], '1 linha');
});

test('a lista escrita no HTML é a do exemplo, para quem abre sem JavaScript', () => {
  const html = readFileSync(new URL('../apps/lab/laje/index.html', import.meta.url), 'utf8');
  const cells = [
    ...html.matchAll(/data-item="(\w+)">\s*<dt>(.*?)<\/dt>\s*<dd>(.*?)<\/dd>\s*<dd>(.*?)<\/dd>/gs),
  ];
  assert.deepEqual(
    cells.map((match) => match.slice(1).map((text) => text.replace(/\s+/g, ' ').trim())),
    materialList(spec, plan(4, 3)),
  );
});
