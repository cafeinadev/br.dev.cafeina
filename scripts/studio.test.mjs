import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validate } from './studio.mjs';

const recipes = 'creative/3d/cafeina-studio/receitas/';
const load = (name) => JSON.parse(readFileSync(recipes + name + '.json', 'utf8'));
const bancada = load('bancada');

test('CS15 · as duas receitas passam sem depender do Blender', () => {
  for (const name of ['bancada', 'oficina']) {
    assert.deepEqual(validate(load(name)), { rooms: [], cast: [] });
    const p = spawnSync(
      process.execPath,
      ['scripts/studio.mjs', 'build', recipes + name + '.json', '--validar'],
      { encoding: 'utf8', env: { ...process.env, BLENDER: 'ausente' } },
    );
    assert.equal(p.status, 0, p.stderr);
  }
});
test('CS15 · rejeita esquema, referências e combinações incompatíveis', () => {
  for (const change of [
    { camera: 'D' },
    { formato: '16:9' },
    { resolucao: [1080, 1080] },
    { resolucao: [9, 16] },
    { ambientes: ['cafe', 'cafe'] },
    { ambientes: ['cafe', 'sala'] },
    { objetos: ['CS06.bancada', 'CS06.koar'] },
    { personagens: ['marcador'] },
    { objetos: ['caneca'] },
    { clima: 'sol' },
    { iluminacao: 'lua' },
    { perfil: 'web' },
    { passes: ['Normal'] },
    { passes: ['Combined', 'Z', 'Z'] },
    { versao: 1 },
    { natal: true },
    { pose: 'servir' },
    { desconhecido: true },
  ])
    assert.throws(() => validate({ ...bancada, ...change }), JSON.stringify(change));
  const partial = structuredClone(bancada);
  delete partial.objetos;
  assert.throws(() => validate(partial), /obrigatório/);
});
test('CS15 · falha antes de chamar Blender ou gravar sobre originais', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'origem.json');
  const out = join(dir, 'out');
  const run = (action, path) =>
    spawnSync(process.execPath, ['scripts/studio.mjs', action, file, '--out', path], {
      encoding: 'utf8',
      env: { ...process.env, BLENDER: join(dir, 'ausente') },
    });
  writeFileSync(file, JSON.stringify({ ...bancada, camera: 'inexistente' }));
  for (const action of ['render', 'build', 'export']) {
    const r = run(action, out);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /camera desconhecido.*inexistente/);
    assert(!existsSync(out));
  }
  writeFileSync(file, JSON.stringify(bancada));
  assert.match(run('build', dir).stderr, /vazia/);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), bancada);
  symlinkSync(process.cwd(), out, 'dir');
  assert.match(run('export', join(out, 'falso')).stderr, /fora do repositório/);
});
