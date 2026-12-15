// media:ingest — converte saídas brutas de IA em WebP responsivo e vídeos leves para o site.
// Uso: npm run media:ingest -- [--in inputs] [--out public/brand/ingest] [--widths 528,960,1344]
//      [--quality 82] [--poster-at 0] [--keep-audio] [--dry-run] [--json]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_PHOTO_BYTES = 90 * 1024;
export const MAX_VIDEO_BYTES = 2 * 1024 * 1024;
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

export function ingest(opts, tools = detectTools(), log = console.log) {
  if (!tools.ffmpeg) {
    throw new Error(
      'ffmpeg e ffprobe são obrigatórios (ex.: brew install ffmpeg ou apt install ffmpeg).',
    );
  }
  if (!tools.ffmpegWebp && !tools.cwebp) {
    throw new Error('Nenhum codificador WebP: instale ffmpeg com libwebp ou o cwebp.');
  }
  const inputDir = resolve(opts.input);
  if (!existsSync(inputDir)) throw new Error(`Pasta de entrada não encontrada: ${opts.input}`);
  const outputDir = resolve(opts.output);
  const publicBase = publicBaseFor(opts.output);
  const files = readdirSync(inputDir)
    .filter(
      (f) => IMAGE_EXT.has(extname(f).toLowerCase()) || VIDEO_EXT.has(extname(f).toLowerCase()),
    )
    .sort();
  if (!opts.dryRun) mkdirSync(outputDir, { recursive: true });

  const entries = [];
  for (const file of files) {
    const input = join(inputDir, file);
    const ext = extname(file).toLowerCase();
    const slug = slugify(basename(file, extname(file)));
    const meta = probe(input);
    const isVideo = VIDEO_EXT.has(ext);
    const entry = {
      source: file,
      kind: isVideo ? 'video' : 'image',
      width: meta.width,
      height: meta.height,
      bytes: statSync(input).size,
      variants: [],
      ok: true,
    };

    if (isVideo && !tools.ffmpegWebp) {
      throw new Error('Pôsteres de vídeo precisam do ffmpeg com libwebp.');
    }
    const widths = planWidths(meta.width, opts.widths);
    for (const width of widths) {
      const name = `${slug}${isVideo ? '-poster' : ''}-${width}.webp`;
      const variant = { file: name, width, height: heightFor(meta.width, meta.height, width) };
      if (!opts.dryRun) {
        const result = encodeWithinCap(
          tools,
          input,
          join(outputDir, name),
          width,
          opts.quality,
          isVideo ? Math.min(opts.posterAt, Math.max(0, meta.duration - 0.1)) : undefined,
        );
        Object.assign(variant, { bytes: result.size, quality: result.quality, ok: result.ok });
        entry.ok &&= result.ok;
      }
      entry.variants.push(variant);
    }

    if (isVideo) {
      if (!tools.x264)
        throw new Error('O ffmpeg instalado não tem libx264 para recodificar vídeos.');
      const width = Math.min(meta.width, MAX_VIDEO_WIDTH);
      const video = {
        file: `${slug}-${width}.mp4`,
        width,
        height: heightFor(meta.width, meta.height, width),
      };
      if (!opts.dryRun) {
        const result = encodeVideo(input, join(outputDir, video.file), width, opts.keepAudio);
        Object.assign(video, { bytes: result.size, crf: result.crf, ok: result.ok });
        entry.ok &&= result.ok;
      }
      entry.video = video;
      const poster = entry.variants.find((v) => v.width >= 960) ?? entry.variants.at(-1);
      entry.snippet = videoSnippet({ publicBase, video, poster });
    } else {
      entry.snippet = imageSnippet({ publicBase, variants: entry.variants });
    }
    entries.push(entry);

    if (!opts.json) {
      log(
        `\n${entry.ok ? '✓' : '✗'} ${file} · ${meta.width} × ${meta.height} · ${formatBytes(entry.bytes)}`,
      );
      for (const v of [...entry.variants, ...(entry.video ? [entry.video] : [])]) {
        const cap = v.file.endsWith('.mp4') ? MAX_VIDEO_BYTES : MAX_PHOTO_BYTES;
        const weight =
          v.bytes === undefined
            ? 'dry-run'
            : `${formatBytes(v.bytes)} / ${formatBytes(cap)}${v.quality ? ` · q${v.quality}` : ''}${v.crf ? ` · crf ${v.crf}` : ''}`;
        const mark = v.ok === false ? '✗' : '·';
        log(`  ${mark} ${v.file} · ${v.width} × ${v.height} · ${weight}`);
      }
      log(`\n${entry.snippet}`);
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    publicBase,
    caps: { photoBytes: MAX_PHOTO_BYTES, videoBytes: MAX_VIDEO_BYTES },
    entries,
  };
  if (!opts.dryRun && entries.length) {
    writeFileSync(join(outputDir, 'media-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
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
        `\n${manifest.entries.length - failed.length}/${manifest.entries.length} arquivos dentro dos tetos (fotos ≤ 90 KiB, vídeos ≤ 2 MiB)${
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
