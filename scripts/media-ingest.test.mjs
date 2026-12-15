import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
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
test(
  'ingest converts a raw still and a raw video within the caps',
  {
    skip:
      !tools.ffmpeg || !tools.ffmpegWebp || !tools.x264
        ? 'ffmpeg com libwebp e libx264 ausente'
        : false,
  },
  () => {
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
  },
);
