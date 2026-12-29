// Campo do Texto SDF (#67): a imagem de scripts/sdf/text_sdf.py bate com o que o shader declara.
// O shader em si é conferido em scripts/shader-source.test.mjs e no E2E.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { SDF_TEXT } from '../apps/lab/sdf-studio-shaders.ts';

test('o campo do texto bate com as dimensões declaradas e é leve', () => {
  const png = readFileSync('apps/lab/media/sdf-text.png');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [SDF_TEXT.width, SDF_TEXT.height]);
  const script = readFileSync('scripts/sdf/text_sdf.py', 'utf8');
  assert.match(script, new RegExp(`SPREAD = ${SDF_TEXT.spread}\\b`));
  assert.ok(statSync('apps/lab/media/sdf-text.png').size < 40 * 1024);
});
