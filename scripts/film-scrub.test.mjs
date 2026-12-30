// Quadro a quadro em Film (#205): o demuxer lê o MP4 como o navegador precisa e a janela de quadros
// respeita o orçamento de memória e o sentido da rolagem.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { frameBudget, gopWindow, planCache } from '../apps/lab/frame-window.ts';
import { demuxMp4 } from '../apps/lab/mp4-demux.ts';

const load = (name) => {
  const file = readFileSync(`tests/fixtures/scrub/${name}.mp4`);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
};
const SOURCE = { width: 1280, height: 720 };
const MIB = 1024 * 1024;

test('lê codec, tamanho, duração e um keyframe a cada 12 quadros', () => {
  const buffer = load('quadros-gop12');
  const track = demuxMp4(buffer);
  assert.match(track.codec, /^avc1\.[0-9a-f]{6}$/);
  assert.equal(track.description[0], 1);
  assert.deepEqual([track.width, track.height, track.duration], [256, 144, 8]);
  assert.equal(track.samples.length, 192);
  track.samples.forEach((sample, i) => {
    assert.equal(sample.key, i % 12 === 0);
    assert.ok(Math.abs(sample.timestamp - (i * 1e6) / 24) <= 1);
  });
  // Cada amostra são NAL units com o tamanho em 4 bytes: a soma tem de fechar com a amostra.
  const view = new DataView(buffer);
  for (const { offset, size } of track.samples) {
    let at = offset;
    while (at < offset + size) at += 4 + view.getUint32(at);
    assert.equal(at, offset + size);
  }
});

test('com quadros B, a apresentação começa em 0 e não repete instante', () => {
  const { samples } = demuxMp4(load('quadros-bframes'));
  const times = samples.map(({ timestamp }) => timestamp);
  const sorted = [...times].sort((a, b) => a - b);
  assert.notDeepEqual(times, sorted);
  sorted.forEach((time, i) => assert.ok(Math.abs(time - (i * 1e6) / 24) <= 1));
});

test('recusa arquivo truncado, vazio ou que não é MP4', () => {
  const buffer = load('quadros-gop12');
  for (const bad of [buffer.slice(0, 4000), buffer.slice(0, 20), new ArrayBuffer(0)])
    assert.throws(() => demuxMp4(bad));
  assert.throws(() => demuxMp4(new TextEncoder().encode('<!doctype html><p>404</p>').buffer));
});

test('a janela segue o sentido e não sai do filme', () => {
  assert.deepEqual(gopWindow(5, 1, 5, 16), [5, 6, 4, 7, 8]);
  assert.deepEqual(gopWindow(5, -1, 5, 16), [5, 4, 6, 3, 2]);
  assert.deepEqual(gopWindow(0, -1, 3, 16), [0, 1]);
  assert.deepEqual(gopWindow(15, 1, 3, 16), [15, 14]);
});

test('o cache cabe no orçamento e recusa memória restrita ou GOP longo demais', () => {
  for (const [memory, display] of [
    [undefined, 2000],
    [8, 1280],
    [4, 1080],
    [4, 300],
  ]) {
    const budget = frameBudget(memory);
    const plan = planCache(SOURCE, display, 12, budget);
    assert.ok(plan && plan.gops >= 3);
    assert.ok(plan.width * plan.height * 4 * 12 * plan.gops <= budget * 1.01);
    assert.ok(plan.width <= SOURCE.width && plan.width % 2 === 0 && plan.height % 2 === 0);
  }
  assert.equal(frameBudget(2), 0);
  // O filme do player manual tem um keyframe em 192 quadros: não serve para voltar quadro a quadro.
  assert.equal(planCache(SOURCE, 1280, 192, 128 * MIB), null);
});
