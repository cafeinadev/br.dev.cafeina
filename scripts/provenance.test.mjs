import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DEPTH_MANIFEST,
  MODEL_MANIFEST,
  ROOT,
  assertNoSecrets,
  compareGlbDescriptors,
  compareManifest,
  compareRgba,
  describeGlb,
  loadLock,
  parseRequirements,
  parseWebpSize,
  verifyManifest,
  verifyTrackedFiles,
} from './provenance.mjs';

const lock = loadLock();
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('parseWebpSize lê VP8, VP8L e VP8X sem decodificar', () => {
  const depth = readJson(DEPTH_MANIFEST);
  for (const output of depth.outputs) {
    const size = parseWebpSize(readFileSync(join(ROOT, 'apps/lab/media/depth', output.file)));
    assert.deepEqual(size, { width: output.width, height: output.height });
  }
  assert.throws(() => parseWebpSize(Buffer.from('não é webp')), /WebP inválido/);
});

test('parseRequirements exige versão fixa e hash SHA-256 em cada dependência', () => {
  const pins = parseRequirements(
    [
      'torch==2.16.0 \\',
      `    --hash=sha256:${'a'.repeat(64)} \\`,
      `    --hash=sha256:${'b'.repeat(64)}`,
      '',
    ].join('\n'),
  );
  assert.deepEqual(pins, { torch: '2.16.0' });
  assert.throws(() => parseRequirements('torch==2.16.0'), /sem hash SHA-256/);
  assert.throws(
    () => parseRequirements(`torch>=2.16 --hash=sha256:${'a'.repeat(64)}`),
    /sem versão fixa/,
  );
  assert.throws(() => parseRequirements('-r outro.txt'), /Opção inesperada/);
  const actual = parseRequirements(
    readFileSync(join(ROOT, 'scripts/depth/requirements.txt'), 'utf8'),
  );
  for (const name of [
    'torch',
    'diffusers',
    'transformers',
    'onnxruntime',
    'numpy',
    'opencv-python-headless',
    'pillow',
  ]) {
    assert.match(actual[name], /^\d/);
  }
});

test('assertNoSecrets recusa credenciais, chaves sensíveis e caminhos absolutos', () => {
  assert.doesNotThrow(() =>
    assertNoSecrets({ model: { repo: 'org/nome', revision: 'a'.repeat(40) } }),
  );
  assert.throws(() => assertNoSecrets({ note: `hf_${'x'.repeat(30)}` }), /credencial/);
  assert.throws(
    () => assertNoSecrets({ note: 'sk-abcdefghijklmnopqrstuvwxyz012345' }),
    /credencial/,
  );
  assert.throws(() => assertNoSecrets({ apiKey: 'vazio' }), /Chave sensível/);
  assert.throws(() => assertNoSecrets({ accessToken: 'vazio' }), /Chave sensível/);
  assert.throws(() => assertNoSecrets({ note: '/Users/thiago/modelo.onnx' }), /Caminho absoluto/);
});

test('describeGlb e compareGlbDescriptors preservam estrutura e toleram 1 mm na caixa', () => {
  const manifest = readJson(MODEL_MANIFEST);
  const output = manifest.outputs.find((item) => item.file === 'caneca.glb');
  const geometry = describeGlb(readFileSync(join(ROOT, 'apps/lab/media/caneca.glb')));
  assert.deepEqual(geometry, output.geometry);
  assert.ok(geometry.triangles > 0 && geometry.nodeCount > 0);
  assert.equal(geometry.extensionsUsed.includes('EXT_meshopt_compression'), true);

  const within = structuredClone(geometry);
  within.bounds.max[0] += 0.0005;
  const ok = compareGlbDescriptors(within, geometry, lock.tolerance.glb);
  assert.equal(ok.ok, true);
  assert.ok(ok.maxBoundsDelta <= 0.001);

  const moved = structuredClone(geometry);
  moved.bounds.max[0] += 0.01;
  assert.equal(compareGlbDescriptors(moved, geometry, lock.tolerance.glb).ok, false);

  const changed = structuredClone(geometry);
  changed.triangles += 1;
  const failed = compareGlbDescriptors(changed, geometry, lock.tolerance.glb);
  assert.equal(failed.ok, false);
  assert.match(failed.errors.join(' '), /triangles divergente/);
});

test('compareRgba aplica os limites de média, p99 e pixels alterados', () => {
  const base = new Uint8Array(16 * 4).fill(100);
  const exact = compareRgba(base, base, lock.tolerance.webp);
  assert.equal(exact.ok, true);
  assert.equal(exact.meanAbs, 0);
  assert.equal(exact.p99Abs, 0);

  const slight = new Uint8Array(base);
  slight[0] += 5;
  const tolerated = compareRgba(base, slight, lock.tolerance.webp);
  assert.equal(tolerated.ok, true);
  assert.equal(tolerated.changedPixelRatio, 0);

  const changed = new Uint8Array(base);
  changed[0] += 20;
  assert.equal(compareRgba(base, changed, lock.tolerance.webp).ok, false);
  assert.equal(compareRgba(base, base.slice(0, 8), lock.tolerance.webp).ok, false);
});

test('manifestos reais validam offline, sem pesos nem credenciais', () => {
  const depth = verifyManifest(DEPTH_MANIFEST, { checkGit: false, lock });
  assert.equal(depth.pipeline, 'depth-layers');
  assert.equal(depth.outputs, 15);
  assert.equal(depth.models, 7);
  const model = verifyManifest(MODEL_MANIFEST, { checkGit: false, lock });
  assert.equal(model.pipeline, 'model-build');
  assert.equal(model.outputs, 35);
  assert.equal(model.inputs, 13);
  assert.ok(verifyTrackedFiles(ROOT, lock) > 0);
});

function copyDepthFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'provenance-depth-'));
  const files = [
    '.gitignore',
    'scripts/pipelines.lock.json',
    'scripts/depth/depth_layers.py',
    'scripts/depth/requirements.txt',
    'scripts/depth/sources.json',
    'apps/lab/media/luz-de-estudio-poster.webp',
    'apps/lab/media/industrial/bravo-wide.webp',
    'apps/lab/media/portraits/environmental.webp',
  ];
  for (const file of files) {
    cpSync(join(ROOT, file), join(dir, file), { recursive: true });
  }
  cpSync(join(ROOT, 'apps/lab/media/depth'), join(dir, 'apps/lab/media/depth'), {
    recursive: true,
  });
  return dir;
}

test('verifyManifest detecta saída, fonte e entrada adulteradas', () => {
  const dir = copyDepthFixture();
  try {
    const manifestPath = join(dir, 'apps/lab/media/depth/manifest.json');
    const summary = verifyManifest(manifestPath, { root: dir, checkGit: false, lock });
    assert.equal(summary.outputs, 15);

    const outputPath = join(dir, 'apps/lab/media/depth/luz-bg.webp');
    const original = readFileSync(outputPath);
    const tampered = Buffer.from(original);
    tampered[tampered.length - 1] ^= 0xff;
    writeFileSync(outputPath, tampered);
    assert.throws(
      () => verifyManifest(manifestPath, { root: dir, checkGit: false, lock }),
      /SHA-256 divergente/,
    );
    writeFileSync(outputPath, original);

    const scriptPath = join(dir, 'scripts/depth/depth_layers.py');
    writeFileSync(scriptPath, `${readFileSync(scriptPath, 'utf8')}\n# mudou\n`);
    assert.throws(
      () => verifyManifest(manifestPath, { root: dir, checkGit: false, lock }),
      /mudou depois do manifesto/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('verifyManifest recusa caminhos absolutos e chaves sensíveis no manifesto', () => {
  const dir = copyDepthFixture();
  try {
    const manifestPath = join(dir, 'apps/lab/media/depth/manifest.json');
    const manifest = readJson(manifestPath);
    manifest.inputs[0].note = '/Users/thiago/foto.webp';
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(
      () => verifyManifest(manifestPath, { root: dir, checkGit: false, lock }),
      /Caminho absoluto/,
    );

    manifest.inputs[0].note = 'ok';
    manifest.extra = { accessToken: 'valor' };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    assert.throws(
      () => verifyManifest(manifestPath, { root: dir, checkGit: false, lock }),
      /Chave sensível/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('compareManifest confirma hash exato e acusa divergência em saída determinística', () => {
  const manifest = readJson(MODEL_MANIFEST);
  const dir = mkdtempSync(join(tmpdir(), 'provenance-compare-'));
  try {
    for (const output of manifest.outputs) {
      copyFileSync(join(ROOT, 'apps/lab/media', output.file), join(dir, output.file));
    }
    const exact = compareManifest(MODEL_MANIFEST, dir, { lock });
    assert.equal(exact.ok, true);
    assert.ok(exact.results.every((result) => result.status === 'exact'));

    const target = join(dir, 'caneca.glb');
    writeFileSync(target, Buffer.concat([readFileSync(target), Buffer.from([0])]));
    const failed = compareManifest(MODEL_MANIFEST, dir, { lock });
    assert.equal(failed.ok, false);
    const caneca = failed.results.find((result) => result.file === 'caneca.glb');
    assert.equal(caneca.status, 'fail');
    assert.match(caneca.reason, /hash divergente/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lock fixa Python 3.13, Blender, FFmpeg, gltfpack e tolerâncias', () => {
  assert.match(lock.tools.depth.python, /^3\.13\./);
  assert.equal(lock.tools.depth.requirements, 'scripts/depth/requirements.txt');
  assert.equal(lock.tools.depth.sources, 'scripts/depth/sources.json');
  assert.equal(lock.tools.blender.version, '5.3.1');
  assert.equal(lock.tools.ffmpeg.version, '9.0.2');
  assert.equal(lock.tools.gltfpack.version, '1.3.0');
  assert.equal(lock.tools.basisu.version, '2.50.0');
  assert.ok(lock.tolerance.webp.changedPixelRatioMax <= 0.01);
  assert.ok(lock.tolerance.glb.boundsAbsMax <= 0.001);
});

test('model-build --manifest-only refaz o manifesto sem Blender e sem mudar o conteúdo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'provenance-model-'));
  try {
    const manifest = readJson(MODEL_MANIFEST);
    for (const output of manifest.outputs) {
      copyFileSync(join(ROOT, 'apps', 'lab', 'media', output.file), join(dir, output.file));
    }
    copyFileSync(MODEL_MANIFEST, join(dir, 'model-manifest.json'));
    execFileSync(process.execPath, ['scripts/model-build.mjs', '--manifest-only', '--out', dir], {
      cwd: ROOT,
      env: { ...process.env, BLENDER: '/blender-ausente' },
      stdio: 'pipe',
    });
    const rewritten = readJson(join(dir, 'model-manifest.json'));
    const strip = ({ generatedAt, ...rest }) => rest;
    assert.deepEqual(strip(rewritten), strip(manifest));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('atlas da maquete, prédio e estúdio incluem KTX2 com mipmaps e codec apropriado', () => {
  for (const file of ['estudio.glb', 'moveis.glb', 'predio.glb']) {
    const glb = readFileSync(join(ROOT, 'apps/lab/media', file));
    const end = 20 + glb.readUInt32LE(12);
    const json = JSON.parse(glb.subarray(20, end));
    assert.ok(json.extensionsRequired.includes('KHR_texture_basisu'));
    assert.ok(!json.extensionsUsed.includes('EXT_texture_webp'));
    assert.ok(json.images.length);
    for (const { name, mimeType, bufferView } of json.images) {
      assert.equal(mimeType, 'image/ktx2');
      const view = json.bufferViews[bufferView];
      const start = end + 8 + view.byteOffset;
      const ktx = glb.subarray(start, start + view.byteLength);
      assert.equal(ktx.subarray(0, 12).toString('hex'), 'ab4b5458203230bb0d0a1a0a');
      const size = Math.max(ktx.readUInt32LE(20), ktx.readUInt32LE(24));
      assert.equal(ktx.readUInt32LE(40), Math.log2(size) + 1);
      const dfd = ktx.readUInt32LE(48);
      // KHR_DF_MODEL_UASTC / KHR_DF_MODEL_ETC1S.
      assert.equal(ktx[dfd + 12], /^(luz-|normal|terreno$)/.test(name) ? 166 : 163);
    }
  }
});
