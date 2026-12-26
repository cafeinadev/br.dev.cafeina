import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { cutArgs, SHARED, validate, videoTokens } from './video.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const HOME = resolve(ROOT, 'creative/video');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const projects = readdirSync(HOME).filter((name) => existsSync(resolve(HOME, name, 'index.html')));

test('o comando recusa nome inválido, reservado, repetido ou inexistente', () => {
  assert.equal(validate('novo', 'reel-verao', false), null);
  assert.equal(validate('render', 'reel-lab', true), null);
  assert.match(validate('publicar', 'reel-lab', true), /Comando desconhecido/);
  for (const slug of [undefined, '', '../fora', 'Reel', 'reel_lab', 'a--b'])
    assert.match(validate('novo', slug, false), /letras minúsculas/);
  assert.match(validate('novo', 'modelo', true), /reservado/);
  assert.match(validate('novo', 'reel-lab', true), /já existe/);
  assert.match(validate('render', 'nada', false), /não existe/);
});

test('os tokens do vídeo usam as fontes copiadas para o projeto', () => {
  const css = videoTokens(read('src/shared/tokens.css'));
  assert.ok(!css.includes('/brand/fonts/'));
  for (const [, file] of css.matchAll(/url\('([^']+)'\)/g))
    assert.ok(SHARED[`marca/${file}`], `${file} não é copiado para o projeto`);
});

test('tudo o que é copiado para os projetos existe no repositório', () => {
  for (const source of Object.values(SHARED)) assert.ok(existsSync(resolve(ROOT, source)), source);
});

test('o corte de um trecho não leva o som do original', () => {
  const args = cutArgs({ inicio: 18.2, duracao: 3.2 }, 'a.mp4', 'b.mp4');
  assert.ok(args.includes('-an'));
  assert.deepEqual(args.slice(3, 7), ['-ss', '18.2', '-t', '3.2']);
});

test('o HyperFrames tem versão fixa e fica fora dos sites', () => {
  const { dependencies } = JSON.parse(read('creative/video/package.json'));
  assert.match(dependencies.hyperframes, /^\d+\.\d+\.\d+$/);
  const lock = JSON.parse(read('creative/video/package-lock.json'));
  assert.equal(lock.packages['node_modules/hyperframes'].version, dependencies.hyperframes);
  for (const file of ['package.json', 'apps/lab/package.json', 'package-lock.json'])
    assert.ok(!read(file).includes('"hyperframes"'), `${file} não pode depender do HyperFrames`);
});

test('nenhum vídeo ou áudio de creative/video está no Git', () => {
  const files = execFileSync('git', ['ls-files', 'creative/video'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.doesNotMatch(files, /\.(mp4|mov|webm|wav|mp3|riv|wasm)$/m);
});

test('cada projeto registra a própria timeline e usa só arquivos declarados', () => {
  assert.ok(projects.includes('modelo') && projects.includes('reel-lab'));
  for (const project of projects) {
    const html = read(`creative/video/${project}/index.html`).replace(/<!--[\s\S]*?-->/g, '');
    const id = html.match(/data-composition-id="([^"]+)"/)[1];
    assert.ok(
      html.includes(`__timelines.${id} =`) || html.includes(`__timelines['${id}'] =`),
      `${project}: timeline ${id} não registrada`,
    );
    const media = JSON.parse(read(`creative/video/${project}/midia.json`));
    const declared = [
      ...media.gravados,
      ...media.trechos.map((item) => item.arquivo),
      ...media.gerados.map((item) => item.arquivo),
    ];
    for (const [, path] of html.matchAll(/(?:src|href)="assets\/([^"]+)"/g)) {
      const known = path.startsWith('planos/')
        ? declared.includes(path.slice('planos/'.length))
        : path === 'marca/tokens.css' || Boolean(SHARED[path]);
      assert.ok(known, `${project}: ${path} não está em midia.json nem nos arquivos comuns`);
    }
  }
});
