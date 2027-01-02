// Verifica o contrato de luz no doctor, sem exigir Blender ou GPU no CI.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const {
  cafeinaStudio: pilot,
  room,
  floor,
  exposure,
  softboxes,
} = read('apps/lab/studio-lights.json');
const { cafeinaStudio: spec } = read('creative/3d/blueprint.json');

test('CS08 · as cenas anteriores conservam ambiente, exposição e painéis de luz', () => {
  const legacy = JSON.stringify({ room, floor, exposure, softboxes });
  assert.equal(
    createHash('sha256').update(legacy).digest('hex'),
    '1431dbb770c80aa47dac360b603b465ecba48363fb7d0899c2c028fbe2b9c0c4',
  );
});

test('CS08 · cada fonte do blueprint alimenta uma área válida da hora azul', () => {
  const { areas, sky, emission } = pilot;
  const anchors = areas.map((area) => area.at).filter((at) => typeof at === 'string');
  assert.deepEqual(anchors.sort(), Object.keys(spec.luzes).sort());
  assert.equal(new Set(areas.map((area) => area.name)).size, areas.length);
  const color = /^#[\da-f]{6}$/i;
  assert.equal(sky.length, 2);
  for (const tone of sky) assert.match(tone, color);
  assert.ok(Number.isFinite(pilot.exposure));
  for (const key of ['sky', 'bridge', 'strip', 'screens']) assert.ok(emission[key] > 0);
  for (const { name, at, target, size, power, color: tone } of areas) {
    const position = typeof at === 'string' ? spec.luzes[at].posicao : at;
    for (const point of [position, target]) {
      assert.equal(point.length, 3, name);
      assert.ok(point.every(Number.isFinite), name);
    }
    assert.notDeepEqual(position, target, name);
    assert.match(tone, color);
    assert.equal(size.length, 2, name);
    assert.ok(
      [...size, power].every((v) => Number.isFinite(v) && v > 0),
      name,
    );
  }
});
