import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const riv = readFileSync(new URL('../apps/lab/media/marca.riv', import.meta.url));

test('marca.riv tem cabeçalho RIVE 7.x', () => {
  assert.equal(riv.subarray(0, 4).toString('latin1'), 'RIVE');
  assert.equal(riv[4], 7);
});

test('marca.riv expõe o contrato usado pelo Lab: artboard, state machine e entradas', () => {
  const text = riv.toString('latin1');
  const inputs = ['hover', 'pulse', 'idle', 'press', 'burst', 'pointerX', 'pointerY'];
  const animations = ['repouso', 'destaque', 'recolher', 'pulso', 'descarga'];
  const swap = ['logo', 'recolhendo', 'carregando', 'carregado', 'voltando', 'estouro'];
  for (const name of ['Marca', 'Interacao', ...inputs, ...animations, ...swap]) {
    assert.ok(text.includes(name), `falta "${name}" no .riv`);
  }
});

test('marca.riv cabe no orçamento de animação (≤ 32 KiB)', () => {
  assert.ok(riv.length <= 32 * 1024, `${riv.length} B`);
});

const motion = readFileSync(new URL('../apps/lab/media/marca-motion.riv', import.meta.url));

test('marca-motion.riv expõe o contrato usado pelo Lab e cabe no orçamento', () => {
  assert.equal(motion.subarray(0, 4).toString('latin1'), 'RIVE');
  const text = motion.toString('latin1');
  const inputs = ['abrir', 'espera', 'concluir', 'toque', 'hover', 'pointerX', 'pointerY'];
  const states = ['pronto', 'abertura', 'espera', 'conclusao', 'calmo', 'toque'];
  for (const name of ['Marca', 'Momentos', ...inputs, ...states]) {
    assert.ok(text.includes(name), `falta "${name}" no .riv`);
  }
  assert.ok(motion.length <= 32 * 1024, `${motion.length} B`);
});
