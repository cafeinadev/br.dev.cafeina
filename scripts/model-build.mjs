// model:build — pipeline Blender → glTF → meshopt → apps/lab/media (2.9 / #71, procedência #120).
// Uso: npm run model:build            (usa `blender` do PATH ou BLENDER=/caminho/blender)
//      BLENDER_PYTHON=python3 npm run model:build   (módulo bpy do PyPI, sem interface)
//      node scripts/model-build.mjs --out <pasta>   (reprodução em ambiente limpo)
//      node scripts/model-build.mjs --manifest-only (só reescreve o manifesto, sem Blender)
// Gera caneca.glb, caneca-conica.glb e copo-termico.glb (comprimidos com gltfpack -cc, EXT_meshopt_compression), o pôster
// caneca-poster.webp e os quadros narrativa-<cena>.webp do storyboard da narrativa de
// rolagem (#73), todos renderizados no Cycles a partir do próprio modelo.
// Escreve também model-manifest.json com versões das ferramentas, hashes das entradas e
// saídas, dimensões, parâmetros, semente e a política de determinismo do scripts/pipelines.lock.json.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoutes } from './routes.mjs';
import { describeGlb, loadLock, parseWebpSize, sha256Buffer, sha256File } from './provenance.mjs';

export const MAX_MODEL_BYTES = loadRoutes().bundles.modelBytes;
export const MAX_POSTER_BYTES = 90 * 1024;

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} precisa de um valor.`);
  return resolve(value);
}

const OUT_DIR = argValue('--out') ?? resolve('apps/lab/media');
const ROOT = resolve('.');
const SCRIPT = resolve('scripts/blender/caneca.py');
const STUDIO_SCRIPT = resolve('scripts/blender/estudio.py');
const CONICA_SCRIPT = resolve('scripts/blender/caneca_conica.py');
const TERMICO_SCRIPT = resolve('scripts/blender/copo_termico.py');
const GLTFPACK = resolve('node_modules/.bin/gltfpack');
const LOCK = loadLock();
const MANIFEST_PATH = join(OUT_DIR, 'model-manifest.json');
// --manifest-only reescreve o manifesto a partir das saídas que já existem, mantendo as versões
// das ferramentas e os parâmetros da última geração. Serve para mudanças que não alteram as
// saídas (um comentário neste script, por exemplo). Se uma entrada ou um gerador mudou de
// verdade, rode o pipeline inteiro: este modo não regenera nada.
const MANIFEST_ONLY = process.argv.includes('--manifest-only');

// Modelos locais: os geradores Blender são a fonte versionada do produto 3D (revisão = SHA-256).
const MODELS = [
  ['caneca', 'gerador 3D e pôster da caneca', 'scripts/blender/caneca.py'],
  ['estudio', 'estúdio 3D navegável', 'scripts/blender/estudio.py'],
  ['caneca-conica', 'caneca cônica de sublimação', 'scripts/blender/caneca_conica.py'],
  ['copo-termico', 'copo térmico', 'scripts/blender/copo_termico.py'],
  ['web-prep', 'recorte de faces ocultas', 'scripts/blender/web_prep.py'],
].map(([id, role, source]) => {
  const buffer = readFileSync(join(ROOT, source));
  const sha256 = sha256Buffer(buffer);
  return {
    id,
    role,
    license: 'projeto Cafeína Dev (código do repositório)',
    source,
    revision: sha256,
    sha256,
    bytes: buffer.length,
  };
});

// Entradas de marca e roteiro lidas pelos scripts do Blender.
const INPUTS = [
  {
    path: 'public/brand/logos/simbolo-amarelo.svg',
    license: 'projeto Cafeína Dev (marca)',
    note: 'emblema extrudado na caneca e no estúdio',
  },
  {
    path: 'public/brand/logos/vertical-principal.png',
    license: 'projeto Cafeína Dev (marca)',
    note: 'estampa da caneca cônica e gravação do copo térmico',
  },
  {
    path: 'apps/lab/scroll-narrative-shots.json',
    license: 'projeto Cafeína Dev (roteiro da narrativa)',
    note: 'câmera, luz, acabamento e enquadramento dos quadros',
  },
].map((input) => {
  const buffer = readFileSync(join(ROOT, input.path));
  return {
    ...input,
    bytes: buffer.length,
    sha256: sha256Buffer(buffer),
  };
});

// O hash exato é conferido onde a saída se repete byte a byte. O estúdio importa a caneca bruta
// e passa por mais etapas (import, web_prep, gltfpack -kn): a ordem dos dados no GLB e o ruído do
// pôster podem mudar entre execuções, mas a geometria não (mesmos nós, materiais, contagens e
// extensões, caixa dentro de 1 mm). Por isso ele usa a tolerância geométrica/visual do lock (#120).
const TOLERANCE_OUTPUTS = new Set(['estudio.glb', 'estudio-poster.webp']);

const work = MANIFEST_ONLY ? '' : mkdtempSync(join(tmpdir(), 'cafeina-model-'));
const rawGlb = join(work, 'caneca.glb');
const posterPng = join(work, 'caneca-poster.png');
const storyboard = join(work, 'storyboard');
const rawStudio = join(work, 'estudio.glb');
const studioPng = join(work, 'estudio-poster.png');
const rawConica = join(work, 'caneca-conica.glb');
const rawTermico = join(work, 'copo-termico.glb');
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options });
const capture = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' });

function blenderVersion() {
  if (process.env.BLENDER_PYTHON) {
    return capture(process.env.BLENDER_PYTHON, [
      '-c',
      'import bpy; print(bpy.app.version_string)',
    ]).trim();
  }
  const output = capture(process.env.BLENDER || 'blender', ['--version']);
  const match = output.match(/Blender\s+(\d+\.\d+(?:\.\d+)?)/);
  if (!match) throw new Error('Não foi possível ler a versão do Blender.');
  return match[1];
}

function ffmpegVersion() {
  const output = capture('ffmpeg', ['-version']);
  const match = output.match(/^ffmpeg version (\S+)/m);
  if (!match) throw new Error('Não foi possível ler a versão do FFmpeg.');
  return match[1];
}

const tools = MANIFEST_ONLY
  ? null
  : {
      blender: blenderVersion(),
      gltfpack: JSON.parse(readFileSync(resolve('node_modules/gltfpack/package.json'), 'utf8'))
        .version,
      ffmpeg: ffmpegVersion(),
      node: process.version,
      platform: `${process.platform}-${process.arch}`,
    };

if (MANIFEST_ONLY) {
  rewriteManifest();
} else
  try {
    if (process.env.BLENDER_PYTHON) {
      run(process.env.BLENDER_PYTHON, [SCRIPT, rawGlb, posterPng, '--storyboard', storyboard]);
    } else {
      run(process.env.BLENDER || 'blender', [
        '-b',
        '-P',
        SCRIPT,
        '--',
        rawGlb,
        posterPng,
        '--storyboard',
        storyboard,
      ]);
    }

    // Estúdio virtual (#74): importa a caneca bruta e monta os pedestais com os projetos.
    if (process.env.BLENDER_PYTHON) {
      run(process.env.BLENDER_PYTHON, [STUDIO_SCRIPT, rawGlb, rawStudio, studioPng]);
    } else {
      run(process.env.BLENDER || 'blender', [
        '-b',
        '-P',
        STUDIO_SCRIPT,
        '--',
        rawGlb,
        rawStudio,
        studioPng,
      ]);
    }

    // Caneca cônica de sublimação e copo térmico: outras opções do Produto 3D, com a estampa
    // e a gravação em WebP.
    for (const [script, out] of [
      [CONICA_SCRIPT, rawConica],
      [TERMICO_SCRIPT, rawTermico],
    ]) {
      if (process.env.BLENDER_PYTHON) {
        run(process.env.BLENDER_PYTHON, [script, out]);
      } else {
        run(process.env.BLENDER || 'blender', ['-b', '-P', script, '--', out]);
      }
    }

    mkdirSync(OUT_DIR, { recursive: true });
    // -kn mantém os nós obj-<id> que o visualizador do estúdio procura.
    const gltfOutputs = [
      { file: 'caneca.glb', raw: rawGlb, options: ['-cc'], role: 'caneca de cerâmica' },
      {
        file: 'estudio.glb',
        raw: rawStudio,
        options: ['-cc', '-kn'],
        role: 'estúdio 3D navegável',
      },
      { file: 'caneca-conica.glb', raw: rawConica, options: ['-cc'], role: 'caneca cônica' },
      { file: 'copo-termico.glb', raw: rawTermico, options: ['-cc'], role: 'copo térmico' },
    ];
    for (const item of gltfOutputs) {
      item.path = join(OUT_DIR, item.file);
      run(GLTFPACK, ['-i', item.raw, '-o', item.path, ...item.options]);
    }
    const glb = gltfOutputs[0].path;
    const studioGlb = gltfOutputs[1].path;
    const conicaGlb = gltfOutputs[2].path;
    const termicoGlb = gltfOutputs[3].path;

    const webpOutputs = [];
    const toWebp = (
      png,
      file,
      { alpha = false, role, qualityOrder = [82, 74, 66, 58, 50] } = {},
    ) => {
      const webp = join(OUT_DIR, file);
      let bytes = Infinity;
      let quality = qualityOrder.at(-1);
      for (const attempt of qualityOrder) {
        run('ffmpeg', [
          '-v',
          'error',
          '-y',
          '-i',
          png,
          '-c:v',
          'libwebp',
          ...(alpha ? ['-pix_fmt', 'yuva420p'] : []),
          '-quality',
          String(attempt),
          webp,
        ]);
        bytes = statSync(webp).size;
        quality = attempt;
        if (bytes <= MAX_POSTER_BYTES) break;
      }
      if (bytes > MAX_POSTER_BYTES) {
        throw new Error(`${webp} com ${bytes} B passa do teto de ${MAX_POSTER_BYTES} B.`);
      }
      webpOutputs.push({ file, path: webp, role, quality, alpha });
      return bytes;
    };
    // O pôster da caneca tem fundo transparente: o gradiente do palco (#p3d-stage) fica atrás.
    const size = toWebp(posterPng, 'caneca-poster.webp', {
      alpha: true,
      role: 'pôster da caneca',
    });
    toWebp(studioPng, 'estudio-poster.webp', { role: 'pôster do estúdio' });
    const frames = readdirSync(storyboard)
      .filter((file) => file.endsWith('.png'))
      .sort();
    for (const frame of frames) {
      const id = frame.replace(/\.png$/, '');
      toWebp(join(storyboard, frame), `${id}.webp`, { role: `quadro do storyboard (${id})` });
    }

    const glbSize = statSync(glb).size;
    for (const item of gltfOutputs) {
      const bytes = statSync(item.path).size;
      if (bytes > MAX_MODEL_BYTES) {
        throw new Error(`${item.path} com ${bytes} B passa do teto de ${MAX_MODEL_BYTES} B.`);
      }
    }

    buildManifest(tools, gltfOutputs, webpOutputs);

    console.log(
      `✓ caneca.glb ${(glbSize / 1024).toFixed(1)} KiB · caneca-poster.webp ${(size / 1024).toFixed(1)} KiB · estudio.glb ${(statSync(studioGlb).size / 1024).toFixed(1)} KiB · caneca-conica.glb ${(statSync(conicaGlb).size / 1024).toFixed(1)} KiB · copo-termico.glb ${(statSync(termicoGlb).size / 1024).toFixed(1)} KiB · ${frames.length} quadros de storyboard · manifesto ${join(OUT_DIR, 'model-manifest.json')}`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

function readJsonShots(path) {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')).shots.map((shot) => shot.id);
}

function writeManifest(path, manifest) {
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Monta e grava model-manifest.json a partir das saídas em OUT_DIR. */
function buildManifest(tools, gltfOutputs, webpOutputs) {
  const outputs = [];
  for (const item of gltfOutputs) {
    const buffer = readFileSync(item.path);
    outputs.push({
      file: item.file,
      kind: 'glb',
      role: item.role,
      bytes: buffer.length,
      sha256: sha256Buffer(buffer),
      determinism: TOLERANCE_OUTPUTS.has(item.file) ? 'tolerance' : 'hash',
      parameters: { gltfpack: item.options },
      geometry: describeGlb(buffer),
    });
  }
  for (const item of webpOutputs) {
    const buffer = readFileSync(item.path);
    const { width, height } = parseWebpSize(buffer);
    outputs.push({
      file: item.file,
      kind: 'webp',
      role: item.role,
      width,
      height,
      bytes: buffer.length,
      sha256: sha256Buffer(buffer),
      determinism: TOLERANCE_OUTPUTS.has(item.file) ? 'tolerance' : 'hash',
      parameters: { codec: 'libwebp', quality: item.quality, alpha: item.alpha },
    });
  }
  outputs.sort((a, b) => a.file.localeCompare(b.file));

  const manifest = {
    schemaVersion: 1,
    pipeline: {
      name: 'model-build',
      script: 'scripts/model-build.mjs',
      sha256: sha256File(resolve('scripts/model-build.mjs')),
    },
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    tools,
    determinism: {
      policy:
        'hash SHA-256 exato quando o output marca determinism=hash; os demais usam a tolerância geométrica/visual do lock',
      exactHashOutputs: outputs
        .filter((output) => output.determinism === 'hash')
        .map((output) => output.file)
        .sort(),
      tolerance: LOCK.tolerance,
      toleranceSource: 'scripts/pipelines.lock.json',
    },
    models: MODELS,
    inputs: INPUTS,
    parameters: {
      seed: 0,
      cycles: {
        device: 'CPU',
        seed: 0,
        useAnimatedSeed: false,
        useDenoising: true,
        canecaPosterSamples: 48,
        studioPosterSamples: 64,
        storyboardSamples: 48,
        canecaPosterResolution: [1280, 720],
        studioPosterResolution: [1280, 720],
        storyboardResolution: [960, 540],
        viewTransform: 'Khronos PBR Neutral',
      },
      gltf: {
        exportFormat: 'GLB',
        exportYUp: true,
        exportApply: true,
        exportTexcoords: false,
        exportAnimations: false,
        gltfpackOptions: {
          default: ['-cc'],
          estudio: ['-cc', '-kn'],
        },
      },
      webp: {
        codec: 'libwebp',
        qualities: [82, 74, 66, 58, 50],
        maxPosterBytes: MAX_POSTER_BYTES,
        alphaPixelFormat: 'yuva420p',
      },
      storyboardShots: readJsonShots('apps/lab/scroll-narrative-shots.json'),
    },
    outputs,
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeManifest(MANIFEST_PATH, manifest);
}

/** --manifest-only: refaz hashes, entradas e geradores sem rodar Blender, gltfpack nem FFmpeg. */
function rewriteManifest() {
  let previous;
  try {
    previous = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    throw new Error(
      `--manifest-only precisa de um ${MANIFEST_PATH} anterior (versões e parâmetros).`,
    );
  }
  const byKind = (kind) => previous.outputs.filter((output) => output.kind === kind);
  const gltfOutputs = byKind('glb').map((output) => ({
    file: output.file,
    path: join(OUT_DIR, output.file),
    role: output.role,
    options: output.parameters.gltfpack,
  }));
  const webpOutputs = byKind('webp').map((output) => ({
    file: output.file,
    path: join(OUT_DIR, output.file),
    role: output.role,
    quality: output.parameters.quality,
    alpha: output.parameters.alpha,
  }));
  buildManifest(previous.tools, gltfOutputs, webpOutputs);
  console.log(`✓ manifesto reescrito sem regenerar as saídas: ${MANIFEST_PATH}`);
}
