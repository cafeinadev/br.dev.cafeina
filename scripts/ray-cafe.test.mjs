// Campo de distância do café (#ray-cafe): o arquivo do Blender abre no decodificador do navegador
// e descreve quatro sólidos inteiros, com distâncias que o ray marching pode seguir sem furar.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { decodeField } from '../apps/lab/ray-cafe-field.ts';
import { describeSdf } from './provenance.mjs';

const file = readFileSync('apps/lab/media/cafe-formas.sdf');
const { redoma } = JSON.parse(readFileSync('creative/3d/blueprint.json', 'utf8'));
const bytes = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length);
const { size: n, channels } = await decodeField(bytes(file));

test('o arquivo tem uma forma por canal, no tamanho do blueprint', () => {
  assert.equal(n, redoma.campo.voxels);
  assert.equal(channels.length, redoma.formas.length);
  assert.deepEqual(describeSdf(file), {
    size: n,
    channels: channels.length,
    step: redoma.campo.passo,
    rawBytes: 12 + channels.length * n ** 3 * 2,
  });
});

test('o gzip já aberto pelo servidor também serve, e lixo é recusado', async () => {
  const open = await decodeField(bytes(gunzipSync(file)));
  assert.deepEqual(open.channels[3].slice(0, 500), channels[3].slice(0, 500));
  await assert.rejects(decodeField(new ArrayBuffer(64)), /inválido/);
});

test('cada forma é um sólido solto da borda, com distância que cresce no máximo 1 para 1', () => {
  const cell = 2 / (n - 1);
  channels.forEach((field, c) => {
    const name = redoma.formas[c];
    let inside = 0;
    let edge = Infinity;
    let slope = 0;
    for (let z = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const i = x + n * (y + n * z);
          const d = field[i];
          if (d < 0) inside++;
          if ([x, y, z].some((v) => v === 0 || v === n - 1)) edge = Math.min(edge, d);
          if (x) slope = Math.max(slope, Math.abs(d - field[i - 1]) / cell);
          if (y) slope = Math.max(slope, Math.abs(d - field[i - n]) / cell);
          if (z) slope = Math.max(slope, Math.abs(d - field[i - n * n]) / cell);
        }
    const volume = inside * cell ** 3;
    assert.ok(volume > 0.1 && volume < 2, `${name}: volume ${volume.toFixed(2)}`);
    assert.ok(edge > 0.1, `${name}: encosta na borda (${edge.toFixed(2)})`);
    assert.ok(slope < 1.05, `${name}: inclinação ${slope.toFixed(3)}`);
  });
});
