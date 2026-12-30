// Exportação de MP4 no Lab (#208): o muxer escreve um arquivo que o demuxer do Lab lê de volta com
// as mesmas amostras, com o índice antes dos dados.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { demuxMp4 } from '../apps/lab/mp4-demux.ts';
import { muxMp4 } from '../apps/lab/mp4-mux.ts';

function remux(name) {
  const file = readFileSync(`tests/fixtures/scrub/${name}.mp4`);
  const source = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const track = demuxMp4(source);
  const samples = track.samples.map(({ offset, size, timestamp, key }) => ({
    data: new Uint8Array(source, offset, size),
    timestamp,
    key,
  }));
  const { width, height, description } = track;
  const bytes = muxMp4({
    width,
    height,
    fps: 24,
    description,
    colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
    samples,
  });
  return { track, samples, bytes, result: demuxMp4(bytes.buffer) };
}

for (const name of ['quadros-gop12', 'quadros-bframes'])
  test(`${name}: ida e volta preserva quadros, tempos e keyframes`, () => {
    const { track, samples, bytes, result } = remux(name);
    assert.deepEqual(
      [result.codec, result.width, result.height, result.duration],
      [track.codec, track.width, track.height, track.duration],
    );
    assert.deepEqual(result.description, track.description);
    assert.equal(result.samples.length, samples.length);
    result.samples.forEach((sample, i) => {
      assert.equal(sample.key, samples[i].key);
      assert.ok(Math.abs(sample.timestamp - samples[i].timestamp) <= 1);
      assert.deepEqual(bytes.subarray(sample.offset, sample.offset + sample.size), samples[i].data);
    });
  });

test('faststart: ftyp, moov e mdat nesta ordem, fechando o arquivo', () => {
  const { bytes } = remux('quadros-gop12');
  const view = new DataView(bytes.buffer);
  const order = [];
  let at = 0;
  while (at < bytes.length) {
    order.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
    at += view.getUint32(at);
  }
  assert.deepEqual(order, ['ftyp', 'moov', 'mdat']);
  assert.equal(at, bytes.length);
});

test('recusa vídeo vazio ou que não começa por keyframe', () => {
  const base = { width: 16, height: 16, fps: 60, description: new Uint8Array([1]) };
  assert.throws(() => muxMp4({ ...base, samples: [] }));
  assert.throws(() =>
    muxMp4({ ...base, samples: [{ data: new Uint8Array(4), timestamp: 0, key: false }] }),
  );
});
