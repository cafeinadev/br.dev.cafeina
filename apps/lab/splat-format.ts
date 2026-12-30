/**
 * CSPL, o formato compacto das capturas em Gaussian Splatting (#210): 17 bytes por mancha, em
 * planos de um byte para o gzip render mais. scripts/splat-build.mjs escreve e o navegador lê.
 *
 *   0  'CSPL' · 4 u32 versão · 8 u32 quantidade
 *  12  f32[3] canto mínimo · 24 f32[3] tamanho da caixa
 *  36  f32 menor log(escala) · 40 f32 variação de log(escala)
 *  44  17 planos: x, y e z em 16 bits (diferença em zigue-zague, byte baixo e byte alto), três
 *      escalas em log, RGBA e o quatérnio w, x, y, z em 8 bits
 */
export const HEADER_BYTES = 44;
export const PLANES = 17;
export const VERSION = 1;

/** Palavras de 32 bits por mancha: x, y, z (f32), RGBA8 e a covariância em seis meios-floats. */
export const WORDS = 8;
/** A covariância de uma mancha de meio milímetro some num meio-float sem este fator. */
export const COV_SCALE = 4096;

export interface SplatCloud {
  count: number;
  /** x, y, z de cada mancha, para a ordenação em CPU. */
  positions: Float32Array<ArrayBuffer>;
  /** Dados prontos para a GPU, WORDS por mancha. */
  data: Uint32Array<ArrayBuffer>;
  /** Raio da esfera centrada na origem que contém todos os centros. */
  radius: number;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** Meio-float de 16 bits, com subnormais e saturação. */
export function toHalf(value: number): number {
  f32[0] = value;
  const bits = u32[0]!;
  const sign = (bits >>> 16) & 0x8000;
  const exponent = ((bits >>> 23) & 0xff) - 112;
  const mantissa = (bits & 0x7fffff) | 0x800000;
  if (exponent >= 31) return sign | 0x7bff;
  if (exponent <= 0) return exponent < -10 ? sign : sign | (mantissa >>> (14 - exponent));
  return sign | (exponent << 10) | ((bits >>> 13) & 0x3ff);
}

async function gunzip(source: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(source, 0, Math.min(2, source.byteLength));
  // Um servidor pode já ter aberto o gzip no caminho.
  if (head[0] !== 0x1f || head[1] !== 0x8b) return source;
  const stream = new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export async function decodeSplats(source: ArrayBuffer): Promise<SplatCloud> {
  const buffer = await gunzip(source);
  const view = new DataView(buffer);
  if (buffer.byteLength < HEADER_BYTES || view.getUint32(0) !== 0x4353504c)
    throw new Error('captura inválida');
  if (view.getUint32(4, true) !== VERSION) throw new Error('versão de captura desconhecida');
  const count = view.getUint32(8, true);
  if (!count || buffer.byteLength !== HEADER_BYTES + count * PLANES)
    throw new Error('captura truncada');
  const float = (at: number) => view.getFloat32(at, true);
  const plane = (index: number) => new Uint8Array(buffer, HEADER_BYTES + index * count, count);

  const positions = new Float32Array(count * 3);
  for (let axis = 0; axis < 3; axis++) {
    const low = plane(axis * 2);
    const high = plane(axis * 2 + 1);
    const min = float(12 + axis * 4);
    const step = float(24 + axis * 4) / 65535;
    let q = 0;
    for (let i = 0; i < count; i++) {
      const z = low[i]! | (high[i]! << 8);
      q = (q + ((z >>> 1) ^ -(z & 1))) & 0xffff;
      positions[i * 3 + axis] = min + q * step;
    }
  }

  const logMin = float(36);
  const logStep = float(40) / 255;
  // Quadrado da escala, já com o fator da covariância.
  const variance = Float32Array.from(
    { length: 256 },
    (_, v) => Math.exp(2 * (logMin + v * logStep)) * COV_SCALE,
  );
  const [sx, sy, sz, r, g, b, a, qw, qx, qy, qz] = Array.from({ length: 11 }, (_, i) =>
    plane(6 + i),
  ) as Uint8Array[] as [
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
    Uint8Array,
  ];

  const data = new Uint32Array(count * WORDS);
  const floats = new Float32Array(data.buffer);
  let reach = 0;
  for (let i = 0; i < count; i++) {
    const px = positions[i * 3]!;
    const py = positions[i * 3 + 1]!;
    const pz = positions[i * 3 + 2]!;
    reach = Math.max(reach, px * px + py * py + pz * pz);
    const o = i * WORDS;
    floats[o] = px;
    floats[o + 1] = py;
    floats[o + 2] = pz;
    data[o + 3] = (r[i]! | (g[i]! << 8) | (b[i]! << 16) | (a[i]! << 24)) >>> 0;

    let w = qw[i]! - 128;
    let x = qx[i]! - 128;
    let y = qy[i]! - 128;
    let z = qz[i]! - 128;
    const n = 1 / (Math.hypot(w, x, y, z) || 1);
    w *= n;
    x *= n;
    y *= n;
    z *= n;
    // Colunas da rotação: os três eixos do elipsoide. A covariância é a soma de v·e·eᵀ.
    const axes = [
      [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), variance[sx[i]!]!],
      [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), variance[sy[i]!]!],
      [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), variance[sz[i]!]!],
    ] as const;
    let xx = 0;
    let xy = 0;
    let xz = 0;
    let yy = 0;
    let yz = 0;
    let zz = 0;
    for (const [ex, ey, ez, v] of axes) {
      xx += v * ex * ex;
      xy += v * ex * ey;
      xz += v * ex * ez;
      yy += v * ey * ey;
      yz += v * ey * ez;
      zz += v * ez * ez;
    }
    data[o + 4] = (toHalf(xx) | (toHalf(xy) << 16)) >>> 0;
    data[o + 5] = (toHalf(xz) | (toHalf(yy) << 16)) >>> 0;
    data[o + 6] = (toHalf(yz) | (toHalf(zz) << 16)) >>> 0;
  }
  return { count, positions, data, radius: Math.sqrt(reach) };
}
