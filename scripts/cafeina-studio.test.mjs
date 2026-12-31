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
  for (const camera of [spec.camerasCS03.C, spec.ensaioC, spec.cameras.C]) {
    const [cx, cy] = camera.posicao;
    const angle = ([u, v]) => (Math.atan2(u - cx, v - cy) * 180) / Math.PI;
    const offset = (p) => angle(p) - angle(camera.alvo);
    const corners = [
      [x, y],
      [x + a, y],
      [x, y + b],
      [x + a, y + b],
    ].map(offset);
    if (camera !== spec.cameras.C) assert.deepEqual(camera.alvo.slice(0, 2), spec.braco.peca);
    assert.ok(Math.abs(offset(spec.braco.peca)) < camera.abertura / 2);
    assert.ok(Math.abs(offset(spec.braco.base)) < camera.abertura / 2);
    if (camera === spec.camerasCS03.C) assert.ok(Math.max(...corners) < 0);
    else
      assert.ok(
        Math.min(...corners) > offset(spec.braco.peca) &&
          Math.max(...corners) < camera.abertura / 2,
      );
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

test('CS04 · as reservas de câmera deixam livres a circulação e o alcance do braço', () => {
  const { escada, braco, apresentador, secaoPilar, pecas } = spec;
  const patamar = spec.profundidade - spec.mezanino.profundidade;
  const lance = (escada.espelhos - 1) * escada.piso;
  const radius = apresentador.diametro / 2;
  const axis = [...braco.base, 0, 0];
  const host = [...apresentador.posicao.slice(0, 2), 0, 0];
  // Retângulos em planta [x, y, largura, profundidade], incluindo segmentos e pontos.
  const distance = ([x, y, w, h], [a, b, u, v]) =>
    Math.hypot(Math.max(0, a - x - w, x - a - u), Math.max(0, b - y - h, y - b - v));
  const centered = ([x, y], size) => [x - size / 2, y - size / 2, size, size];
  const footprint = ({ posicao, dimensoes }) => [...posicao.slice(0, 2), ...dimensoes.slice(0, 2)];
  const workshop = footprint(pecas.robotica);
  const blocks = [
    workshop,
    ...Object.values(pecas)
      .filter((p) => p.posicao[2] === 0 && p !== pecas.robotica)
      .map(footprint),
    ...spec.pilares.map((p) => centered(p, secaoPilar)),
    ...Object.values(spec.cameras).map(({ posicao }) => centered(posicao, 1)),
  ];
  const stairs = [escada.x, patamar - lance, escada.largura, lance];
  for (const [i, block] of blocks.entries()) {
    const [x, y, w, h] = block;
    assert.ok(x >= 0 && y >= 0 && x + w <= spec.largura && y + h <= spec.profundidade);
    for (const other of [...blocks.slice(i + 1), stairs]) assert.ok(distance(block, other) > 0);
    assert.ok(distance(block, host) > radius);
    if (block !== workshop) assert.ok(distance(block, axis) > braco.raio);
  }
  assert.equal(distance(workshop, axis), 0);
  assert.ok(distance(axis, [...braco.peca, 0, 0]) <= braco.raio);
  assert.ok(distance(axis, host) > braco.raio + radius);
  assert.equal(pecas.robotica.posicao[1] - pecas.cafe.posicao[1] - pecas.cafe.dimensoes[1], 3);
  assert.deepEqual(spec.percursos.escada.at(-1), [escada.x + escada.largura / 2, patamar]);
  // Na subida, o percurso passa entre os dois corrimãos.
  for (const edge of [escada.x + 0.04, escada.x + escada.largura - 0.04])
    blocks.push([edge - 0.028, patamar - lance, 0.056, lance]);
  let min = Infinity;
  for (const route of Object.values(spec.percursos)) {
    for (let i = 1; i < route.length; i++) {
      const [x, y] = route[i - 1],
        [u, v] = route[i];
      assert.ok(x === u || y === v);
      const segment = [Math.min(x, u), Math.min(y, v), Math.abs(x - u), Math.abs(y - v)];
      min = Math.min(
        min,
        x,
        u,
        y,
        v,
        spec.largura - Math.max(x, u),
        spec.profundidade - Math.max(y, v),
        distance(segment, axis) - braco.raio,
        distance(segment, host) - radius,
        ...blocks.map((block) => distance(segment, block)),
      );
    }
  }
  assert.ok(min - radius >= 0.1 - 1e-8, 'Folga mínima de 10 cm ao longo do trajeto');
});
