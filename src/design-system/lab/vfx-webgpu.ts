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
  render(id: ShaderId, uniforms: VfxUniforms, width: number, height: number): boolean;
  setTexture(source: HTMLCanvasElement): void;
  compilationErrors(id: ShaderId): Promise<string[]>;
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
  const pipelines: Partial<Record<ShaderId, GPURenderPipeline | null>> = {};
  const moduleFor = (id: ShaderId) =>
    (modules[id] ??= device.createShaderModule({ label: `vfx-${id}`, code: wgslSource(id) }));
  const pipelineFor = (id: ShaderId) => {
    if (pipelines[id] !== undefined) return pipelines[id];
    const module = moduleFor(id);
    pipelines[id] = device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });
    return pipelines[id];
  };

  const data = new Float32Array(UNIFORM_FLOATS);
  return {
    renderer: {
      adapterLabel: adapter.info?.vendor || adapter.info?.architecture || 'GPU',
      setTexture,
      async compilationErrors(id) {
        const info = await moduleFor(id).getCompilationInfo();
        return info.messages
          .filter((m) => m.type === 'error')
          .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`);
      },
      render(id, uniforms, width, height) {
        const pipeline = pipelineFor(id);
        if (!pipeline || !bindGroup) return false;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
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
            {
              view: context.getCurrentTexture().createView(),
              clearValue: { r: 0, g: 0, b: 0, a: 1 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, bindGroup);
        pass.draw(3);
        pass.end();
        device.queue.submit([encoder.finish()]);
        return true;
      },
    },
  };
}
