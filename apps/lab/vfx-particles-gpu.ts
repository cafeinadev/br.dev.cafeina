/**
 * Partículas em compute shader WGSL (2.9 / #58), carregado sob demanda só quando o navegador
 * expõe navigator.gpu. Um compute pass integra até 100 mil partículas num campo de fluxo e um
 * render pass usa quads instanciados (pontos em GPU de software) com mistura aditiva.
 */

/** Identificação do shader no manifesto (registry:export lê este objeto). */
export const COMPUTE_SHADER = { id: 'flow-particles', name: 'Flow Field Particles' } as const;

export const MAX_PARTICLES = 100_000;
const WORKGROUP_SIZE = 256;
const PARAMS_BYTES = 48;
const PARTICLE_FLOATS = 4;

// Flags do WebGPU pelos valores da especificação (a lib DOM do TypeScript não as declara).
const BUFFER_UNIFORM = 0x40;
const BUFFER_STORAGE = 0x80;
const BUFFER_COPY_DST = 0x08;
const BUFFER_COPY_SRC = 0x04;
const BUFFER_MAP_READ = 0x01;
const MAP_READ = 0x1;
const TEXTURE_RENDER_ATTACHMENT = 0x10;
const TEXTURE_COPY_SRC = 0x01;
const SNAPSHOT_FORMAT: GPUTextureFormat = 'rgba8unorm';

const COMMON_WGSL = /* wgsl */ `
struct Params {
  count: u32,
  mode: u32,
  dt: f32,
  time: f32,
  pointer: vec2f,
  pxToClip: vec2f,
  pointerActive: f32,
  aspect: f32,
  pointSize: f32,
  _pad: f32,
};

struct Particle {
  pos: vec2f,
  vel: vec2f,
};
`;

export const COMPUTE_WGSL = /* wgsl */ `${COMMON_WGSL}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;

// Campo de fluxo analítico: barato, contínuo e sem textura de ruído.
fn flow(p: vec2f, t: f32) -> vec2f {
  let a = sin(p.y * 3.1 + t * 0.41) + cos(p.x * 2.3 - t * 0.27);
  let b = cos(p.x * 3.7 + t * 0.53) - sin(p.y * 2.9 + t * 0.19);
  return vec2f(a, b);
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn simulate(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= params.count) {
    return;
  }
  var p = particles[i];
  let q = p.pos * vec2f(params.aspect, 1.0);
  var force = flow(q * 1.6, params.time) * 0.55;
  if (params.mode == 1u) {
    // Vórtice: gira em torno do centro (ou do ponteiro) e puxa de leve para dentro.
    let d = params.pointer - p.pos;
    let r2 = dot(d, d) + 0.04;
    force = force * 0.25 + (vec2f(-d.y, d.x) * 0.09 + d * 0.035) / r2;
  }
  if (params.pointerActive > 0.5) {
    let d = params.pointer - p.pos;
    force += d * (0.9 / (dot(d, d) * 9.0 + 0.12));
  }
  p.vel = (p.vel + force * params.dt) * 0.965;
  p.pos = fract((p.pos + p.vel * params.dt + 1.0) * 0.5) * 2.0 - 1.0;
  particles[i] = p;
}
`;

export const RENDER_WGSL = /* wgsl */ `${COMMON_WGSL}
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;

struct VOut {
  @builtin(position) position: vec4f,
  @location(0) corner: vec2f,
  @location(1) speed: f32,
};

@vertex
fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> VOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0)
  );
  let p = particles[i];
  let c = corners[v];
  var out: VOut;
  out.position = vec4f(p.pos + c * params.pxToClip * params.pointSize, 0.0, 1.0);
  out.corner = c;
  out.speed = clamp(length(p.vel) * 1.6, 0.0, 1.0);
  return out;
}

// Em GPU de software, um ponto por partícula evita serializar 100 mil instâncias.
@vertex
fn vsSoftware(@builtin(vertex_index) v: u32) -> VOut {
  let p = particles[v];
  return VOut(vec4f(p.pos, 0.0, 1.0), vec2f(0.0), clamp(length(p.vel) * 1.6, 0.0, 1.0));
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let falloff = 1.0 - smoothstep(0.35, 1.0, length(in.corner));
  // Âmbar da marca (#fdda0d) esquentando para branco nas partículas rápidas.
  let color = mix(vec3f(0.99, 0.855, 0.05), vec3f(1.0, 0.97, 0.86), in.speed);
  return vec4f(color * falloff * (0.14 + 0.36 * in.speed), 1.0);
}
`;

export type ParticleMode = 'flow' | 'vortex';

export interface ParticleFrame {
  dt: number;
  time: number;
  count: number;
  mode: ParticleMode;
  pointerX: number;
  pointerY: number;
  pointerActive: boolean;
}

export interface ParticleEngine {
  adapterLabel: string;
  software: boolean;
  lost: Promise<string>;
  compilationErrors(): Promise<string[]>;
  /** Simula e desenha um quadro no canvas. */
  frame(state: ParticleFrame, width: number, height: number): Promise<void>;
  /** Só simula (sem desenhar): usado para assentar o quadro estático do movimento reduzido. */
  step(state: ParticleFrame, steps: number, width?: number, height?: number): void;
  /** Lê as primeiras partículas (pos.xy, vel.xy) de volta para a CPU. */
  readParticles(count: number): Promise<Float32Array>;
  /** Desenha fora da tela e lê os pixels, sem depender da apresentação do canvas. */
  snapshot(state: ParticleFrame, width: number, height: number): Promise<ImageData>;
  destroy(): void;
}

export type ParticleResult = { engine: ParticleEngine } | { reason: string };

/** Posições e velocidades iniciais determinísticas (mulberry32), para quadros reproduzíveis. */
export function seedParticles(count: number, seed = 42): Float32Array {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const data = new Float32Array(count * PARTICLE_FLOATS);
  for (let i = 0; i < count; i++) {
    data[i * 4] = rand() * 2 - 1;
    data[i * 4 + 1] = rand() * 2 - 1;
    data[i * 4 + 2] = (rand() - 0.5) * 0.02;
    data[i * 4 + 3] = (rand() - 0.5) * 0.02;
  }
  return data;
}

export async function createParticleEngine(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  /** Força um dos caminhos de desenho. Sem valor, vale o tipo do adaptador. */
  forceSoftware?: boolean,
): Promise<ParticleResult> {
  if (!navigator.gpu) return { reason: 'navigator.gpu ausente neste navegador' };
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return { reason: 'requestAdapter() não encontrou um adaptador de GPU' };
  const device = await adapter.requestDevice().catch(() => null);
  if (!device) return { reason: 'requestDevice() recusou o dispositivo' };
  device.addEventListener('uncapturederror', (event) =>
    console.error('[vfx-particles]', (event as GPUUncapturedErrorEvent).error.message),
  );

  const particleBytes = MAX_PARTICLES * PARTICLE_FLOATS * 4;
  const particles = device.createBuffer({
    size: particleBytes,
    usage: BUFFER_STORAGE | BUFFER_COPY_DST | BUFFER_COPY_SRC,
  });
  device.queue.writeBuffer(particles, 0, seedParticles(MAX_PARTICLES));
  const paramsBuffer = device.createBuffer({
    size: PARAMS_BYTES,
    usage: BUFFER_UNIFORM | BUFFER_COPY_DST,
  });
  const params = new ArrayBuffer(PARAMS_BYTES);
  const paramsU32 = new Uint32Array(params);
  const paramsF32 = new Float32Array(params);

  const computeModule = device.createShaderModule({ code: COMPUTE_WGSL });
  const renderModule = device.createShaderModule({ code: RENDER_WGSL });
  const computePipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module: computeModule, entryPoint: 'simulate' },
  });
  const computeGroup = device.createBindGroup({
    layout: computePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: paramsBuffer } },
      { binding: 1, resource: { buffer: particles } },
    ],
  });

  const software =
    forceSoftware ??
    (adapter.info?.isFallbackAdapter || adapter.info?.architecture === 'swiftshader');
  const renderPipelines = new Map<GPUTextureFormat, [GPURenderPipeline, GPUBindGroup]>();
  const renderFor = (format: GPUTextureFormat) => {
    let entry = renderPipelines.get(format);
    if (!entry) {
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: renderModule, entryPoint: software ? 'vsSoftware' : 'vs' },
        fragment: {
          module: renderModule,
          entryPoint: 'fs',
          targets: [
            {
              format,
              blend: {
                color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
                alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
              },
            },
          ],
        },
        primitive: { topology: software ? 'point-list' : 'triangle-list' },
      });
      const group = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          ...(software ? [] : [{ binding: 0, resource: { buffer: paramsBuffer } }]),
          { binding: 1, resource: { buffer: particles } },
        ],
      });
      entry = [pipeline, group];
      renderPipelines.set(format, entry);
    }
    return entry;
  };

  const writeParams = (state: ParticleFrame, width: number, height: number) => {
    const count = Math.min(Math.max(0, Math.round(state.count)), MAX_PARTICLES);
    paramsU32[0] = count;
    paramsU32[1] = state.mode === 'vortex' ? 1 : 0;
    paramsF32[2] = state.dt;
    paramsF32[3] = state.time;
    paramsF32[4] = state.pointerX;
    paramsF32[5] = state.pointerY;
    paramsF32[6] = 2 / Math.max(1, width);
    paramsF32[7] = 2 / Math.max(1, height);
    paramsF32[8] = state.pointerActive ? 1 : 0;
    paramsF32[9] = width / Math.max(1, height);
    paramsF32[10] = Math.max(0.9, Math.min(1.8, width / 800));
    device.queue.writeBuffer(paramsBuffer, 0, params);
    return count;
  };

  const encodeCompute = (encoder: GPUCommandEncoder, count: number) => {
    const pass = encoder.beginComputePass();
    pass.setPipeline(computePipeline);
    pass.setBindGroup(0, computeGroup);
    pass.dispatchWorkgroups(Math.ceil(count / WORKGROUP_SIZE));
    pass.end();
  };

  const encodeRender = (
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    format: GPUTextureFormat,
    count: number,
  ) => {
    const [pipeline, group] = renderFor(format);
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view,
          clearValue: { r: 0.067, g: 0.071, b: 0.035, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    if (software) pass.draw(count);
    else pass.draw(6, count);
    pass.end();
  };

  let context: GPUCanvasContext | null = null;
  let canvasFormat: GPUTextureFormat = 'bgra8unorm';
  const ensureContext = () => {
    if (context) return context;
    context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!context) throw new Error('o canvas não ofereceu o contexto webgpu');
    canvasFormat = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format: canvasFormat, alphaMode: 'opaque' });
    return context;
  };

  return {
    engine: {
      software,
      adapterLabel: adapter.info?.vendor || adapter.info?.architecture || 'GPU',
      lost: device.lost.then((info) => `${info.reason}: ${info.message || 'sem detalhe'}`),
      async compilationErrors() {
        const infos = await Promise.all([
          computeModule.getCompilationInfo(),
          renderModule.getCompilationInfo(),
        ]);
        return infos.flatMap((info) =>
          info.messages
            .filter((m) => m.type === 'error')
            .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`),
        );
      },
      frame(state, width, height) {
        const ctx = ensureContext();
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const count = writeParams(state, width, height);
        const encoder = device.createCommandEncoder();
        encodeCompute(encoder, count);
        encodeRender(encoder, ctx.getCurrentTexture().createView(), canvasFormat, count);
        device.queue.submit([encoder.finish()]);
        return device.queue.onSubmittedWorkDone();
      },
      step(state, steps, width = 640, height = 360) {
        // writeBuffer entra na fila antes de cada submit: cada passo vê o próprio tempo.
        for (let s = 0; s < steps; s++) {
          const count = writeParams({ ...state, time: state.time + s * state.dt }, width, height);
          const encoder = device.createCommandEncoder();
          encodeCompute(encoder, count);
          device.queue.submit([encoder.finish()]);
        }
      },
      async readParticles(count) {
        const bytes = Math.min(count, MAX_PARTICLES) * PARTICLE_FLOATS * 4;
        const readback = device.createBuffer({
          size: bytes,
          usage: BUFFER_MAP_READ | BUFFER_COPY_DST,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(particles, 0, readback, 0, bytes);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(MAP_READ);
        const data = new Float32Array(readback.getMappedRange().slice(0));
        readback.unmap();
        readback.destroy();
        return data;
      },
      async snapshot(state, width, height) {
        const target = device.createTexture({
          size: [width, height],
          format: SNAPSHOT_FORMAT,
          usage: TEXTURE_RENDER_ATTACHMENT | TEXTURE_COPY_SRC,
        });
        const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
        const readback = device.createBuffer({
          size: bytesPerRow * height,
          usage: BUFFER_MAP_READ | BUFFER_COPY_DST,
        });
        const count = writeParams(state, width, height);
        const encoder = device.createCommandEncoder();
        encodeRender(encoder, target.createView(), SNAPSHOT_FORMAT, count);
        encoder.copyTextureToBuffer({ texture: target }, { buffer: readback, bytesPerRow }, [
          width,
          height,
        ]);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(MAP_READ);
        const rows = new Uint8Array(readback.getMappedRange());
        const pixels = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
          pixels.set(rows.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
        }
        readback.unmap();
        readback.destroy();
        target.destroy();
        return new ImageData(pixels, width, height);
      },
      destroy() {
        context?.unconfigure();
        particles.destroy();
        paramsBuffer.destroy();
        device.destroy();
      },
    },
  };
}
