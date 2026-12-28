// media:upload — gerencia e publica vídeos do Creative Lab no Cloudflare R2 (#194).
// Uso:
//   npm run media:upload -- --check          # valida manifesto e hashes offline
//   npm run media:upload -- --dry-run        # mostra os comandos wrangler sem publicar
//   npm run media:upload -- --only <id>      # filtra um vídeo específico
//   npm run media:upload -- --verify         # testa HTTP Range, Cache-Control e CORS em produção
//   npm run media:upload                     # envia para o R2 (--remote) usando wrangler fixado
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { maxHostedVideoBytes } from './media-limits.mjs';

const ROOT = resolve(import.meta.dirname, '..');
export const VIDEOS_MANIFEST = resolve(ROOT, 'apps/lab/media/videos.json');
const LAB_ORIGIN = 'https://lab.cafeina.dev.br';
const SHA256_RE = /^[a-f0-9]{64}$/;
const ID_RE = /^[a-z0-9-]+$/;

export function loadVideosManifest(filePath = VIDEOS_MANIFEST) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function expectedKey(video) {
  return `videos/${video.id}.${video.sha256.slice(0, 12)}.mp4`;
}

export function validateVideosManifest(manifest, root = ROOT) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object') {
    return ['Manifesto de vídeos inválido ou vazio.'];
  }
  if (!/^[a-f0-9]{32}$/.test(manifest.accountId ?? '')) {
    errors.push(`accountId inválido: ${manifest.accountId}`);
  }
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(manifest.bucket ?? '')) {
    errors.push(`Nome de bucket R2 inválido: ${manifest.bucket}`);
  }
  let origin;
  try {
    origin = new URL(manifest.publicOrigin);
    if (
      origin.protocol !== 'https:' ||
      origin.pathname !== '/' ||
      manifest.publicOrigin.endsWith('/')
    ) {
      errors.push(`publicOrigin deve ser HTTPS sem barra final: ${manifest.publicOrigin}`);
    }
  } catch {
    errors.push(`publicOrigin inválido: ${manifest.publicOrigin}`);
  }
  if (!String(manifest.cacheControl ?? '').includes('immutable')) {
    errors.push('cacheControl precisa incluir "immutable" para chaves com hash.');
  }
  if (!Array.isArray(manifest.cors) || manifest.cors.length === 0) {
    errors.push('Configuração CORS do R2 ausente.');
  }
  if (!Array.isArray(manifest.videos) || manifest.videos.length === 0) {
    errors.push('Lista de vídeos vazia.');
    return errors;
  }

  const seenIds = new Set();
  const seenKeys = new Set();
  const seenUrls = new Set();

  for (const video of manifest.videos) {
    const label = video?.id ?? '(sem id)';
    if (!ID_RE.test(video?.id ?? '')) errors.push(`${label}: id inválido.`);
    if (seenIds.has(video.id)) errors.push(`${label}: id duplicado.`);
    seenIds.add(video.id);

    if (!SHA256_RE.test(video.sha256 ?? '')) {
      errors.push(`${label}: sha256 inválido.`);
      continue;
    }
    const key = expectedKey(video);
    if (video.key !== key) {
      errors.push(`${label}: key divergente (esperado ${key}, recebido ${video.key}).`);
    }
    if (seenKeys.has(video.key)) errors.push(`${label}: key duplicada.`);
    seenKeys.add(video.key);

    const url = `${manifest.publicOrigin}/${video.key}`;
    if (video.url !== url) {
      errors.push(`${label}: url divergente (esperado ${url}, recebido ${video.url}).`);
    }
    if (seenUrls.has(video.url)) errors.push(`${label}: url duplicada.`);
    seenUrls.add(video.url);

    if (video.contentType !== 'video/mp4') {
      errors.push(`${label}: contentType inesperado (${video.contentType}).`);
    }
    if (!Number.isInteger(video.bytes) || video.bytes <= 0) {
      errors.push(`${label}: bytes inválido (${video.bytes}).`);
    } else if (video.bytes > maxHostedVideoBytes(video.durationSeconds)) {
      errors.push(
        `${label}: ${video.bytes} bytes, acima do teto de ${maxHostedVideoBytes(video.durationSeconds)} para ${video.durationSeconds} s.`,
      );
    }
    if (!['local', 'r2'].includes(video.hosted)) {
      errors.push(`${label}: hosted inválido (${video.hosted}; use "local" ou "r2").`);
    }

    const absPath = video.localPath ? resolve(root, video.localPath) : '';
    if (video.hosted === 'local') {
      if (!absPath || !existsSync(absPath)) {
        errors.push(`${label}: arquivo local ausente (${video.localPath}).`);
      } else {
        const size = statSync(absPath).size;
        if (size !== video.bytes) {
          errors.push(`${label}: bytes divergentes (disco ${size}, manifesto ${video.bytes}).`);
        }
        const hash = sha256File(absPath);
        if (hash !== video.sha256) {
          errors.push(`${label}: sha256 divergente (disco ${hash}, manifesto ${video.sha256}).`);
        }
      }
    } else if (video.hosted === 'r2' && absPath && existsSync(absPath)) {
      errors.push(
        `${label}: marcado como "r2", mas ainda existe no repositório (${video.localPath}).`,
      );
    }
  }

  return errors;
}

export function buildPutArgs(manifest, video) {
  return [
    '--no-install',
    'wrangler',
    'r2',
    'object',
    'put',
    `${manifest.bucket}/${video.key}`,
    '--file',
    video.localPath,
    '--content-type',
    video.contentType,
    '--cache-control',
    manifest.cacheControl,
    '--remote',
  ];
}

export function verifyVideoResponse(video, response) {
  const errors = [];
  if (![200, 206].includes(response.status)) {
    errors.push(`${video.id}: status HTTP inesperado (${response.status}).`);
  }
  const type = response.headers.get('content-type') ?? '';
  if (!type.toLowerCase().includes('video/mp4')) {
    errors.push(`${video.id}: content-type inesperado (${type || 'ausente'}).`);
  }
  const cache = response.headers.get('cache-control') ?? '';
  if (!cache.toLowerCase().includes('immutable')) {
    errors.push(`${video.id}: cache-control sem immutable (${cache || 'ausente'}).`);
  }
  const ranges = response.headers.get('accept-ranges') ?? '';
  if (response.status === 200 && ranges.toLowerCase() !== 'bytes') {
    errors.push(`${video.id}: servidor não anunciou accept-ranges: bytes.`);
  }
  const allowOrigin = response.headers.get('access-control-allow-origin') ?? '';
  if (!allowOrigin || (allowOrigin !== '*' && allowOrigin !== LAB_ORIGIN)) {
    errors.push(`${video.id}: CORS ausente para ${LAB_ORIGIN} (${allowOrigin || 'ausente'}).`);
  }
  return errors;
}

function parseArgs(argv) {
  const opts = { check: false, dryRun: false, verify: false, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check') opts.check = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--verify') opts.verify = true;
    else if (arg === '--only') {
      opts.only = argv[i + 1] ?? '';
      i += 1;
    } else {
      throw new Error(`Opção desconhecida: ${arg}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = loadVideosManifest();
  const errors = validateVideosManifest(manifest);
  if (errors.length > 0) {
    console.error(`✗ Manifesto R2 inválido:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }

  const selected = opts.only ? manifest.videos.filter((v) => v.id === opts.only) : manifest.videos;
  if (selected.length === 0) {
    console.error(`✗ Vídeo não encontrado: ${opts.only}`);
    process.exit(1);
  }

  if (opts.check) {
    const r2Count = manifest.videos.filter((v) => v.hosted === 'r2').length;
    console.log(
      `✓ vídeos R2 válidos (${manifest.videos.length} entradas, ${r2Count} no R2, ${manifest.videos.length - r2Count} locais)`,
    );
    return;
  }

  if (opts.verify) {
    const verifyErrors = [];
    for (const video of selected) {
      try {
        const res = await fetch(video.url, {
          method: 'GET',
          headers: { Range: 'bytes=0-1', Origin: LAB_ORIGIN },
        });
        verifyErrors.push(...verifyVideoResponse(video, res));
      } catch (err) {
        verifyErrors.push(`${video.id}: falha ao consultar ${video.url} (${err.message}).`);
      }
    }
    if (verifyErrors.length > 0) {
      console.error(`✗ Verificação R2 falhou:\n  - ${verifyErrors.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`✓ ${selected.length} vídeo(s) verificados em ${manifest.publicOrigin}`);
    return;
  }

  if (opts.dryRun) {
    for (const video of selected) {
      console.log(`npx ${buildPutArgs(manifest, video).join(' ')}`);
    }
    return;
  }

  if (!process.env.CLOUDFLARE_API_TOKEN) {
    console.error(
      '✗ Defina CLOUDFLARE_API_TOKEN (com permissão de escrita no R2 da conta ' +
        `${manifest.accountId}) ou use --dry-run / --check.`,
    );
    process.exit(1);
  }

  const env = {
    ...process.env,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || manifest.accountId,
  };
  for (const video of selected) {
    const absPath = resolve(ROOT, video.localPath);
    if (!existsSync(absPath)) {
      console.error(`✗ Arquivo local ausente para upload: ${video.localPath}`);
      process.exit(1);
    }
    console.log(`↑ Enviando ${video.id} -> ${manifest.bucket}/${video.key}`);
    execFileSync('npx', buildPutArgs(manifest, video), { env, stdio: 'inherit' });
  }
  console.log(`✓ Upload concluído. Valide com: npm run media:upload -- --verify`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(`✗ ${err.message}`);
    process.exit(1);
  });
}
