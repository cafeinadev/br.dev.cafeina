/**
 * Renderer WebGPU do VFX Bench (2.9 / #57), carregado sob demanda só quando o navegador expõe
 * navigator.gpu. Um pipeline por shader WGSL, uniforms num buffer de 32 bytes e a mesma
 * textura tipográfica do backend WebGL2.
 */
import { UNIFORM_FLOATS, wgslSource, type ShaderId } from './vfx-wgsl';

// Flags do WebGPU pelos valores da especificação: a lib DOM do TypeScript ainda não declara
// os namespaces GPUBufferUsage, GPUShaderStage e GPUTextureUsage.
const BUFFER_UNIFORM = 0x40;
const BUFFER_COPY_DST = 0x08;
const STAGE_FRAGMENT = 0x2;
const TEXTURE_COPY_DST = 0x02;
const TEXTURE_BINDING = 0x04;
const TEXTURE_RENDER_ATTACHMENT = 0x10;
const TEXTURE_COPY_SRC = 0x01;
const BUFFER_MAP_READ = 0x01;
const MAP_READ = 0x1;
const SNAPSHOT_FORMAT: GPUTextureFormat = 'rgba8unorm';

export interface VfxUniforms {
  time: number;
  seed: number;
  freq: number;
  intensity: number;
  pointerX: number;
  pointerY: number;
}

export interface WebGpuRenderer {
  adapterLabel: string;
  /** Resolve com o motivo quando o dispositivo WebGPU é perdido (driver, GPU process). */
  lost: Promise<string>;
  render(id: ShaderId, uniforms: VfxUniforms, width: number, height: number): boolean;
  setTexture(source: HTMLCanvasElement): void;
  compilationErrors(id: ShaderId): Promise<string[]>;
  /** Renderiza fora da tela e lê os pixels: export sem depender da leitura do canvas WebGPU. */
  snapshot(id: ShaderId, uniforms: VfxUniforms, width: number, height: number): Promise<ImageData>;
}

export type WebGpuResult = { renderer: WebGpuRenderer } | { reason: string };

export async function createWebGpuRenderer(
  canvas: HTMLCanvasElement,
  texture: HTMLCanvasElement,
): Promise<WebGpuResult> {
  if (!navigator.gpu) return { reason: 'navigator.gpu ausente neste navegador' };
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return { reason: 'requestAdapter() não encontrou um adaptador de GPU' };
  const device = await adapter.requestDevice().catch(() => null);
  if (!device) return { reason: 'requestDevice() recusou o dispositivo' };
  device.addEventListener('uncapturederror', (event) =>
    console.error('[vfx-webgpu]', (event as GPUUncapturedErrorEvent).error.message),
  );
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return { reason: 'o canvas não ofereceu o contexto webgpu' };

  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  const uniformBuffer = device.createBuffer({
    size: UNIFORM_FLOATS * 4,
    usage: BUFFER_UNIFORM | BUFFER_COPY_DST,
  });
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: STAGE_FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: STAGE_FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: STAGE_FRAGMENT, sampler: { type: 'filtering' } },
    ],
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });

  let typeTexture: GPUTexture | null = null;
  let bindGroup: GPUBindGroup | null = null;
  const setTexture = (source: HTMLCanvasElement) => {
    typeTexture?.destroy();
    typeTexture = device.createTexture({
      size: [source.width, source.height],
      format: 'rgba8unorm',
      // copyExternalImageToTexture exige RENDER_ATTACHMENT além de COPY_DST.
      usage: TEXTURE_BINDING | TEXTURE_COPY_DST | TEXTURE_RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source }, { texture: typeTexture }, [
      source.width,
      source.height,
    ]);
    bindGroup = device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: typeTexture.createView() },
        { binding: 2, resource: sampler },
      ],
    });
  };
  setTexture(texture);

  const modules: Partial<Record<ShaderId, GPUShaderModule>> = {};
  const pipelines = new Map<string, GPURenderPipeline>();
  const moduleFor = (id: ShaderId) =>
    (modules[id] ??= device.createShaderModule({ label: `vfx-${id}`, code: wgslSource(id) }));
  const pipelineFor = (id: ShaderId, target: GPUTextureFormat) => {
    const key = `${id}:${target}`;
    let pipeline = pipelines.get(key);
    if (!pipeline) {
      const module = moduleFor(id);
      pipeline = device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: { module, entryPoint: 'vs_main' },
        fragment: { module, entryPoint: 'fs_main', targets: [{ format: target }] },
        primitive: { topology: 'triangle-list' },
      });
      pipelines.set(key, pipeline);
    }
    return pipeline;
  };

  const data = new Float32Array(UNIFORM_FLOATS);
  const encodeFrame = (
    id: ShaderId,
    uniforms: VfxUniforms,
    width: number,
    height: number,
    view: GPUTextureView,
    target: GPUTextureFormat,
  ) => {
    data.set([
      width,
      height,
      uniforms.pointerX,
      uniforms.pointerY,
      uniforms.time,
      uniforms.seed,
      uniforms.freq,
      uniforms.intensity,
    ]);
    device.queue.writeBuffer(uniformBuffer, 0, data);
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(pipelineFor(id, target));
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
    return encoder;
  };
  return {
    renderer: {
      adapterLabel: adapter.info?.vendor || adapter.info?.architecture || 'GPU',
      lost: device.lost.then((info) => `${info.reason}: ${info.message || 'sem detalhe'}`),
      setTexture,
      async compilationErrors(id) {
        const info = await moduleFor(id).getCompilationInfo();
        return info.messages
          .filter((m) => m.type === 'error')
          .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`);
      },
      render(id, uniforms, width, height) {
        if (!bindGroup) return false;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const view = context.getCurrentTexture().createView();
        device.queue.submit([encodeFrame(id, uniforms, width, height, view, format).finish()]);
        return true;
      },
      async snapshot(id, uniforms, width, height) {
        const target = device.createTexture({
          size: [width, height],
          format: SNAPSHOT_FORMAT,
          usage: TEXTURE_RENDER_ATTACHMENT | TEXTURE_COPY_SRC,
        });
        // bytesPerRow precisa ser múltiplo de 256.
        const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
        const readback = device.createBuffer({
          size: bytesPerRow * height,
          usage: BUFFER_MAP_READ | BUFFER_COPY_DST,
        });
        const encoder = encodeFrame(
          id,
          uniforms,
          width,
          height,
          target.createView(),
          SNAPSHOT_FORMAT,
        );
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
    },
  };
}
