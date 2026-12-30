/**
 * Gaussian Splatting em WebGPU (#210, acelerado com `subgroupBallot` e Harmônicos Esféricos em #234).
 * A cada mudança de câmera, um compute shader calcula a profundidade das manchas e as ordena com um
 * radix sort (quatro passos de 4 bits, estável, usando `subgroupBallot` sem atômicos quando a GPU
 * oferece `subgroups`); o render pass avalia os Harmônicos Esféricos (graus 0, 1 ou 2) segundo o
 * ângulo da câmera e desenha um quad por mancha na ordem que saiu da GPU. Nada volta para a CPU.
 */
import { depthRange, KEY_MAX, type SplatFrame } from './splat-camera';
import { COV_SCALE, WORDS, type SplatCloud } from './splat-format';
import type { SplatEngine } from './splat-view';

/** Identificação do shader no manifesto (registry:export lê este objeto). */
export const COMPUTE_SHADER = { id: 'splat-radix-sort', name: 'Splat Radix Sort' } as const;

/** Manchas por grupo: 8 palavras de 32 bits por dígito (caminho atômico) ou até 64 subgrupos. */
const GROUP = 256;
const DIGITS = 16;
const PASSES = 4;
const MAX_SUBGROUPS = 64;
/** O segundo nível da soma cabe num grupo só até aqui. */
export const MAX_SPLATS = (GROUP * GROUP * GROUP) / DIGITS;
const PARAMS_BYTES = 112;

// Flags do WebGPU pelos valores da especificação (a lib DOM do TypeScript não as declara).
const MAP_READ = 0x1;
const COPY_SRC = 0x4;
const COPY_DST = 0x8;
const UNIFORM = 0x40;
const STORAGE = 0x80;

const PARAMS = /* wgsl */ `
struct Params {
  view: mat4x4f,
  lens: vec4f, // focal, largura, altura e tamanho
  far: f32,
  scale: f32,
  count: u32,
  groups: u32,
  shDegree: u32,
  shWords: u32,
  shScale: f32,
  _pad: u32,
};
@group(0) @binding(0) var<uniform> params: Params;
`;

const KEYS_WGSL = /* wgsl */ `${PARAMS}
struct Splat { pos: vec3f, color: u32, cov: vec4u };
@group(0) @binding(1) var<storage, read> cloud: array<Splat>;
@group(0) @binding(2) var<storage, read_write> pairs: array<vec2u>;

// Chave de 16 bits: 0 é a mancha mais distante, que precisa ser desenhada primeiro.
@compute @workgroup_size(${GROUP})
fn keys(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.count) { return; }
  let depth = -(params.view * vec4f(cloud[id.x].pos, 1.0)).z;
  pairs[id.x] = vec2u(u32(clamp((params.far - depth) * params.scale, 0.0, ${KEY_MAX}.0)), id.x);
}
`;

const SCAN_COMMON_WGSL = /* wgsl */ `
var<workgroup> tree: array<u32, ${GROUP}>;

// Soma acumulada exclusiva do grupo, em árvore (Blelloch). Devolve o total em tree[255] antes da descida.
fn climb(slot: u32) {
  for (var step = 1u; step < ${GROUP}u; step *= 2u) {
    workgroupBarrier();
    if ((slot + 1u) % (step * 2u) == 0u) { tree[slot] += tree[slot - step]; }
  }
  workgroupBarrier();
}

fn descend(slot: u32) {
  if (slot == ${GROUP - 1}u) { tree[slot] = 0u; }
  for (var step = ${GROUP / 2}u; step > 0u; step /= 2u) {
    workgroupBarrier();
    if ((slot + 1u) % (step * 2u) == 0u) {
      let left = tree[slot - step];
      tree[slot - step] = tree[slot];
      tree[slot] += left;
    }
  }
  workgroupBarrier();
}

@compute @workgroup_size(${GROUP})
fn scanBlocks(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) slot: u32) {
  let at = group.x * ${GROUP}u + slot;
  let inside = at < params.groups * ${DIGITS}u;
  tree[slot] = select(0u, counts[min(at, params.groups * ${DIGITS}u - 1u)], inside);
  climb(slot);
  if (slot == ${GROUP - 1}u) { sums[group.x] = tree[slot]; }
  workgroupBarrier();
  descend(slot);
  if (inside) { counts[at] = tree[slot]; }
}

@compute @workgroup_size(${GROUP})
fn scanSums(@builtin(local_invocation_index) slot: u32) {
  let blocks = (params.groups * ${DIGITS}u + ${GROUP - 1}u) / ${GROUP}u;
  let inside = slot < blocks;
  tree[slot] = select(0u, sums[slot], inside);
  climb(slot);
  descend(slot);
  if (inside) { sums[slot] = tree[slot]; }
}
`;

function buildSortWgsl(useSubgroups: boolean): string {
  const bindings = /* wgsl */ `${PARAMS}
@group(0) @binding(1) var<storage, read> source: array<vec2u>;
@group(0) @binding(2) var<storage, read_write> target_: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> counts: array<u32>;
@group(0) @binding(4) var<storage, read_write> sums: array<u32>;
@group(0) @binding(5) var<uniform> shift: vec4u;
fn digitOf(key: u32) -> u32 { return (key >> shift.x) & ${DIGITS - 1}u; }
`;

  if (useSubgroups) {
    return /* wgsl */ `enable subgroups;
${bindings}
var<workgroup> sgCounts: array<u32, ${DIGITS * MAX_SUBGROUPS}>;

fn bitsBelow(b: vec4u, lane: u32) -> u32 {
  var r = 0u;
  if (lane >= 32u) { r += countOneBits(b.x); } else { return countOneBits(b.x & ((1u << lane) - 1u)); }
  if (lane >= 64u) { r += countOneBits(b.y); } else { return r + countOneBits(b.y & ((1u << (lane - 32u)) - 1u)); }
  if (lane >= 96u) { r += countOneBits(b.z); } else { return r + countOneBits(b.z & ((1u << (lane - 64u)) - 1u)); }
  return r + countOneBits(b.w & ((1u << (lane - 96u)) - 1u));
}

@compute @workgroup_size(${GROUP})
fn count(
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) slot: u32,
  @builtin(subgroup_invocation_id) lane: u32,
  @builtin(subgroup_size) sgSize: u32,
) {
  let at = group.x * ${GROUP}u + slot;
  let valid = at < params.count;
  let myDigit = select(99u, digitOf(source[min(at, params.count - 1u)].x), valid);
  let sgId = slot / sgSize;
  let numSg = (${GROUP}u + sgSize - 1u) / sgSize;
  for (var d = 0u; d < ${DIGITS}u; d++) {
    let b = subgroupBallot(myDigit == d);
    if (lane == 0u) {
      sgCounts[d * ${MAX_SUBGROUPS}u + sgId] =
        countOneBits(b.x) + countOneBits(b.y) + countOneBits(b.z) + countOneBits(b.w);
    }
  }
  workgroupBarrier();
  if (slot < ${DIGITS}u) {
    var total = 0u;
    for (var s = 0u; s < numSg; s++) { total += sgCounts[slot * ${MAX_SUBGROUPS}u + s]; }
    counts[slot * params.groups + group.x] = total;
  }
}

${SCAN_COMMON_WGSL}

@compute @workgroup_size(${GROUP})
fn scatter(
  @builtin(workgroup_id) group: vec3u,
  @builtin(local_invocation_index) slot: u32,
  @builtin(subgroup_invocation_id) lane: u32,
  @builtin(subgroup_size) sgSize: u32,
) {
  let at = group.x * ${GROUP}u + slot;
  let valid = at < params.count;
  let safeAt = min(at, params.count - 1u);
  let pair = source[safeAt];
  let myDigit = select(99u, digitOf(pair.x), valid);
  let sgId = slot / sgSize;
  var intra = 0u;
  for (var d = 0u; d < ${DIGITS}u; d++) {
    let b = subgroupBallot(myDigit == d);
    if (lane == 0u) {
      sgCounts[d * ${MAX_SUBGROUPS}u + sgId] =
        countOneBits(b.x) + countOneBits(b.y) + countOneBits(b.z) + countOneBits(b.w);
    }
    if (myDigit == d) { intra = bitsBelow(b, lane); }
  }
  workgroupBarrier();
  if (!valid) { return; }
  var before = intra;
  for (var s = 0u; s < sgId; s++) { before += sgCounts[myDigit * ${MAX_SUBGROUPS}u + s]; }
  let cell = myDigit * params.groups + group.x;
  target_[sums[cell / ${GROUP}u] + counts[cell] + before] = pair;
}
`;
  }

  return /* wgsl */ `${bindings}
var<workgroup> masks: array<atomic<u32>, ${DIGITS * 8}>;

fn mark(at: u32, slot: u32) {
  if (at < params.count) {
    atomicOr(&masks[digitOf(source[at].x) * 8u + slot / 32u], 1u << (slot % 32u));
  }
}

@compute @workgroup_size(${GROUP})
fn count(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) slot: u32) {
  mark(group.x * ${GROUP}u + slot, slot);
  workgroupBarrier();
  if (slot < ${DIGITS}u) {
    var total = 0u;
    for (var w = 0u; w < 8u; w++) { total += countOneBits(atomicLoad(&masks[slot * 8u + w])); }
    counts[slot * params.groups + group.x] = total;
  }
}

${SCAN_COMMON_WGSL}

@compute @workgroup_size(${GROUP})
fn scatter(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) slot: u32) {
  let at = group.x * ${GROUP}u + slot;
  mark(at, slot);
  workgroupBarrier();
  if (at >= params.count) { return; }
  let pair = source[at];
  let digit = digitOf(pair.x);
  let word = slot / 32u;
  var rank = countOneBits(atomicLoad(&masks[digit * 8u + word]) & ((1u << (slot % 32u)) - 1u));
  for (var w = 0u; w < word; w++) { rank += countOneBits(atomicLoad(&masks[digit * 8u + w])); }
  let cell = digit * params.groups + group.x;
  target_[sums[cell / ${GROUP}u] + counts[cell] + rank] = pair;
}
`;
}

const DRAW_WGSL = /* wgsl */ `${PARAMS}
struct Splat { pos: vec3f, color: u32, cov: vec4u };
@group(0) @binding(1) var<storage, read> cloud: array<Splat>;
@group(0) @binding(2) var<storage, read> pairs: array<vec2u>;
@group(0) @binding(3) var<storage, read> shData: array<u32>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) @interpolate(flat) color: vec4f,
};

fn shVec(base: u32, idx: u32) -> vec3f {
  let bit = idx * 3u;
  let c0 = unpack4x8snorm(shData[base + bit / 4u])[bit % 4u];
  let c1 = unpack4x8snorm(shData[base + (bit + 1u) / 4u])[(bit + 1u) % 4u];
  let c2 = unpack4x8snorm(shData[base + (bit + 2u) / 4u])[(bit + 2u) % 4u];
  return vec3f(c0, c1, c2) * params.shScale;
}

fn evalColor(splatIdx: u32, pos: vec3f, baseRgba: vec4f, turnT: mat3x3f) -> vec4f {
  if (params.shDegree == 0u) { return baseRgba; }
  let camPos = -(turnT * params.view[3].xyz);
  let d = normalize(pos - camPos);
  let b = splatIdx * params.shWords;
  var rgb = baseRgba.rgb + 0.4886025119 * (-d.y * shVec(b, 0u) + d.z * shVec(b, 1u) - d.x * shVec(b, 2u));
  if (params.shDegree >= 2u) {
    let xx = d.x * d.x; let yy = d.y * d.y; let zz = d.z * d.z;
    rgb += 1.0925484306 * (d.x * d.y) * shVec(b, 3u)
      - 1.0925484306 * (d.y * d.z) * shVec(b, 4u)
      + 0.3153915653 * (2.0 * zz - xx - yy) * shVec(b, 5u)
      - 1.0925484306 * (d.x * d.z) * shVec(b, 6u)
      + 0.5462742153 * (xx - yy) * shVec(b, 7u);
  }
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), baseRgba.a);
}

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let quad = vec2f(f32(v & 1u), f32(v >> 1u)) * 2.0 - 1.0;
  let splatIdx = pairs[i].y;
  let splat = cloud[splatIdx];
  let center = (params.view * vec4f(splat.pos, 1.0)).xyz;
  let depth = -center.z;
  if (depth < 0.05) { return Out(vec4f(0.0, 0.0, 2.0, 1.0), quad, vec4f(0.0)); }

  let a = unpack2x16float(splat.cov.x);
  let b = unpack2x16float(splat.cov.y);
  let c = unpack2x16float(splat.cov.z);
  let sigma = mat3x3f(a.x, a.y, b.x, a.y, b.y, c.x, b.x, c.x, c.y);
  let turn = transpose(mat3x3f(params.view[0].xyz, params.view[1].xyz, params.view[2].xyz));
  let k = params.lens.x / depth;
  // Linhas do jacobiano da projeção, já no espaço do mundo.
  let jx = turn * vec3f(k, 0.0, k * center.x / depth);
  let jy = turn * vec3f(0.0, k, k * center.y / depth);
  let xx = dot(jx, sigma * jx) / ${COV_SCALE}.0 + 0.2;
  let xy = dot(jx, sigma * jy) / ${COV_SCALE}.0;
  let yy = dot(jy, sigma * jy) / ${COV_SCALE}.0 + 0.2;
  let middle = (xx + yy) * 0.5;
  let spread = length(vec2f((xx - yy) * 0.5, xy));
  var axis = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), xx >= yy);
  if (abs(xy) > 1e-5) { axis = normalize(vec2f(xy, middle + spread - xx)); }
  let reach = min(sqrt(8.0 * vec2f(middle + spread, max(middle - spread, 0.1))), vec2f(1024.0));
  let offset = (axis * quad.x * reach.x + vec2f(-axis.y, axis.x) * quad.y * reach.y) * params.lens.w;
  let clip = (center.xy * k + offset) * 2.0 / params.lens.yz;
  let shaded = evalColor(splatIdx, splat.pos, unpack4x8unorm(splat.color), turn);
  return Out(vec4f(clip, 0.0, 1.0), quad, shaded);
}

@fragment
fn fs(in: Out) -> @location(0) vec4f {
  let r = dot(in.corner, in.corner);
  if (r > 1.0) { discard; }
  let alpha = in.color.a * exp(-4.0 * r);
  return vec4f(in.color.rgb * alpha, alpha);
}
`;

export interface GpuSplatOptions {
  /** Permite forçar o caminho sem `subgroupBallot` em testes de paridade (#234). */
  useSubgroups?: boolean;
}

export interface GpuSplatEngine extends SplatEngine {
  /** Indica se a ordenação usa `subgroupBallot` em hardware (#234). */
  subgroups: boolean;
  /** Lê da GPU os pares (chave, mancha) da última ordenação. */
  readOrder(): Promise<Uint32Array>;
}

/** A ordem vale se as chaves não descem e cada mancha aparece uma vez. */
export function orderIsValid(pairs: Uint32Array): boolean {
  const seen = new Uint8Array(pairs.length / 2);
  for (let i = 0; i < pairs.length; i += 2) {
    const index = pairs[i + 1]!;
    if (index >= seen.length || seen[index]) return false;
    if (i && pairs[i]! < pairs[i - 2]!) return false;
    seen[index] = 1;
  }
  return true;
}

export async function createGpuEngine(
  canvas: HTMLCanvasElement,
  cloud: SplatCloud,
  options: GpuSplatOptions = {},
): Promise<GpuSplatEngine> {
  if (cloud.count > MAX_SPLATS) throw new Error('captura grande demais');
  const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
  if (!adapter) throw new Error('requestAdapter() não encontrou um adaptador de GPU');

  const wantSubgroups = (options.useSubgroups ?? true) && adapter.features.has('subgroups');
  let device = await adapter
    .requestDevice(wantSubgroups ? { requiredFeatures: ['subgroups'] } : undefined)
    .catch(() => null);
  if (!device && wantSubgroups) device = await adapter.requestDevice().catch(() => null);
  if (!device) throw new Error('requestDevice() recusou o dispositivo');
  let hasSubgroups = device.features.has('subgroups') && (options.useSubgroups ?? true);
  device.pushErrorScope('validation');

  const { count } = cloud;
  const groups = Math.ceil(count / GROUP);
  const blocks = Math.ceil((groups * DIGITS) / GROUP);
  const buffer = (size: number, usage: number) => device!.createBuffer({ size, usage });
  const paramsBuffer = buffer(PARAMS_BYTES, UNIFORM | COPY_DST);
  const cloudBuffer = buffer(count * WORDS * 4, STORAGE | COPY_DST);
  const shBuffer = buffer(Math.max(4, cloud.sh.byteLength), STORAGE | COPY_DST);
  const pairs = [0, 1].map(() => buffer(count * 8, STORAGE | COPY_SRC)) as [GPUBuffer, GPUBuffer];
  const counts = buffer(groups * DIGITS * 4, STORAGE);
  const sums = buffer(GROUP * 4, STORAGE);
  device.queue.writeBuffer(cloudBuffer, 0, cloud.data);
  device.queue.writeBuffer(shBuffer, 0, cloud.sh);
  const shifts = Array.from({ length: PASSES }, (_, pass) => {
    const shift = buffer(16, UNIFORM | COPY_DST);
    device!.queue.writeBuffer(shift, 0, new Uint32Array([pass * 4, 0, 0, 0]));
    return shift;
  });

  const bind = (layout: GPUBindGroupLayout, buffers: GPUBuffer[]) =>
    device!.createBindGroup({
      layout,
      entries: buffers.map((item, binding) => ({ binding, resource: { buffer: item } })),
    });
  const COMPUTE = 4;
  const layoutOf = (types: GPUBufferBindingType[]) =>
    device!.createBindGroupLayout({
      entries: types.map((type, binding) => ({
        binding,
        visibility: COMPUTE,
        buffer: { type },
      })),
    });
  const keysLayout = layoutOf(['uniform', 'read-only-storage', 'storage']);
  const sortLayout = layoutOf([
    'uniform',
    'read-only-storage',
    'storage',
    'storage',
    'storage',
    'uniform',
  ]);
  const compute = (layout: GPUBindGroupLayout, module: GPUShaderModule, entryPoint: string) =>
    device!.createComputePipelineAsync({
      layout: device!.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint },
    });

  const compileSort = async (subgroups: boolean) => {
    const sortModule = device!.createShaderModule({ code: buildSortWgsl(subgroups) });
    return Promise.all([
      compute(sortLayout, sortModule, 'count'),
      compute(sortLayout, sortModule, 'scanBlocks'),
      compute(sortLayout, sortModule, 'scanSums'),
      compute(sortLayout, sortModule, 'scatter'),
    ]);
  };

  let sortPipelines: Awaited<ReturnType<typeof compileSort>>;
  try {
    sortPipelines = await compileSort(hasSubgroups);
  } catch {
    hasSubgroups = false;
    sortPipelines = await compileSort(false);
  }
  const [countDigits, scanBlocks, scanSums, scatter] = sortPipelines;

  const keysModule = device.createShaderModule({ code: KEYS_WGSL });
  const drawModule = device.createShaderModule({ code: DRAW_WGSL });
  const format = navigator.gpu.getPreferredCanvasFormat();
  const [keys, draw] = await Promise.all([
    compute(keysLayout, keysModule, 'keys'),
    device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: drawModule, entryPoint: 'vs' },
      fragment: {
        module: drawModule,
        entryPoint: 'fs',
        targets: [
          {
            format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-strip' },
    }),
  ]);
  const keysGroup = bind(keysLayout, [paramsBuffer, cloudBuffer, pairs[0]]);
  // Quatro passos: o resultado volta sempre para o primeiro par.
  const sortGroups = shifts.map((shift, pass) =>
    bind(sortLayout, [paramsBuffer, pairs[pass % 2]!, pairs[1 - (pass % 2)]!, counts, sums, shift]),
  );
  const drawGroup = bind(draw.getBindGroupLayout(0), [
    paramsBuffer,
    cloudBuffer,
    pairs[0],
    shBuffer,
  ]);

  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) throw new Error('o canvas não ofereceu o contexto webgpu');
  context.configure({ device, format, alphaMode: 'premultiplied' });
  const problem = await device.popErrorScope();
  if (problem) throw new Error(`desenho em WebGPU recusado: ${problem.message}`);

  const params = new ArrayBuffer(PARAMS_BYTES);
  const floats = new Float32Array(params);
  const ints = new Uint32Array(params);
  let sortedView: Float32Array | null = null;

  const encodeSort = (encoder: GPUCommandEncoder) => {
    const pass = encoder.beginComputePass();
    const run = (pipeline: GPUComputePipeline, size: number) => {
      pass.setPipeline(pipeline);
      pass.dispatchWorkgroups(size);
    };
    pass.setBindGroup(0, keysGroup);
    run(keys, groups);
    for (const group of sortGroups) {
      pass.setBindGroup(0, group);
      run(countDigits, groups);
      run(scanBlocks, blocks);
      run(scanSums, 1);
      run(scatter, groups);
    }
    pass.end();
  };

  const engine: GpuSplatEngine = {
    backend: 'WebGPU',
    subgroups: hasSubgroups,
    lost: device.lost.then((info) => `dispositivo WebGPU perdido (${info.reason})`),
    async draw(frame: SplatFrame) {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width;
        canvas.height = frame.height;
      }
      const { far, scale } = depthRange(frame.view, cloud.radius);
      floats.set(frame.view);
      floats.set([frame.focal, frame.width, frame.height, frame.size, far, scale], 16);
      ints.set([count, groups, cloud.shDegree, cloud.shWords], 22);
      floats[26] = cloud.shScale;
      ints[27] = 0;
      device!.queue.writeBuffer(paramsBuffer, 0, params);
      const encoder = device!.createCommandEncoder();
      // A ordem só depende da direção do olhar: aproximar não a refaz.
      const last = sortedView;
      if (!last || [2, 6, 10].some((i) => last[i] !== frame.view[i])) {
        encodeSort(encoder);
        sortedView = frame.view;
      }
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: context.getCurrentTexture().createView(),
            clearValue: [0, 0, 0, 0],
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
      });
      pass.setPipeline(draw);
      pass.setBindGroup(0, drawGroup);
      pass.draw(4, count);
      pass.end();
      device!.queue.submit([encoder.finish()]);
      await device!.queue.onSubmittedWorkDone();
      // Prova de vida: um driver que ordena errado cai para o WebGL2 antes de a cena aparecer.
      if (!last && !orderIsValid(await engine.readOrder()))
        throw new Error('desenho em WebGPU com ordem inválida');
    },
    async readOrder() {
      const copy = buffer(count * 8, MAP_READ | COPY_DST);
      const encoder = device!.createCommandEncoder();
      encoder.copyBufferToBuffer(pairs[0], 0, copy, 0, count * 8);
      device!.queue.submit([encoder.finish()]);
      await copy.mapAsync(MAP_READ);
      const order = new Uint32Array(copy.getMappedRange().slice(0));
      copy.destroy();
      return order;
    },
    destroy() {
      context.unconfigure();
      device!.destroy();
    },
  };
  return engine;
}
