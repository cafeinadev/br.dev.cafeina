/**
 * Simulação física interativa de fluido 2D Euleriano (Navier-Stokes — Stable Fluids) (#257).
 * Roda em compute shader WGSL via WebGPU com fallback automático para Canvas 2D Euleriano.
 * Exportação MP4 sob demanda via importação dinâmica de ./video-export.
 */

const GPU_NX = 128;
const GPU_NY = 72;
const CPU_NX = 64;
const CPU_NY = 36;
const JACOBI_ITERS = 16;
const CPU_JACOBI_ITERS = 10;

// Flags WebGPU pelos valores da especificação (lib DOM não expõe os namespaces).
const BUF_UNIFORM = 0x40;
const BUF_STORAGE = 0x80;
const BUF_COPY_DST = 0x08;

// Paleta Cafeína Dev (#191b16, #fdda0d, #d97c2b, #ede7d6) em sRGB [0..1].
const DYE_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [0.992, 0.855, 0.051], // Energy #fdda0d
  [0.851, 0.486, 0.169], // Amber #d97c2b
  [0.929, 0.906, 0.839], // Cream #ede7d6
];

interface SplatCmd {
  x: number;
  y: number;
  fx: number;
  fy: number;
  radius: number;
  color: readonly [number, number, number];
  amount: number;
}

interface SimConfig {
  dissip: number;
  radius: number;
  curl: number;
}

interface FluidEngine {
  readonly kind: 'webgpu' | 'canvas2d';
  readonly label: string;
  readonly lost?: Promise<string>;
  splat(cmd: SplatCmd): void;
  step(dt: number, cfg: SimConfig): void;
  render(): void;
  clear(): void;
  dispose(): void;
}

const COMPUTE_WGSL = /* wgsl */ `
struct Params {
  grid: vec4f,  // x=nx, y=ny, z=dt, w=dyeDissip
  splat: vec4f, // x=sx, y=sy, z=radius, w=amount
  force: vec4f, // x=fx, y=fy, z=curl, w=velDissip
  color: vec4f, // rgb
};

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read_write> velRW: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> dyeRW: array<vec4f>;
@group(0) @binding(3) var<storage, read> velR: array<vec2f>;
@group(0) @binding(4) var<storage, read> dyeR: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> divRW: array<f32>;
@group(0) @binding(6) var<storage, read> divR: array<f32>;
@group(0) @binding(7) var<storage, read> presR: array<f32>;
@group(0) @binding(8) var<storage, read_write> presRW: array<f32>;

fn nx() -> i32 { return i32(p.grid.x); }
fn ny() -> i32 { return i32(p.grid.y); }
fn cell(x: i32, y: i32) -> u32 {
  let cx = clamp(x, 0, nx() - 1);
  let cy = clamp(y, 0, ny() - 1);
  return u32(cy * nx() + cx);
}
fn inBounds(id: vec3u) -> bool {
  return i32(id.x) < nx() && i32(id.y) < ny();
}
fn isBorder(x: i32, y: i32) -> bool {
  return x <= 0 || y <= 0 || x >= nx() - 1 || y >= ny() - 1;
}

@compute @workgroup_size(8, 8)
fn cs_splat(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  let uv = (vec2f(f32(x), f32(y)) + 0.5) / p.grid.xy;
  let aspect = p.grid.x / p.grid.y;
  let d = (uv - p.splat.xy) * vec2f(aspect, 1.0);
  let r2 = max(p.splat.z * p.splat.z, 0.0001);
  let w = exp(-dot(d, d) / r2);
  if (!isBorder(x, y)) {
    velRW[i] = clamp(velRW[i] + p.force.xy * w, vec2f(-8.0), vec2f(8.0));
  }
  let c = dyeRW[i].rgb + p.color.rgb * (w * p.splat.w);
  dyeRW[i] = vec4f(clamp(c, vec3f(0.0), vec3f(2.6)), 1.0);
}

fn curlAt(x: i32, y: i32) -> f32 {
  let vL = velR[cell(x - 1, y)].y;
  let vR = velR[cell(x + 1, y)].y;
  let vD = velR[cell(x, y - 1)].x;
  let vU = velR[cell(x, y + 1)].x;
  return 0.5 * ((vR - vL) - (vU - vD));
}

@compute @workgroup_size(8, 8)
fn cs_vort(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  if (isBorder(x, y)) {
    velRW[i] = vec2f(0.0);
    return;
  }
  let cC = curlAt(x, y);
  let cL = abs(curlAt(x - 1, y));
  let cR = abs(curlAt(x + 1, y));
  let cD = abs(curlAt(x, y - 1));
  let cU = abs(curlAt(x, y + 1));
  var eta = vec2f(cR - cL, cU - cD);
  let len = length(eta);
  if (len > 0.0001) {
    eta = eta / len;
  } else {
    eta = vec2f(0.0);
  }
  let f = vec2f(eta.y, -eta.x) * (cC * p.force.z * p.grid.z);
  velRW[i] = clamp(velR[i] + f, vec2f(-8.0), vec2f(8.0));
}

@compute @workgroup_size(8, 8)
fn cs_div(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  if (isBorder(x, y)) {
    divRW[i] = 0.0;
    return;
  }
  let vL = velR[cell(x - 1, y)].x;
  let vR = velR[cell(x + 1, y)].x;
  let vD = velR[cell(x, y - 1)].y;
  let vU = velR[cell(x, y + 1)].y;
  divRW[i] = 0.5 * ((vR - vL) + (vU - vD));
}

@compute @workgroup_size(8, 8)
fn cs_jacobi(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  let pL = presR[cell(x - 1, y)];
  let pR = presR[cell(x + 1, y)];
  let pD = presR[cell(x, y - 1)];
  let pU = presR[cell(x, y + 1)];
  presRW[i] = (pL + pR + pD + pU - divR[i]) * 0.25;
}

@compute @workgroup_size(8, 8)
fn cs_grad(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  if (isBorder(x, y)) {
    velRW[i] = vec2f(0.0);
    return;
  }
  let pL = presR[cell(x - 1, y)];
  let pR = presR[cell(x + 1, y)];
  let pD = presR[cell(x, y - 1)];
  let pU = presR[cell(x, y + 1)];
  let g = 0.5 * vec2f(pR - pL, pU - pD);
  velRW[i] = clamp(velR[i] - g, vec2f(-8.0), vec2f(8.0));
}

fn bilerpVel(pos: vec2f) -> vec2f {
  let maxP = p.grid.xy - vec2f(1.5);
  let q = clamp(pos, vec2f(0.5), maxP);
  let i0 = vec2i(floor(q));
  let t = fract(q);
  let v00 = velR[cell(i0.x, i0.y)];
  let v10 = velR[cell(i0.x + 1, i0.y)];
  let v01 = velR[cell(i0.x, i0.y + 1)];
  let v11 = velR[cell(i0.x + 1, i0.y + 1)];
  return mix(mix(v00, v10, t.x), mix(v01, v11, t.x), t.y);
}

fn bilerpDye(pos: vec2f) -> vec3f {
  let maxP = p.grid.xy - vec2f(1.5);
  let q = clamp(pos, vec2f(0.5), maxP);
  let i0 = vec2i(floor(q));
  let t = fract(q);
  let c00 = dyeR[cell(i0.x, i0.y)].rgb;
  let c10 = dyeR[cell(i0.x + 1, i0.y)].rgb;
  let c01 = dyeR[cell(i0.x, i0.y + 1)].rgb;
  let c11 = dyeR[cell(i0.x + 1, i0.y + 1)].rgb;
  return mix(mix(c00, c10, t.x), mix(c01, c11, t.x), t.y);
}

@compute @workgroup_size(8, 8)
fn cs_advect(@builtin(global_invocation_id) id: vec3u) {
  if (!inBounds(id)) { return; }
  let x = i32(id.x);
  let y = i32(id.y);
  let i = cell(x, y);
  let pos = vec2f(f32(x), f32(y)) - velR[i] * (p.grid.z * 28.0);
  velRW[i] = select(bilerpVel(pos) * p.force.w, vec2f(0.0), isBorder(x, y));
  dyeRW[i] = vec4f(bilerpDye(pos) * p.grid.w, 1.0);
}
`;

const RENDER_WGSL = /* wgsl */ `
struct Params {
  grid: vec4f,
  splat: vec4f,
  force: vec4f,
  color: vec4f,
};

@group(0) @binding(0) var<uniform> p: Params;
@group(0) @binding(1) var<storage, read> dyeR: array<vec4f>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) v: u32) -> VOut {
  var pts = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  let xy = pts[v];
  return VOut(vec4f(xy, 0.0, 1.0), vec2f(xy.x * 0.5 + 0.5, 0.5 - xy.y * 0.5));
}

fn sampleDye(uv: vec2f) -> vec3f {
  let g = p.grid.xy;
  let pos = clamp(uv * g - vec2f(0.5), vec2f(0.0), g - vec2f(1.001));
  let i0 = vec2i(floor(pos));
  let t = fract(pos);
  let nx = i32(g.x);
  let ny = i32(g.y);
  let c00 = dyeR[u32(clamp(i0.y, 0, ny - 1) * nx + clamp(i0.x, 0, nx - 1))].rgb;
  let c10 = dyeR[u32(clamp(i0.y, 0, ny - 1) * nx + clamp(i0.x + 1, 0, nx - 1))].rgb;
  let c01 = dyeR[u32(clamp(i0.y + 1, 0, ny - 1) * nx + clamp(i0.x, 0, nx - 1))].rgb;
  let c11 = dyeR[u32(clamp(i0.y + 1, 0, ny - 1) * nx + clamp(i0.x + 1, 0, nx - 1))].rgb;
  return mix(mix(c00, c10, t.x), mix(c01, c11, t.x), t.y);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let raw = sampleDye(vec2f(in.uv.x, 1.0 - in.uv.y));
  // Composição sobre Background Deep (#191b16) com rolagem suave nos realces.
  let bg = vec3f(0.098, 0.106, 0.086);
  let d = raw / (vec3f(1.0) + raw * 0.38);
  let v = 1.0 - dot(in.uv - vec2f(0.5), in.uv - vec2f(0.5)) * 0.45;
  let col = clamp(vec3f(1.0) - (vec3f(1.0) - bg) * exp(-d * 1.45), vec3f(0.0), vec3f(1.0));
  return vec4f(col * max(v, 0.72), 1.0);
}
`;

async function createWebGpuEngine(canvas: HTMLCanvasElement): Promise<FluidEngine | null> {
  if (!navigator.gpu) return null;
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return null;
  const device = await adapter.requestDevice().catch(() => null);
  if (!device) return null;

  const compMod = device.createShaderModule({ label: 'fluid-compute', code: COMPUTE_WGSL });
  const rendMod = device.createShaderModule({ label: 'fluid-render', code: RENDER_WGSL });
  const [compInfo, rendInfo] = await Promise.all([
    compMod.getCompilationInfo?.() ?? { messages: [] },
    rendMod.getCompilationInfo?.() ?? { messages: [] },
  ]);
  const hasErr = [...compInfo.messages, ...rendInfo.messages].some((m) => m.type === 'error');
  if (hasErr) {
    device.destroy();
    return null;
  }

  const format = navigator.gpu.getPreferredCanvasFormat();
  const cells = GPU_NX * GPU_NY;
  const mkBuf = (bytes: number, usage = BUF_STORAGE | BUF_COPY_DST) =>
    device.createBuffer({ size: bytes, usage });

  const paramBuf = mkBuf(64, BUF_UNIFORM | BUF_COPY_DST);
  const velA = mkBuf(cells * 8);
  const velB = mkBuf(cells * 8);
  const div = mkBuf(cells * 4);
  const presA = mkBuf(cells * 4);
  const presB = mkBuf(cells * 4);
  const dyeA = mkBuf(cells * 16);
  const dyeB = mkBuf(cells * 16);
  const allStorage = [velA, velB, div, presA, presB, dyeA, dyeB];
  const zeroVel = new Float32Array(cells * 2);
  const zeroScalar = new Float32Array(cells);
  const zeroDye = new Float32Array(cells * 4);

  const mkPipe = (entryPoint: string) =>
    device.createComputePipeline({ layout: 'auto', compute: { module: compMod, entryPoint } });
  const pSplat = mkPipe('cs_splat');
  const pVort = mkPipe('cs_vort');
  const pDiv = mkPipe('cs_div');
  const pJac = mkPipe('cs_jacobi');
  const pGrad = mkPipe('cs_grad');
  const pAdv = mkPipe('cs_advect');
  const pRend = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: rendMod, entryPoint: 'vs' },
    fragment: { module: rendMod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });

  const bg = (
    pipe: GPUPipelineBase,
    entries: Array<[number, GPUBuffer]>,
  ): GPUBindGroup =>
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: paramBuf } },
        ...entries.map(([binding, buffer]) => ({ binding, resource: { buffer } })),
      ],
    });

  // Bind groups pré-criados para evitar alocações por quadro (ping-pong A/B).
  const bgSplat = [
    [
      bg(pSplat, [
        [1, velA],
        [2, dyeA],
      ]),
      bg(pSplat, [
        [1, velA],
        [2, dyeB],
      ]),
    ],
    [
      bg(pSplat, [
        [1, velB],
        [2, dyeA],
      ]),
      bg(pSplat, [
        [1, velB],
        [2, dyeB],
      ]),
    ],
  ];
  const bgVort = [
    bg(pVort, [
      [1, velB],
      [3, velA],
    ]),
    bg(pVort, [
      [1, velA],
      [3, velB],
    ]),
  ];
  const bgDiv = [
    bg(pDiv, [
      [3, velA],
      [5, div],
    ]),
    bg(pDiv, [
      [3, velB],
      [5, div],
    ]),
  ];
  const bgJac = [
    bg(pJac, [
      [6, div],
      [7, presA],
      [8, presB],
    ]),
    bg(pJac, [
      [6, div],
      [7, presB],
      [8, presA],
    ]),
  ];
  const bgGrad = [
    [
      bg(pGrad, [
        [1, velB],
        [3, velA],
        [7, presA],
      ]),
      bg(pGrad, [
        [1, velB],
        [3, velA],
        [7, presB],
      ]),
    ],
    [
      bg(pGrad, [
        [1, velA],
        [3, velB],
        [7, presA],
      ]),
      bg(pGrad, [
        [1, velA],
        [3, velB],
        [7, presB],
      ]),
    ],
  ];
  const bgAdv = [
    [
      bg(pAdv, [
        [1, velB],
        [2, dyeB],
        [3, velA],
        [4, dyeA],
      ]),
      bg(pAdv, [
        [1, velB],
        [2, dyeA],
        [3, velA],
        [4, dyeB],
      ]),
    ],
    [
      bg(pAdv, [
        [1, velA],
        [2, dyeB],
        [3, velB],
        [4, dyeA],
      ]),
      bg(pAdv, [
        [1, velA],
        [2, dyeA],
        [3, velB],
        [4, dyeB],
      ]),
    ],
  ];
  const bgRend = [bg(pRend, [[1, dyeA]]), bg(pRend, [[1, dyeB]])];

  const ctx = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!ctx) {
    device.destroy();
    return null;
  }
  try {
    ctx.configure({ device, format, alphaMode: 'opaque' });
  } catch {
    device.destroy();
    return null;
  }

  let vIdx = 0;
  let dIdx = 0;
  let pIdx = 0;
  let disposed = false;
  const wx = GPU_NX / 8;
  const wy = GPU_NY / 8;
  const params = new Float32Array(16);

  const writeParams = (
    dt: number,
    dissip: number,
    splat?: SplatCmd,
    curl = 0,
  ) => {
    params[0] = GPU_NX;
    params[1] = GPU_NY;
    params[2] = dt;
    params[3] = dissip;
    params[4] = splat?.x ?? 0.5;
    params[5] = splat?.y ?? 0.5;
    params[6] = splat?.radius ?? 0.05;
    params[7] = splat?.amount ?? 0;
    params[8] = splat?.fx ?? 0;
    params[9] = splat?.fy ?? 0;
    params[10] = curl;
    params[11] = Math.min(0.996, dissip - 0.004);
    params[12] = splat?.color[0] ?? 0;
    params[13] = splat?.color[1] ?? 0;
    params[14] = splat?.color[2] ?? 0;
    params[15] = 0;
    device.queue.writeBuffer(paramBuf, 0, params);
  };

  const dispatch = (pass: GPUComputePassEncoder, pipe: GPUComputePipeline, group: GPUBindGroup) => {
    pass.setPipeline(pipe);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(wx, wy);
  };

  const clear = () => {
    if (disposed) return;
    device.queue.writeBuffer(velA, 0, zeroVel);
    device.queue.writeBuffer(velB, 0, zeroVel);
    device.queue.writeBuffer(div, 0, zeroScalar);
    device.queue.writeBuffer(presA, 0, zeroScalar);
    device.queue.writeBuffer(presB, 0, zeroScalar);
    device.queue.writeBuffer(dyeA, 0, zeroDye);
    device.queue.writeBuffer(dyeB, 0, zeroDye);
    vIdx = 0;
    dIdx = 0;
    pIdx = 0;
  };

  const splat = (cmd: SplatCmd) => {
    if (disposed) return;
    writeParams(0.016, 0.99, cmd, 0);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    dispatch(pass, pSplat, bgSplat[vIdx]![dIdx]!);
    pass.end();
    device.queue.submit([enc.finish()]);
  };

  const step = (dt: number, cfg: SimConfig) => {
    if (disposed) return;
    writeParams(dt, cfg.dissip, undefined, cfg.curl);
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    if (cfg.curl > 0.1) {
      dispatch(pass, pVort, bgVort[vIdx]!);
      vIdx ^= 1;
    }
    dispatch(pass, pDiv, bgDiv[vIdx]!);
    for (let i = 0; i < JACOBI_ITERS; i += 1) {
      dispatch(pass, pJac, bgJac[pIdx]!);
      pIdx ^= 1;
    }
    dispatch(pass, pGrad, bgGrad[vIdx]![pIdx]!);
    vIdx ^= 1;
    dispatch(pass, pAdv, bgAdv[vIdx]![dIdx]!);
    vIdx ^= 1;
    dIdx ^= 1;
    pass.end();
    device.queue.submit([enc.finish()]);
  };

  const render = () => {
    if (disposed) return;
    const enc = device.createCommandEncoder();
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: ctx.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.098, g: 0.106, b: 0.086, a: 1 },
        },
      ],
    });
    pass.setPipeline(pRend);
    pass.setBindGroup(0, bgRend[dIdx]!);
    pass.draw(3);
    pass.end();
    device.queue.submit([enc.finish()]);
  };

  const lost = device.lost.then((info) => info.message || 'dispositivo WebGPU perdido');

  return {
    kind: 'webgpu',
    label: 'WebGPU Compute',
    lost,
    splat,
    step,
    render,
    clear,
    dispose() {
      if (disposed) return;
      disposed = true;
      paramBuf.destroy();
      for (const b of allStorage) b.destroy();
      device.destroy();
    },
  };
}

/** Fallback Euleriano real em Canvas 2D (64×36) com advecção bilinear e projeção de pressão. */
function createCanvas2dEngine(canvas: HTMLCanvasElement): FluidEngine | null {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;

  const off = document.createElement('canvas');
  off.width = CPU_NX;
  off.height = CPU_NY;
  const offCtx = off.getContext('2d', { alpha: false });
  if (!offCtx) return null;
  const img = offCtx.createImageData(CPU_NX, CPU_NY);
  const px = img.data;

  const n = CPU_NX * CPU_NY;
  let u = new Float32Array(n);
  let v = new Float32Array(n);
  let u2 = new Float32Array(n);
  let v2 = new Float32Array(n);
  const div = new Float32Array(n);
  const pres = new Float32Array(n);
  const pres2 = new Float32Array(n);
  let r = new Float32Array(n);
  let g = new Float32Array(n);
  let b = new Float32Array(n);
  let r2 = new Float32Array(n);
  let g2 = new Float32Array(n);
  let b2 = new Float32Array(n);
  const curlBuf = new Float32Array(n);

  const clampI = (x: number, max: number) => (x < 0 ? 0 : x > max ? max : x);
  const idx = (x: number, y: number) => clampI(y, CPU_NY - 1) * CPU_NX + clampI(x, CPU_NX - 1);

  const bilerp = (arr: Float32Array, x: number, y: number) => {
    const qx = x < 0.5 ? 0.5 : x > CPU_NX - 1.5 ? CPU_NX - 1.5 : x;
    const qy = y < 0.5 ? 0.5 : y > CPU_NY - 1.5 ? CPU_NY - 1.5 : y;
    const i0 = Math.floor(qx);
    const j0 = Math.floor(qy);
    const tx = qx - i0;
    const ty = qy - j0;
    const k = j0 * CPU_NX + i0;
    const a = arr[k]! + (arr[k + 1]! - arr[k]!) * tx;
    const c = arr[k + CPU_NX]! + (arr[k + CPU_NX + 1]! - arr[k + CPU_NX]!) * tx;
    return a + (c - a) * ty;
  };

  const splat = (cmd: SplatCmd) => {
    const aspect = CPU_NX / CPU_NY;
    const invR2 = 1 / Math.max(cmd.radius * cmd.radius, 0.0002);
    for (let y = 1; y < CPU_NY - 1; y += 1) {
      const dy = (y + 0.5) / CPU_NY - cmd.y;
      for (let x = 1; x < CPU_NX - 1; x += 1) {
        const dx = ((x + 0.5) / CPU_NX - cmd.x) * aspect;
        const w = Math.exp(-(dx * dx + dy * dy) * invR2);
        if (w < 0.004) continue;
        const i = y * CPU_NX + x;
        u[i] = Math.max(-6, Math.min(6, u[i]! + cmd.fx * w));
        v[i] = Math.max(-6, Math.min(6, v[i]! + cmd.fy * w));
        r[i] = Math.min(2.6, r[i]! + cmd.color[0] * w * cmd.amount);
        g[i] = Math.min(2.6, g[i]! + cmd.color[1] * w * cmd.amount);
        b[i] = Math.min(2.6, b[i]! + cmd.color[2] * w * cmd.amount);
      }
    }
  };

  const step = (dt: number, cfg: SimConfig) => {
    // Vorticidade
    if (cfg.curl > 0.1) {
      for (let y = 1; y < CPU_NY - 1; y += 1) {
        for (let x = 1; x < CPU_NX - 1; x += 1) {
          const i = y * CPU_NX + x;
          curlBuf[i] = 0.5 * (v[i + 1]! - v[i - 1]! - (u[i + CPU_NX]! - u[i - CPU_NX]!));
        }
      }
      for (let y = 1; y < CPU_NY - 1; y += 1) {
        for (let x = 1; x < CPU_NX - 1; x += 1) {
          const i = y * CPU_NX + x;
          let ex = Math.abs(curlBuf[i + 1]!) - Math.abs(curlBuf[i - 1]!);
          let ey = Math.abs(curlBuf[i + CPU_NX]!) - Math.abs(curlBuf[i - CPU_NX]!);
          const len = Math.hypot(ex, ey);
          if (len > 1e-4) {
            ex /= len;
            ey /= len;
            const c = curlBuf[i]! * cfg.curl * dt * 0.65;
            u[i] = Math.max(-6, Math.min(6, u[i]! + ey * c));
            v[i] = Math.max(-6, Math.min(6, v[i]! - ex * c));
          }
        }
      }
    }

    // Divergência
    for (let y = 1; y < CPU_NY - 1; y += 1) {
      for (let x = 1; x < CPU_NX - 1; x += 1) {
        const i = y * CPU_NX + x;
        div[i] = 0.5 * (u[i + 1]! - u[i - 1]! + v[i + CPU_NX]! - v[i - CPU_NX]!);
        pres[i] *= 0.85;
      }
    }

    // Jacobi pressão
    for (let iter = 0; iter < CPU_JACOBI_ITERS; iter += 1) {
      for (let y = 1; y < CPU_NY - 1; y += 1) {
        for (let x = 1; x < CPU_NX - 1; x += 1) {
          const i = y * CPU_NX + x;
          pres2[i] =
            (pres[i - 1]! + pres[i + 1]! + pres[i - CPU_NX]! + pres[i + CPU_NX]! - div[i]!) * 0.25;
        }
      }
      pres.set(pres2);
    }

    // Subtração do gradiente
    for (let y = 1; y < CPU_NY - 1; y += 1) {
      for (let x = 1; x < CPU_NX - 1; x += 1) {
        const i = y * CPU_NX + x;
        u[i] = Math.max(-6, Math.min(6, u[i]! - 0.5 * (pres[i + 1]! - pres[i - 1]!)));
        v[i] = Math.max(-6, Math.min(6, v[i]! - 0.5 * (pres[i + CPU_NX]! - pres[i - CPU_NX]!)));
      }
    }

    // Advecção
    const velDissip = Math.min(0.996, cfg.dissip - 0.006);
    const scale = dt * 15;
    for (let y = 0; y < CPU_NY; y += 1) {
      for (let x = 0; x < CPU_NX; x += 1) {
        const i = y * CPU_NX + x;
        const sx = x - u[i]! * scale;
        const sy = y - v[i]! * scale;
        if (x > 0 && y > 0 && x < CPU_NX - 1 && y < CPU_NY - 1) {
          u2[i] = bilerp(u, sx, sy) * velDissip;
          v2[i] = bilerp(v, sx, sy) * velDissip;
        } else {
          u2[i] = 0;
          v2[i] = 0;
        }
        r2[i] = bilerp(r, sx, sy) * cfg.dissip;
        g2[i] = bilerp(g, sx, sy) * cfg.dissip;
        b2[i] = bilerp(b, sx, sy) * cfg.dissip;
      }
    }
    [u, u2] = [u2, u];
    [v, v2] = [v2, v];
    [r, r2] = [r2, r];
    [g, g2] = [g2, g];
    [b, b2] = [b2, b];
  };

  const render = () => {
    for (let y = 0; y < CPU_NY; y += 1) {
      const sy = CPU_NY - 1 - y;
      for (let x = 0; x < CPU_NX; x += 1) {
        const i = idx(x, sy);
        const o = (y * CPU_NX + x) * 4;
        const cr = r[i]! / (1 + r[i]! * 0.38);
        const cg = g[i]! / (1 + g[i]! * 0.38);
        const cb = b[i]! / (1 + b[i]! * 0.38);
        px[o] = Math.round(255 * (1 - 0.902 * Math.exp(-cr * 1.45)));
        px[o + 1] = Math.round(255 * (1 - 0.894 * Math.exp(-cg * 1.45)));
        px[o + 2] = Math.round(255 * (1 - 0.914 * Math.exp(-cb * 1.45)));
        px[o + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  };

  const clear = () => {
    u.fill(0);
    v.fill(0);
    div.fill(0);
    pres.fill(0);
    pres2.fill(0);
    r.fill(0);
    g.fill(0);
    b.fill(0);
    curlBuf.fill(0);
  };

  return { kind: 'canvas2d', label: 'Canvas 2D Fallback', splat, step, render, clear, dispose() {} };
}

function seedSwirl(engine: FluidEngine, cfg: SimConfig, steps: number): void {
  const c0 = DYE_PALETTE[0]!;
  const c1 = DYE_PALETTE[1]!;
  const c2 = DYE_PALETTE[2]!;
  engine.splat({ x: 0.32, y: 0.44, fx: 3.4, fy: 1.5, radius: 0.085, color: c0, amount: 1.55 });
  engine.splat({ x: 0.68, y: 0.56, fx: -3.4, fy: -1.5, radius: 0.085, color: c1, amount: 1.55 });
  engine.splat({ x: 0.5, y: 0.5, fx: 0.9, fy: 2.3, radius: 0.065, color: c2, amount: 0.85 });
  for (let i = 0; i < steps; i += 1) engine.step(0.016, cfg);
  engine.render();
}

export function mountVfxFluid(section: HTMLElement): void {
  const $ = <T extends Element>(sel: string) => section.querySelector<T>(sel);
  const stage = $<HTMLElement>('#fl-stage');
  const initialCanvas = $<HTMLCanvasElement>('#fl-canvas');
  const staticEl = $<HTMLElement>('#fl-static');
  const controls = $<HTMLElement>('#fl-controls');
  const badge = $<HTMLElement>('#fl-backend');
  const statusEl = $<HTMLElement>('#fl-status');
  const readout = $<HTMLElement>('#fl-readout');
  const dissipIn = $<HTMLInputElement>('#fl-dissip');
  const radiusIn = $<HTMLInputElement>('#fl-radius');
  const curlIn = $<HTMLInputElement>('#fl-curl');
  const pulseBtn = $<HTMLButtonElement>('#fl-pulse');
  const playBtn = $<HTMLButtonElement>('#fl-play');
  const resetBtn = $<HTMLButtonElement>('#fl-reset');
  const exportBtn = $<HTMLButtonElement>('#fl-export');
  if (!stage || !initialCanvas || !controls || !badge || !statusEl) return;
  if (!dissipIn || !radiusIn || !curlIn || !pulseBtn || !playBtn || !resetBtn || !exportBtn) return;
  let canvas: HTMLCanvasElement = initialCanvas;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const cfg = (): SimConfig => ({
    dissip: Number(dissipIn.value),
    radius: Number(radiusIn.value),
    curl: Number(curlIn.value),
  });
  const syncValueText = () => {
    dissipIn.setAttribute('aria-valuetext', Number(dissipIn.value).toFixed(3));
    radiusIn.setAttribute('aria-valuetext', `${Math.round(Number(radiusIn.value) * 100)}%`);
    curlIn.setAttribute('aria-valuetext', curlIn.value);
  };
  syncValueText();

  let engine: FluidEngine | null = null;
  let paused = reduced.matches;
  let visible = true;
  let raf = 0;
  let lastTime = 0;
  let frames = 0;
  let fpsAt = 0;
  let colorIdx = 0;
  let cursorX = 0.5;
  let cursorY = 0.5;
  let dragging = false;
  let prevPtrX = 0.5;
  let prevPtrY = 0.5;
  let recording = false;

  const nextColor = () => DYE_PALETTE[colorIdx++ % DYE_PALETTE.length]!;
  const say = (msg: string) => {
    statusEl.textContent = msg;
  };
  const setBadge = (text: string, kind: 'webgpu' | 'canvas2d' | 'static') => {
    badge.textContent = text;
    badge.dataset.backend = kind;
  };
  const syncPlayBtn = () => {
    playBtn.setAttribute('aria-pressed', String(!paused));
    playBtn.textContent = paused ? 'Retomar' : 'Pausar';
  };

  const stopLoop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const tick = (now: number) => {
    raf = 0;
    if (!engine || paused || !visible || document.hidden || recording) return;
    const dt = lastTime ? Math.min(0.032, Math.max(0.004, (now - lastTime) / 1000)) : 0.016;
    lastTime = now;
    engine.step(dt, cfg());
    engine.render();
    frames += 1;
    if (readout && now - fpsAt >= 500) {
      const fps = Math.round((frames * 1000) / Math.max(1, now - fpsAt));
      const grid = engine.kind === 'webgpu' ? `${GPU_NX}×${GPU_NY}` : `${CPU_NX}×${CPU_NY}`;
      readout.textContent = `${fps} fps · grade ${grid}`;
      frames = 0;
      fpsAt = now;
    }
    raf = requestAnimationFrame(tick);
  };

  const startLoop = () => {
    if (raf || !engine || paused || !visible || document.hidden || recording) return;
    lastTime = 0;
    fpsAt = performance.now();
    frames = 0;
    raf = requestAnimationFrame(tick);
  };

  const pulseAt = (x: number, y: number, fx?: number, fy?: number) => {
    if (!engine) return;
    const c = cfg();
    const angle = colorIdx * 2.1;
    engine.splat({
      x,
      y,
      fx: fx ?? Math.cos(angle) * 3.8,
      fy: fy ?? Math.sin(angle) * 3.8,
      radius: Math.max(0.04, c.radius * 1.15),
      color: nextColor(),
      amount: 1.4,
    });
    if (paused || reduced.matches) {
      for (let i = 0; i < 6; i += 1) engine.step(0.016, c);
      engine.render();
    }
  };

  const activateEngine = (next: FluidEngine, note?: string) => {
    engine?.dispose();
    engine = next;
    canvas.hidden = false;
    if (staticEl) staticEl.hidden = true;
    controls.hidden = false;
    seedSwirl(next, cfg(), next.kind === 'webgpu' ? 20 : 14);
    syncPlayBtn();
    if (reduced.matches) {
      setBadge('Estático', 'static');
      say(note ?? `${next.label} pronto em quadro estático (movimento reduzido). Use Pulso de energia.`);
    } else {
      setBadge(next.label, next.kind);
      say(note ?? `${next.label} ativo. Arraste no palco ou use as setas e Espaço.`);
      startLoop();
    }
    if (next.lost) {
      next.lost.then(() => {
        if (engine !== next) return;
        const fb = createCanvas2dEngine(canvas);
        if (fb) activateEngine(fb, 'WebGPU perdido — fallback automático para Canvas 2D Euleriano.');
        else {
          setBadge('Estático', 'static');
          say('Contexto gráfico indisponível. Recarregue a página.');
        }
      });
    }
  };

  const toUv = (el: HTMLCanvasElement, ev: PointerEvent): [number, number] => {
    const rect = el.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.98, (ev.clientX - rect.left) / rect.width));
    const y = Math.max(0.02, Math.min(0.98, 1 - (ev.clientY - rect.top) / rect.height));
    return [x, y];
  };

  const bindCanvas = (el: HTMLCanvasElement) => {
    el.addEventListener('pointerdown', (ev) => {
      if (!engine) return;
      dragging = true;
      el.setPointerCapture(ev.pointerId);
      const [x, y] = toUv(el, ev);
      prevPtrX = x;
      prevPtrY = y;
      cursorX = x;
      cursorY = y;
      pulseAt(x, y, 0, 0);
    });

    el.addEventListener('pointermove', (ev) => {
      if (!dragging || !engine) return;
      const [x, y] = toUv(el, ev);
      const dx = x - prevPtrX;
      const dy = y - prevPtrY;
      prevPtrX = x;
      prevPtrY = y;
      cursorX = x;
      cursorY = y;
      if (Math.hypot(dx, dy) < 0.002) return;
      engine.splat({
        x,
        y,
        fx: Math.max(-5, Math.min(5, dx * 90)),
        fy: Math.max(-5, Math.min(5, dy * 90)),
        radius: cfg().radius,
        color: nextColor(),
        amount: 0.9,
      });
      if (paused) {
        engine.step(0.016, cfg());
        engine.render();
      }
    });

    const endDrag = () => {
      dragging = false;
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    el.addEventListener('keydown', (ev) => {
      if (!engine) return;
      const stepKey = 0.07;
      if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        pulseAt(cursorX, cursorY);
        say('Pulso de energia injetado no fluido.');
        return;
      }
      if (ev.key === 'r' || ev.key === 'R') {
        ev.preventDefault();
        engine.clear();
        seedSwirl(engine, cfg(), engine.kind === 'webgpu' ? 20 : 14);
        cursorX = 0.5;
        cursorY = 0.5;
        say('Fluido reiniciado.');
        return;
      }
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      };
      const dir = arrows[ev.key];
      if (!dir) return;
      ev.preventDefault();
      cursorX = Math.max(0.08, Math.min(0.92, cursorX + dir[0] * stepKey));
      cursorY = Math.max(0.08, Math.min(0.92, cursorY + dir[1] * stepKey));
      pulseAt(cursorX, cursorY, dir[0] * 3.2, dir[1] * 3.2);
    });
  };
  bindCanvas(canvas);

  const init = async () => {
    const gpu = await createWebGpuEngine(canvas).catch(() => null);
    if (gpu) {
      activateEngine(gpu);
      return;
    }
    let cpu = createCanvas2dEngine(canvas);
    if (!cpu) {
      const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
      bindCanvas(canvas);
      cpu = createCanvas2dEngine(canvas);
    }
    if (cpu) {
      activateEngine(
        cpu,
        reduced.matches
          ? 'Canvas 2D Fallback pronto em quadro estático (movimento reduzido).'
          : 'WebGPU indisponível — fallback automático para Canvas 2D Euleriano (64×36).',
      );
      return;
    }
    setBadge('Estático', 'static');
    say('Canvas indisponível neste navegador. Mantendo visualização estática.');
  };

  for (const input of [dissipIn, radiusIn, curlIn]) {
    input.addEventListener('input', syncValueText);
  }

  pulseBtn.addEventListener('click', () => {
    pulseAt(0.5, 0.5);
    say('Pulso de energia aplicado.');
  });

  playBtn.addEventListener('click', () => {
    paused = !paused;
    syncPlayBtn();
    if (paused) {
      stopLoop();
      say('Simulação pausada.');
    } else {
      setBadge(engine?.label ?? 'Canvas 2D Fallback', engine?.kind ?? 'canvas2d');
      say('Simulação em andamento.');
      startLoop();
    }
  });

  resetBtn.addEventListener('click', () => {
    if (!engine) return;
    engine.clear();
    seedSwirl(engine, cfg(), engine.kind === 'webgpu' ? 20 : 14);
    say('Fluido limpo e reiniciado.');
  });

  exportBtn.addEventListener('click', async () => {
    if (!engine || recording) return;
    recording = true;
    stopLoop();
    const active = engine;
    try {
      const { exportClip, FPS } = await import('./video-export');
      const totalFrames = FPS * 4;
      await exportClip({
        button: exportBtn,
        status: statusEl,
        name: 'cafeina-fluido-2d',
        createClip: () => ({
          width: canvas.width,
          height: canvas.height,
          frames: totalFrames,
          draw(ctx2d, frame) {
            if (frame === 0) {
              active.splat({
                x: 0.35,
                y: 0.45,
                fx: 4.0,
                fy: 1.8,
                radius: cfg().radius * 1.3,
                color: DYE_PALETTE[0]!,
                amount: 1.5,
              });
            } else if (frame === 90) {
              active.splat({
                x: 0.65,
                y: 0.55,
                fx: -4.0,
                fy: -1.6,
                radius: cfg().radius * 1.3,
                color: DYE_PALETTE[1]!,
                amount: 1.5,
              });
            } else if (frame === 160) {
              active.splat({
                x: 0.5,
                y: 0.5,
                fx: 1.2,
                fy: 3.6,
                radius: cfg().radius * 1.15,
                color: DYE_PALETTE[2]!,
                amount: 1.2,
              });
            }
            active.step(1 / FPS, cfg());
            active.render();
            ctx2d.drawImage(canvas, 0, 0, canvas.width, canvas.height);
          },
        }),
      });
    } finally {
      recording = false;
      startLoop();
    }
  });

  const io = new IntersectionObserver(
    ([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (visible) startLoop();
      else stopLoop();
    },
    { threshold: 0.05 },
  );
  io.observe(stage);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      paused = true;
      stopLoop();
      setBadge('Estático', 'static');
      say('Movimento reduzido ativo — quadro estático.');
    } else {
      paused = false;
      if (engine) setBadge(engine.label, engine.kind);
      startLoop();
    }
    syncPlayBtn();
  });

  void init();
}
