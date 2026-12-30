// Motor de inferência do Depth Anything V2 Small em WebGPU (#211), sem biblioteca. Só faz o que esta
// rede precisa: um ViT de 12 blocos (DINOv2) e a cabeça convolucional do DPT. O arquivo de pesos vem
// de scripts/depth/web_model.py, que também tem a mesma conta em NumPy, usada como gabarito.
//
// Todo tensor é [altura, largura, canais], com os canais em grupos de 4 (`vec4f`). O arquivo inteiro
// vira um único buffer de pesos em 8 bits, lidos com `unpack4x8snorm` e multiplicados pela escala do
// canal de saída, então a GPU guarda os mesmos 25 MB do download.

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

export interface DepthEngine {
  /** Lado do quadro em que a rede foi treinada e múltiplo que cada lado precisa respeitar. */
  side: number;
  patch: number;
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

const HEAD = `struct P { v: array<vec4u, 4> }
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> net: array<u32>;
@group(0) @binding(2) var<storage, read_write> o: array<vec4f>;
@group(0) @binding(3) var<storage, read> a: array<vec4f>;
@group(0) @binding(4) var<storage, read> b: array<vec4f>;
fn num(at: u32) -> vec4f {
  return vec4f(bitcast<f32>(net[at]), bitcast<f32>(net[at + 1]), bitcast<f32>(net[at + 2]), bitcast<f32>(net[at + 3]));
}
fn bias(at: u32, c: u32) -> vec4f {
  if (at == ${NONE}u) { return vec4f(0); }
  return num(at + c * 4);
}
`;

/** v[0] = linhas, grupos de entrada, grupos de saída, início da entrada; v[1] = pesos, viés, saídas. */
const DENSE = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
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
    s0 += a[start + r * ci + i] * m;
    s1 += a[start + r1 * ci + i] * m;
    s2 += a[start + r2 * ci + i] * m;
    s3 += a[start + r3 * ci + i] * m;
  }
  let k = num(p.v[1].x + id.x * 4);
  let c = bias(p.v[1].y, id.x);
  o[r3 * co + id.x] = s3 * k + c;
  o[r2 * co + id.x] = s2 * k + c;
  o[r1 * co + id.x] = s1 * k + c;
  o[r * co + id.x] = s0 * k + c;
}`;

/** v[0] = entrada (h, w), saída (h, w); v[1] = grupos de entrada e saída, núcleo, passo;
 * v[2] = pesos, viés, saídas, margem; v[3].x = ReLU na entrada. */
const CONV = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let ci = p.v[1].x; let k = p.v[1].z;
  if (id.y >= p.v[0].z || id.x >= p.v[0].w) { return; }
  let row = k * k * ci;
  let w = p.v[2].x + p.v[2].z + id.z * 4 * row;
  let y = id.y * p.v[1].w; let x = id.x * p.v[1].w; let pad = p.v[2].w;
  let low = select(-1e30, 0.0, p.v[3].x == 1u);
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
        s += max(a[start + i], vec4f(low)) * mat4x4f(
          unpack4x8snorm(net[at + i]), unpack4x8snorm(net[at + row + i]),
          unpack4x8snorm(net[at + 2 * row + i]), unpack4x8snorm(net[at + 3 * row + i]));
      }
    }
  }
  o[(id.y * p.v[0].w + id.x) * p.v[1].y + id.z] = s * num(p.v[2].x + id.z * 4) + bias(p.v[2].y, id.z);
}`;

/** Convolução transposta com passo igual ao núcleo: cada pixel da saída vem de um só da entrada. */
const GROW = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let ci = p.v[1].x; let k = p.v[1].z;
  if (id.y >= p.v[0].z || id.x >= p.v[0].w) { return; }
  let row = k * k * ci;
  let at = p.v[2].x + p.v[2].z + id.z * 4 * row + ((id.y % k) * k + id.x % k) * ci;
  let start = ((id.y / k) * p.v[0].y + id.x / k) * ci;
  var s = vec4f(0);
  for (var i = 0u; i < ci; i++) {
    s += a[start + i] * mat4x4f(
      unpack4x8snorm(net[at + i]), unpack4x8snorm(net[at + row + i]),
      unpack4x8snorm(net[at + 2 * row + i]), unpack4x8snorm(net[at + 3 * row + i]));
  }
  o[(id.y * p.v[0].w + id.x) * p.v[1].y + id.z] = s * num(p.v[2].x + id.z * 4) + bias(p.v[2].y, id.z);
}`;

/** v[0] = linhas, grupos; v[1] = escala e viés. */
const NORM = `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = p.v[0].y;
  if (id.x >= p.v[0].x) { return; }
  let start = id.x * n;
  var sum = vec4f(0);
  for (var i = 0u; i < n; i++) { sum += a[start + i]; }
  let mean = dot(sum, vec4f(1)) / f32(n * 4);
  var square = 0.0;
  for (var i = 0u; i < n; i++) { let d = a[start + i] - mean; square += dot(d, d); }
  let k = inverseSqrt(square / f32(n * 4) + 1e-6);
  for (var i = 0u; i < n; i++) {
    o[start + i] = (a[start + i] - mean) * k * num(p.v[1].x + i * 4) + num(p.v[1].y + i * 4);
  }
}`;

/** v[0] = tokens, tokens em grupos de 4, grupos por cabeça, cabeças; v[1].x = escala (f32). */
const SCORE = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let t = p.v[0].x; let tv = p.v[0].y; let d = p.v[0].z; let heads = p.v[0].w;
  if (id.x >= tv || id.y >= tv) { return; }
  let c = d * heads; let last = t - 1; let i = id.y * 4; let j = id.x * 4;
  let qi = min(vec4u(i, i + 1, i + 2, i + 3), vec4u(last)) * c + id.z * d;
  let kj = min(vec4u(j, j + 1, j + 2, j + 3), vec4u(last)) * c + id.z * d;
  var s0 = vec4f(0); var s1 = vec4f(0); var s2 = vec4f(0); var s3 = vec4f(0);
  for (var n = 0u; n < d; n++) {
    let k = mat4x4f(b[kj.x + n], b[kj.y + n], b[kj.z + n], b[kj.w + n]);
    s0 += a[qi.x + n] * k; s1 += a[qi.y + n] * k; s2 += a[qi.z + n] * k; s3 += a[qi.w + n] * k;
  }
  let m = bitcast<f32>(p.v[1].x);
  let out = vec4u(j, j + 1, j + 2, j + 3) >= vec4u(t);
  let to = (id.z * tv * 4 + i) * tv + id.x;
  o[to] = select(s0 * m, vec4f(-1e30), out);
  o[to + tv] = select(s1 * m, vec4f(-1e30), out);
  o[to + 2 * tv] = select(s2 * m, vec4f(-1e30), out);
  o[to + 3 * tv] = select(s3 * m, vec4f(-1e30), out);
}`;

/** Softmax por linha, no próprio buffer. v[0] = linhas, grupos por linha. */
const SOFTMAX = `@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let n = p.v[0].y;
  if (id.x >= p.v[0].x) { return; }
  let start = id.x * n;
  var top = o[start];
  for (var i = 1u; i < n; i++) { top = max(top, o[start + i]); }
  let peak = max(max(top.x, top.y), max(top.z, top.w));
  var sum = 0.0;
  for (var i = 0u; i < n; i++) {
    let e = exp(max(o[start + i] - peak, vec4f(-80)));
    o[start + i] = e;
    sum += dot(e, vec4f(1));
  }
  for (var i = 0u; i < n; i++) { o[start + i] /= sum; }
}`;

/** Atenção × valores, com os mesmos parâmetros de SCORE. */
const MIX = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let t = p.v[0].x; let tv = p.v[0].y; let d = p.v[0].z; let c = d * p.v[0].w;
  let i = id.y * 4;
  if (id.x >= c || i >= t) { return; }
  let start = ((id.x / d) * tv * 4 + i) * tv;
  var s0 = vec4f(0); var s1 = vec4f(0); var s2 = vec4f(0); var s3 = vec4f(0);
  for (var n = 0u; n < tv; n++) {
    let j = min(vec4u(n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 3), vec4u(t - 1)) * c + id.x;
    let v = mat4x4f(b[j.x], b[j.y], b[j.z], b[j.w]);
    s0 += v * a[start + n]; s1 += v * a[start + tv + n];
    s2 += v * a[start + 2 * tv + n]; s3 += v * a[start + 3 * tv + n];
  }
  o[i * c + id.x] = s0;
  if (i + 1 < t) { o[(i + 1) * c + id.x] = s1; }
  if (i + 2 < t) { o[(i + 2) * c + id.x] = s2; }
  if (i + 3 < t) { o[(i + 3) * c + id.x] = s3; }
}`;

/** GELU exata, com a erf de Abramowitz e Stegun 7.1.26, no próprio buffer. v[0].x = grupos. */
const GELU = `@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= p.v[0].x) { return; }
  let x = o[i];
  let z = abs(x) * 0.7071067811865476;
  let t = 1 / (1 + 0.3275911 * z);
  let y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-z * z);
  o[i] = 0.5 * x * (1 + sign(x) * y);
}`;

/** o = a + b × escala por canal. v[0] = grupos, grupos por linha, escala, avanço em b e na saída. */
const ADD = `@compute @workgroup_size(256) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= p.v[0].x) { return; }
  let at = id.x + p.v[0].w;
  var k = vec4f(1);
  if (p.v[0].z != ${NONE}u) { k = num(p.v[0].z + (id.x % p.v[0].y) * 4); }
  o[at] = a[id.x] + b[at] * k;
}`;

/** Bilinear com os cantos alinhados. v[0] = entrada (h, w), saída (h, w); v[1].x = grupos. */
const RESIZE = `@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let start = p.v[0].xy; let to = p.v[0].zw; let n = p.v[1].x;
  if (id.y >= to.x || id.x >= to.y) { return; }
  let at = vec2f(id.yx) * vec2f(start - 1) / vec2f(max(to - 1, vec2u(1)));
  let low = min(vec2u(at), start - 1); let high = min(low + 1, start - 1); let f = at - vec2f(low);
  let top = mix(a[(low.x * start.y + low.y) * n + id.z], a[(low.x * start.y + high.y) * n + id.z], f.y);
  let bottom = mix(a[(high.x * start.y + low.y) * n + id.z], a[(high.x * start.y + high.y) * n + id.z], f.y);
  o[(id.y * to.y + id.x) * n + id.z] = mix(top, bottom, f.x);
}`;

/** Código e buffers que cada passo usa: pesos (1), saída (2) e entradas (3 e 4). */
const STEPS = {
  dense: [DENSE, [1, 2, 3]],
  conv: [CONV, [1, 2, 3]],
  grow: [GROW, [1, 2, 3]],
  norm: [NORM, [1, 2, 3]],
  score: [SCORE, [2, 3, 4]],
  softmax: [SOFTMAX, [2]],
  mix: [MIX, [2, 3, 4]],
  gelu: [GELU, [2]],
  add: [ADD, [1, 2, 3, 4]],
  resize: [RESIZE, [2, 3]],
} as const;
type Step = keyof typeof STEPS;

const groups = (channels: number) => Math.ceil(channels / 4);

export async function createDepthEngine(file: ArrayBuffer): Promise<DepthEngine> {
  const net = parseNet(file);
  const { config, tensors } = net;
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('nenhuma GPU disponível para WebGPU');
  const device = await adapter.requestDevice();
  let failure = '';
  device.addEventListener('uncapturederror', ({ error }) => (failure ||= error.message));
  void device.lost.then(({ message }) => (failure ||= message || 'a GPU foi desligada'));

  const weights = device.createBuffer({ size: net.data.byteLength, usage: STORAGE | COPY_DST });
  device.queue.writeBuffer(weights, 0, net.data);

  const pipelines = Object.fromEntries(
    await Promise.all(
      Object.entries(STEPS).map(async ([name, [code]]) => [
        name,
        await device.createComputePipelineAsync({
          layout: 'auto',
          compute: { module: device.createShaderModule({ code: HEAD + code }) },
        }),
      ]),
    ),
  ) as Record<Step, GPUComputePipeline>;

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
      const size = h * w * groups(c) * 16;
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
      step('norm', out, [x], v, [Math.ceil(rows / 64)]);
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
      step('softmax', score, [], [score.h, tv], [Math.ceil(score.h / 64)]);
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
      device.queue.writeBuffer(image.buffer, 0, input);
      const positions = make(1, tokens, embed);
      device.queue.writeBuffer(positions.buffer, 0, positionTable(net, gh, gw) as BufferSource);

      const patches = conv(image, 'patch', { stride: patch });
      let x = make(1, tokens, embed);
      const row = groups(embed);
      const count = (tokens - 1) * row;
      encoder.copyBufferToBuffer(positions.buffer, 0, x.buffer, 0, row * 16);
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

      const features = taps.map((tap, i) => {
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
        const feature = features[3 - i]!;
        y = residual(y ? add(y, residual(feature, `f${i}.1`)) : feature, `f${i}.2`);
        const next = features[2 - i];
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
      const values = new Float32Array(read.getMappedRange());
      return Float32Array.from({ length: width * height }, (_, i) => Math.max(values[i * 4]!, 0));
    } finally {
      for (const buffer of all) buffer.destroy();
    }
  };

  return {
    side: config.grid * config.patch,
    patch: config.patch,
    run,
    destroy: () => device.destroy(),
  };
}
