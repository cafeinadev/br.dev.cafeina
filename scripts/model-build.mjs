// model:build — pipeline Blender → glTF → meshopt → apps/lab/media (2.9 / #71, procedência #120).
// Uso: npm run model:build            (usa `blender` do PATH ou BLENDER=/caminho/blender)
//      BLENDER_PYTHON=python3 npm run model:build   (módulo bpy do PyPI, sem interface)
//      node scripts/model-build.mjs --out <pasta>   (reprodução em ambiente limpo)
//      node scripts/model-build.mjs --only redoma.glb (só um gerador; as outras saídas ficam como estão)
//      node scripts/model-build.mjs --only cafeina-studio [--bruto <pasta>] (os sete GLBs e quadros
//                                   da CS14; --bruto reaproveita uma pasta já gerada pelo studio_web.py)
//      node scripts/model-build.mjs --manifest-only (só reescreve o manifesto, sem Blender)
// Gera os .glb da lista JOBS (comprimidos com gltfpack -cc, EXT_meshopt_compression), os pôsteres
// caneca-poster.webp, estudio-poster.webp, insolacao-poster.webp, redoma-poster.webp,
// html-vivo-poster.webp e laje-poster.webp, o campo de distância cafe-formas.sdf (#ray-cafe) e os
// quadros narrativa-<cena>.webp do storyboard da narrativa de rolagem (#73), todos renderizados no Cycles a partir do próprio modelo.
// Escreve também model-manifest.json com versões das ferramentas, hashes das entradas e
// saídas, dimensões, parâmetros, semente e a política de determinismo do scripts/pipelines.lock.json.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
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
import { atlasModels, packAtlas, studioModels } from './model-atlas.mjs';
import { addLods } from './model-lods.mjs';
import { loadRoutes } from './routes.mjs';
import {
  describeGlb,
  describeSdf,
  loadLock,
  parseWebpSize,
  sha256Buffer,
  sha256File,
} from './provenance.mjs';

export const MAX_MODEL_BYTES = loadRoutes().bundles.modelBytes;
export const MAX_POSTER_BYTES = 90 * 1024;

function argValue(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} precisa de um valor.`);
  return resolve(value);
}

function argName(name) {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

const ONLY = argName('--only');
const STUDIO_RAW = argValue('--bruto');
const OUT_DIR = argValue('--out') ?? resolve('apps/lab/media');
const ROOT = resolve('.');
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
  ['moveis', 'móveis e pisos da maquete', 'scripts/blender/moveis.py'],
  ['predio', 'prédio do estudo de luz', 'scripts/blender/predio.py'],
  ['redoma', 'redoma e formas do café em ray marching', 'scripts/blender/redoma.py'],
  ['computador', 'computador e teclado do HTML vivo', 'scripts/blender/computador.py'],
  ['laje', 'peças da laje pré-moldada', 'scripts/blender/laje.py'],
  ['lab3d', 'materiais, primitivas, bake e luz comuns', 'scripts/blender/lab3d.py'],
  ['web-prep', 'recorte de faces ocultas', 'scripts/blender/web_prep.py'],
  [
    'studio-web',
    'derivados web do Cafeína Studio: malha, bake e exportação',
    'scripts/blender/studio_web.py',
  ],
  ['studio-pilot', 'montagem e luz do Cafeína Studio', 'scripts/blender/studio_pilot.py'],
  [
    'studio-architecture',
    'arquitetura do Cafeína Studio',
    'scripts/blender/studio_architecture.py',
  ],
  ['studio-backdrop', 'cidade e fundo do Cafeína Studio', 'scripts/blender/studio_backdrop.py'],
  ['studio-volume', 'volumes do Cafeína Studio', 'scripts/blender/studio_volume.py'],
  ['studio-blockout', 'implantação do Cafeína Studio', 'scripts/blender/studio_blockout.py'],
  ['studio-coffee', 'bancada de café do Cafeína Studio', 'scripts/blender/studio_coffee.py'],
  ['studio-workshop', 'oficina do Cafeína Studio', 'scripts/blender/studio_workshop.py'],
  [
    'studio-workshop-rig',
    'braço robótico do Cafeína Studio',
    'scripts/blender/studio_workshop_rig.py',
  ],
  [
    'studio-rooms',
    'desenvolvimento, lounge e mezanino do Cafeína Studio',
    'scripts/blender/studio_rooms.py',
  ],
  ['studio-characters', 'personagens do Cafeína Studio', 'scripts/blender/studio_characters.py'],
  ['studio-presets', 'câmeras e presets do Cafeína Studio', 'scripts/blender/studio_presets.py'],
  ['studio-finish', 'acabamento do Cafeína Studio', 'scripts/blender/studio_finish.py'],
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
    path: 'scripts/model-atlas.mjs',
    license: 'projeto Cafeína Dev (código do repositório)',
    note: 'compressão KTX2 dos atlas após meshopt',
  },
  {
    path: 'scripts/model-lods.mjs',
    license: 'projeto Cafeína Dev (código do repositório)',
    note: 'níveis de detalhe do Cafeína Studio',
  },
  {
    path: 'creative/3d/cafeina-studio/web.json',
    license: 'projeto Cafeína Dev (roteiro da prévia)',
    note: 'ambientes, câmeras da casa, peças e panorâmica do Cafeína Studio',
  },
  {
    path: 'creative/3d/cafeina-studio/presets.json',
    license: 'projeto Cafeína Dev (luz e câmeras)',
    note: 'câmeras e presets de luz do Cafeína Studio',
  },
  {
    path: 'creative/3d/cafeina-studio/acabamento.json',
    license: 'projeto Cafeína Dev (catálogo de acabamento)',
    note: 'acabamento CS12 do Cafeína Studio',
  },
  {
    path: 'creative/3d/cafeina-studio/cs10/catalogo.json',
    license: 'projeto Cafeína Dev (catálogo de personagens)',
    note: 'personagens do Cafeína Studio',
  },
  {
    path: 'public/brand/logos/simbolo-amarelo.svg',
    license: 'projeto Cafeína Dev (marca)',
    note: 'emblema extrudado na caneca e no estúdio',
  },
  {
    path: 'public/brand/logos/raio.svg',
    license: 'projeto Cafeína Dev (marca)',
    note: 'última forma do café em ray marching',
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
  {
    path: 'apps/lab/studio-lights.json',
    license: 'projeto Cafeína Dev (luz de estúdio)',
    note: 'painéis de luz comuns ao Cycles e ao Three.js',
  },
  {
    path: 'creative/3d/blueprint.json',
    license: 'projeto Cafeína Dev (medidas das cenas)',
    note: 'medidas, câmera e sol das cenas',
  },
  {
    path: 'creative/3d/html-vivo-pagina.png',
    license: 'projeto Cafeína Dev (captura da própria página)',
    note: 'formulário do HTML vivo na tela do pôster, capturado em 790 × 593 px',
  },
].map((input) => {
  const buffer = readFileSync(join(ROOT, input.path));
  return {
    ...input,
    bytes: buffer.length,
    sha256: sha256Buffer(buffer),
  };
});

const STUDIO = 'cafeina-studio';
const STUDIO_LODS = { ratio: 0.35, error: 0.02, minimum: 400 };
const STUDIO_SAMPLES = 64;
const STUDIO_CAMERAS = Object.keys(
  JSON.parse(readFileSync(join(ROOT, 'creative/3d/cafeina-studio/web.json'), 'utf8')).cameras,
);

// O hash exato é conferido onde a saída se repete byte a byte. As cenas com cor, luz ou oclusão
// assadas em atlas passam por mais etapas (bake, web_prep, WebP dentro do GLB, gltfpack -kn): os
// bytes podem mudar entre execuções, mas a geometria não. Por isso elas usam a tolerância
// geométrica/visual do lock (#120).
const TOLERANCE_OUTPUTS = new Set([
  'estudio.glb',
  'estudio-poster.webp',
  'moveis.glb',
  'predio.glb',
  'insolacao-poster.webp',
  'redoma.glb',
  'redoma-poster.webp',
  'computador.glb',
  'html-vivo-poster.webp',
  'laje.glb',
  'laje-poster.webp',
  ...studioModels,
  ...STUDIO_CAMERAS.map((camera) => `cafeina-studio-${camera}.webp`),
]);

const work = MANIFEST_ONLY ? '' : mkdtempSync(join(tmpdir(), 'cafeina-model-'));
const raw = (file) => join(work, file);
const storyboard = raw('storyboard');
// Um gerador por linha, na ordem de execução. O estúdio importa a caneca bruta; -kn mantém os nós
// que as cenas procuram pelo nome (obj-<id>, móveis e andares).
const JOBS = [
  {
    file: 'caneca.glb',
    script: 'scripts/blender/caneca.py',
    args: [raw('caneca.glb'), raw('caneca-poster.png'), '--storyboard', storyboard],
    options: ['-cc'],
    role: 'caneca de cerâmica',
  },
  {
    file: 'estudio.glb',
    script: 'scripts/blender/estudio.py',
    args: [raw('caneca.glb'), raw('estudio.glb'), raw('estudio-poster.png')],
    options: ['-cc', '-kn'],
    role: 'estúdio 3D navegável',
  },
  {
    file: 'caneca-conica.glb',
    script: 'scripts/blender/caneca_conica.py',
    args: [raw('caneca-conica.glb')],
    options: ['-cc'],
    role: 'caneca cônica',
  },
  {
    file: 'copo-termico.glb',
    script: 'scripts/blender/copo_termico.py',
    args: [raw('copo-termico.glb')],
    options: ['-cc'],
    role: 'copo térmico',
  },
  {
    file: 'moveis.glb',
    script: 'scripts/blender/moveis.py',
    args: [raw('moveis.glb')],
    options: ['-cc', '-kn'],
    role: 'móveis e pisos da maquete',
  },
  {
    file: 'predio.glb',
    script: 'scripts/blender/predio.py',
    args: [raw('predio.glb'), raw('insolacao-poster.png')],
    options: ['-cc', '-kn'],
    role: 'prédio do estudo de luz',
  },
  {
    // -km mantém os quatro pinos como materiais separados: a cena acende um por forma.
    file: 'redoma.glb',
    script: 'scripts/blender/redoma.py',
    args: [raw('redoma.glb'), raw('cafe-formas.sdf'), raw('redoma-poster.png')],
    options: ['-cc', '-kn', '-km'],
    role: 'redoma do café em ray marching',
  },
  {
    // O pôster usa a caneca.glb já publicada. -km separa o vidro e o LED, que a cena troca.
    file: 'computador.glb',
    script: 'scripts/blender/computador.py',
    args: [raw('computador.glb'), raw('html-vivo-poster.png')],
    options: ['-cc', '-kn', '-km'],
    role: 'computador e teclado do HTML vivo',
  },
  {
    // -noq mantém as posições em metros: a cena monta a laje copiando as peças pela medida delas.
    file: 'laje.glb',
    script: 'scripts/blender/laje.py',
    args: [raw('laje.glb'), raw('laje-poster.png')],
    options: ['-cc', '-kn', '-km', '-noq'],
    role: 'peças da laje pré-moldada',
  },
  // Cafeína Studio (CS14): um script gera os sete. O primeiro da lista carrega o script.
  // -vt 14 guarda a UV em 14 bits: o atlas da casca tem 3072 px. -vp 16 guarda a posição em 16: com
  // os 14 do padrão, as telas do painel caíam no mesmo plano da moldura e piscavam.
  ...studioModels.map((file, index) => ({
    file,
    group: STUDIO,
    script: index === 0 && !STUDIO_RAW ? 'scripts/blender/studio_web.py' : null,
    args: [raw(STUDIO), '--amostras', String(STUDIO_SAMPLES)],
    input: join(STUDIO_RAW ?? raw(STUDIO), file.slice(STUDIO.length + 1)),
    lods: STUDIO_LODS,
    options: ['-cc', '-kn', '-km', '-vt', '14', '-vp', '16'],
    role: `Cafeína Studio: ${file.slice(STUDIO.length + 1, -4)}`,
  })),
];
const FIELDS = [
  { file: 'cafe-formas.sdf', job: 'redoma.glb', role: 'campos de distância do café' },
];
// O estúdio importa a caneca bruta, então os dois só saem do pipeline inteiro.
const SOLO = [
  ...new Set(
    JOBS.map(({ file, group }) => group ?? file).filter(
      (name) => !/^(caneca|estudio)\.glb$/.test(name),
    ),
  ),
];
if (STUDIO_RAW && ONLY !== STUDIO) throw new Error(`--bruto só vale com --only ${STUDIO}.`);
if (process.argv.includes('--only') && !SOLO.includes(ONLY)) {
  throw new Error(`--only aceita: ${SOLO.join(', ')}.`);
}
const ACTIVE = JOBS.filter(({ file, group }) => !ONLY || (group ?? file) === ONLY);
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
      basisu: LOCK.tools.basisu.version,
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
    for (const { script, args } of ACTIVE) {
      if (!script) continue;
      if (process.env.BLENDER_PYTHON) run(process.env.BLENDER_PYTHON, [resolve(script), ...args]);
      else run(process.env.BLENDER || 'blender', ['-b', '-P', resolve(script), '--', ...args]);
    }

    mkdirSync(OUT_DIR, { recursive: true });
    const gltfOutputs = [];
    for (const { file, role, options, lods, input = raw(file) } of ACTIVE) {
      const path = join(OUT_DIR, file);
      const atlas = atlasModels.includes(file);
      const packed = atlas ? raw('meshopt.glb') : path;
      let source = input;
      if (lods) {
        source = raw('lods.glb');
        writeFileSync(source, (await addLods(readFileSync(input), lods)).glb);
      }
      run(GLTFPACK, ['-i', source, '-o', packed, ...options]);
      if (atlas) {
        const glb = packAtlas(readFileSync(packed), work, LOCK.tools.basisu, {
          fine: studioModels.includes(file),
        });
        writeFileSync(path, glb);
      }
      gltfOutputs.push({ file, role, options, path });
    }

    const webpOutputs = [];
    const toWebp = (
      png,
      file,
      { alpha = false, role, qualityOrder = [82, 74, 66, 58, 50] } = {},
    ) => {
      const webp = join(OUT_DIR, file);
      let bytes = Infinity;
      let quality = qualityOrder.at(-1);
      // O libwebp guarda o alfa sem perdas: num quadro cheio de linhas finas (o aramado) ele pesa
      // mais que a imagem. Se só a qualidade não bastar, o alfa é arredondado em passos de 16.
      const attempts = qualityOrder.map((attempt) => [attempt, 1]);
      if (alpha) attempts.push(...qualityOrder.map((attempt) => [attempt, 16]));
      let alphaStep = 1;
      for (const [attempt, step] of attempts) {
        run('ffmpeg', [
          '-v',
          'error',
          '-y',
          '-i',
          png,
          '-c:v',
          'libwebp',
          ...(step > 1
            ? ['-vf', `format=yuva420p,lutyuv=a='min(255,round(val/${step})*${step})'`]
            : []),
          ...(alpha ? ['-pix_fmt', 'yuva420p'] : []),
          '-quality',
          String(attempt),
          webp,
        ]);
        bytes = statSync(webp).size;
        quality = attempt;
        alphaStep = step;
        if (bytes <= MAX_POSTER_BYTES) break;
      }
      if (bytes > MAX_POSTER_BYTES) {
        throw new Error(`${webp} com ${bytes} B passa do teto de ${MAX_POSTER_BYTES} B.`);
      }
      webpOutputs.push({ file, path: webp, role, quality, alpha, alphaStep });
    };
    const posters = [
      // Fundo transparente: o gradiente do palco (#p3d-stage, #rc-stage) fica atrás.
      ['caneca-poster', { alpha: true, role: 'pôster da caneca' }],
      ['estudio-poster', { role: 'pôster do estúdio' }],
      ['insolacao-poster', { role: 'pôster do estudo de luz' }],
      ['redoma-poster', { alpha: true, role: 'pôster do café em ray marching' }],
      ['html-vivo-poster', { alpha: true, role: 'pôster do HTML vivo' }],
      ['laje-poster', { alpha: true, role: 'pôster da laje em camadas' }],
    ];
    for (const [id, settings] of posters) {
      if (existsSync(raw(`${id}.png`))) toWebp(raw(`${id}.png`), `${id}.webp`, settings);
      else if (!ONLY) throw new Error(`Pôster ausente: ${id}.png`);
    }
    if (!ONLY || ONLY === STUDIO)
      for (const camera of STUDIO_CAMERAS)
        toWebp(
          join(STUDIO_RAW ?? raw(STUDIO), `quadro-${camera}.png`),
          `cafeina-studio-${camera}.webp`,
          { role: `quadro da câmera ${camera} do Cafeína Studio` },
        );
    const frames = (ONLY ? [] : readdirSync(storyboard))
      .filter((file) => file.endsWith('.png'))
      .sort();
    for (const frame of frames) {
      const id = frame.replace(/\.png$/, '');
      toWebp(join(storyboard, frame), `${id}.webp`, {
        alpha: true,
        role: `quadro do storyboard (${id})`,
      });
    }

    for (const item of gltfOutputs) {
      const bytes = statSync(item.path).size;
      if (bytes > MAX_MODEL_BYTES) {
        throw new Error(`${item.path} com ${bytes} B passa do teto de ${MAX_MODEL_BYTES} B.`);
      }
    }

    const fieldOutputs = FIELDS.filter(({ job }) => ACTIVE.some(({ file }) => file === job)).map(
      ({ file, role }) => {
        const path = join(OUT_DIR, file);
        copyFileSync(raw(file), path);
        return { file, role, path };
      },
    );

    if (ONLY) {
      const kept = previousOutputs();
      // O manifesto guarda uma versão de cada ferramenta: a rodada parcial precisa bater com ela.
      for (const tool of ['blender', 'gltfpack', 'basisu']) {
        if (tools[tool] !== kept.previous.tools[tool])
          throw new Error(`${tool} ${tools[tool]} difere do manifesto; rode o pipeline inteiro.`);
      }
      // Node, plataforma e FFmpeg (que converte o pôster e os atlas) podem mudar: ficam anotados nas saídas
      // desta rodada.
      const builtOn = { node: tools.node, platform: tools.platform };
      if (tools.ffmpeg !== kept.previous.tools.ffmpeg) builtOn.ffmpeg = tools.ffmpeg;
      for (const item of [...gltfOutputs, ...webpOutputs, ...fieldOutputs]) item.builtOn = builtOn;
      const merge = (before, now) => [
        ...before.filter(({ file }) => !now.some((item) => item.file === file)),
        ...now,
      ];
      buildManifest(
        kept.previous.tools,
        merge(kept.gltfOutputs, gltfOutputs),
        merge(kept.webpOutputs, webpOutputs),
        merge(kept.fieldOutputs, fieldOutputs),
      );
    } else buildManifest(tools, gltfOutputs, webpOutputs, fieldOutputs);

    const sizes = [...gltfOutputs, ...webpOutputs, ...fieldOutputs].map(
      ({ file, path }) => `${file} ${(statSync(path).size / 1024).toFixed(1)} KiB`,
    );
    console.log(`✓ ${sizes.join(' · ')} · manifesto ${MANIFEST_PATH}`);
    rmSync(work, { recursive: true, force: true });
  } catch (error) {
    // O render leva minutos: numa falha, os arquivos brutos ficam para inspeção.
    console.error(`Arquivos intermediários em ${work}`);
    throw error;
  }

function readJsonShots(path) {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8')).shots.map((shot) => shot.id);
}

function writeManifest(path, manifest) {
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Monta e grava model-manifest.json a partir das saídas em OUT_DIR. */
function buildManifest(tools, gltfOutputs, webpOutputs, fieldOutputs) {
  const outputs = [];
  for (const item of gltfOutputs) {
    const buffer = readFileSync(item.path);
    outputs.push({
      file: item.file,
      kind: 'glb',
      role: item.role,
      bytes: buffer.length,
      sha256: sha256Buffer(buffer),
      ...(item.builtOn ? { builtOn: item.builtOn } : {}),
      determinism: TOLERANCE_OUTPUTS.has(item.file) ? 'tolerance' : 'hash',
      parameters: {
        gltfpack: item.options,
        ...(atlasModels.includes(item.file) ? { basisu: LOCK.tools.basisu } : {}),
      },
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
      ...(item.builtOn ? { builtOn: item.builtOn } : {}),
      determinism: TOLERANCE_OUTPUTS.has(item.file) ? 'tolerance' : 'hash',
      parameters: {
        codec: 'libwebp',
        quality: item.quality,
        alpha: item.alpha,
        alphaStep: item.alphaStep,
      },
    });
  }
  for (const item of fieldOutputs) {
    const buffer = readFileSync(item.path);
    outputs.push({
      file: item.file,
      kind: 'sdf',
      role: item.role,
      bytes: buffer.length,
      sha256: sha256Buffer(buffer),
      ...(item.builtOn ? { builtOn: item.builtOn } : {}),
      determinism: 'hash',
      field: describeSdf(buffer),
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
        posterSamples: {
          caneca: 48,
          estudio: 96,
          insolacao: 160,
          redoma: 128,
          'html-vivo': 96,
          laje: 128,
          'cafeina-studio': STUDIO_SAMPLES,
        },
        storyboardSamples: 48,
        // Texturas assadas: amostras por passada.
        bakeSamples: {
          'caneca-oclusao': 512,
          'sombra-de-contato': 512,
          'estudio-luz-e-oclusao': 256,
          'moveis-oclusao': 192,
          'predio-oclusao': 160,
          'redoma-oclusao': 256,
          'computador-oclusao': 256,
          'laje-oclusao': 256,
          'cafeina-studio-luz': STUDIO_SAMPLES,
        },
        posterResolution: [1280, 720],
        storyboardResolution: [960, 540],
        viewTransform: 'Khronos PBR Neutral',
        // O atlas do Cafeína Studio já traz a imagem revelada pelo preset (presets.json).
        studioViewTransform: 'AgX',
      },
      gltf: {
        exportFormat: 'GLB',
        exportYUp: true,
        exportApply: true,
        exportTexcoords: true,
        exportAnimations: false,
        lods: { [STUDIO]: STUDIO_LODS },
        gltfpackOptions: Object.fromEntries(JOBS.map(({ file, options }) => [file, options])),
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
  const { previous, gltfOutputs, webpOutputs, fieldOutputs } = previousOutputs();
  buildManifest(previous.tools, gltfOutputs, webpOutputs, fieldOutputs);
  console.log(`✓ manifesto reescrito sem regenerar as saídas: ${MANIFEST_PATH}`);
}

/** Saídas descritas no manifesto atual, no formato que buildManifest recebe. */
function previousOutputs() {
  let previous;
  try {
    previous = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    throw new Error(
      `--manifest-only e --only precisam de um ${MANIFEST_PATH} anterior (versões e parâmetros).`,
    );
  }
  const byKind = (kind) => previous.outputs.filter((output) => output.kind === kind);
  const gltfOutputs = byKind('glb').map((output) => ({
    file: output.file,
    path: join(OUT_DIR, output.file),
    role: output.role,
    builtOn: output.builtOn,
    options: output.parameters.gltfpack,
  }));
  const webpOutputs = byKind('webp').map((output) => ({
    file: output.file,
    path: join(OUT_DIR, output.file),
    role: output.role,
    builtOn: output.builtOn,
    quality: output.parameters.quality,
    alpha: output.parameters.alpha,
    alphaStep: output.parameters.alphaStep ?? 1,
  }));
  const fieldOutputs = byKind('sdf').map(({ file, role, builtOn }) => ({
    file,
    role,
    builtOn,
    path: join(OUT_DIR, file),
  }));
  return { previous, gltfOutputs, webpOutputs, fieldOutputs };
}
