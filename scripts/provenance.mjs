// provenance — valida e compara os manifestos dos pipelines offline de IA e Blender (#120).
//
// Uso:
//   node scripts/provenance.mjs check
//   node scripts/provenance.mjs compare apps/lab/media/depth/manifest.json <pasta> [--photo luz]
//   node scripts/provenance.mjs compare apps/lab/media/model-manifest.json <pasta>
//
// check roda sem rede, sem GPU, sem Python e sem Blender: confere schemas, versões fixadas no
// lock, hashes e dimensões dos arquivos resultantes, entradas, licenças e ausência de pesos ou
// credenciais no repositório. compare aplica hash exato quando possível e, se o output marcar
// determinismo "tolerance", mede a diferença visual (WebP via ffmpeg) ou geométrica (GLB).
import { atlasModels } from './model-atlas.mjs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const ROOT = resolve(import.meta.dirname, '..');
export const LOCK_PATH = join(ROOT, 'scripts', 'pipelines.lock.json');
export const DEPTH_DIR = join(ROOT, 'apps', 'lab', 'media', 'depth');
export const MEDIA_DIR = join(ROOT, 'apps', 'lab', 'media');
export const DEPTH_MANIFEST = join(DEPTH_DIR, 'manifest.json');
export const MODEL_MANIFEST = join(MEDIA_DIR, 'model-manifest.json');

const DIRECT_DEPTH_PACKAGES = [
  'torch',
  'diffusers',
  'transformers',
  'onnxruntime',
  'numpy',
  'opencv-python-headless',
  'pillow',
];

const SECRET_PATTERNS = [
  /hf_[A-Za-z0-9]{20,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const SECRET_KEY = /token|secret|password|api_?key|authorization|credential/i;

export const sha256Buffer = (buffer) => createHash('sha256').update(buffer).digest('hex');
export const sha256File = (file) => sha256Buffer(readFileSync(file));
export const loadLock = (path = LOCK_PATH) => JSON.parse(readFileSync(path, 'utf8'));
export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Tamanho de um WebP (VP8, VP8L ou VP8X) lido do cabeçalho, sem decodificar. */
export function parseWebpSize(buffer) {
  assert(
    buffer.length >= 30 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP',
    'WebP inválido',
  );
  const chunk = buffer.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  }
  if (chunk === 'VP8 ') {
    assert(
      buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a,
      'WebP VP8 sem cabeçalho de quadro-chave',
    );
    return {
      width: buffer.readUInt16LE(26) & 0x3fff,
      height: buffer.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    assert(buffer[20] === 0x2f, 'WebP VP8L sem assinatura');
    const bits = buffer.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  throw new Error(`Chunk WebP desconhecido: ${chunk}`);
}

// --- GLB: estrutura, contagens e caixa delimitadora no espaço do mundo ---

const mat4Identity = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function mat4Multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = sum;
    }
  }
  return out;
}

function mat4FromTrs(node) {
  if (Array.isArray(node.matrix)) return node.matrix;
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  const xx = x * x2,
    xy = x * y2,
    xz = x * z2;
  const yy = y * y2,
    yz = y * z2,
    zz = z * z2;
  const wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

function transformPoint(m, [x, y, z]) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

const round6 = (value) => Number(value.toFixed(6));

/** Lê o GLB e resume o que precisa continuar igual numa reprodução com tolerância. */
export function describeGlb(buffer) {
  assert(buffer.length >= 20 && buffer.readUInt32LE(0) === 0x46546c67, 'GLB inválido (magic)');
  assert(buffer.readUInt32LE(4) === 2, 'GLB precisa ser glTF 2.0');
  const jsonLength = buffer.readUInt32LE(12);
  assert(buffer.readUInt32LE(16) === 0x4e4f534a, 'GLB sem chunk JSON');
  const json = JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength));
  const accessors = json.accessors ?? [];
  const nodes = json.nodes ?? [];
  const meshes = json.meshes ?? [];
  const materials = (json.materials ?? []).map((material) => material.name ?? '');

  let vertices = 0;
  let triangles = 0;
  let primitiveCount = 0;
  for (const mesh of meshes) {
    for (const primitive of mesh.primitives ?? []) {
      primitiveCount += 1;
      const position = accessors[primitive.attributes?.POSITION ?? -1];
      if (position) {
        vertices += position.count;
        const count =
          primitive.indices !== undefined
            ? (accessors[primitive.indices]?.count ?? 0)
            : position.count;
        triangles += Math.floor(count / 3);
      }
    }
  }

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const visit = (index, parent, seen) => {
    const node = nodes[index];
    if (!node || seen.has(index)) return;
    seen.add(index);
    const world = mat4Multiply(parent, mat4FromTrs(node));
    if (node.mesh !== undefined) {
      for (const primitive of meshes[node.mesh]?.primitives ?? []) {
        const accessor = accessors[primitive.attributes?.POSITION ?? -1];
        if (!accessor?.min || !accessor?.max) continue;
        for (const x of [accessor.min[0], accessor.max[0]]) {
          for (const y of [accessor.min[1], accessor.max[1]]) {
            for (const z of [accessor.min[2], accessor.max[2]]) {
              const point = transformPoint(world, [x, y, z]);
              for (let axis = 0; axis < 3; axis += 1) {
                min[axis] = Math.min(min[axis], point[axis]);
                max[axis] = Math.max(max[axis], point[axis]);
              }
            }
          }
        }
      }
    }
    for (const child of node.children ?? []) visit(child, world, seen);
  };
  const scene = json.scenes?.[json.scene ?? 0];
  const seen = new Set();
  for (const root of scene?.nodes ?? []) visit(root, mat4Identity(), seen);

  const hasBounds = min.every(Number.isFinite) && max.every(Number.isFinite);
  return {
    nodeCount: nodes.length,
    nodeNames: nodes.map((node) => node.name ?? '').sort(),
    materials,
    meshCount: meshes.length,
    primitiveCount,
    vertices,
    triangles,
    extensionsUsed: [...(json.extensionsUsed ?? [])].sort(),
    bounds: hasBounds
      ? { min: min.map(round6), max: max.map(round6) }
      : { min: [0, 0, 0], max: [0, 0, 0] },
  };
}

/** Cabeçalho e alcance do campo de distância CSDF (scripts/blender/redoma.py). */
export function describeSdf(buffer) {
  assert(buffer[0] === 0x1f && buffer[1] === 0x8b, 'SDF sem gzip');
  const data = gunzipSync(buffer);
  assert(data.toString('ascii', 0, 4) === 'CSDF', 'SDF inválido (magic)');
  const size = data.readUInt16LE(4);
  const channels = data.readUInt16LE(6);
  assert(data.length === 12 + channels * size ** 3 * 2, 'SDF truncado');
  return { size, channels, step: data.readFloatLE(8), rawBytes: data.length };
}

// --- comparação de pixels WebP (via ffmpeg) e de geometria GLB ---

export function decodeWebpFfmpeg(file) {
  try {
    return execFileSync(
      'ffmpeg',
      ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
      {
        maxBuffer: 512 * 1024 * 1024,
      },
    );
  } catch (error) {
    throw new Error(
      `Não foi possível decodificar ${file} com ffmpeg (instale ffmpeg com libwebp): ${error.message}`,
    );
  }
}

/** Compara dois buffers RGBA de mesmas dimensões contra a tolerância visual do lock. */
export function compareRgba(expected, actual, tolerance) {
  if (expected.length !== actual.length) {
    return {
      ok: false,
      error: `tamanhos diferentes: ${expected.length} vs ${actual.length} bytes`,
    };
  }
  const total = expected.length;
  const histogram = new Uint32Array(256);
  let sum = 0;
  let changedPixels = 0;
  for (let i = 0; i < total; i += 4) {
    let changed = false;
    for (let c = 0; c < 4; c += 1) {
      const diff = Math.abs(expected[i + c] - actual[i + c]);
      histogram[diff] += 1;
      sum += diff;
      if (diff > tolerance.changedPixelThreshold) changed = true;
    }
    if (changed) changedPixels += 1;
  }
  let accumulated = 0;
  let p99Abs = 0;
  for (let value = 0; value < 256; value += 1) {
    accumulated += histogram[value];
    if (accumulated >= total * 0.99) {
      p99Abs = value;
      break;
    }
  }
  const meanAbs = sum / total;
  const changedPixelRatio = changedPixels / (total / 4);
  const ok =
    meanAbs <= tolerance.meanAbsMax &&
    p99Abs <= tolerance.p99AbsMax &&
    changedPixelRatio <= tolerance.changedPixelRatioMax;
  return {
    ok,
    meanAbs: Number(meanAbs.toFixed(4)),
    p99Abs,
    changedPixelRatio: Number(changedPixelRatio.toFixed(6)),
  };
}

/** Compara a estrutura e a caixa delimitadora de dois GLBs. */
export function compareGlbDescriptors(actual, expected, tolerance) {
  const errors = [];
  for (const field of [
    'nodeCount',
    'nodeNames',
    'materials',
    'meshCount',
    'primitiveCount',
    'vertices',
    'triangles',
    'extensionsUsed',
  ]) {
    if (!same(actual[field], expected[field])) errors.push(`${field} divergente`);
  }
  let maxBoundsDelta = 0;
  for (let axis = 0; axis < 3; axis += 1) {
    const extent = Math.max(
      expected.bounds.max[axis] - expected.bounds.min[axis],
      actual.bounds.max[axis] - actual.bounds.min[axis],
    );
    const allowed = Math.max(
      tolerance.boundsAbsMax,
      tolerance.boundsRelativeMax * Math.max(extent, 1e-9),
    );
    for (const side of ['min', 'max']) {
      const delta = Math.abs(actual.bounds[side][axis] - expected.bounds[side][axis]);
      maxBoundsDelta = Math.max(maxBoundsDelta, delta);
      if (delta > allowed) {
        errors.push(
          `bounds.${side}[${axis}] diverge ${delta.toFixed(6)} (limite ${allowed.toFixed(6)})`,
        );
      }
    }
  }
  return {
    ok: errors.length === 0,
    errors,
    maxBoundsDelta: Number(maxBoundsDelta.toFixed(6)),
  };
}

// --- validação estática dos manifestos ---

function scanValue(value, location) {
  if (typeof value === 'string') {
    for (const pattern of SECRET_PATTERNS) {
      assert(!pattern.test(value), `Possível credencial em ${location}`);
    }
    assert(
      !/^\/(Users|home|private|tmp|var|Volumes)\//.test(value) && !/^[A-Za-z]:\\/.test(value),
      `Caminho absoluto em ${location}`,
    );
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => scanValue(item, `${location}[${index}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      assert(!SECRET_KEY.test(key), `Chave sensível em ${location}.${key}`);
      scanValue(item, `${location}.${key}`);
    }
  }
}

/** Falha se o manifesto contiver credenciais, chaves sensíveis ou caminhos absolutos. */
export function assertNoSecrets(value, location = 'manifest') {
  scanValue(value, location);
}

/** Lê o requirements.txt e devolve os pins e a contagem de blocos com hash. */
export function parseRequirements(text) {
  const logical = [];
  let current = '';
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (raw.trimEnd().endsWith('\\')) {
      current += current ? ` ${raw.trim().slice(0, -1).trim()}` : raw.trim().slice(0, -1).trim();
      continue;
    }
    logical.push((current ? `${current} ` : '') + raw.trim());
    current = '';
  }
  if (current) logical.push(current);
  const pins = {};
  for (const line of logical) {
    assert(!line.startsWith('-'), `Opção inesperada em requirements.txt: ${line.slice(0, 40)}`);
    assert(line.includes('=='), `Dependência sem versão fixa: ${line.slice(0, 60)}`);
    assert(
      /--hash=sha256:[0-9a-f]{64}/.test(line),
      `Dependência sem hash SHA-256: ${line.slice(0, 60)}`,
    );
    const [name, rest] = line.split('==');
    pins[name.trim().toLowerCase()] = rest.trim().split(/\s+/)[0];
  }
  return pins;
}

function checkRelativePath(path, label) {
  assert(
    typeof path === 'string' &&
      path.length > 0 &&
      !path.startsWith('/') &&
      !path.includes('\\') &&
      !path.split('/').includes('..'),
    `${label} inválido: ${path}`,
  );
}

function verifyModels(manifest, lock, root) {
  assert(Array.isArray(manifest.models) && manifest.models.length > 0, 'manifesto sem modelos');
  for (const model of manifest.models) {
    assert(model.id && model.role, 'modelo sem id ou papel');
    assert(
      typeof model.license === 'string' && model.license.length > 0,
      `licença ausente em ${model.id}`,
    );
    if (model.repo !== undefined) {
      // Modelo externo (Hugging Face): revisão do repositório e arquivos com SHA-256.
      assert(/^[\w.-]+\/[\w.-]+$/.test(model.repo), `repo inválido: ${model.repo}`);
      assert(/^[0-9a-f]{40}$/.test(model.revision), `revisão inválida em ${model.id}`);
      assert(
        Array.isArray(model.files) && model.files.length > 0,
        `arquivos ausentes em ${model.id}`,
      );
      for (const file of model.files) {
        checkRelativePath(file.path, `caminho de modelo (${model.id})`);
        assert(/^[0-9a-f]{64}$/.test(file.sha256), `sha256 inválido em ${model.id}/${file.path}`);
        assert(
          Number.isInteger(file.bytes) && file.bytes > 0,
          `bytes inválidos em ${model.id}/${file.path}`,
        );
        if (file.localPath !== undefined) {
          checkRelativePath(file.localPath, `localPath (${model.id})`);
          const ext = file.localPath.endsWith('.onnx_data')
            ? '.onnx_data'
            : extname(file.localPath);
          assert(lock.weightExtensions.includes(ext), `extensão de peso não declarada: ${ext}`);
        }
      }
    } else {
      // Modelo local versionado (geradores Blender): hash do arquivo fonte é a revisão.
      checkRelativePath(model.source, `source (${model.id})`);
      assert(/^[0-9a-f]{64}$/.test(model.sha256), `sha256 inválido em ${model.id}`);
      assert(model.revision === model.sha256, `revisão local diverge do hash em ${model.id}`);
      const sourcePath = join(root, model.source);
      assert(existsSync(sourcePath), `Fonte do modelo ausente: ${model.source}`);
      assert(sha256File(sourcePath) === model.sha256, `Fonte do modelo mudou: ${model.source}`);
      assert(statSync(sourcePath).size === model.bytes, `Bytes divergentes em ${model.source}`);
    }
  }
}

function verifyDepth(manifest, lock, root) {
  const expected = lock.tools.depth;
  assert(
    manifest.tools.python === expected.python,
    `Python ${manifest.tools.python} difere do lock (${expected.python})`,
  );
  assert(
    manifest.tools.platform === expected.platform,
    `Plataforma ${manifest.tools.platform} difere do lock`,
  );
  assert(manifest.tools.requirements.file === expected.requirements, 'requirements fora do lock');
  assert(manifest.tools.sources.file === expected.sources, 'sources fora do lock');
  const requirementsPath = join(root, expected.requirements);
  assert(existsSync(requirementsPath), `Requirements ausente: ${expected.requirements}`);
  assert(
    manifest.tools.requirements.sha256 === sha256File(requirementsPath),
    'requirements.txt mudou depois do manifesto; rode depth_layers.py --manifest-only',
  );
  const pins = parseRequirements(readFileSync(requirementsPath, 'utf8'));
  for (const name of DIRECT_DEPTH_PACKAGES) {
    assert(pins[name], `Pacote direto ausente no lock Python: ${name}`);
    assert(
      manifest.tools.packages[name] === pins[name],
      `Versão de ${name} no manifesto difere do lock Python`,
    );
  }
  const sourcesPath = join(root, expected.sources);
  assert(existsSync(sourcesPath), `sources.json ausente: ${expected.sources}`);
  assert(
    manifest.tools.sources.sha256 === sha256File(sourcesPath),
    'sources.json mudou depois do manifesto; rode depth_layers.py --manifest-only',
  );
  const sources = readJson(sourcesPath);
  assert(same(manifest.models, sources.models), 'manifesto diverge de scripts/depth/sources.json');
  for (const item of sources.inputs) {
    const found = manifest.inputs.find((input) => input.path === item.path);
    assert(found, `Entrada de sources.json ausente no manifesto: ${item.path}`);
    assert(found.license === item.license, `Licença divergente para ${item.path}`);
  }
  assert(manifest.parameters?.seed === 0, 'semente do pipeline de profundidade precisa ser 0');
  const photos = Object.keys(manifest.parameters?.photos ?? {});
  assert(photos.length > 0, 'manifesto de profundidade sem fotos');
  const layerFiles = ['bg', 'fg', 'depth', 'bg-light', 'fg-light'];
  const expectedOutputs = new Set(
    photos.flatMap((photo) => layerFiles.map((name) => `${photo}-${name}.webp`)),
  );
  const actualFiles = new Set(manifest.outputs.map((output) => output.file));
  assert(
    same([...actualFiles].sort(), [...expectedOutputs].sort()),
    'Saídas de profundidade não batem com as fotos do manifesto',
  );
  for (const photo of photos) {
    const entry = manifest.parameters.photos[photo];
    assert(
      manifest.inputs.some((input) => input.path === entry.source),
      `Entrada da foto ${photo} fora do manifesto`,
    );
    assert(Array.isArray(entry.box) && entry.box.length === 4, `Caixa inválida para ${photo}`);
  }
}

function verifyModelBuild(manifest, lock, root) {
  assert(
    manifest.tools.blender === lock.tools.blender.version,
    `Blender ${manifest.tools.blender} difere do lock`,
  );
  assert(
    manifest.tools.gltfpack === lock.tools.gltfpack.version,
    `gltfpack ${manifest.tools.gltfpack} difere do lock`,
  );
  assert(manifest.tools.basisu === lock.tools.basisu.version, 'basisu difere do lock');
  for (const file of atlasModels) {
    const model = manifest.outputs.find((item) => item.file === file);
    assert(same(model?.parameters.basisu, lock.tools.basisu), `basisu divergente em ${file}`);
    assert(model.geometry.extensionsUsed.includes('KHR_texture_basisu'), `KTX2 ausente em ${file}`);
  }
  // Um bump do gltfpack no npm muda a compressão dos .glb: o instalado precisa bater com o lock.
  const installedGltfpack = join(root, 'node_modules', 'gltfpack', 'package.json');
  if (existsSync(installedGltfpack)) {
    const installed = readJson(installedGltfpack).version;
    assert(
      installed === lock.tools.gltfpack.version,
      `gltfpack instalado (${installed}) difere do lock (${lock.tools.gltfpack.version}); rode npm run model:build e atualize o lock`,
    );
  }
  assert(
    manifest.tools.ffmpeg === lock.tools.ffmpeg.version,
    `FFmpeg ${manifest.tools.ffmpeg} difere do lock`,
  );
  assert(
    typeof manifest.tools.node === 'string' && manifest.tools.node.length > 0,
    'versão do Node ausente',
  );
  assert(manifest.parameters?.seed === 0, 'semente do Cycles precisa ser 0');
  assert(manifest.parameters?.cycles?.seed === 0, 'semente do Cycles ausente nos parâmetros');
  for (const required of [
    'public/brand/logos/simbolo-amarelo.svg',
    'public/brand/logos/vertical-principal.png',
    'scripts/model-atlas.mjs',
    'public/brand/logos/raio.svg',
    'apps/lab/scroll-narrative-shots.json',
    'apps/lab/studio-lights.json',
    'creative/3d/blueprint.json',
  ]) {
    assert(
      manifest.inputs.some((input) => input.path === required),
      `Entrada obrigatória ausente no manifesto: ${required}`,
    );
  }
  const names = manifest.outputs.map((output) => output.file);
  for (const required of [
    'caneca.glb',
    'caneca-conica.glb',
    'copo-termico.glb',
    'estudio.glb',
    'moveis.glb',
    'predio.glb',
    'caneca-poster.webp',
    'estudio-poster.webp',
    'insolacao-poster.webp',
    'redoma.glb',
    'redoma-poster.webp',
    'cafe-formas.sdf',
  ]) {
    assert(names.includes(required), `Saída obrigatória ausente no manifesto: ${required}`);
  }
  const shots = readJson(join(root, 'apps', 'lab', 'scroll-narrative-shots.json'));
  for (const shot of shots.shots) {
    assert(names.includes(`narrativa-${shot.id}.webp`), `Quadro do storyboard ausente: ${shot.id}`);
  }
}

function verifyOutputs(manifest, manifestPath, root, lock) {
  const baseDir = dirname(manifestPath);
  assert(Array.isArray(manifest.outputs) && manifest.outputs.length > 0, 'manifesto sem saídas');
  const names = new Set();
  for (const output of manifest.outputs) {
    checkRelativePath(output.file, 'arquivo de saída');
    assert(
      basename(output.file) === output.file,
      `Saída precisa ficar na raiz do manifesto: ${output.file}`,
    );
    assert(!names.has(output.file), `Saída duplicada: ${output.file}`);
    names.add(output.file);
    assert(
      output.determinism === 'hash' || output.determinism === 'tolerance',
      `determinism inválido em ${output.file}`,
    );
    const file = join(baseDir, output.file);
    assert(existsSync(file), `Saída ausente: ${output.file}`);
    const buffer = readFileSync(file);
    assert(
      buffer.length === output.bytes,
      `Bytes divergentes em ${output.file}: ${buffer.length} vs ${output.bytes}`,
    );
    assert(sha256File(file) === output.sha256, `SHA-256 divergente em ${output.file}`);
    if (output.kind === 'glb') {
      const geometry = describeGlb(buffer);
      assert(same(geometry, output.geometry), `Geometria divergente em ${output.file}`);
    } else if (output.kind === 'sdf') {
      assert(same(describeSdf(buffer), output.field), `Campo divergente em ${output.file}`);
    } else {
      const size = parseWebpSize(buffer);
      assert(
        size.width === output.width && size.height === output.height,
        `Dimensões divergentes em ${output.file}`,
      );
    }
  }
  const pipeline = manifest.pipeline.name;
  const dir =
    pipeline === 'depth-layers'
      ? join(root, 'apps', 'lab', 'media', 'depth')
      : join(root, 'apps', 'lab', 'media');
  const files = readdirSync(dir);
  if (pipeline === 'depth-layers') {
    for (const file of files) {
      if (file === 'manifest.json') continue;
      assert(names.has(file), `Arquivo fora do manifesto de profundidade: ${file}`);
    }
  } else {
    for (const file of files) {
      const tracked =
        file.endsWith('.glb') ||
        file.endsWith('.sdf') ||
        file === 'redoma-poster.webp' ||
        /^(narrativa|cafeina-studio)-.*\.webp$/.test(file) ||
        file === 'caneca-poster.webp' ||
        file === 'estudio-poster.webp' ||
        file === 'insolacao-poster.webp';
      if (tracked) assert(names.has(file), `Arquivo de modelo fora do manifesto: ${file}`);
    }
  }
  assert(lock.weightExtensions.length > 0, 'lock sem extensões de peso');
}

function verifyInputs(manifest, root) {
  assert(Array.isArray(manifest.inputs) && manifest.inputs.length > 0, 'manifesto sem entradas');
  for (const input of manifest.inputs) {
    checkRelativePath(input.path, 'entrada');
    assert(
      typeof input.license === 'string' && input.license.length > 0,
      `Licença ausente em ${input.path}`,
    );
    const file = join(root, input.path);
    assert(existsSync(file), `Entrada ausente: ${input.path}`);
    assert(statSync(file).size === input.bytes, `Bytes divergentes na entrada ${input.path}`);
    assert(sha256File(file) === input.sha256, `SHA-256 divergente na entrada ${input.path}`);
  }
}

/** Nenhum peso nem arquivo privado pode estar versionado, e o .gitignore precisa cobri-los. */
export function verifyTrackedFiles(root, lock) {
  const gitignore = readFileSync(join(root, '.gitignore'), 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim());
  for (const entry of lock.ignore) {
    assert(gitignore.includes(entry), `.gitignore sem a regra ${entry}`);
  }
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  for (const file of files) {
    const ext = file.endsWith('.onnx_data') ? '.onnx_data' : extname(file).toLowerCase();
    assert(!lock.weightExtensions.includes(ext), `Peso versionado no repositório: ${file}`);
    assert(!/^(inputs|models)\//.test(file), `Original privado versionado: ${file}`);
    assert(!/^\.venv[^/]*\//.test(file), `Ambiente local versionado: ${file}`);
    if (/(^|\/)\.env(\.|$)/.test(file)) {
      const template = /\.(example|sample|template)$/.test(file);
      assert(template, `Arquivo de credenciais versionado: ${file}`);
      const content = readFileSync(join(root, file), 'utf8');
      for (const pattern of SECRET_PATTERNS) {
        assert(!pattern.test(content), `Possível credencial em ${file}`);
      }
    }
  }
  return files.length;
}

/** Valida um manifesto inteiro; devolve um resumo. */
export function verifyManifest(
  manifestPath,
  { root = ROOT, lock = loadLock(), checkGit = true } = {},
) {
  const manifest = readJson(manifestPath);
  assert(manifest.schemaVersion === 1, `schemaVersion inválido em ${manifestPath}`);
  assert(
    manifest.pipeline?.name === 'depth-layers' || manifest.pipeline?.name === 'model-build',
    `pipeline desconhecido em ${manifestPath}`,
  );
  assert(typeof manifest.generatedAt === 'string', 'generatedAt ausente');
  assertNoSecrets(manifest);
  const expectedScript =
    manifest.pipeline.name === 'depth-layers'
      ? 'scripts/depth/depth_layers.py'
      : 'scripts/model-build.mjs';
  assert(
    manifest.pipeline.script === expectedScript,
    `script do pipeline diverge: ${manifest.pipeline.script}`,
  );
  assert(
    sha256File(join(root, expectedScript)) === manifest.pipeline.sha256,
    `${expectedScript} mudou depois do manifesto; regenere-o (ou, se a mudança não altera as saídas, rode o script com --manifest-only)`,
  );
  assert(
    same(manifest.determinism?.tolerance, lock.tolerance),
    'tolerância do manifesto difere do lock',
  );
  assert(
    manifest.determinism?.toleranceSource === 'scripts/pipelines.lock.json',
    'toleranceSource inválido',
  );
  assert(
    same(
      manifest.determinism?.exactHashOutputs,
      manifest.outputs
        .filter((output) => output.determinism === 'hash')
        .map((output) => output.file)
        .sort(),
    ),
    'exactHashOutputs diverge dos outputs com determinism=hash',
  );
  verifyModels(manifest, lock, root);
  verifyInputs(manifest, root);
  verifyOutputs(manifest, manifestPath, root, lock);
  if (manifest.pipeline.name === 'depth-layers') verifyDepth(manifest, lock, root);
  else verifyModelBuild(manifest, lock, root);
  if (checkGit) verifyTrackedFiles(root, lock);
  return {
    pipeline: manifest.pipeline.name,
    outputs: manifest.outputs.length,
    inputs: manifest.inputs.length,
    models: manifest.models.length,
  };
}

// --- comparação de uma reprodução em ambiente limpo ---

/** Compara as saídas de uma pasta com um manifesto; usa hash exato ou a tolerância declarada. */
export function compareManifest(
  manifestPath,
  outputDir,
  { photo, decodeWebp = decodeWebpFfmpeg, lock = loadLock() } = {},
) {
  const manifest = readJson(manifestPath);
  const baseDir = dirname(manifestPath);
  let outputs = manifest.outputs;
  if (photo) outputs = outputs.filter((output) => output.photo === photo);
  assert(outputs.length > 0, photo ? `Nenhuma saída para a foto ${photo}` : 'Manifesto sem saídas');
  const results = [];
  for (const expected of outputs) {
    const actualFile = join(outputDir, expected.file);
    const expectedFile = join(baseDir, expected.file);
    if (!existsSync(actualFile)) {
      results.push({ file: expected.file, status: 'fail', reason: 'arquivo ausente' });
      continue;
    }
    const actualBuffer = readFileSync(actualFile);
    const actualHash = sha256Buffer(actualBuffer);
    if (actualHash === expected.sha256) {
      results.push({ file: expected.file, status: 'exact', sha256: actualHash });
      continue;
    }
    if (expected.determinism !== 'tolerance') {
      results.push({
        file: expected.file,
        status: 'fail',
        reason: 'hash divergente (determinismo exige hash igual)',
      });
      continue;
    }
    if (expected.kind === 'glb') {
      const comparison = compareGlbDescriptors(
        describeGlb(actualBuffer),
        expected.geometry,
        lock.tolerance.glb,
      );
      results.push(
        comparison.ok
          ? {
              file: expected.file,
              status: 'tolerance',
              actualSha256: actualHash,
              maxBoundsDelta: comparison.maxBoundsDelta,
            }
          : { file: expected.file, status: 'fail', reason: comparison.errors.join('; ') },
      );
      continue;
    }
    const actualSize = parseWebpSize(actualBuffer);
    if (actualSize.width !== expected.width || actualSize.height !== expected.height) {
      results.push({
        file: expected.file,
        status: 'fail',
        reason: `dimensões ${actualSize.width}x${actualSize.height} diferem de ${expected.width}x${expected.height}`,
      });
      continue;
    }
    const comparison = compareRgba(
      decodeWebp(expectedFile),
      decodeWebp(actualFile),
      lock.tolerance.webp,
    );
    results.push(
      comparison.ok
        ? {
            file: expected.file,
            status: 'tolerance',
            actualSha256: actualHash,
            metrics: comparison,
          }
        : {
            file: expected.file,
            status: 'fail',
            reason: comparison.error ?? `fora da tolerância: ${JSON.stringify(comparison)}`,
          },
    );
  }
  return { ok: results.every((result) => result.status !== 'fail'), results };
}

function runCheck() {
  const lock = loadLock();
  const summaries = [DEPTH_MANIFEST, MODEL_MANIFEST].map((path) => verifyManifest(path, { lock }));
  for (const summary of summaries) {
    console.log(
      `[PASS] ${summary.pipeline}: ${summary.outputs} saídas, ${summary.inputs} entradas, ${summary.models} modelos`,
    );
  }
  console.log('[PASS] Procedência dos pipelines validada (sem rede, sem GPU, sem pesos no Git)');
}

function runCompare(args) {
  const json = args.includes('--json');
  let photo;
  const positional = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--photo') {
      photo = args[i + 1];
      i += 1;
    } else if (args[i] === '--json') {
      // opção booleana
    } else {
      positional.push(args[i]);
    }
  }
  const [manifestPath, outputDir] = positional;
  if (!manifestPath || !outputDir) {
    console.error(
      'Uso: node scripts/provenance.mjs compare <manifest.json> <pasta> [--photo id] [--json]',
    );
    process.exit(2);
  }
  const report = compareManifest(resolve(manifestPath), resolve(outputDir), { photo });
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const result of report.results) {
      if (result.status === 'exact') console.log(`[exato]     ${result.file}`);
      else if (result.status === 'tolerance') {
        const detail =
          result.metrics !== undefined
            ? `média ${result.metrics.meanAbs}, p99 ${result.metrics.p99Abs}, pixels alterados ${(result.metrics.changedPixelRatio * 100).toFixed(3)}%`
            : `limites da geometria dentro da tolerância (${result.maxBoundsDelta} m)`;
        console.log(`[tolerância] ${result.file} — ${detail}`);
      } else {
        console.error(`[FALHA]    ${result.file} — ${result.reason}`);
      }
    }
    console.log(report.ok ? 'Reprodução equivalente ao manifesto.' : 'Reprodução divergente.');
  }
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === 'check') runCheck();
  else if (command === 'compare') runCompare(args);
  else {
    console.error('Uso: node scripts/provenance.mjs <check|compare> ...');
    process.exit(2);
  }
}
