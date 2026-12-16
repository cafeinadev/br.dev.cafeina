import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const riv = readFileSync(new URL('../src/design-system/lab/media/marca.riv', import.meta.url));

test('marca.riv tem cabeçalho RIVE 7.x', () => {
  assert.equal(riv.subarray(0, 4).toString('latin1'), 'RIVE');
  assert.equal(riv[4], 7);
});

test('marca.riv expõe o contrato usado pelo Lab: artboard, state machine e entradas', () => {
  const text = riv.toString('latin1');
  for (const name of ['Marca', 'Interacao', 'hover', 'pulse', 'repouso', 'destaque', 'pulso']) {
    assert.ok(text.includes(name), `falta "${name}" no .riv`);
  }
});

test('marca.riv cabe no orçamento de animação (≤ 8 KiB)', () => {
  assert.ok(riv.length <= 8 * 1024, `${riv.length} B`);
});
