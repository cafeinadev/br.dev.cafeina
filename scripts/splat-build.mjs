// splat:build — converte uma captura .splat no formato compacto CSPL do Lab (#210).
//   npm run splat:build                    # lê inputs/splats/, escreve a captura e o manifesto
//   npm run splat:build -- --out <pasta>   # escreve só o arquivo, para comparar
//   npm run splat:build -- --check         # confere manifesto e gerador, sem o original nem rede
// O original fica fora do Git: baixe-o do endereço `source.url` do manifesto para inputs/splats/.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { HEADER_BYTES, PLANES, VERSION } from '../apps/lab/splat-format.ts';

const ROOT = resolve(import.meta.dirname, '..');
const MANIFEST = join(ROOT, 'apps/lab/media/splats.json');
const GENERATORS = ['scripts/splat-build.mjs', 'apps/lab/splat-format.ts'];
const SOURCE_STRIDE = 32;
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

/** Converte o .splat (posição, escala, RGBA e quatérnio) em CSPL, sem o gzip. */
export function encodeSplats(source, { minAlpha = 0 } = {}) {
  if (!source.length || source.length % SOURCE_STRIDE)
    throw new Error('.splat com tamanho inválido');
  const float = (i, at) => source.readFloatLE(i * SOURCE_STRIDE + at);
  const byte = (i, at) => source[i * SOURCE_STRIDE + at];
  const kept = [];
  for (let i = 0; i < source.length / SOURCE_STRIDE; i++) if (byte(i, 27) >= minAlpha) kept.push(i);

  // Meia volta em X: a captura tem -Y para cima.
  const points = kept.map((i) => [float(i, 0), -float(i, 4), -float(i, 8)]);
  const min = [0, 1, 2].map((a) => points.reduce((m, p) => Math.min(m, p[a]), Infinity));
  const size = [0, 1, 2].map((a) => points.reduce((m, p) => Math.max(m, p[a]), -Infinity) - min[a]);
  const logs = kept.map((i) => [12, 16, 20].map((at) => Math.log(Math.max(float(i, at), 1e-4))));
  const logMin = logs.reduce((m, s) => Math.min(m, ...s), Infinity);
  const logSize = logs.reduce((m, s) => Math.max(m, ...s), -Infinity) - logMin;

  const rows = kept.map((i, n) => {
    const q = points[n].map((v, a) => Math.round(((v - min[a]) / (size[a] || 1)) * 65535));
    const [w, x, y, z] = [28, 29, 30, 31].map((at) => byte(i, at) - 128);
    let rotation = [-x, w, -z, y];
    if (rotation[0] < 0) rotation = rotation.map((v) => -v);
    return {
      order: spread(q[0]) | (spread(q[1]) << 1n) | (spread(q[2]) << 2n),
      q,
      rest: [
        ...logs[n].map((v) => Math.round(((v - logMin) / (logSize || 1)) * 255)),
        ...[24, 25, 26, 27].map((at) => byte(i, at)),
        ...rotation.map((v) => Math.min(255, Math.max(0, v + 128))),
      ],
    };
  });
  // Vizinhos no espaço ficam vizinhos no arquivo: as diferenças encolhem e a GPU lê em ordem.
  rows.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

  const count = rows.length;
  const out = Buffer.alloc(HEADER_BYTES + count * PLANES);
  out.write('CSPL', 0, 'ascii');
  out.writeUInt32LE(VERSION, 4);
  out.writeUInt32LE(count, 8);
  [...min, ...size, logMin, logSize].forEach((v, k) => out.writeFloatLE(v, 12 + k * 4));
  const previous = [0, 0, 0];
  rows.forEach(({ q, rest }, i) => {
    const put = (plane, value) => (out[HEADER_BYTES + plane * count + i] = value);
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
