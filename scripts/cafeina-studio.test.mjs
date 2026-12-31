import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { studioSheets } from '../creative/3d/cafeina-studio/pranchas.mjs';

const root = 'creative/3d';
const dir = 'cafeina-studio/pranchas';
const { cafeinaStudio: spec, estudio } = JSON.parse(
  readFileSync(join(root, 'blueprint.json'), 'utf8'),
);
const views = studioSheets(spec);

// Extrai o retângulo projetado, em vez de testar apenas a legenda da cota.
function sizeOf(svg, id) {
  const block = svg.split(`<g id="${id}"`)[1]?.split('</g>')[0];
  assert.ok(block, id);
  const rect = block.match(/<rect [^>]+>/)?.[0];
  assert.ok(rect, id);
  return ['width', 'height'].map((attr) => Number(rect.split(attr + '="')[1].split('"')[0]));
}

test('CS03 · a escala do SVG e a troca de eixos preservam a medida de controle', () => {
  const {
    posicao: [x, y, z],
    dimensoes: [w],
  } = spec.pecas.cafe;
  const toGltf = ([x, y, z]) => [x, z, -y];
  assert.deepEqual(spec.eixos.gltf, ['x', 'z', '-y']);
  const first = toGltf([x, y, z]),
    last = toGltf([x + w, y, z]);
  assert.deepEqual(first, [2, 0, -4]);
  assert.deepEqual(last, [5.6, 0, -4]);
  assert.ok(Math.abs(Math.hypot(...last.map((v, i) => v - first[i])) - 3.6) < 1e-9);
  assert.deepEqual(sizeOf(views['01-terreo'], 'cafe'), [165.6, 46]);
  assert.throws(() => studioSheets({ ...spec, unidade: 'cm' }), /metros/);
});

test('CS03 · aprofundar a bancada em 25 cm altera a planta e o corte A–A na mesma proporção', () => {
  const changed = structuredClone(spec);
  changed.pecas.cafe.dimensoes[1] += 0.25;
  const after = studioSheets(changed);
  assert.deepEqual(sizeOf(after['01-terreo'], 'cafe'), [165.6, 57.5]);
  assert.deepEqual(sizeOf(views['04-cortes'], 'aa-cafe'), [46, 42.32]);
  assert.deepEqual(sizeOf(after['04-cortes'], 'aa-cafe'), [57.5, 42.32]);
  for (const name of ['01-terreo', '04-cortes']) assert.match(after[name], /3,60 × 1,25 m/);
  assert.equal(after['02-mezanino'], views['02-mezanino']);
});

test('CS03 · cada peça tem acabamento e ID, sem colisões de camadas', () => {
  for (const svg of Object.values(views)) {
    const ids = Array.from(svg.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    assert.doesNotMatch(svg, /NaN|undefined|Infinity/);
  }
  for (const [id, p] of Object.entries(spec.pecas)) {
    assert.ok(spec.materiais[p.material]);
    const svg = views[p.posicao[2] ? '02-mezanino' : '01-terreo'];
    assert.ok(svg.includes(`id="${id}" data-material="${p.material}"`));
  }
  for (const material of Object.values(spec.acabamentos)) assert.ok(spec.materiais[material]);
  for (const id of [
    'mobiliario',
    'luzes',
    'cameras',
    ...Object.keys(spec.luzes),
    ...Object.keys(spec.cameras).map((key) => 'cone-' + key),
  ]) {
    assert.ok(views['08-cameras'].includes(`<g id="${id}">`), id);
  }
  const panel = views['05-elevacoes'].split('<g id="painel">')[1].split('</g>')[0];
  const screens = [...panel.matchAll(/width="([\d.]+)" height="([\d.]+)"/g)];
  assert.equal(screens.length, 6);
  for (const [, w, h] of screens) assert.ok(Math.abs(w / h - 16 / 9) < 1e-9);
});

test('CS03 · a proposta para C traz o jardim para a direita, com a base do braço no campo', () => {
  const {
    posicao: [x, y],
    dimensoes: [a, b],
  } = spec.pecas.jardim;
  for (const camera of [spec.cameras.C, spec.ensaioC]) {
    const [cx, cy] = camera.posicao;
    const angle = ([u, v]) => (Math.atan2(u - cx, v - cy) * 180) / Math.PI;
    const offset = (p) => angle(p) - angle(camera.alvo);
    const corners = [
      [x, y],
      [x + a, y],
      [x, y + b],
      [x + a, y + b],
    ].map(offset);
    assert.deepEqual(camera.alvo.slice(0, 2), spec.braco.peca);
    assert.ok(Math.abs(offset(spec.braco.base)) < camera.abertura / 2);
    if (camera === spec.cameras.C) assert.ok(Math.max(...corners) < 0);
    else assert.ok(Math.min(...corners) > 0 && Math.max(...corners) < camera.abertura / 2);
  }
});

test('CS03 · duas gerações limpas reproduzem as oito pranchas e as cinco originais', (t) => {
  assert.equal(estudio.objetos.length, 6);
  const original = readdirSync(root).filter((f) => /^prancha-.*\.svg$/.test(f));
  assert.equal(original.length, 5);
  const expected = Object.keys(views)
    .map((name) => name + '.svg')
    .sort();
  assert.equal(expected.length, 8);
  const tmp = mkdtempSync(join(tmpdir(), 'cs03-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  for (const run of ['a', 'b']) {
    const out = join(tmp, run);
    execFileSync(process.execPath, [join(root, 'blueprint.mjs'), '--out', out]);
    assert.deepEqual(readdirSync(join(out, dir)).sort(), expected);
    for (const f of [...original, ...expected.map((file) => join(dir, file))]) {
      assert.ok(
        readFileSync(join(out, f)).equals(readFileSync(join(root, f))),
        f + ' diverge da versão no repositório',
      );
    }
  }
});
