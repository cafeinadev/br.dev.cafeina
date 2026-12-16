// media:ingest — converte saídas brutas de IA em WebP responsivo e vídeos leves para o site.
// Uso: npm run media:ingest -- [--in inputs] [--out public/brand/ingest] [--widths 528,960,1344]
//      [--quality 82] [--poster-at 0] [--keep-audio] [--dry-run] [--json]
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, sep, basename, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { createHash } from 'node:crypto';
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, PHOTO_LIMIT, VIDEO_LIMIT } from './media-limits.mjs';
export { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES };
export const DEFAULT_WIDTHS = [528, 960, 1344];
export const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.tif', '.tiff']);
export const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v']);
const QUALITY_STEPS = [0, 8, 16, 24, 32];
const VIDEO_CRF = [24, 28, 32, 36];
const MAX_VIDEO_WIDTH = 1344;

/** Nome de arquivo seguro para URL: minúsculas, sem acentos, palavras separadas por hífen. */
export function slugify(name) {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'midia'
  );
}

/** Larguras a gerar sem ampliar a fonte; uma fonte menor que todas gera só a própria largura. */
export function planWidths(sourceWidth, widths = DEFAULT_WIDTHS) {
  const fit = [...new Set(widths)].filter((w) => w <= sourceWidth).sort((a, b) => a - b);
  return fit.length ? fit : [sourceWidth];
}

export const heightFor = (sourceWidth, sourceHeight, width) =>
  Math.round((sourceHeight * width) / sourceWidth / 2) * 2;

const formatBytes = (bytes) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
    : `${(bytes / 1024).toFixed(1)} KiB`;

/** Snippet pronto para colar: <img> com srcset/sizes, dimensões reais e carga preguiçosa. */
export function imageSnippet({ publicBase, variants, sizes = '(min-width: 960px) 50vw, 100vw' }) {
  const sorted = [...variants].sort((a, b) => a.width - b.width);
  const fallback = sorted.find((v) => v.width >= 960) ?? sorted[sorted.length - 1];
  const srcset = sorted.map((v) => `${publicBase}/${v.file} ${v.width}w`).join(',\n    ');
  return [
    '<!-- Descreva a imagem no alt e identifique na legenda que ela foi gerada com IA (DESIGN.md). -->',
    '<img',
    `  src="${publicBase}/${fallback.file}"`,
    `  srcset="\n    ${srcset}\n  "`,
    `  sizes="${sizes}"`,
    `  width="${fallback.width}"`,
    `  height="${fallback.height}"`,
    '  alt="DESCREVA A IMAGEM"',
    '  loading="lazy"',
    '  decoding="async"',
    '/>',
  ].join('\n');
}

export function videoSnippet({ publicBase, video, poster }) {
  return [
    '<!-- Ofereça um controle de pausa e respeite prefers-reduced-motion (AGENTS.md). -->',
    '<video',
    `  src="${publicBase}/${video.file}"`,
    `  poster="${publicBase}/${poster.file}"`,
    `  width="${video.width}"`,
    `  height="${video.height}"`,
    '  preload="none"',
    '  muted',
    '  playsinline',
    '  controls',
    '></video>',
  ].join('\n');
}

function run(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function hasCommand(cmd, args = ['-version']) {
  try {
    run(cmd, args);
    return true;
  } catch {
    return false;
  }
}

export function detectTools() {
  const ffmpeg = hasCommand('ffmpeg') && hasCommand('ffprobe');
  let encoders = '';
  if (ffmpeg) {
    try {
      encoders = run('ffmpeg', ['-hide_banner', '-encoders']);
    } catch {
      encoders = '';
    }
  }
  return {
    ffmpeg,
    ffmpegWebp: ffmpeg && /\blibwebp\b/.test(encoders),
    x264: ffmpeg && /\blibx264\b/.test(encoders),
    cwebp: hasCommand('cwebp', ['-version']),
  };
}

export function probe(file) {
  const out = run('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:format=duration',
    '-of',
    'json',
    file,
  ]);
  const data = JSON.parse(out);
  const stream = data.streams?.[0] ?? {};
  return {
    width: Number(stream.width),
    height: Number(stream.height),
    duration: Number(data.format?.duration) || 0,
  };
}

function encodeWebp(tools, input, output, width, quality, seek) {
  if (tools.ffmpegWebp) {
    const args = ['-y', '-v', 'error'];
    if (seek !== undefined) args.push('-ss', String(seek));
    args.push(
      '-i',
      input,
      '-frames:v',
      '1',
      '-vf',
      `scale=${width}:-2:flags=lanczos`,
      '-c:v',
      'libwebp',
      '-quality',
      String(quality),
      '-compression_level',
      '6',
      output,
    );
    run('ffmpeg', args);
  } else {
    run('cwebp', [
      '-quiet',
      '-q',
      String(quality),
      '-m',
      '6',
      '-resize',
      String(width),
      '0',
      input,
      '-o',
      output,
    ]);
  }
}

/** Codifica uma largura reduzindo a qualidade até caber no teto de fotos. */
export function encodeWithinCap(tools, input, output, width, quality, seek) {
  let size = 0;
  let used = quality;
  for (const step of QUALITY_STEPS) {
    used = Math.max(40, quality - step);
    encodeWebp(tools, input, output, width, used, seek);
    size = statSync(output).size;
    if (size <= MAX_PHOTO_BYTES) break;
  }
  return { size, quality: used, ok: size <= MAX_PHOTO_BYTES };
}

function encodeVideo(input, output, width, keepAudio) {
  let size = 0;
  let crf = VIDEO_CRF[0];
  for (const value of VIDEO_CRF) {
    crf = value;
    run('ffmpeg', [
      '-y',
      '-v',
      'error',
      '-i',
      input,
      '-vf',
      `scale=${width}:-2:flags=lanczos`,
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      String(crf),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      ...(keepAudio ? ['-c:a', 'aac', '-b:a', '96k'] : ['-an']),
      output,
    ]);
    size = statSync(output).size;
    if (size <= MAX_VIDEO_BYTES) break;
  }
  return { size, crf, ok: size <= MAX_VIDEO_BYTES };
}

export function parseArgs(argv) {
  const opts = {
    input: 'inputs',
    output: 'public/brand/ingest',
    widths: DEFAULT_WIDTHS,
    quality: 82,
    posterAt: 0,
    keepAudio: false,
    dryRun: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const [flag, inline] = arg.split('=', 2);
    const value = () => inline ?? argv[++i];
    if (flag === '--in') opts.input = value();
    else if (flag === '--out') opts.output = value();
    else if (flag === '--widths')
      opts.widths = value()
        .split(',')
        .map((w) => Number(w.trim()))
        .filter((w) => Number.isInteger(w) && w > 0);
    else if (flag === '--quality')
      opts.quality = Math.min(100, Math.max(40, Number(value()) || 82));
    else if (flag === '--poster-at') opts.posterAt = Math.max(0, Number(value()) || 0);
    else if (flag === '--keep-audio') opts.keepAudio = true;
    else if (flag === '--dry-run') opts.dryRun = true;
    else if (flag === '--json') opts.json = true;
    else throw new Error(`Opção desconhecida: ${arg}`);
  }
  if (!opts.widths.length) throw new Error('--widths precisa de ao menos uma largura inteira.');
  return opts;
}

/** Caminho público equivalente ao diretório de saída (public/x → /x). */
export function publicBaseFor(outputDir, root = process.cwd()) {
  const rel = relative(resolve(root, 'public'), resolve(root, outputDir)).split('\\').join('/');
  return rel.startsWith('..') ? `/${relative(root, resolve(root, outputDir))}` : `/${rel}`;
}

const MANIFEST = 'media-manifest.json';
const caps = { photoBytes: MAX_PHOTO_BYTES, videoBytes: MAX_VIDEO_BYTES };
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const outputs = (entry) => (entry.video ? [...entry.variants, entry.video] : entry.variants);
const readManifest = (dir) => JSON.parse(readFileSync(join(dir, MANIFEST), 'utf8'));

function inspect(path) {
  const info = lstatSync(path);
  if (!info.isFile()) throw Error('Arquivo inválido: ' + path);
  const { width, height } = probe(path);
  if (!(width > 0 && height > 0)) throw Error('Dimensões inválidas: ' + path);
  return { width, height, bytes: info.size, sha256: sha256(readFileSync(path)) };
}

function verifyVariant(dir, v) {
  if (!/^[a-z0-9-]+-\d+\.(webp|mp4)$/.test(v.file)) throw Error('Nome inválido: ' + v.file);
  const actual = inspect(join(dir, v.file));
  const limit = v.file.endsWith('.mp4') ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
  if (!v.ok || actual.bytes > limit || Object.keys(actual).some((k) => v[k] !== actual[k]))
    throw Error('Variante inválida: ' + v.file);
}

export function verifyManifest(dir) {
  const manifest = readManifest(dir);
  if (
    !manifest.entries.length ||
    manifest.caps.photoBytes !== MAX_PHOTO_BYTES ||
    manifest.caps.videoBytes !== MAX_VIDEO_BYTES
  )
    throw Error('Manifesto ou limites inválidos: ' + dir);
  const names = new Set([MANIFEST]);
  for (const e of manifest.entries) {
    if (!e.ok || !e.variants.length || (e.kind === 'video') !== Boolean(e.video))
      throw Error('Entrada inválida: ' + e.source);
    for (const v of outputs(e)) {
      if (names.has(v.file)) throw Error('Variante duplicada: ' + v.file);
      names.add(v.file);
      verifyVariant(dir, v);
    }
  }
  for (const name of readdirSync(dir))
    if (!names.has(name)) throw Error('Arquivo fora do manifesto: ' + name);
}

function plan(opts, tools, files) {
  const owners = new Map();
  return files.map((source) => {
    const path = resolve(opts.input, source);
    const ext = extname(source);
    const slug = slugify(basename(source, ext));
    const video = VIDEO_EXT.has(ext.toLowerCase());
    if (video && (!tools.x264 || !tools.ffmpegWebp))
      throw Error('Vídeos exigem libx264 e libwebp.');
    if (!lstatSync(path).isFile()) throw Error('Entrada inválida: ' + source);
    const { width, height, duration } = probe(path);
    if (!(width > 0 && height > 0)) throw Error('Dimensões inválidas: ' + source);
    const inputHash = sha256(readFileSync(path));
    if (opts.approved && opts.approved.get(source) !== inputHash)
      throw Error('Arquivo alterado após aprovação: ' + source);
    const entry = {
      source,
      kind: video ? 'video' : 'image',
      width,
      height,
      bytes: statSync(path).size,
      inputHash,
      ok: true,
    };
    const seek = video ? Math.min(opts.posterAt, Math.max(0, duration - 0.1)) : undefined;
    function target(file, w, params) {
      if (owners.has(file))
        throw Error('Colisão: ' + owners.get(file) + ' e ' + source + ' → ' + file);
      owners.set(file, source);
      // Incremente a versão ao mudar opções fixas dos codificadores.
      const key = sha256(JSON.stringify([1, inputHash, w, params]));
      return { file, width: w, height: heightFor(width, height, w), key };
    }
    entry.variants = planWidths(width, opts.widths).map((w) =>
      target(slug + (video ? '-poster' : '') + '-' + w + '.webp', w, [
        'webp',
        tools.ffmpegWebp,
        opts.quality,
        QUALITY_STEPS,
        seek,
        MAX_PHOTO_BYTES,
      ]),
    );
    if (video) {
      const w = Math.min(width, MAX_VIDEO_WIDTH);
      entry.video = target(slug + '-' + w + '.mp4', w, [
        'mp4',
        opts.keepAudio,
        VIDEO_CRF,
        MAX_VIDEO_BYTES,
      ]);
    }
    return { entry, path, seek };
  });
}

function reusable(dir, variant) {
  try {
    verifyVariant(dir, variant);
    return true;
  } catch {
    // Um cache ausente ou inválido é regenerado a partir do original.
    return false;
  }
}

function renderBatch(jobs, opts, tools, stage, old) {
  for (const { entry, path, seek } of jobs) {
    for (const v of outputs(entry)) {
      const dest = join(stage, v.file);
      const previous = old.get(v.file);
      if (previous?.key === v.key && reusable(opts.output, previous)) {
        copyFileSync(join(opts.output, v.file), dest);
        Object.assign(v, previous);
        continue;
      }
      const encoded =
        v === entry.video
          ? encodeVideo(path, dest, v.width, opts.keepAudio)
          : encodeWithinCap(tools, path, dest, v.width, opts.quality, seek);
      if (!encoded.ok) throw Error('Acima do teto: ' + v.file);
      const actual = inspect(dest);
      if (actual.width !== v.width) throw Error('Largura inválida: ' + v.file);
      Object.assign(
        v,
        actual,
        { ok: true },
        v === entry.video ? { crf: encoded.crf } : { quality: encoded.quality },
      );
    }
    if (sha256(readFileSync(path)) !== entry.inputHash)
      throw Error('Entrada alterada durante a conversão: ' + entry.source);
  }
}

export function ingest(opts, tools = detectTools(), log = console.log) {
  if (!tools.ffmpeg || !(tools.ffmpegWebp || tools.cwebp))
    throw Error('Instale FFmpeg, ffprobe e um codificador WebP.');
  const input = resolve(opts.input),
    output = resolve(opts.output);
  if (
    !opts.output ||
    output === dirname(output) ||
    input === output ||
    input.startsWith(output + sep)
  )
    throw Error('Separe a entrada do destino.');
  const files = readdirSync(input)
    .filter((name) => {
      if (opts.approved && !opts.approved.has(name)) return false;
      const ext = extname(name).toLowerCase();
      return IMAGE_EXT.has(ext) || VIDEO_EXT.has(ext);
    })
    .sort();
  if (opts.approved && files.length !== opts.approved.size)
    throw Error('Arquivo aprovado ausente.');
  const jobs = plan(opts, tools, files);
  const entries = jobs.map((j) => j.entry);
  const publicBase = publicBaseFor(output);
  const manifest = { generatedAt: new Date().toISOString(), publicBase, caps, entries };
  function snippets() {
    for (const e of entries) {
      const poster = e.variants.find((v) => v.width >= 960) ?? e.variants.at(-1);
      e.snippet = e.video
        ? videoSnippet({ publicBase, video: e.video, poster })
        : imageSnippet({ publicBase, variants: e.variants });
    }
  }
  if (opts.dryRun) snippets();
  if (!jobs.length) return manifest;
  const old = new Map();
  if (existsSync(output)) {
    if (!lstatSync(output).isDirectory()) throw Error('Destino inválido: ' + output);
    if (existsSync(join(output, MANIFEST))) {
      if (!lstatSync(join(output, MANIFEST)).isFile()) throw Error('Manifesto inválido');
      for (const e of readManifest(output).entries) {
        if (!files.includes(e.source))
          throw Error('Lote incompleto. Fonte anterior ausente: ' + e.source);
        for (const v of outputs(e)) old.set(v.file, v);
      }
    }
    for (const name of readdirSync(output)) {
      if ((name !== MANIFEST && !old.has(name)) || !lstatSync(join(output, name)).isFile())
        throw Error('Destino contém arquivo não gerenciado: ' + name);
    }
  }
  if (!opts.dryRun) {
    mkdirSync(dirname(output), { recursive: true });
    const temp = output + '.ingest-tmp';
    // mkdir exclusivo impede duas conversões simultâneas no mesmo destino.
    mkdirSync(temp);
    const stage = join(temp, 'next'),
      backup = join(temp, 'previous');
    let retainBackup = false;
    try {
      mkdirSync(stage);
      renderBatch(jobs, opts, tools, stage, old);
      snippets();
      writeFileSync(join(stage, MANIFEST), JSON.stringify(manifest, null, 2) + '\n');
      verifyManifest(stage);
      if (existsSync(output)) renameSync(output, backup);
      try {
        renameSync(stage, output);
      } catch (error) {
        if (existsSync(backup)) {
          retainBackup = true;
          renameSync(backup, output);
          retainBackup = false;
        }
        throw error;
      }
    } finally {
      if (!retainBackup) rmSync(temp, { recursive: true, force: true });
    }
  }
  if (!opts.json)
    for (const e of entries) {
      log(`\n✓ ${e.source} · ${e.width} × ${e.height} · ${formatBytes(e.bytes)}`);
      for (const v of outputs(e))
        log(
          `  · ${v.file} · ${opts.dryRun ? 'dry-run' : formatBytes(v.bytes) + ' / ' + (v === e.video ? VIDEO_LIMIT : PHOTO_LIMIT)}`,
        );
      log('\n' + e.snippet);
    }
  return manifest;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const manifest = ingest(opts);
    if (opts.json) console.log(JSON.stringify(manifest, null, 2));
    const failed = manifest.entries.filter((e) => !e.ok);
    if (!manifest.entries.length) {
      console.log(`Nenhuma imagem ou vídeo em ${opts.input}/.`);
    } else if (!opts.json) {
      console.log(
        `\n${manifest.entries.length - failed.length}/${manifest.entries.length} arquivos dentro dos tetos (fotos ≤ ${PHOTO_LIMIT}, vídeos ≤ ${VIDEO_LIMIT})${
          opts.dryRun
            ? ' · dry-run, nada foi gravado'
            : ` · manifesto em ${opts.output}/media-manifest.json`
        }.`,
      );
    }
    if (failed.length) {
      console.error(`Acima do teto: ${failed.map((e) => e.source).join(', ')}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`media:ingest: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
