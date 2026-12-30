// media:upload — gerencia e publica no Cloudflare R2 os vídeos (#194), os modelos USDZ (#209), as
// capturas em Gaussian Splatting (#210) e o modelo de IA que roda no navegador (#211).
// Uso:
//   npm run media:upload -- --check          # valida os manifestos e os hashes offline
//   npm run media:upload -- --dry-run        # mostra os comandos wrangler sem publicar
//   npm run media:upload -- --only <id>      # filtra um vídeo ou modelo
//   npm run media:upload -- --verify         # testa HTTP Range, Cache-Control e CORS em produção
//   npm run media:upload                     # envia para o R2 (--remote) usando wrangler fixado
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  MAX_AI_MODEL_BYTES,
  MAX_AR_MODEL_BYTES,
  MAX_SPLAT_BYTES,
  maxHostedVideoBytes,
} from './media-limits.mjs';

const ROOT = resolve(import.meta.dirname, '..');
export const VIDEOS_MANIFEST = resolve(ROOT, 'apps/lab/media/videos.json');
export const MODELS_MANIFEST = resolve(ROOT, 'apps/lab/media/models.json');
export const SPLATS_MANIFEST = resolve(ROOT, 'apps/lab/media/splats.json');
export const AI_MODELS_MANIFEST = resolve(ROOT, 'apps/lab/media/ai-models.json');
const LAB_ORIGIN = 'https://lab.cafeina.dev.br';
const SHA256_RE = /^[a-f0-9]{64}$/;
const ID_RE = /^[a-z0-9-]+$/;

export function loadVideosManifest(filePath = VIDEOS_MANIFEST) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/** Modelos para realidade aumentada; conta, bucket, cache e CORS são os de videos.json. */
export function loadModelsManifest(filePath = MODELS_MANIFEST) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/** Capturas em Gaussian Splatting, com procedência e licença de cada uma. */
export function loadSplatsManifest(filePath = SPLATS_MANIFEST) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/** Pesos de IA baixados pelo navegador, com a origem e a licença. */
export function loadAiModelsManifest(filePath = AI_MODELS_MANIFEST) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

/** Licenças aceitas para modelo servido ao visitante (SPEC.md). */
const AI_LICENSES = ['Apache-2.0', 'MIT'];

const KINDS = {
  'video/mp4': { folder: 'videos', extension: 'mp4' },
  'model/vnd.usdz+zip': { folder: 'models', extension: 'usdz' },
  // Captura (.cspl) e pesos de IA (.bin) usam o mesmo tipo: a extensão vem do arquivo local.
  'application/octet-stream': { folder: 'models' },
};

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function expectedKey(file) {
  const { folder, extension } = KINDS[file.contentType] ?? KINDS['video/mp4'];
  const suffix = extension ?? extname(file.localPath ?? '').slice(1);
  return `${folder}/${file.id}.${file.sha256.slice(0, 12)}.${suffix}`;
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

  errors.push(
    ...validateFiles(manifest.videos, {
      contentType: 'video/mp4',
      publicOrigin: manifest.publicOrigin,
      maxBytes: (video) => maxHostedVideoBytes(video.durationSeconds),
      root,
    }),
  );
  return errors;
}

export function validateModelsManifest(manifest, publicOrigin, root = ROOT) {
  if (!Array.isArray(manifest?.models) || manifest.models.length === 0) {
    return ['Lista de modelos vazia.'];
  }
  const errors = validateFiles(manifest.models, {
    contentType: 'model/vnd.usdz+zip',
    publicOrigin,
    maxBytes: () => MAX_AR_MODEL_BYTES,
    root,
  });
  for (const { id, sizeMetres } of manifest.models) {
    if (sizeMetres?.length !== 3 || !sizeMetres.every((side) => side > 0)) {
      errors.push(`${id}: tamanho em metros ausente.`);
    }
  }
  return errors;
}

export function validateSplatsManifest(manifest, publicOrigin, root = ROOT) {
  if (!Array.isArray(manifest?.splats) || manifest.splats.length === 0) {
    return ['Lista de capturas vazia.'];
  }
  const errors = validateFiles(manifest.splats, {
    contentType: 'application/octet-stream',
    publicOrigin,
    maxBytes: () => MAX_SPLAT_BYTES,
    root,
  });
  for (const { id, source, license } of manifest.splats) {
    if (!license?.commercialUse || !license.url || !license.attribution) {
      errors.push(`${id}: licença comercial ou crédito ausente.`);
    }
    if (!SHA256_RE.test(source?.sha256 ?? '') || !source.url || !source.author) {
      errors.push(`${id}: origem incompleta.`);
    }
  }
  return errors;
}

export function validateAiModelsManifest(manifest, publicOrigin, root = ROOT) {
  if (!Array.isArray(manifest?.models) || manifest.models.length === 0) {
    return ['Lista de modelos de IA vazia.'];
  }
  const errors = validateFiles(manifest.models, {
    contentType: 'application/octet-stream',
    publicOrigin,
    maxBytes: () => MAX_AI_MODEL_BYTES,
    root,
  });
  for (const { id, source } of manifest.models) {
    if (!AI_LICENSES.includes(source?.license)) {
      errors.push(`${id}: licença fora da lista (${source?.license ?? 'ausente'}).`);
    }
    if (!/^[a-f0-9]{40}$/.test(source?.revision ?? '') || !SHA256_RE.test(source?.sha256 ?? '')) {
      errors.push(`${id}: revisão ou SHA-256 da origem ausente.`);
    }
  }
  return errors;
}

/** Identidade, chave, URL, tipo, bytes e hash de cada arquivo hospedado no R2. */
function validateFiles(files, { contentType, publicOrigin, maxBytes, root }) {
  const errors = [];
  const seenIds = new Set();
  const seenKeys = new Set();
  const seenUrls = new Set();

  for (const file of files) {
    const limit = maxBytes(file);
    const label = file?.id ?? '(sem id)';
    if (!ID_RE.test(file?.id ?? '')) errors.push(`${label}: id inválido.`);
    if (seenIds.has(file.id)) errors.push(`${label}: id duplicado.`);
    seenIds.add(file.id);

    if (!SHA256_RE.test(file.sha256 ?? '')) {
      errors.push(`${label}: sha256 inválido.`);
      continue;
    }
    const key = expectedKey(file);
    if (file.key !== key) {
      errors.push(`${label}: key divergente (esperado ${key}, recebido ${file.key}).`);
    }
    if (seenKeys.has(file.key)) errors.push(`${label}: key duplicada.`);
    seenKeys.add(file.key);

    const url = `${publicOrigin}/${file.key}`;
    if (file.url !== url) {
      errors.push(`${label}: url divergente (esperado ${url}, recebido ${file.url}).`);
    }
    if (seenUrls.has(file.url)) errors.push(`${label}: url duplicada.`);
    seenUrls.add(file.url);

    if (file.contentType !== contentType) {
      errors.push(`${label}: contentType inesperado (${file.contentType}).`);
    }
    if (!Number.isInteger(file.bytes) || file.bytes <= 0) {
      errors.push(`${label}: bytes inválido (${file.bytes}).`);
    } else if (file.bytes > limit) {
      errors.push(
        `${label}: ${file.bytes} bytes, acima do teto de ${limit}${file.durationSeconds ? ` para ${file.durationSeconds} s` : ''}.`,
      );
    }
    if (!['local', 'r2'].includes(file.hosted)) {
      errors.push(`${label}: hosted inválido (${file.hosted}; use "local" ou "r2").`);
    }

    const absPath = file.localPath ? resolve(root, file.localPath) : '';
    if (file.hosted === 'local') {
      if (!absPath || !existsSync(absPath)) {
        errors.push(`${label}: arquivo local ausente (${file.localPath}).`);
      } else {
        const size = statSync(absPath).size;
        if (size !== file.bytes) {
          errors.push(`${label}: bytes divergentes (disco ${size}, manifesto ${file.bytes}).`);
        }
        const hash = sha256File(absPath);
        if (hash !== file.sha256) {
          errors.push(`${label}: sha256 divergente (disco ${hash}, manifesto ${file.sha256}).`);
        }
      }
    } else if (
      file.hosted === 'r2' &&
      absPath &&
      // inputs/ nunca entra no Git, então a cópia de trabalho pode ficar lá.
      !file.localPath.startsWith('inputs/') &&
      existsSync(absPath)
    ) {
      errors.push(
        `${label}: marcado como "r2", mas ainda existe no repositório (${file.localPath}).`,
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
  if (!type.toLowerCase().includes(video.contentType)) {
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
  const { models } = loadModelsManifest();
  const { splats } = loadSplatsManifest();
  const aiModels = loadAiModelsManifest();
  const files = [...manifest.videos, ...models, ...splats, ...aiModels.models];
  const errors = [
    ...validateVideosManifest(manifest),
    ...validateModelsManifest({ models }, manifest.publicOrigin),
    ...validateSplatsManifest({ splats }, manifest.publicOrigin),
    ...validateAiModelsManifest(aiModels, manifest.publicOrigin),
  ];
  if (errors.length > 0) {
    console.error(`✗ Manifesto R2 inválido:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }

  const selected = opts.only ? files.filter((v) => v.id === opts.only) : files;
  if (selected.length === 0) {
    console.error(`✗ Arquivo não encontrado: ${opts.only}`);
    process.exit(1);
  }

  if (opts.check) {
    const r2Count = files.filter((v) => v.hosted === 'r2').length;
    console.log(
      `✓ arquivos R2 válidos (${manifest.videos.length} vídeos, ${models.length} modelos 3D, ${splats.length} captura e ${aiModels.models.length} de IA, ${r2Count} no R2, ${files.length - r2Count} locais)`,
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
    console.log(`✓ ${selected.length} arquivo(s) verificados em ${manifest.publicOrigin}`);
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
