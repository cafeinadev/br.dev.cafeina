import assert from 'node:assert/strict';
import childProcess, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import {
  copyFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  verifyManifest,
  MAX_PHOTO_BYTES,
  MAX_VIDEO_BYTES,
  detectTools,
  heightFor,
  imageSnippet,
  ingest,
  parseArgs,
  planWidths,
  publicBaseFor,
  slugify,
} from './media-ingest.mjs';

test('slugify removes accents and punctuation', () => {
  assert.equal(slugify('Retrato Outono Profundo — Versão 2'), 'retrato-outono-profundo-versao-2');
  assert.equal(slugify('###'), 'midia');
});

test('planWidths never upscales and keeps the source width when it is smaller', () => {
  assert.deepEqual(planWidths(2048), [528, 960, 1344]);
  assert.deepEqual(planWidths(1000), [528, 960]);
  assert.deepEqual(planWidths(400), [400]);
  assert.equal(heightFor(1600, 1000, 528), 330);
});

test('parseArgs reads widths, quality and paths', () => {
  const opts = parseArgs([
    '--in',
    'raw',
    '--out=public/brand/x',
    '--widths',
    '320,640',
    '--quality',
    '30',
  ]);
  assert.equal(opts.input, 'raw');
  assert.equal(opts.output, 'public/brand/x');
  assert.deepEqual(opts.widths, [320, 640]);
  assert.equal(opts.quality, 40);
  assert.throws(() => parseArgs(['--nope']), /desconhecida/);
  assert.equal(publicBaseFor('public/brand/ingest', '/repo'), '/brand/ingest');
});

test('imageSnippet lists every width with real dimensions', () => {
  const html = imageSnippet({
    publicBase: '/brand/ingest',
    variants: [
      { file: 'a-1344.webp', width: 1344, height: 840 },
      { file: 'a-528.webp', width: 528, height: 330 },
      { file: 'a-960.webp', width: 960, height: 600 },
    ],
  });
  assert.match(html, /\/brand\/ingest\/a-528\.webp 528w,\n {4}\/brand\/ingest\/a-960\.webp 960w/);
  assert.match(html, /src="\/brand\/ingest\/a-960\.webp"/);
  assert.match(html, /width="960"\n {2}height="600"/);
  assert.match(html, /loading="lazy"/);
});

const tools = detectTools();
const mediaOptions = {
  skip:
    !tools.ffmpeg || !tools.ffmpegWebp || !tools.x264
      ? 'ffmpeg com libwebp e libx264 ausente'
      : false,
};
if (mediaOptions.skip && process.env.CI) throw Error('CI exige FFmpeg com libwebp e libx264');
test('ingest converts a raw still and a raw video within the caps', mediaOptions, () => {
  const dir = mkdtempSync(join(tmpdir(), 'media-ingest-'));
  try {
    const input = join(dir, 'inputs');
    const output = join(dir, 'public', 'brand', 'ingest');
    execFileSync('mkdir', ['-p', input]);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1600x1000',
      '-frames:v',
      '1',
      join(input, 'Produto Âmbar.png'),
    ]);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1920x1080:rate=24:duration=2',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      join(input, 'filme.mp4'),
    ]);

    const logs = [];
    const manifest = ingest({ ...parseArgs(['--in', input, '--out', output]) }, tools, (l) =>
      logs.push(l),
    );
    assert.equal(manifest.entries.length, 2);

    const video = manifest.entries.find((e) => e.kind === 'video');
    assert.equal(video.video.file, 'filme-1344.mp4');
    assert.ok(statSync(join(output, 'filme-1344.mp4')).size <= MAX_VIDEO_BYTES);
    assert.ok(existsSync(join(output, 'filme-poster-960.webp')));
    assert.match(video.snippet, /poster="[^"]*filme-poster-960\.webp"/);

    const still = manifest.entries.find((e) => e.kind === 'image');
    assert.deepEqual(
      still.variants.map((v) => v.file),
      ['produto-ambar-528.webp', 'produto-ambar-960.webp', 'produto-ambar-1344.webp'],
    );
    for (const v of still.variants) {
      assert.ok(v.bytes <= MAX_PHOTO_BYTES, `${v.file} ${v.bytes}`);
      const real = JSON.parse(
        execFileSync(
          'ffprobe',
          [
            '-v',
            'error',
            '-show_entries',
            'stream=width,height',
            '-of',
            'json',
            join(output, v.file),
          ],
          { encoding: 'utf8' },
        ),
      ).streams[0];
      assert.equal(real.width, v.width);
      assert.equal(real.height, v.height);
    }
    const saved = JSON.parse(readFileSync(join(output, 'media-manifest.json'), 'utf8'));
    assert.equal(saved.entries.length, 2);
    assert.ok(logs.some((l) => l.includes('1600 × 1000')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input'),
    output = join(dir, 'out');
  mkdirSync(input);
  const source = join(input, 'cafe.png');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=256x144',
    '-frames:v',
    '1',
    source,
  ]);
  const opts = parseArgs(['--in', input, '--out', output, '--widths', '64,128', '--json']);
  const run = (extra = {}) => ingest({ ...opts, ...extra }, tools);
  const snapshot = () =>
    readdirSync(output)
      .sort()
      .map((f) => [f, readFileSync(join(output, f))]);
  return { input, output, source, run, snapshot };
}

test('planeja colisões de acentos e pôsteres também no dry-run', mediaOptions, (t) => {
  const { input, output, source, run } = fixture(t);
  const accent = join(input, 'Café.png');
  copyFileSync(source, accent);
  for (const dryRun of [true, false])
    assert.throws(() => run({ dryRun }), /Colisão: .*cafe-64.webp/);
  rmSync(accent);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    source,
    '-c:v',
    'libx264',
    join(input, 'filme.mp4'),
  ]);
  copyFileSync(source, join(input, 'filme-poster.png'));
  for (const dryRun of [true, false])
    assert.throws(() => run({ dryRun }), /Colisão: .*filme-poster-64.webp/);
  assert.equal(existsSync(output), false);
});

test(
  'confere hash, tamanho, dimensões e arquivos ausentes antes de reutilizar',
  mediaOptions,
  (t) => {
    const { output, run, source } = fixture(t);
    const initial = run().entries[0];
    const file = join(output, initial.variants[0].file);
    const manifest = join(output, 'media-manifest.json');
    const original = readFileSync(file);
    const corrupted = Buffer.from(original);
    corrupted[corrupted.length - 1] ^= 1;
    writeFileSync(file, corrupted);
    assert.throws(() => verifyManifest(output));
    run();
    assert.deepEqual(readFileSync(file), original);
    rmSync(file);
    assert.throws(() => verifyManifest(output));
    run();
    for (const field of ['height', 'width', 'bytes']) {
      const m = JSON.parse(readFileSync(manifest));
      m.entries[0].variants[0][field]++;
      writeFileSync(manifest, JSON.stringify(m));
      assert.throws(() => verifyManifest(output), /inválida/);
      run();
    }
    verifyManifest(output);
    assert.notEqual(run({ quality: 50 }).entries[0].variants[0].key, initial.variants[0].key);
    execFileSync('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=red:size=256x144',
      '-frames:v',
      '1',
      source,
    ]);
    assert.notEqual(run().entries[0].variants[0].key, initial.variants[0].key);
  },
);

test(
  'reutiliza sem codificar e mantém lote e manifesto quando o segundo encode falha',
  mediaOptions,
  (t) => {
    const { output, run, snapshot } = fixture(t);
    run();
    const exec = childProcess.execFileSync;
    let encodes = 0;
    // Mantém o FFmpeg real e força uma opção inválida apenas na segunda conversão.
    const spy = t.mock.method(childProcess, 'execFileSync', (cmd, args, opts) => {
      if (cmd === 'ffmpeg' && ++encodes === 2)
        return exec(cmd, ['-opcao-inexistente-cafeina', ...args], opts);
      return exec(cmd, args, opts);
    });
    syncBuiltinESMExports();
    t.after(() => {
      spy.mock.restore();
      syncBuiltinESMExports();
    });
    run();
    assert.equal(encodes, 0);
    const before = snapshot();
    assert.throws(() => run({ quality: 60 }), /opcao-inexistente-cafeina/);
    assert.equal(encodes, 2);
    assert.deepEqual(snapshot(), before);
    assert.equal(existsSync(output + '.ingest-tmp'), false);
  },
);
