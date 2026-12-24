import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LAYOUTS, STUDIOS } from '../apps/lab/lab-menu-data.ts';
import { loadRoutes } from './routes.mjs';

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
  for (const name of ['Marca', 'Abertura', 'tocar', 'pronto', 'sequencia']) {
    assert.ok(text.includes(name), `falta "${name}" no .riv`);
  }
  assert.ok(motion.length <= 32 * 1024, `${motion.length} B`);
});

test('o menu do Lab tem um hexágono por estúdio do routes.json', () => {
  const root = new URL('..', import.meta.url).pathname;
  const paths = loadRoutes(root)
    .apps['creative-lab'].routes.map((route) => route.path)
    .filter((path) => path !== '/');
  assert.deepEqual(STUDIOS.map(({ slug }) => `/${slug}/`).sort(), paths.sort());
  for (const { cells } of Object.values(LAYOUTS)) assert.equal(cells.length, STUDIOS.length);
});

test('menu-wide.riv e menu-tall.riv expõem o contrato do menu e cabem no orçamento (≤ 64 KiB)', () => {
  for (const name of ['wide', 'tall']) {
    const menu = readFileSync(new URL(`../apps/lab/media/menu-${name}.riv`, import.meta.url));
    assert.equal(menu.subarray(0, 4).toString('latin1'), 'RIVE');
    const text = menu.toString('latin1');
    const inputs = ['aberto', 'pronto', 'pointerX', 'pointerY', ...STUDIOS.map((_, k) => `e${k}`)];
    for (const input of ['Menu', ...inputs]) assert.ok(text.includes(input), `falta "${input}"`);
    assert.ok(menu.length <= 64 * 1024, `${menu.length} B`);
  }
});
