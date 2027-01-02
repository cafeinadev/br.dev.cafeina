import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPutArgs,
  expectedKey,
  loadAiModelsManifest,
  loadModelsManifest,
  loadVideosManifest,
  validateAiModelsManifest,
  validateModelsManifest,
  validateVideosManifest,
  verifyVideoResponse,
} from './media-upload.mjs';

test('manifesto R2 de vídeos é válido e bate com os arquivos locais', () => {
  const manifest = loadVideosManifest();
  const errors = validateVideosManifest(manifest);
  assert.deepEqual(errors, []);
  assert.equal(manifest.bucket, 'cafeina-media');
  assert.equal(manifest.publicOrigin, 'https://media.cafeina.dev.br');
  assert.equal(manifest.videos.length, 15);
  for (const video of manifest.videos) {
    assert.equal(video.key, expectedKey(video));
    assert.equal(video.url, `${manifest.publicOrigin}/${video.key}`);
  }
});

test('buildPutArgs gera comando wrangler fixado com cache imutável e --remote', () => {
  const manifest = loadVideosManifest();
  const video = manifest.videos[0];
  const args = buildPutArgs(manifest, video);
  assert.deepEqual(args.slice(0, 5), ['--no-install', 'wrangler', 'r2', 'object', 'put']);
  assert.ok(args.includes(`${manifest.bucket}/${video.key}`));
  assert.ok(args.includes(manifest.cacheControl));
  assert.ok(args.includes('video/mp4'));
  assert.ok(args.includes('--remote'));
});

test('validateVideosManifest recusa hash divergente, URL sem HTTPS e sobra local no modo r2', () => {
  const base = loadVideosManifest();
  const badHash = structuredClone(base);
  badHash.videos[0].sha256 = '0'.repeat(64);
  assert.ok(validateVideosManifest(badHash).some((e) => e.includes('sha256') || e.includes('key')));

  const badOrigin = structuredClone(base);
  badOrigin.publicOrigin = 'http://media.cafeina.dev.br';
  assert.ok(validateVideosManifest(badOrigin).some((e) => e.includes('HTTPS')));

  const badCache = structuredClone(base);
  badCache.cacheControl = 'public, max-age=3600';
  assert.ok(validateVideosManifest(badCache).some((e) => e.includes('immutable')));

  const missingLocal = structuredClone(base);
  missingLocal.videos[0].hosted = 'local';
  assert.ok(validateVideosManifest(missingLocal).some((e) => e.includes('ausente')));

  const heavyShort = structuredClone(base);
  heavyShort.videos[0].bytes = 2 * 1024 * 1024 + 1;
  assert.ok(validateVideosManifest(heavyShort).some((e) => e.includes('acima do teto')));

  const heavyFilm = structuredClone(base);
  const film = heavyFilm.videos.find((v) => v.id === 'ela-e-indie-540');
  film.bytes = film.durationSeconds * 60 * 1024 + 1;
  assert.ok(validateVideosManifest(heavyFilm).some((e) => e.includes('acima do teto')));

  const leftover = structuredClone(base);
  leftover.videos[0].hosted = 'r2';
  leftover.videos[0].localPath = 'package.json';
  assert.ok(validateVideosManifest(leftover).some((e) => e.includes('ainda existe')));
});

test('verifyVideoResponse aceita 206 com Range, immutable e CORS e recusa falhas', () => {
  const manifest = loadVideosManifest();
  const video = manifest.videos[0];
  const okRes = new Response('mp', {
    status: 206,
    headers: {
      'content-type': 'video/mp4',
      'cache-control': 'public, max-age=31536000, immutable',
      'accept-ranges': 'bytes',
      'access-control-allow-origin': 'https://lab.cafeina.dev.br',
    },
  });
  assert.deepEqual(verifyVideoResponse(video, okRes), []);

  const badRes = new Response('', {
    status: 404,
    headers: { 'content-type': 'text/plain' },
  });
  const errs = verifyVideoResponse(video, badRes);
  assert.ok(errs.some((e) => e.includes('404')));
  assert.ok(errs.some((e) => e.includes('content-type')));
  assert.ok(errs.some((e) => e.includes('immutable')));
  assert.ok(errs.some((e) => e.includes('CORS')));
});

test('manifesto de modelos USDZ usa a mesma validação, com chave e tipo próprios (#209)', () => {
  const { publicOrigin, ...manifest } = loadVideosManifest();
  const { models } = loadModelsManifest();
  // Hash, bytes e chave valem mesmo quando os arquivos já saíram do disco.
  const hosted = models.map((model) => ({ ...model, hosted: 'r2', localPath: 'ausente.usdz' }));
  assert.deepEqual(validateModelsManifest({ models: hosted }, publicOrigin), []);
  assert.equal(models.length, 11);
  for (const model of models) {
    assert.equal(model.key, `models/${model.id}.${model.sha256.slice(0, 12)}.usdz`);
    const args = buildPutArgs(manifest, model);
    assert.ok(args.includes('model/vnd.usdz+zip'));
    assert.ok(args.includes(manifest.cacheControl));
  }
  const bad = (change) =>
    validateModelsManifest({ models: [{ ...hosted[0], ...change }] }, publicOrigin).join(' ');
  assert.match(bad({ bytes: 8 * 1024 * 1024 + 1 }), /acima do teto/);
  assert.match(bad({ contentType: 'video/mp4' }), /contentType/);
  assert.match(bad({ sizeMetres: null }), /tamanho em metros/);
  assert.match(bad({ hosted: 'local' }), /arquivo local ausente/);
  const response = new Response('', { headers: { 'content-type': 'video/mp4' } });
  assert.ok(verifyVideoResponse(hosted[0], response).some((e) => e.includes('content-type')));
});

test('modelo de IA do navegador exige licença comercial, origem fixada e teto próprio (#211)', () => {
  const { publicOrigin } = loadVideosManifest();
  const { models } = loadAiModelsManifest();
  const hosted = models.map((model) => ({ ...model, hosted: 'r2', localPath: 'ausente.bin' }));
  assert.deepEqual(validateAiModelsManifest({ models: hosted }, publicOrigin), []);
  for (const model of models)
    assert.equal(model.key, `models/${model.id}.${model.sha256.slice(0, 12)}.bin`);
  const bad = (change) =>
    validateAiModelsManifest({ models: [{ ...hosted[0], ...change }] }, publicOrigin).join(' ');
  const { source } = hosted[0];
  assert.match(bad({ source: { ...source, license: 'CC-BY-NC-4.0' } }), /licença fora da lista/);
  assert.match(bad({ source: { ...source, revision: 'main' } }), /revisão/);
  assert.match(bad({ bytes: 32 * 1024 * 1024 + 1 }), /acima do teto/);
});
