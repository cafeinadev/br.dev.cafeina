// ar:build — variantes USDZ em metros para o Quick Look do iPhone e do iPad (#209).
// Uso: BLENDER_PYTHON=python3 npm run ar:build     (módulo bpy) ou BLENDER=/caminho/blender
//      npm run ar:build -- --only caneca           (só um modelo; os outros ficam como estão)
//      npm run ar:build -- --manifest-only         (refaz os hashes sem regenerar nada)
//      npm run ar:build -- --check                 (confere sem Blender nem rede; roda no doctor)
// Lê os .glb publicados em apps/lab/media, desfaz o meshopt e o KTX2 (basisu no PATH ou em BASISU)
// e entrega malhas e texturas simples ao Blender. As plantas saem das medidas do HTML e da mesma
// geometria da maquete da página. scripts/blender/realidade_aumentada.py assa a oclusão, escreve
// cada .usdz em apps/lab/media/ar/ (fora do Git, vai para o R2) e renderiza a miniatura do link.
// O registro fica em apps/lab/media/models.json, conferido por npm run media:upload -- --check.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { runnerImport } from 'vite';
import {
  expectedKey,
  loadModelsManifest,
  loadVideosManifest,
  MODELS_MANIFEST,
} from './media-upload.mjs';
import { loadLock, parseWebpSize, sha256Buffer } from './provenance.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const MEDIA = join(ROOT, 'apps/lab/media');
const PAGE = 'apps/lab/real-estate/index.html';
const BLENDER_SCRIPT = 'scripts/blender/realidade_aumentada.py';
const CONFIG = JSON.parse(readFileSync(join(ROOT, 'creative/3d/realidade-aumentada.json'), 'utf8'));
const LOCK = loadLock();
const THUMB_BYTES = 30 * 1024;

// A planta depende das medidas do HTML e do código que a monta. O hash da página inteira mudaria a
// cada texto novo, então as medidas entram pelo próprio desenho (planHash).
const PRODUCT_INPUTS = [
  'scripts/ar-build.mjs',
  BLENDER_SCRIPT,
  'scripts/blender/lab3d.py',
  'apps/lab/studio-lights.json',
];
const PLAN_INPUTS = [
  ...PRODUCT_INPUTS,
  'apps/lab/media/moveis.glb',
  'apps/lab/estate-3d-model.ts',
  'apps/lab/estate-3d-layout.ts',
];

/** Cômodos de cada planta, em metros, lidos dos retângulos do SVG da página. */
export function readPlan(plan, html = readFileSync(join(ROOT, PAGE), 'utf8')) {
  const svg = html.match(new RegExp(`data-plan="${plan}">\\s*<svg[\\s\\S]*?</svg>`))?.[0];
  if (!svg) throw new Error(`Planta ${plan} ausente em ${PAGE}`);
  // 40 px por metro e 2 px de margem, como em estate-listing.ts.
  const metres = (rect, name, margin) =>
    (Number(rect.match(new RegExp(` ${name}="([\\d.]+)"`))[1]) - margin) / 40;
  return [...svg.matchAll(/<rect data-room="([^"]+)"[^>]*>/g)].map(([rect, id]) => ({
    id,
    x: metres(rect, 'x', 2),
    y: metres(rect, 'y', 2),
    w: metres(rect, 'width', 0),
    h: metres(rect, 'height', 0),
  }));
}

/** Todos os modelos: três produtos e cada planta em duas vistas. */
export function arModels(config = CONFIG) {
  return [
    ...config.produtos.map(({ id, titulo, metrosPorUnidade }) => ({
      id,
      titulo,
      source: `${id}.glb`,
      scale: metrosPorUnidade,
    })),
    ...config.plantas.flatMap((plan) =>
      config.vistas.map(({ id, titulo, escala, parede }) => ({
        id: `planta-${plan}-${id}`,
        titulo: `Opção ${plan}, ${titulo.toLowerCase()}`,
        source: 'moveis.glb',
        plan,
        view: id,
        scale: escala,
        walls: parede,
      })),
    ),
  ];
}

export function inputsOf(model) {
  const files = model.plan ? PLAN_INPUTS : [...PRODUCT_INPUTS, `apps/lab/media/${model.source}`];
  const inputs = files.map((path) => ({
    path,
    sha256: sha256Buffer(readFileSync(join(ROOT, path))),
  }));
  // A escala e as medidas entram pelo valor: mudar outra planta não invalida esta.
  const { id, scale, walls } = model;
  const rooms = model.plan ? readPlan(model.plan) : null;
  inputs.push({
    path: model.plan ? `${PAGE}#planta-${model.plan}` : 'creative/3d/realidade-aumentada.json',
    sha256: sha256Buffer(JSON.stringify({ id, scale, walls, rooms })),
  });
  return inputs;
}

const COMPONENTS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** Matriz 4 × 4 (por colunas) de um nó do glTF. */
function nodeMatrix(node) {
  if (node.matrix) return node.matrix;
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  return [
    (1 - 2 * (y * y + z * z)) * sx,
    2 * (x * y + z * w) * sx,
    2 * (x * z - y * w) * sx,
    0,
    2 * (x * y - z * w) * sy,
    (1 - 2 * (x * x + z * z)) * sy,
    2 * (y * z + x * w) * sy,
    0,
    2 * (x * z + y * w) * sz,
    2 * (y * z - x * w) * sz,
    (1 - 2 * (x * x + y * y)) * sz,
    0,
    tx,
    ty,
    tz,
    1,
  ];
}

const multiply = (a, b) =>
  Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[Math.floor(i / 4) * 4 + k], 0),
  );

/** Desfaz a quantização, o meshopt e a transformação de textura de um .glb do Lab. */
async function expandGlb(file, dir) {
  await MeshoptDecoder.ready;
  const glb = readFileSync(file);
  const start = 20 + glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, start));
  const bin = glb.subarray(start + 8);
  const views = gltf.bufferViews.map((view) => {
    const packed = view.extensions?.EXT_meshopt_compression;
    if (!packed)
      return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const out = new Uint8Array(packed.count * packed.byteStride);
    const from = packed.byteOffset ?? 0;
    MeshoptDecoder.decodeGltfBuffer(
      out,
      packed.count,
      packed.byteStride,
      bin.subarray(from, from + packed.byteLength),
      packed.mode,
      packed.filter,
    );
    return out;
  });
  const read = (index) => {
    const accessor = gltf.accessors[index];
    const view = gltf.bufferViews[accessor.bufferView];
    const Type = COMPONENTS[accessor.componentType];
    const size = SIZES[accessor.type];
    const stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
    const bytes = views[accessor.bufferView];
    const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[accessor.componentType];
    const out = new Array(accessor.count * size);
    for (let i = 0; i < accessor.count; i += 1) {
      const at = (accessor.byteOffset ?? 0) + i * stride;
      const row = new Type(bytes.slice(at, at + size * Type.BYTES_PER_ELEMENT).buffer);
      for (let k = 0; k < size; k += 1)
        out[i * size + k] = accessor.normalized ? Math.max(-1, row[k] / max) : row[k];
    }
    return out;
  };

  const images = (gltf.images ?? []).map((image, index) => {
    const png = join(dir, `${image.name ?? index}.png`);
    if (image.mimeType === 'image/ktx2') {
      const work = mkdtempSync(join(dir, 'ktx-'));
      const source = join(work, 'atlas.ktx2');
      writeFileSync(source, views[image.bufferView]);
      execFileSync(process.env.BASISU || 'basisu', ['-unpack', '-no_ktx', source], {
        cwd: work,
        stdio: 'ignore',
      });
      const level0 = readdirSync(work).find((name) =>
        /unpacked_rgb_.*_0_?0*(?:_|\.).*png$/.test(name),
      );
      if (!level0) throw new Error(`basisu não abriu ${image.name}: ${readdirSync(work)}`);
      writeFileSync(png, readFileSync(join(work, level0)));
      rmSync(work, { recursive: true });
    } else {
      const source = join(dir, `${index}.webp`);
      writeFileSync(source, views[image.bufferView]);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, png]);
    }
    return png;
  });
  const texture = (info) => {
    if (!info) return null;
    const { extensions = {}, source } = gltf.textures[info.index];
    const image = Object.values(extensions)[0]?.source ?? source;
    const { offset = [0, 0], scale = [1, 1] } = info.extensions?.KHR_texture_transform ?? {};
    return { image: images[image], offset, scale };
  };
  const materials = gltf.materials.map((material) => {
    const pbr = material.pbrMetallicRoughness ?? {};
    return {
      name: material.name,
      color: pbr.baseColorFactor ?? [1, 1, 1, 1],
      map: texture(pbr.baseColorTexture),
      occlusion: texture(material.occlusionTexture),
      roughness: pbr.roughnessFactor ?? 1,
      metallic: pbr.metallicFactor ?? 1,
      clearcoat: material.extensions?.KHR_materials_clearcoat?.clearcoatFactor ?? 0,
      emissive: material.emissiveFactor ?? [0, 0, 0],
      blend: material.alphaMode === 'BLEND',
    };
  });

  const meshes = [];
  const visit = (index, parent, owner) => {
    const node = gltf.nodes[index];
    const matrix = multiply(parent, nodeMatrix(node));
    const name = owner ?? node.name ?? null;
    for (const primitive of gltf.meshes[node.mesh]?.primitives ?? []) {
      const uv = primitive.attributes.TEXCOORD_0;
      meshes.push({
        node: name,
        material: primitive.material,
        matrix,
        position: read(primitive.attributes.POSITION),
        normal: read(primitive.attributes.NORMAL),
        uv: uv === undefined ? null : read(uv),
        index: read(primitive.indices),
      });
    }
    for (const child of node.children ?? []) visit(child, matrix, name);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const root of gltf.scenes[gltf.scene ?? 0].nodes) visit(root, identity, null);
  return { materials, meshes };
}

/** Paredes, pisos e lugar dos móveis de uma planta, com a mesma geometria da maquete da página. */
async function describePlan({ plan, view, walls: fraction }) {
  const { module: maquette } = await runnerImport(join(ROOT, 'apps/lab/estate-3d-model.ts'));
  const rooms = maquette.snapRooms(readPlan(plan));
  const plain = (geometry) => ({
    position: [...geometry.getAttribute('position').array],
    normal: [...geometry.getAttribute('normal').array],
    color: [...geometry.getAttribute('color').array],
    uv: geometry.getAttribute('uv') ? [...geometry.getAttribute('uv').array] : null,
    index: [...geometry.index.array],
  });
  const { solid, trim, glass } = maquette.buildWalls(
    maquette.walls(rooms),
    maquette.CEILING * fraction,
  );
  const base = new maquette.Boxes();
  for (const { x, y, w, h } of rooms) {
    const [low, high] = [
      [x - 0.06, -maquette.SLAB, y - 0.06],
      [x + w + 0.06, -0.001, y + h + 0.06],
    ];
    base.add(low, high, maquette.TINT.slab);
  }
  return {
    size: [Math.max(...rooms.map((r) => r.x + r.w)), Math.max(...rooms.map((r) => r.y + r.h))],
    // Câmera da miniatura em tamanho real: do canto da sala para a varanda, na altura dos olhos.
    ...(() => {
      const sala = rooms.find((room) => room.id === 'sala');
      return {
        eye: [sala.x + sala.w - 0.35, 1.55, sala.y + 0.3],
        look: [sala.x + sala.w * 0.3, 1.05, sala.y + sala.h],
      };
    })(),
    walls: plain(solid),
    trim: plain(trim),
    glass: plain(glass),
    // Em tamanho real o piso da planta fica no nível do chão, sem a laje da maquete.
    base: view === 'real' ? null : plain(base.build()),
    floors: rooms.map((room) => {
      const kind = maquette.floorKind(room.id);
      const tile = kind === 'piso-deck' ? 1.2 : 2.4;
      return {
        kind,
        at: [room.x + room.w / 2, room.y + room.h / 2],
        ...plain(maquette.floorGeometry(room.w, room.h, tile)),
      };
    }),
    furniture: rooms.flatMap((room) =>
      maquette.furniture(room).map(({ piece, x, z, turn }) => ({
        piece,
        x: room.x + room.w / 2 + x,
        z: room.y + room.h / 2 + z,
        turn,
      })),
    ),
  };
}

function entryOf(model, previous, built) {
  const local = join(MEDIA, 'ar', `${model.id}.usdz`);
  const thumb = join(MEDIA, 'ar', `${model.id}.webp`);
  const image = readFileSync(thumb);
  const usdz = built ? readFileSync(local) : null;
  const entry = {
    id: model.id,
    localPath: `apps/lab/media/ar/${model.id}.usdz`,
    key: '',
    url: '',
    bytes: usdz?.length ?? previous.bytes,
    sha256: usdz ? sha256Buffer(usdz) : previous.sha256,
    contentType: 'model/vnd.usdz+zip',
    // O tamanho muda o arquivo: conteúdo novo precisa de outro envio.
    hosted: 'local',
    scale: model.scale,
    sizeMetres: built?.size ?? previous.sizeMetres,
    triangles: built?.triangles ?? previous.triangles,
    thumbnail: {
      path: `apps/lab/media/ar/${model.id}.webp`,
      ...parseWebpSize(image),
      bytes: image.length,
      sha256: sha256Buffer(image),
    },
    inputs: inputsOf(model),
  };
  if (previous?.sha256 === entry.sha256) entry.hosted = previous.hosted;
  entry.key = expectedKey(entry);
  entry.url = `${loadVideosManifest().publicOrigin}/${entry.key}`;
  return entry;
}

/** Entradas, miniaturas e links em dia com o manifesto. Não precisa dos USDZ. */
export function checkModels(manifest = loadModelsManifest()) {
  const errors = [];
  const html = [PAGE, 'apps/lab/spatial/index.html']
    .map((path) => readFileSync(join(ROOT, path), 'utf8'))
    .join('');
  const models = arModels();
  const known = new Map(manifest.models.map((item) => [item.id, item]));
  if (manifest.models.length !== models.length)
    errors.push(`${manifest.models.length} modelos no manifesto, ${models.length} esperados.`);
  for (const model of models) {
    const entry = known.get(model.id);
    if (!entry) {
      errors.push(`${model.id}: ausente em models.json.`);
      continue;
    }
    for (const { path, sha256 } of inputsOf(model)) {
      if (!entry.inputs.some((input) => input.path === path && input.sha256 === sha256))
        errors.push(`${model.id}: ${path} mudou depois do último ar:build.`);
    }
    const { path, sha256 } = entry.thumbnail;
    if (sha256Buffer(readFileSync(join(ROOT, path))) !== sha256)
      errors.push(`${model.id}: miniatura diferente do manifesto.`);
    if (!html.includes(`{{AR:${model.id}}}`)) errors.push(`${model.id}: nenhum link na página.`);
  }
  return errors;
}

async function main() {
  if (process.argv.includes('--check')) {
    const errors = checkModels();
    if (errors.length) {
      console.error(`✗ Realidade aumentada desatualizada:\n  - ${errors.join('\n  - ')}`);
      process.exit(1);
    }
    console.log(`✓ ${arModels().length} modelos de realidade aumentada em dia`);
    return;
  }
  const manifestOnly = process.argv.includes('--manifest-only');
  const at = process.argv.indexOf('--only');
  const only = at === -1 ? null : process.argv[at + 1];
  const models = arModels();
  const active = models.filter(({ id }) => !only || id === only);
  if (!active.length) throw new Error(`--only aceita: ${models.map(({ id }) => id).join(', ')}.`);
  const manifest = loadModelsManifest();
  const before = new Map(manifest.models.map((item) => [item.id, item]));
  const built = new Map();
  if (!manifestOnly) {
    const work = mkdtempSync(join(tmpdir(), 'cafeina-ar-'));
    mkdirSync(join(MEDIA, 'ar'), { recursive: true });
    const jobs = [];
    const kits = new Map();
    for (const model of active) {
      if (!kits.has(model.source)) {
        const dir = join(work, model.source);
        mkdirSync(dir);
        kits.set(model.source, join(dir, 'kit.json'));
        writeFileSync(
          kits.get(model.source),
          JSON.stringify(await expandGlb(join(MEDIA, model.source), dir)),
        );
      }
      const plan = model.plan ? join(work, `${model.id}.json`) : null;
      if (plan) writeFileSync(plan, JSON.stringify(await describePlan(model)));
      jobs.push({
        ...model,
        kit: kits.get(model.source),
        layout: plan,
        usdz: join(MEDIA, 'ar', `${model.id}.usdz`),
        thumb: join(work, `${model.id}.png`),
        report: join(work, `${model.id}-relatorio.json`),
      });
    }
    const list = join(work, 'jobs.json');
    writeFileSync(list, JSON.stringify(jobs));
    const [command, args] = process.env.BLENDER_PYTHON
      ? [process.env.BLENDER_PYTHON, [join(ROOT, BLENDER_SCRIPT), list]]
      : [process.env.BLENDER || 'blender', ['-b', '-P', join(ROOT, BLENDER_SCRIPT), '--', list]];
    execFileSync(command, args, { stdio: 'inherit' });
    for (const job of jobs) {
      const report = JSON.parse(readFileSync(job.report, 'utf8'));
      if (report.blender !== LOCK.tools.blender.version)
        throw new Error(`Blender ${report.blender} difere do lock ${LOCK.tools.blender.version}.`);
      const webp = join(MEDIA, 'ar', `${job.id}.webp`);
      for (const quality of [82, 74, 66, 58]) {
        execFileSync('ffmpeg', [
          ...['-v', 'error', '-y', '-i', job.thumb, '-c:v', 'libwebp', '-pix_fmt', 'yuva420p'],
          ...['-quality', String(quality), webp],
        ]);
        if (readFileSync(webp).length <= THUMB_BYTES) break;
      }
      built.set(job.id, report);
    }
    rmSync(work, { recursive: true, force: true });
    manifest.tools = {
      blender: LOCK.tools.blender.version,
      basisu: LOCK.tools.basisu.version,
      platform: `${process.platform}-${process.arch}`,
    };
  }
  manifest.models = models
    .filter(({ id }) => before.has(id) || built.has(id))
    .map((model) => entryOf(model, before.get(model.id), built.get(model.id)));
  writeFileSync(MODELS_MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const { id, bytes, sizeMetres, triangles } of manifest.models)
    console.log(
      `${id}: ${(bytes / 1024).toFixed(0)} KiB, ${triangles} triângulos, ${sizeMetres.join(' × ')} m`,
    );
}

if (process.argv[1] === import.meta.filename) await main();
