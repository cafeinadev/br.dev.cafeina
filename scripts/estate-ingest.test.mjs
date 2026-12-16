import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { approvals, deliver } from './estate-ingest.mjs';
import { detectTools, sha256 } from './media-ingest.mjs';

const scenes = ['sala-vazia.png', 'sala-decorada.png', 'sala-escritorio.png'];
const png = readFileSync('creative/real-estate/references/sala-virtual-api-0.png');
const lines = scenes.map((name) => sha256(png) + '  ' + name);
test('aprovação exige a lista completa sem duplicatas nem caminhos externos', () => {
  assert.equal(approvals(lines.join('\n')).size, 3);
  assert.throws(() => approvals(lines.slice(1).join('\n')), /Aprove/);
  for (const invalid of [
    lines[0],
    sha256(png) + '  ../sala-vazia.png',
    sha256(png) + '  extra.png',
  ])
    assert.throws(() => approvals([...lines, invalid].join('\n')), /inválida/);
});

const tools = detectTools();
test(
  'entrega somente as cenas aprovadas e recusa alterações antes da escrita',
  {
    skip: tools.ffmpeg && tools.ffmpegWebp ? false : 'requer FFmpeg com libwebp',
  },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'estate-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const list = join(dir, 'aprovados.sha256');
    const output = join(dir, 'out');
    writeFileSync(list, lines.join('\n'));
    for (const file of scenes) writeFileSync(join(dir, file), png);
    writeFileSync(join(dir, 'sala-vazia.jpg'), 'rascunho inválido');
    const args = ['--approved', list, '--in', dir, '--out', output];
    const dry = () => deliver([...args, '--dry-run']);
    assert.deepEqual(
      dry().entries.map((e) => e.source),
      [...scenes].sort(),
    );
    assert.equal(existsSync(output), false);
    const result = deliver(args);
    assert.equal(result.entries.length, 3);
    const snapshot = () => readFileSync(join(output, 'media-manifest.json'));
    const before = snapshot();
    const file = join(dir, scenes[0]);
    writeFileSync(file, readFileSync('creative/real-estate/references/sala-virtual-api-255.png'));
    assert.throws(dry, /alterado após aprovação/);
    assert.throws(() => deliver(args), /alterado após aprovação/);
    rmSync(file);
    assert.throws(dry, /aprovado ausente/);
    assert.deepEqual(snapshot(), before);
  },
);
