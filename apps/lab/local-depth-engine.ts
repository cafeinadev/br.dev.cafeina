// Motor de inferência do Depth Anything V2 Small em WebGPU (#211, acelerado em #232), sem biblioteca.
// Só faz o que esta rede precisa: um ViT de 12 blocos (DINOv2) e a cabeça convolucional do DPT. O
// arquivo de pesos vem de scripts/depth/web_model.py, que também tem a mesma conta em NumPy, usada
// como gabarito.
//
// Todo tensor é [altura, largura, canais], com os canais em grupos de 4. Os pesos ficam num único
// buffer de 8 bits (`unpack4x8snorm` × escala por canal). Quando a GPU oferece `shader-f16`, as
// ativações intermediárias usam `vec4<f16>` (metade da VRAM e da banda de memória), acumulando as
// somas internas em `f32`; quando oferece `subgroups`, `NORM` e `SOFTMAX` reduzem cada linha com
// leituras coalescidas e `subgroupAdd` / `subgroupMax`.

interface Config {
  embed: number;
  layers: number;
  heads: number;
  patch: number;
  grid: number;
  taps: number[];
  neck: number[];
  fusion: number;
  head: number;
}

interface Net {
  config: Config;
  tensors: Record<string, { shape: number[]; at: number }>;
  /** Pesos em bytes; `at` de cada tensor conta a partir daqui. */
  data: Uint8Array<ArrayBuffer>;
}

/** Altura, largura e canais de um buffer na GPU. */
interface Tensor {
  buffer: GPUBuffer;
  h: number;
  w: number;
  c: number;
}

export interface DepthEngineFeatures {
  f16: boolean;
  subgroups: boolean;
}

export interface DepthEngineOptions {
  /** Permite desligar `shader-f16` em testes de paridade para exercitar o caminho `f32`. */
  useF16?: boolean;
  /** Permite desligar `subgroups` em testes de paridade para exercitar a redução em workgroup. */
  useSubgroups?: boolean;
}

export interface DepthEngine {
  /** Lado do quadro em que a rede foi treinada e múltiplo que cada lado precisa respeitar. */
  side: number;
  patch: number;
  /** Extensões de hardware efetivamente habilitadas neste dispositivo. */
  features: DepthEngineFeatures;
  run(pixels: ImageData, onProgress?: (done: number) => void): Promise<Float32Array>;
  destroy(): void;
}

// Constantes do WebGPU em número, como nos outros motores do Lab: o TypeScript só traz os tipos.
const MAP_READ = 0x1;
const COPY_SRC = 0x4;
const COPY_DST = 0x8;
const UNIFORM = 0x40;
const STORAGE = 0x80;
const MAP_MODE_READ = 0x1;

const NONE = 0xffffffff;
const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];
const ROW_WG = 64;
const MAX_WG_X = 65535;

const f32View = new Float32Array(1);
const u32View = new Uint32Array(f32View.buffer);

/** Converte float32 para float16 IEEE-754 com saturação finita (±65504). */
export function floatToHalf(value: number): number {
  f32View[0] = value;
  const bits = u32View[0]!;
  const sign = (bits >>> 16) & 0x8000;
  const exp = ((bits >>> 23) & 0xff) - 112;
  const mantissa = (bits & 0x7fffff) | 0x800000;
  if (exp >= 31) return sign | 0x7bff;
  if (exp <= 0) return exp < -10 ? sign : sign | (mantissa >>> (14 - exp));
  return sign | (exp << 10) | ((bits >>> 13) & 0x3ff);
}

/** Converte float16 IEEE-754 de volta para float32 na leitura final. */
export function halfToFloat(h: number): number {
  const exp = (h >>> 10) & 0x1f;
  const mantissa = h & 0x3ff;
  const val = exp ? 2 ** (exp - 15) * (1 + mantissa / 1024) : (mantissa / 1024) * 2 ** -14;
  return h & 0x8000 ? -val : val;
}

function packF16(source: Float32Array): Uint16Array<ArrayBuffer> {
  const out = new Uint16Array(source.length);
  for (let i = 0; i < source.length; i++) out[i] = floatToHalf(source[i]!);
  return out;
}

export function parseNet(file: ArrayBuffer): Net {
  const view = new DataView(file);
  if (file.byteLength < 8 || view.getUint32(0, true) !== 0x31504443)
    throw new Error('arquivo do modelo irreconhecível');
  const size = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size))) as Net;
  return { ...header, data: new Uint8Array(file, 8 + size) };
}

/** Bicúbica do PyTorch (a = -0,75) numa dimensão: quatro vizinhos e pesos por posição. */
function cubicAxis(size: number, target: number) {
  return Array.from({ length: target }, (_, i) => {
    const at = ((i + 0.5) * size) / target - 0.5;
    const base = Math.floor(at);
    return [-1, 0, 1, 2].map((j) => {
      const d = Math.abs(at - base - j);
      const weight =
        d <= 1 ? 1.25 * d ** 3 - 2.25 * d ** 2 + 1 : -0.75 * (d ** 3 - 5 * d ** 2 + 8 * d - 4);
      return [Math.min(Math.max(base + j, 0), size - 1), weight] as const;
    });
  });
}

/** Token de classe e posições na grade da foto, numa tabela só: a linha 0 já soma os dois. */
function positionTable({ config, tensors, data }: Net, h: number, w: number): Float32Array {
  const { embed, grid } = config;
  const floats = (at: number, n: number) => new Float32Array(data.buffer, data.byteOffset + at, n);
  const rows = grid * grid + 1;
  const pos = tensors['pos']!;
  const scale = floats(pos.at, rows);
  const values = new Int8Array(data.buffer, data.byteOffset + pos.at + rows * 4, rows * embed);
  const cls = floats(tensors['cls']!.at, embed);
  const out = new Float32Array((h * w + 1) * embed);
  for (let c = 0; c < embed; c++) out[c] = cls[c]! + (values[c]! / 127) * scale[0]!;
  const same = h === grid && w === grid;
  const ys = same ? null : cubicAxis(grid, h);
  const xs = same ? null : cubicAxis(grid, w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const to = (y * w + x + 1) * embed;
      for (const [sy, wy] of ys?.[y] ?? [[y, 1] as const]) {
        for (const [sx, wx] of xs?.[x] ?? [[x, 1] as const]) {
          const row = sy * grid + sx + 1;
          const weight = (wy * wx * scale[row]!) / 127;
          for (let c = 0; c < embed; c++) out[to + c]! += values[row * embed + c]! * weight;
        }
      }
    }
  }
  return out;
}

// --- shaders: `p` traz os parâmetros, `net` os pesos, `a` e `b` as entradas e `o` a saída ---

function buildShaders({ f16, subgroups }: DepthEngineFeatures) {
  const directives = [
    ...(f16 ? ['enable f16;'] : []),
    ...(subgroups ? ['enable subgroups;'] : []),
  ].join('\n');
  const elem = f16 ? 'vec4<f16>' : 'vec4f';
  const packOut = f16 ? 'vec4<f16>(clamp(v, vec4f(-65504.0), vec4f(65504.0)))' : 'v';

  const head = `${directives ? `${directives}\n` : ''}struct P { v: array<vec4u, 4> }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> net: array<u32>;
@group(0) @binding(2) var<storage, read_write> o: array<${elem}>;
@group(0) @binding(3) var<storage, read> a: array<${elem}>;
@group(0) @binding(4) var<storage, read> b: array<${elem}>;
fn num(at: u32) -> vec4f {
  return vec4f(bitcast<f32>(net[at]), bitcast<f32>(net[at + 1]), bitcast<f32>(net[at + 2]), bitcast<f32>(net[at + 3]));
}
fn bias(at: u32, c: u32) -> vec4f {
  if (at == ${NONE}u) { return vec4f(0); }
  return num(at + c * 4);
}
fn rdA(i: u32) -> vec4f { return vec4f(a[i]); }
fn rdB(i: u32) -> vec4f { return vec4f(b[i]); }
fn rdO(i: u32) -> vec4f { return vec4f(o[i]); }
fn wrO(i: u32, v: vec4f) { o[i] = ${packOut}; }
`;

  /** v[0] = linhas, grupos de entrada, grupos de saída, início da entrada; v[1] = pesos, viés, saídas. */
  const dense = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let rows = p.v[0].x; let ci = p.v[0].y; let co = p.v[0].z; let start = p.v[0].w;
  let r = id.y * 4;
  if (id.x >= co || r >= rows) { return; }
  let r1 = min(r + 1, rows - 1); let r2 = min(r + 2, rows - 1); let r3 = min(r + 3, rows - 1);
  let w = p.v[1].x + p.v[1].z + id.x * 4 * ci;
  var s0 = vec4f(0); var s1 = vec4f(0); var s2 = vec4f(0); var s3 = vec4f(0);
  for (var i = 0u; i < ci; i++) {
    let m = mat4x4f(
      unpack4x8snorm(net[w + i]), unpack4x8snorm(net[w + ci + i]),
      unpack4x8snorm(net[w + 2 * ci + i]), unpack4x8snorm(net[w + 3 * ci + i]));
    s0 += rdA(start + r * ci + i) * m;
    s1 += rdA(start + r1 * ci + i) * m;
    s2 += rdA(start + r2 * ci + i) * m;
    s3 += rdA(start + r3 * ci + i) * m;
  }
  let k = num(p.v[1].x + id.x * 4);
  let c = bias(p.v[1].y, id.x);
  wrO(r3 * co + id.x, s3 * k + c);
  wrO(r2 * co + id.x, s2 * k + c);
  wrO(r1 * co + id.x, s1 * k + c);
  wrO(r * co + id.x, s0 * k + c);
}`;

  /** v[0] = entrada (h, w), saída (h, w); v[1] = grupos de entrada e saída, núcleo, passo;
   * v[2] = pesos, viés, saídas, margem; v[3].x = ReLU na entrada. */
  const conv = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let ci = p.v[1].x; let k = p.v[1].z;
  if (id.y >= p.v[0].z || id.x >= p.v[0].w) { return; }
  let row = k * k * ci;
  let w = p.v[2].x + p.v[2].z + id.z * 4 * row;
  let y = id.y * p.v[1].w; let x = id.x * p.v[1].w; let pad = p.v[2].w;
  let low = select(-65504.0, 0.0, p.v[3].x == 1u);
  var s = vec4f(0);
  for (var ky = 0u; ky < k; ky++) {
    let sy = y + ky - pad;
    if (sy >= p.v[0].x) { continue; }
    for (var kx = 0u; kx < k; kx++) {
      let sx = x + kx - pad;
      if (sx >= p.v[0].y) { continue; }
      let start = (sy * p.v[0].y + sx) * ci;
      let at = w + (ky * k + kx) * ci;
      for (var i = 0u; i < ci; i++) {
        s += max(rdA(start + i), vec4f(low)) * mat4x4f(
          unpack4x8snorm(net[at + i]), unpack4x8snorm(net[at + row + i]),
          unpack4x8snorm(net[at + 2 * row + i]), unpack4x8snorm(net[at + 3 * row + i]));
      }
    }
  }
  wrO((id.y * p.v[0].w + id.x) * p.v[1].y + id.z, s * num(p.v[2].x + id.z * 4) + bias(p.v[2].y, id.z));
}`;

  /** Convolução transposta com passo igual ao núcleo: cada pixel da saída vem de um só da entrada. */
  const grow = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let ci = p.v[1].x; let k = p.v[1].z;
  if (id.y >= p.v[0].z || id.x >= p.v[0].w) { return; }
  let row = k * k * ci;
  let at = p.v[2].x + p.v[2].z + id.z * 4 * row + ((id.y % k) * k + id.x % k) * ci;
  let start = ((id.y / k) * p.v[0].y + id.x / k) * ci;
  var s = vec4f(0);
  for (var i = 0u; i < ci; i++) {
    s += rdA(start + i) * mat4x4f(
      unpack4x8snorm(net[at + i]), unpack4x8snorm(net[at + row + i]),
      unpack4x8snorm(net[at + 2 * row + i]), unpack4x8snorm(net[at + 3 * row + i]));
  }
  wrO((id.y * p.v[0].w + id.x) * p.v[1].y + id.z, s * num(p.v[2].x + id.z * 4) + bias(p.v[2].y, id.z));
}`;

  /** Redução de uma linha inteira por workgroup (leituras coalescidas; `subgroupAdd`/`subgroupMax` quando disponível). */
  const reduceHelpers = subgroups
    ? `var<workgroup> sgS:array<f32,16>;var<workgroup> wgR:f32;
fn wgSum(val:f32,slot:u32,lane:u32,sg:u32)->f32{
let s=subgroupAdd(val);if(lane==0u){sgS[slot/sg]=s;}workgroupBarrier();
let g=(${ROW_WG}u+sg-1u)/sg;let t=subgroupAdd(select(0.0,sgS[slot],slot<g));
if(slot==0u){wgR=t;}workgroupBarrier();let r=wgR;workgroupBarrier();return r;}
fn wgMax(val:f32,slot:u32,lane:u32,sg:u32)->f32{
let m=subgroupMax(val);if(lane==0u){sgS[slot/sg]=m;}workgroupBarrier();
let g=(${ROW_WG}u+sg-1u)/sg;let t=subgroupMax(select(-1e30,sgS[slot],slot<g));
if(slot==0u){wgR=t;}workgroupBarrier();let r=wgR;workgroupBarrier();return r;}`
    : `var<workgroup> wgS:array<f32,${ROW_WG}>;
fn wgSum(val:f32,slot:u32)->f32{wgS[slot]=val;
for(var st=${ROW_WG / 2}u;st>0u;st>>=1u){workgroupBarrier();if(slot<st){wgS[slot]+=wgS[slot+st];}}
workgroupBarrier();let r=wgS[0];workgroupBarrier();return r;}
fn wgMax(val:f32,slot:u32)->f32{wgS[slot]=val;
for(var st=${ROW_WG / 2}u;st>0u;st>>=1u){workgroupBarrier();if(slot<st){wgS[slot]=max(wgS[slot],wgS[slot+st]);}}
workgroupBarrier();let r=wgS[0];workgroupBarrier();return r;}`;

  const sgParams = subgroups
    ? ', @builtin(subgroup_invocation_id) lane: u32, @builtin(subgroup_size) sgSize: u32'
    : '';
  const sgArgs = subgroups ? ', slot, lane, sgSize' : ', slot';

  /** Um workgroup por linha: leituras coalescidas na memória global. v[0] = linhas, grupos; v[1] = escala e viés. */
  const norm = `${reduceHelpers}
@compute @workgroup_size(${ROW_WG}) fn main(@builtin(workgroup_id) grp: vec3u, @builtin(local_invocation_index) slot: u32${sgParams}) {
let row = grp.y * ${MAX_WG_X}u + grp.x; let n = p.v[0].y;
if (row >= p.v[0].x) { return; }
let start = row * n; var s1 = 0.0;
for (var i = slot; i < n; i += ${ROW_WG}u) { s1 += dot(rdA(start + i), vec4f(1)); }
let mean = wgSum(s1${sgArgs}) / f32(n * 4); var s2 = 0.0;
for (var i = slot; i < n; i += ${ROW_WG}u) { let d = rdA(start + i) - mean; s2 += dot(d, d); }
let k = inverseSqrt(wgSum(s2${sgArgs}) / f32(n * 4) + 1e-6);
for (var i = slot; i < n; i += ${ROW_WG}u) {
  wrO(start + i, (rdA(start + i) - mean) * k * num(p.v[1].x + i * 4) + num(p.v[1].y + i * 4));
}}`;

  /** v[0] = tokens, tokens em grupos de 4, grupos por cabeça, cabeças; v[1].x = escala (f32). -1e4 cabe em f16 (±65504) e zera exp(). */
  const score = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let t = p.v[0].x; let tv = p.v[0].y; let d = p.v[0].z; let heads = p.v[0].w;
  if (id.x >= tv || id.y >= tv) { return; }
  let c = d * heads; let last = t - 1; let i = id.y * 4; let j = id.x * 4;
  let qi = min(vec4u(i, i + 1, i + 2, i + 3), vec4u(last)) * c + id.z * d;
  let kj = min(vec4u(j, j + 1, j + 2, j + 3), vec4u(last)) * c + id.z * d;
  var s0 = vec4f(0); var s1 = vec4f(0); var s2 = vec4f(0); var s3 = vec4f(0);
  for (var n = 0u; n < d; n++) {
    let k = mat4x4f(rdB(kj.x + n), rdB(kj.y + n), rdB(kj.z + n), rdB(kj.w + n));
    s0 += rdA(qi.x + n) * k; s1 += rdA(qi.y + n) * k; s2 += rdA(qi.z + n) * k; s3 += rdA(qi.w + n) * k;
  }
  let m = bitcast<f32>(p.v[1].x);
  let out = vec4u(j, j + 1, j + 2, j + 3) >= vec4u(t);
  let mask = vec4f(-1e4);
  let to = (id.z * tv * 4 + i) * tv + id.x;
  wrO(to, select(s0 * m, mask, out));
  wrO(to + tv, select(s1 * m, mask, out));
  wrO(to + 2 * tv, select(s2 * m, mask, out));
  wrO(to + 3 * tv, select(s3 * m, mask, out));
}`;

  /** Softmax por linha com um workgroup por linha e leituras coalescidas. v[0] = linhas, grupos por linha. */
  const softmax = `${reduceHelpers}
@compute @workgroup_size(${ROW_WG}) fn main(@builtin(workgroup_id) grp: vec3u, @builtin(local_invocation_index) slot: u32${sgParams}) {
let row = grp.y * ${MAX_WG_X}u + grp.x; let n = p.v[0].y;
if (row >= p.v[0].x) { return; }
let start = row * n; var top = -1e30;
for (var i = slot; i < n; i += ${ROW_WG}u) { let v = rdO(start + i); top = max(top, max(max(v.x, v.y), max(v.z, v.w))); }
let peak = wgMax(top${sgArgs}); var s1 = 0.0;
for (var i = slot; i < n; i += ${ROW_WG}u) { s1 += dot(exp(max(rdO(start + i) - peak, vec4f(-80))), vec4f(1)); }
let inv = 1.0 / max(wgSum(s1${sgArgs}), 1e-20);
for (var i = slot; i < n; i += ${ROW_WG}u) { wrO(start + i, exp(max(rdO(start + i) - peak, vec4f(-80))) * inv); }}`;

  /** Atenção × valores, com os mesmos parâmetros de SCORE. */
  const mix = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let t = p.v[0].x; let tv = p.v[0].y; let d = p.v[0].z; let c = d * p.v[0].w;
  let i = id.y * 4;
  if (id.x >= c || i >= t) { return; }
  let start = ((id.x / d) * tv * 4 + i) * tv;
  var s0 = vec4f(0); var s1 = vec4f(0); var s2 = vec4f(0); var s3 = vec4f(0);
  for (var n = 0u; n < tv; n++) {
    let j = min(vec4u(n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 3), vec4u(t - 1)) * c + id.x;
    let v = mat4x4f(rdB(j.x), rdB(j.y), rdB(j.z), rdB(j.w));
    s0 += v * rdA(start + n); s1 += v * rdA(start + tv + n);
    s2 += v * rdA(start + 2 * tv + n); s3 += v * rdA(start + 3 * tv + n);
  }
  wrO(i * c + id.x, s0);
  if (i + 1 < t) { wrO((i + 1) * c + id.x, s1); }
  if (i + 2 < t) { wrO((i + 2) * c + id.x, s2); }
  if (i + 3 < t) { wrO((i + 3) * c + id.x, s3); }
}`;

  /** GELU exata, com a erf de Abramowitz e Stegun 7.1.26, no próprio buffer. v[0].x = grupos. */
  const gelu = `@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.v[0].x) { return; }
  let x = rdO(i);
  let z = abs(x) * 0.7071067811865476;
  let t = 1 / (1 + 0.3275911 * z);
  let y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-z * z);
  wrO(i, 0.5 * x * (1 + sign(x) * y));
}`;

  /** o = a + b × escala por canal. v[0] = grupos, grupos por linha, escala, avanço em b e na saída. */
  const add = `@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.v[0].x) { return; }
  let at = id.x + p.v[0].w;
  var k = vec4f(1);
  if (p.v[0].z != ${NONE}u) { k = num(p.v[0].z + (id.x % p.v[0].y) * 4); }
  wrO(at, rdA(id.x) + rdB(at) * k);
}`;

  /** Bilinear com os cantos alinhados. v[0] = entrada (h, w), saída (h, w); v[1].x = grupos. */
  const resize = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let start = p.v[0].xy; let to = p.v[0].zw; let n = p.v[1].x;
  if (id.y >= to.x || id.x >= to.y) { return; }
  let at = vec2f(id.yx) * vec2f(start - 1) / vec2f(max(to - 1, vec2u(1)));
  let low = min(vec2u(at), start - 1); let high = min(low + 1, start - 1); let f = at - vec2f(low);
  let top = mix(rdA((low.x * start.y + low.y) * n + id.z), rdA((low.x * start.y + high.y) * n + id.z), f.y);
  let bottom = mix(rdA((high.x * start.y + low.y) * n + id.z), rdA((high.x * start.y + high.y) * n + id.z), f.y);
  wrO((id.y * to.y + id.x) * n + id.z, mix(top, bottom, f.x));
}`;

  return {
    head,
    steps: {
      dense: [dense, [1, 2, 3]],
      conv: [conv, [1, 2, 3]],
      grow: [grow, [1, 2, 3]],
      norm: [norm, [1, 2, 3]],
      score: [score, [2, 3, 4]],
      softmax: [softmax, [2]],
      mix: [mix, [2, 3, 4]],
      gelu: [gelu, [2]],
      add: [add, [1, 2, 3, 4]],
      resize: [resize, [2, 3]],
    } as const,
  };
}

type Step = keyof ReturnType<typeof buildShaders>['steps'];

const groups = (channels: number) => Math.ceil(channels / 4);
const rowDispatch = (rows: number) =>
  rows <= MAX_WG_X ? [rows] : [MAX_WG_X, Math.ceil(rows / MAX_WG_X)];

export async function createDepthEngine(
  file: ArrayBuffer,
  options: DepthEngineOptions = {},
): Promise<DepthEngine> {
  const net = parseNet(file);
  const { config, tensors } = net;
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('nenhuma GPU disponível para WebGPU');

  const wantF16 = (options.useF16 ?? true) && adapter.features.has('shader-f16');
  const wantSubgroups = (options.useSubgroups ?? true) && adapter.features.has('subgroups');
  const requiredFeatures: GPUFeatureName[] = [];
  if (wantF16) requiredFeatures.push('shader-f16');
  if (wantSubgroups) requiredFeatures.push('subgroups');

  let device = await adapter.requestDevice({ requiredFeatures }).catch(() => null);
  let features: DepthEngineFeatures = {
    f16: Boolean(device?.features.has('shader-f16')),
    subgroups: Boolean(device?.features.has('subgroups')),
  };
  if (!device) {
    device = await adapter.requestDevice();
    features = { f16: false, subgroups: false };
  }

  let failure = '';
  device.addEventListener('uncapturederror', ({ error }) => (failure ||= error.message));
  void device.lost.then(({ message }) => (failure ||= message || 'a GPU foi desligada'));

  const weights = device.createBuffer({ size: net.data.byteLength, usage: STORAGE | COPY_DST });
  device.queue.writeBuffer(weights, 0, net.data);

  const buildPipelineSet = async (feat: DepthEngineFeatures) => {
    const { head, steps } = buildShaders(feat);
    const entries = await Promise.all(
      Object.entries(steps).map(async ([name, [code]]) => [
        name,
        await device!.createComputePipelineAsync({
          layout: 'auto',
          compute: { module: device!.createShaderModule({ code: head + code }) },
        }),
      ]),
    );
    return { pipelines: Object.fromEntries(entries) as Record<Step, GPUComputePipeline>, steps };
  };

  // Se o compilador do driver recusar alguma extensão opcional, recua automaticamente para f32 puro.
  let compiled: Awaited<ReturnType<typeof buildPipelineSet>>;
  try {
    compiled = await buildPipelineSet(features);
  } catch {
    features = { f16: false, subgroups: false };
    compiled = await buildPipelineSet(features);
  }
  const { pipelines, steps: STEPS } = compiled;
  const vecBytes = features.f16 ? 8 : 16;

  /** Início do tensor no buffer de pesos, em palavras de 32 bits. */
  const at = (name: string) => (tensors[name] ? tensors[name].at / 4 : NONE);

  const run = async (pixels: ImageData, onProgress?: (done: number) => void) => {
    const { patch, embed, heads } = config;
    const { width, height } = pixels;
    if (width % patch || height % patch) throw new Error('lados fora do múltiplo da rede');
    const gh = height / patch;
    const gw = width / patch;
    const tokens = gh * gw + 1;
    // Buffers devolvidos ficam numa reserva por tamanho; tudo é destruído no fim da foto.
    const all: GPUBuffer[] = [];
    const spare = new Map<number, GPUBuffer[]>();
    const make = (h: number, w: number, c: number): Tensor => {
      const size = h * w * groups(c) * vecBytes;
      let buffer = spare.get(size)?.pop();
      if (!buffer) {
        buffer = device.createBuffer({ size, usage: STORAGE | COPY_DST | COPY_SRC });
        all.push(buffer);
      }
      return { buffer, h, w, c };
    };
    const free = (...list: Tensor[]) => {
      for (const { buffer } of list) {
        const same = spare.get(buffer.size);
        if (same) same.push(buffer);
        else spare.set(buffer.size, [buffer]);
      }
    };
    const uploadFloats = (target: GPUBuffer, values: Float32Array) => {
      const source = features.f16 ? packF16(values) : values;
      device.queue.writeBuffer(target, 0, source as BufferSource);
    };

    let encoder = device.createCommandEncoder();
    const step = (name: Step, out: Tensor, inputs: Tensor[], v: number[], size: number[]) => {
      const uniform = device.createBuffer({ size: 64, usage: UNIFORM, mappedAtCreation: true });
      new Uint32Array(uniform.getMappedRange()).set(v);
      uniform.unmap();
      all.push(uniform);
      const buffers = [uniform, weights, out.buffer, ...inputs.map((input) => input.buffer)];
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipelines[name]);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipelines[name].getBindGroupLayout(0),
          entries: [0, ...STEPS[name][1]].map((binding) => ({
            binding,
            resource: { buffer: buffers[binding]! },
          })),
        }),
      );
      pass.dispatchWorkgroups(size[0]!, size[1], size[2]);
      pass.end();
    };

    /** Camada densa por pixel ou token; `skip` pula linhas da entrada (o token de classe). */
    const dense = (x: Tensor, name: string, h = x.h, w = x.w, skip = 0) => {
      const channels = tensors[`${name}.w`]!.shape[0]!;
      const out = make(h, w, channels);
      const [ci, co] = [groups(x.c), groups(channels)];
      step(
        'dense',
        out,
        [x],
        [h * w, ci, co, skip * ci, at(`${name}.w`), at(`${name}.b`), channels],
        [Math.ceil(co / 8), Math.ceil((h * w) / 32)],
      );
      return out;
    };
    const conv = (
      x: Tensor,
      name: string,
      { stride = 1, pad = 0, relu = false, grow = false } = {},
    ) => {
      const [channels, k] = tensors[`${name}.w`]!.shape as [number, number];
      const side = (n: number) => (grow ? n * k : Math.floor((n + 2 * pad - k) / stride) + 1);
      const out = make(side(x.h), side(x.w), channels);
      const [ci, co] = [groups(x.c), groups(channels)];
      const shape = [x.h, x.w, out.h, out.w, ci, co, k, stride];
      step(
        grow ? 'grow' : 'conv',
        out,
        [x],
        [...shape, at(`${name}.w`), at(`${name}.b`), channels, pad, Number(relu)],
        [Math.ceil(out.w / 8), Math.ceil(out.h / 8), co],
      );
      return out;
    };
    const norm = (x: Tensor, name: string) => {
      const out = make(x.h, x.w, x.c);
      const rows = x.h * x.w;
      const v = [rows, groups(x.c), 0, 0, at(`${name}.w`), at(`${name}.b`)];
      step('norm', out, [x], v, rowDispatch(rows));
      return out;
    };
    /** a + b, devolvendo os dois à reserva. */
    const add = (a: Tensor, b: Tensor, scale = NONE) => {
      const out = make(a.h, a.w, a.c);
      const n = groups(a.c);
      const count = a.h * a.w * n;
      step('add', out, [a, b], [count, n, scale, 0], [Math.ceil(count / 256)]);
      free(a, b);
      return out;
    };
    const resize = (x: Tensor, h: number, w: number) => {
      const out = make(h, w, x.c);
      const n = groups(x.c);
      step('resize', out, [x], [x.h, x.w, h, w, n], [Math.ceil(w / 8), Math.ceil(h / 8), n]);
      free(x);
      return out;
    };
    const residual = (x: Tensor, name: string) => {
      const y = conv(x, `${name}1`, { pad: 1, relu: true });
      const z = conv(y, `${name}2`, { pad: 1, relu: true });
      free(y);
      return add(x, z);
    };
    const attention = (x: Tensor, name: string) => {
      const [q, k, v] = ['q', 'k', 'v'].map((n) => dense(x, `${name}.${n}`)) as [
        Tensor,
        Tensor,
        Tensor,
      ];
      const tv = groups(tokens);
      const d = embed / heads;
      const score = make(heads * tv * 4, tv, 4);
      const scale = new Uint32Array(new Float32Array([1 / Math.sqrt(d)]).buffer)[0]!;
      const shape = [tokens, tv, d / 4, heads, scale];
      step('score', score, [q, k], shape, [Math.ceil(tv / 8), Math.ceil(tv / 8), heads]);
      step('softmax', score, [], [score.h, tv], rowDispatch(score.h));
      const mixed = make(1, tokens, embed);
      step('mix', mixed, [score, v], shape, [Math.ceil(groups(embed) / 8), Math.ceil(tv / 8)]);
      const out = dense(mixed, `${name}.o`);
      free(q, k, v, score, mixed);
      return out;
    };

    // Um envio por bloco: a tela continua respondendo, e o progresso acompanha a GPU de verdade.
    const total = config.layers + 6;
    let done = 0;
    const flush = async () => {
      device.queue.submit([encoder.finish()]);
      encoder = device.createCommandEncoder();
      await device.queue.onSubmittedWorkDone();
      if (failure) throw new Error(failure);
      onProgress?.(++done / total);
    };

    try {
      const image = make(height, width, 4);
      const input = new Float32Array(width * height * 4);
      for (let i = 0; i < input.length; i += 4)
        for (let c = 0; c < 3; c++) input[i + c] = (pixels.data[i + c]! / 255 - MEAN[c]!) / STD[c]!;
      uploadFloats(image.buffer, input);
      const positions = make(1, tokens, embed);
      uploadFloats(positions.buffer, positionTable(net, gh, gw));

      const patches = conv(image, 'patch', { stride: patch });
      let x = make(1, tokens, embed);
      const row = groups(embed);
      const count = (tokens - 1) * row;
      encoder.copyBufferToBuffer(positions.buffer, 0, x.buffer, 0, row * vecBytes);
      step('add', x, [patches, positions], [count, row, NONE, row], [Math.ceil(count / 256)]);
      free(patches, image, positions);

      const taps: Tensor[] = [];
      for (let i = 0; i < config.layers; i++) {
        const y = norm(x, `l${i}.n1`);
        const z = attention(y, `l${i}`);
        free(y);
        x = add(x, z, at(`l${i}.s1`));
        const m = norm(x, `l${i}.n2`);
        const wide = dense(m, `l${i}.fc1`);
        const cells = tokens * groups(wide.c);
        step('gelu', wide, [], [cells], [Math.ceil(cells / 256)]);
        const narrow = dense(wide, `l${i}.fc2`);
        free(m, wide);
        x = add(x, narrow, at(`l${i}.s2`));
        if (config.taps.includes(i + 1)) taps.push(norm(x, 'norm'));
        await flush();
      }

      const featuresOut = taps.map((tap, i) => {
        const y = dense(tap, `r${i}.p`, gh, gw, 1);
        const z = i === 2 ? y : conv(y, `r${i}.r`, i < 2 ? { grow: true } : { stride: 2, pad: 1 });
        const out = conv(z, `n${i}`, { pad: 1 });
        free(tap, z);
        if (z !== y) free(y);
        return out;
      });
      await flush();

      let y: Tensor | null = null;
      for (let i = 0; i < 4; i++) {
        const feature = featuresOut[3 - i]!;
        y = residual(y ? add(y, residual(feature, `f${i}.1`)) : feature, `f${i}.2`);
        const next = featuresOut[2 - i];
        const big = resize(y, next?.h ?? y.h * 2, next?.w ?? y.w * 2);
        y = dense(big, `f${i}.p`);
        free(big);
        await flush();
      }
      const narrow = conv(y!, 'h1', { pad: 1 });
      free(y!);
      const full = resize(narrow, height, width);
      const last = conv(conv(full, 'h2', { pad: 1 }), 'h3', { relu: true });
      const size = last.buffer.size;
      const read = device.createBuffer({ size, usage: MAP_READ | COPY_DST });
      all.push(read);
      encoder.copyBufferToBuffer(last.buffer, 0, read, 0, size);
      await flush();
      await read.mapAsync(MAP_MODE_READ);
      if (features.f16) {
        const halves = new Uint16Array(read.getMappedRange());
        return Float32Array.from({ length: width * height }, (_, i) =>
          Math.max(halfToFloat(halves[i * 4]!), 0),
        );
      }
      const values = new Float32Array(read.getMappedRange());
      return Float32Array.from({ length: width * height }, (_, i) => Math.max(values[i * 4]!, 0));
    } finally {
      for (const buffer of all) buffer.destroy();
    }
  };

  return {
    side: config.grid * config.patch,
    patch: config.patch,
    features,
    run,
    destroy: () => device.destroy(),
  };
}
