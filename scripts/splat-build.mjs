// splat:build — converte capturas .splat ou .ply (com Harmônicos Esféricos #234) no formato CSPL (#210).
//   npm run splat:build                       # lê inputs/splats/, escreve a captura e o manifesto
//   npm run splat:build -- --out <pasta>      # escreve só o arquivo, para comparar
//   npm run splat:build -- --manifest-only    # atualiza hashes dos geradores sem reprocessar originais
//   npm run splat:build -- --check            # confere manifesto e gerador, sem o original nem rede
// O original fica fora do Git: baixe-o do endereço `source.url` do manifesto para inputs/splats/.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import {
  HEADER_BYTES,
  HEADER_BYTES_V2,
  PLANES,
  shCoeffsForDegree,
  VERSION,
  VERSION_SH,
} from '../apps/lab/splat-format.ts';

const ROOT = resolve(import.meta.dirname, '..');
const MANIFEST = join(ROOT, 'apps/lab/media/splats.json');
const GENERATORS = ['scripts/splat-build.mjs', 'apps/lab/splat-format.ts'];
const SOURCE_STRIDE = 32;
const SH_C0 = 0.28209479177387814;
// Sinais da rotação de 180° em X ((x, y, z) -> (x, -y, -z)) para as 8 bases de SH (graus 1 e 2).
const SH_FLIP_X = [-1, -1, 1, -1, 1, 1, -1, 1];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/** Entradas, com a licença conferida na origem. */
export const CAPTURES = [
  {
    id: 'planta',
    title: 'Houseplant',
    input: 'inputs/splats/plant.splat',
    // Manchas com opacidade abaixo disto (de 255) não aparecem e só ocupam espaço.
    minAlpha: 3,
    source: {
      author: 'Marcel Padilla',
      collection: 'splats, a free collection of 3D Gaussian splat objects',
      page: 'https://marcelpadilla.com/Gaussian_Splat_Object_Dataset/',
      repository: 'https://github.com/marcelpadilla/splats',
      revision: 'c3e5ec0a8ddb3ab26f28a067a29d272fe1a23411',
      url: 'https://raw.githubusercontent.com/marcelpadilla/splats/c3e5ec0a8ddb3ab26f28a067a29d272fe1a23411/data/plant/plant.splat',
      bytes: 3636736,
      sha256: 'ce9d490b18f16d6730d832227bf541431b8b1a5d167c5a3fe89af4f324c0d8fd',
      method: 'Vídeo de celular, poses no COLMAP e treino no Brush, recortado à mão pelo autor',
    },
    license: {
      id: 'CC-BY-4.0',
      url: 'https://creativecommons.org/licenses/by/4.0/',
      commercialUse: true,
      attribution: 'Marcel Padilla',
      evidence: 'LICENSE do repositório cita `plant` entre as capturas do autor em CC BY 4.0',
      checkedAt: '2026-12-30',
    },
    changes: [
      'Eixo vertical virado para cima',
      'Manchas quase transparentes removidas',
      'Posição em 16 bits e escala em 8 bits (log), em ordem de Morton e gzip',
    ],
  },
];

const spread = (v) => {
  let out = 0n;
  for (let bit = 0; bit < 16; bit++) out |= BigInt((v >> bit) & 1) << BigInt(bit * 3);
  return out;
};

const clampByte = (v) => Math.min(255, Math.max(0, Math.round(v)));

/** Lê um .ply binário little-endian do 3DGS (x,y,z, f_dc_0..2, f_rest_*, opacity, scale_0..2, rot_0..3). */
function parsePlySplats(source, maxShDegree = 2) {
  const headerEnd = source.indexOf('end_header\n');
  const crlfEnd = headerEnd < 0 ? source.indexOf('end_header\r\n') : -1;
  if (headerEnd < 0 && crlfEnd < 0) throw new Error('.ply sem fim de cabeçalho');
  const bodyAt = headerEnd >= 0 ? headerEnd + 11 : crlfEnd + 12;
  const header = source.subarray(0, bodyAt).toString('ascii');
  if (!header.includes('format binary_little_endian'))
    throw new Error('.ply precisa estar em binary_little_endian');

  let vertexCount = 0;
  const props = [];
  let inVertex = false;
  for (const rawLine of header.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('element ')) {
      inVertex = line.startsWith('element vertex ');
      if (inVertex) vertexCount = Number(line.split(/\s+/)[2]);
    } else if (inVertex && line.startsWith('property ')) {
      const [, type, name] = line.split(/\s+/);
      const size =
        type === 'float' || type === 'float32' ? 4 : type === 'uchar' || type === 'uint8' ? 1 : 0;
      if (!size) throw new Error(`.ply com tipo não suportado (${type})`);
      props.push({ name, type, size });
    }
  }
  const stride = props.reduce((s, p) => s + p.size, 0);
  if (!vertexCount || source.length < bodyAt + vertexCount * stride)
    throw new Error('.ply truncado ou vazio');

  const offsets = {};
  let cursor = 0;
  for (const p of props) {
    offsets[p.name] = cursor;
    cursor += p.size;
  }
  for (const req of [
    'x',
    'y',
    'z',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
    'opacity',
    'scale_0',
    'scale_1',
    'scale_2',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
  ]) {
    if (offsets[req] === undefined) throw new Error(`.ply sem propriedade obrigatória: ${req}`);
  }

  // No .ply oficial da Inria, f_rest é gravado por canal [R0..Rn-1, G0..Gn-1, B0..Bn-1].
  let restPerChannel = 0;
  while (offsets[`f_rest_${restPerChannel * 3 + 2}`] !== undefined) restPerChannel++;
  const availDegree = restPerChannel >= 8 ? 2 : restPerChannel >= 3 ? 1 : 0;
  const shDegree = Math.min(maxShDegree, availDegree);
  const basisCount = shDegree === 2 ? 8 : shDegree === 1 ? 3 : 0;

  const entries = [];
  for (let i = 0; i < vertexCount; i++) {
    const base = bodyAt + i * stride;
    const f = (name) => source.readFloatLE(base + offsets[name]);
    const alpha = clampByte((1 / (1 + Math.exp(-f('opacity')))) * 255);
    const rgba = [
      clampByte((0.5 + SH_C0 * f('f_dc_0')) * 255),
      clampByte((0.5 + SH_C0 * f('f_dc_1')) * 255),
      clampByte((0.5 + SH_C0 * f('f_dc_2')) * 255),
      alpha,
    ];
    let rq = [f('rot_0'), f('rot_1'), f('rot_2'), f('rot_3')];
    const rn = Math.hypot(...rq) || 1;
    rq = rq.map((v) => clampByte((v / rn) * 128 + 128));

    const sh = basisCount ? new Float32Array(basisCount * 3) : null;
    if (sh) {
      for (let b = 0; b < basisCount; b++) {
        sh[b * 3] = f(`f_rest_${b}`);
        sh[b * 3 + 1] = f(`f_rest_${restPerChannel + b}`);
        sh[b * 3 + 2] = f(`f_rest_${restPerChannel * 2 + b}`);
      }
    }
    entries.push({
      pos: [f('x'), f('y'), f('z')],
      logs: [f('scale_0'), f('scale_1'), f('scale_2')],
      rgba,
      quatBytes: rq,
      sh,
    });
  }
  return { entries, shDegree };
}

/**
 * Converte .splat (32 B/mancha) ou .ply 3DGS em CSPL (sem gzip).
 * Mantém VERSION = 1 (44 B, 17 planos) quando shDegree === 0, e escreve VERSION_SH = 2 (52 B) quando
 * há Harmônicos Esféricos de grau 1 ou 2 (#234).
 */
export function encodeSplats(
  source,
  { minAlpha = 0, maxShDegree = 2, sh = null, shDegree: explicitDegree = 0 } = {},
) {
  const isPly =
    (source.length >= 4 && source.subarray(0, 4).toString('ascii') === 'ply\n') ||
    (source.length >= 5 && source.subarray(0, 5).toString('ascii') === 'ply\r\n');

  let rawEntries;
  let shDegree = 0;
  if (isPly) {
    const parsed = parsePlySplats(source, maxShDegree);
    rawEntries = parsed.entries;
    shDegree = parsed.shDegree;
  } else {
    if (!source.length || source.length % SOURCE_STRIDE)
      throw new Error('.splat com tamanho inválido');
    const total = source.length / SOURCE_STRIDE;
    const float = (i, at) => source.readFloatLE(i * SOURCE_STRIDE + at);
    const byte = (i, at) => source[i * SOURCE_STRIDE + at];
    const shCoeffs = sh ? shCoeffsForDegree(explicitDegree) : 0;
    if (sh && sh.length !== total * shCoeffs)
      throw new Error('vetor SH incompatível com a quantidade de manchas');
    shDegree = shCoeffs ? explicitDegree : 0;
    rawEntries = Array.from({ length: total }, (_, i) => ({
      pos: [float(i, 0), float(i, 4), float(i, 8)],
      logs: [12, 16, 20].map((at) => Math.log(Math.max(float(i, at), 1e-4))),
      rgba: [byte(i, 24), byte(i, 25), byte(i, 26), byte(i, 27)],
      quatBytes: [byte(i, 28), byte(i, 29), byte(i, 30), byte(i, 31)],
      sh: shCoeffs ? sh.subarray(i * shCoeffs, (i + 1) * shCoeffs) : null,
    }));
  }

  const kept = rawEntries.filter((e) => e.rgba[3] >= minAlpha);
  // Meia volta em X: a captura tem -Y para cima. Os coeficientes SH giram junto (SH_FLIP_X).
  const points = kept.map(({ pos }) => [pos[0], -pos[1], -pos[2]]);
  const min = [0, 1, 2].map((a) => points.reduce((m, p) => Math.min(m, p[a]), Infinity));
  const size = [0, 1, 2].map((a) => points.reduce((m, p) => Math.max(m, p[a]), -Infinity) - min[a]);
  const logs = kept.map((e) => e.logs);
  const logMin = logs.reduce((m, s) => Math.min(m, ...s), Infinity);
  const logSize = logs.reduce((m, s) => Math.max(m, ...s), -Infinity) - logMin;

  const shCoeffs = shCoeffsForDegree(shDegree);
  let shScale = 0;
  const rotatedSh = kept.map(({ sh: coeffs }) => {
    if (!coeffs || !shCoeffs) return null;
    const out = new Float32Array(shCoeffs);
    const basisCount = shCoeffs / 3;
    for (let b = 0; b < basisCount; b++) {
      const sign = SH_FLIP_X[b];
      for (let c = 0; c < 3; c++) {
        const val = coeffs[b * 3 + c] * sign;
        out[b * 3 + c] = val;
        const abs = Math.abs(val);
        if (abs > shScale) shScale = abs;
      }
    }
    return out;
  });

  const rows = kept.map((entry, n) => {
    const q = points[n].map((v, a) => Math.round(((v - min[a]) / (size[a] || 1)) * 65535));
    const [w, x, y, z] = entry.quatBytes.map((v) => v - 128);
    let rotation = [-x, w, -z, y];
    if (rotation[0] < 0) rotation = rotation.map((v) => -v);
    const shBytes =
      shCoeffs > 0
        ? Array.from(rotatedSh[n], (v) =>
            shScale > 1e-8 ? clampByte(Math.round((v / shScale) * 127) + 128) : 128,
          )
        : [];
    return {
      order: spread(q[0]) | (spread(q[1]) << 1n) | (spread(q[2]) << 2n),
      q,
      rest: [
        ...logs[n].map((v) => Math.round(((v - logMin) / (logSize || 1)) * 255)),
        ...entry.rgba,
        ...rotation.map((v) => Math.min(255, Math.max(0, v + 128))),
        ...shBytes,
      ],
    };
  });
  // Vizinhos no espaço ficam vizinhos no arquivo: as diferenças encolhem e a GPU lê em ordem.
  rows.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

  const count = rows.length;
  const useV2 = shCoeffs > 0;
  const headerBytes = useV2 ? HEADER_BYTES_V2 : HEADER_BYTES;
  const totalPlanes = PLANES + shCoeffs;
  const out = Buffer.alloc(headerBytes + count * totalPlanes);
  out.write('CSPL', 0, 'ascii');
  out.writeUInt32LE(useV2 ? VERSION_SH : VERSION, 4);
  out.writeUInt32LE(count, 8);
  [...min, ...size, logMin, logSize].forEach((v, k) => out.writeFloatLE(v, 12 + k * 4));
  if (useV2) {
    out.writeUInt32LE(shDegree, 44);
    out.writeFloatLE(shScale, 48);
  }
  const previous = [0, 0, 0];
  rows.forEach(({ q, rest }, i) => {
    const put = (plane, value) => (out[headerBytes + plane * count + i] = value);
    q.forEach((value, axis) => {
      const delta = ((value - previous[axis]) << 16) >> 16;
      const zigzag = ((delta << 1) ^ (delta >> 31)) & 0xffff;
      put(axis * 2, zigzag & 255);
      put(axis * 2 + 1, zigzag >> 8);
      previous[axis] = value;
    });
    rest.forEach((value, k) => put(6 + k, value));
  });
  return out;
}

const generators = () =>
  GENERATORS.map((path) => ({ path, sha256: sha256(readFileSync(join(ROOT, path))) }));

/** Regras que não dependem do original: gerador em dia, licença comercial e entrada declarada. */
export function checkSplats(manifest) {
  const errors = [];
  if (JSON.stringify(manifest.generators) !== JSON.stringify(generators()))
    errors.push('gerador mudou; rode npm run splat:build');
  if (manifest.splats?.length !== CAPTURES.length) errors.push('capturas fora do manifesto');
  for (const { id, source, license, changes } of CAPTURES) {
    const entry = manifest.splats?.find((item) => item.id === id);
    if (!entry) errors.push(`${id}: ausente`);
    else if (
      JSON.stringify([entry.source, entry.license, entry.changes]) !==
      JSON.stringify([source, license, changes])
    )
      errors.push(`${id}: procedência divergente do gerador`);
    if (!license.commercialUse) errors.push(`${id}: licença sem uso comercial`);
  }
  return errors;
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--check')) {
    const errors = checkSplats(JSON.parse(readFileSync(MANIFEST, 'utf8')));
    if (errors.length) throw new Error(errors.join('; '));
    console.log('✓ capturas em Gaussian Splatting com procedência em dia');
    return;
  }
  if (args.includes('--manifest-only')) {
    const existing = JSON.parse(readFileSync(MANIFEST, 'utf8'));
    const next = { ...existing, generators: generators() };
    writeFileSync(MANIFEST, `${JSON.stringify(next, null, 2)}\n`);
    console.log('✓ manifesto de Gaussian Splatting atualizado (--manifest-only)');
    return;
  }
  const at = args.indexOf('--out');
  const out = at < 0 ? join(ROOT, 'apps/lab/media/splats') : resolve(args[at + 1]);
  mkdirSync(out, { recursive: true });
  let previous = [];
  try {
    previous = JSON.parse(readFileSync(MANIFEST, 'utf8')).splats;
  } catch {
    // Primeira geração.
  }
  const splats = CAPTURES.map(({ input, minAlpha, title, id, ...meta }) => {
    const source = readFileSync(join(ROOT, input));
    if (sha256(source) !== meta.source.sha256) throw new Error(`${input} difere do original`);
    const raw = encodeSplats(source, { minAlpha });
    const packed = gzipSync(raw, { level: 9 });
    // O byte de sistema operacional do gzip muda entre macOS e Linux.
    packed[9] = 255;
    const hash = sha256(packed);
    const key = `models/${id}.${hash.slice(0, 12)}.cspl`;
    writeFileSync(join(out, `${id}.cspl`), packed);
    const old = previous.find((item) => item.sha256 === hash);
    console.log(
      `✓ ${id}: ${raw.readUInt32LE(8)} manchas, ${raw.length} B abertos, ${packed.length} B`,
    );
    return {
      id,
      title,
      localPath: `apps/lab/media/splats/${id}.cspl`,
      key,
      url: `https://media.cafeina.dev.br/${key}`,
      bytes: packed.length,
      sha256: hash,
      contentType: 'application/octet-stream',
      hosted: old?.hosted ?? 'local',
      count: raw.readUInt32LE(8),
      minAlpha,
      ...meta,
    };
  });
  if (at >= 0) return;
  const manifest = { schemaVersion: 1, issue: 210, generators: generators(), splats };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`✗ ${error.message}`);
    process.exit(1);
  }
}
