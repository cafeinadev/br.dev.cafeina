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
const presets = JSON.parse(readFileSync('creative/3d/cafeina-studio/presets.json', 'utf8'));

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
test('CS11 · receitas 0.7 aceitam câmeras, horários e chuva do catálogo', () => {
  const noite = load('noite-chuva');
  assert.deepEqual(validate(noite), { rooms: [], cast: [] });
  for (const clima of Object.keys(presets.horarios))
    for (const chuva of ['nenhuma', ...presets.chuva.modos]) validate({ ...noite, clima, chuva });
  for (const camera of Object.keys(presets.cameras)) {
    const vertical = camera === 'bancada';
    const quadro = vertical
      ? { formato: '9:16', resolucao: [1080, 1920] }
      : { formato: '16:9', resolucao: [1920, 1080] };
    validate({ ...noite, camera, ...quadro });
  }
  for (const change of [
    { versao: '0.6' },
    { chuva: true },
    { chuva: 'neve' },
    { clima: 'manha' },
    { camera: 'bancada' },
  ])
    assert.throws(() => validate({ ...noite, ...change }), JSON.stringify(change));
  assert.throws(() => validate({ ...bancada, camera: 'bancada' }), /0\.7/);
});
test('CS11 · o catálogo cobre o esquema e mantém a hora azul como referência', () => {
  const { properties } = JSON.parse(readFileSync(recipes + 'schema.json', 'utf8'));
  const { cafeinaStudio: spec } = JSON.parse(readFileSync('creative/3d/blueprint.json', 'utf8'));
  const { cafeinaStudio: luz } = JSON.parse(readFileSync('apps/lab/studio-lights.json', 'utf8'));
  assert.deepEqual(properties.camera.enum, [
    ...Object.keys(spec.cameras),
    ...Object.keys(presets.cameras),
  ]);
  assert.deepEqual(properties.clima.enum, Object.keys(presets.horarios));
  assert.deepEqual(properties.chuva.enum, ['nenhuma', ...presets.chuva.modos]);
  assert.equal(presets.sensorMm, spec.sensorHorizontalMm);
  const finite = (point) => point.length === 3 && point.every(Number.isFinite);
  for (const [id, cam] of Object.entries(presets.cameras)) {
    const base = cam.blueprint ? spec.cameras[cam.blueprint] : cam;
    assert.ok(finite(base.posicao) && finite(base.alvo) && finite(cam.foco), id);
    assert.ok(cam.fStop > 0 && (cam.blueprint || cam.lenteMm > 0), id);
    // Uma câmera do blueprint não pode ganhar uma segunda posição aqui.
    if (cam.blueprint) assert.ok(!('posicao' in cam || 'alvo' in cam || 'lenteMm' in cam), id);
    const axis = base.alvo.map((v, i) => v - base.posicao[i]);
    const depth = axis.reduce((sum, v, i) => sum + v * (cam.foco[i] - base.posicao[i]), 0);
    assert.ok(depth > 0, id + ': foco atrás da câmera');
  }
  assert.equal(presets.referencia, 'hora-azul');
  const nomes = luz.areas.map((area) => area.name);
  for (const [id, hora] of Object.entries(presets.horarios)) {
    assert.ok(presets.chuva.brilho[id] > 0, id);
    if (id === presets.referencia) {
      assert.equal(hora.perfil, 'cafeinaStudio');
      assert.ok(!('areas' in hora || 'exposicao' in hora || 'ceu' in hora));
      continue;
    }
    assert.ok(Number.isFinite(hora.exposicao) && hora.interior > 0, id);
    assert.deepEqual(Object.keys(hora.emissao).sort(), Object.keys(luz.emission).sort());
    for (const area of Object.keys(hora.areas)) assert.ok(nomes.includes(area), area);
    if (hora.sol) assert.ok(finite(hora.sol.para) && hora.sol.para[2] > 0, id);
  }
});

test('CS12 · acabamento e máscara de objeto só valem na receita 0.8', () => {
  const receita = load('acabamento');
  assert.equal(validate(receita).rooms.length, 8);
  assert.deepEqual(receita.passes, ['Combined', 'Z', 'Normal', 'Objeto']);
  // Os campos novos são opcionais: uma receita antiga sobe de versão sem mudar de cena.
  validate({ ...bancada, versao: '0.8' });
  validate({ ...bancada, acabamento: 'nenhum' });
  for (const change of [
    { versao: '0.7' },
    { versao: '0.7', acabamento: 'nenhum' },
    { versao: '0.7', passes: ['Combined'] },
    { acabamento: 'brilhante' },
    { passes: ['Objeto'] },
  ])
    assert.throws(() => validate({ ...receita, ...change }), JSON.stringify(change));
  assert.throws(() => validate({ ...bancada, acabamento: 'arquitetonico' }), /0\.8/);
  const run = (action, ...options) =>
    spawnSync(
      process.execPath,
      ['scripts/studio.mjs', action, recipes + 'acabamento.json', ...options],
      { encoding: 'utf8', env: { ...process.env, BLENDER: 'ausente' } },
    );
  // --validar e a execução recusam a mesma receita pelo mesmo motivo.
  for (const options of [['--validar'], ['--out', tmpdir()]]) {
    const p = run('export', ...options);
    assert.equal(p.status, 1);
    assert.match(p.stderr, /não vão para o GLB/);
  }
  for (const action of ['build', 'render']) assert.equal(run(action, '--validar').status, 0);
});
test('CS12 · o catálogo de acabamento é completo e não toca na composição', () => {
  const acabamento = JSON.parse(readFileSync('creative/3d/cafeina-studio/acabamento.json', 'utf8'));
  const script = readFileSync('scripts/blender/studio_finish.py', 'utf8');
  const cor = /^#[0-9a-f]{6}$/;
  for (const [nome, material] of Object.entries(acabamento.materiais)) {
    assert.match(nome, /^CS\d\d\./);
    const tipo = acabamento.tipos[material.tipo];
    assert.ok(tipo, nome);
    assert.ok(script.includes(`'${material.tipo}': _`), material.tipo);
    for (const chave of ['claro', 'escuro', 'poro', 'agregado'])
      if (chave in material) assert.match(material[chave], cor, nome);
    // Nenhum relevo de superfície passa de 3 mm.
    const relevo = material.relevoM ?? tipo.relevoM ?? 0;
    assert.ok(relevo >= 0 && relevo <= 0.003, nome);
  }
  // Os presets de CS11 procuram estes materiais pelo nome, e o acabamento não os troca.
  for (const nome of ['CS05.Difusor', 'CS05.Horizonte', 'CS07.panorama', 'CS09.recife.Cais'])
    assert.ok(!(nome in acabamento.materiais), nome);
  for (const apoio of acabamento.apoios) {
    assert.ok(apoio.motivo && apoio.raioM > 0 && apoio.raioM < 0.02, apoio.nome);
    assert.notDeepEqual(apoio.de, apoio.ate);
  }
  const { vedacao } = acabamento;
  assert.ok(vedacao.recuoM > 0 && vedacao.abaM > vedacao.recuoM);
});
