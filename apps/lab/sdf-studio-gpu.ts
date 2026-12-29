/**
 * Backend WebGPU do Texto SDF e ray marching (#67), baixado só quando há adaptador. Um pipeline,
 * um buffer de uniforms de 48 bytes, a textura do texto e um triângulo de tela cheia; snapshot()
 * renderiza fora da tela e lê os pixels, o caminho validado no E2E com WebGPU em software.
 */
import { SDF_STUDIO_SHADER } from './sdf-studio-shaders';
import { toWgsl, uniformFloats } from './shader-source';

// Flags pelos valores da especificação (a lib DOM do TypeScript não declara os namespaces).
const BUFFER_UNIFORM = 0x40;
const BUFFER_COPY_DST = 0x08;
const BUFFER_MAP_READ = 0x01;
const MAP_READ = 0x1;
const TEXTURE_RENDER_ATTACHMENT = 0x10;
const TEXTURE_COPY_SRC = 0x01;
const TEXTURE_COPY_DST = 0x02;
const TEXTURE_BINDING = 0x04;
const SNAPSHOT_FORMAT: GPUTextureFormat = 'rgba8unorm';

export interface SdfStudioGpuRenderer {
  /** Resolve com o motivo quando o dispositivo é perdido (driver, processo de GPU). */
  lost: Promise<string>;
  render(uniforms: Float32Array, width: number, height: number): void;
  compilationErrors(): Promise<string[]>;
  snapshot(uniforms: Float32Array, width: number, height: number): Promise<ImageData>;
  dispose(): void;
}

export async function createSdfStudioGpu(
  canvas: HTMLCanvasElement,
  text: ImageBitmap,
): Promise<{ renderer: SdfStudioGpuRenderer } | { reason: string }> {
  if (!navigator.gpu) return { reason: 'navigator.gpu ausente neste navegador' };
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return { reason: 'requestAdapter() não encontrou um adaptador de GPU' };
  const device = await adapter.requestDevice().catch(() => null);
  if (!device) return { reason: 'requestDevice() recusou o dispositivo' };
  const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!context) return { reason: 'o canvas não ofereceu o contexto webgpu' };

  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });
  const module = device.createShaderModule({
    label: SDF_STUDIO_SHADER.id,
    code: toWgsl(SDF_STUDIO_SHADER),
  });
  const textTexture = device.createTexture({
    size: [text.width, text.height],
    format: 'rgba8unorm',
    usage: TEXTURE_BINDING | TEXTURE_COPY_DST | TEXTURE_RENDER_ATTACHMENT,
  });
  device.queue.copyExternalImageToTexture({ source: text }, { texture: textTexture }, [
    text.width,
    text.height,
  ]);
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const uniformBuffer = device.createBuffer({
    size: uniformFloats(SDF_STUDIO_SHADER) * 4,
    usage: BUFFER_UNIFORM | BUFFER_COPY_DST,
  });
  const pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  const pipelineFor = (target: GPUTextureFormat) => {
    let pipeline = pipelines.get(target);
    if (!pipeline) {
      pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs_main' },
        fragment: { module, entryPoint: 'fs_main', targets: [{ format: target }] },
        primitive: { topology: 'triangle-list' },
      });
      pipelines.set(target, pipeline);
    }
    return pipeline;
  };

  const encode = (uniforms: Float32Array, view: GPUTextureView, target: GPUTextureFormat) => {
    device.queue.writeBuffer(uniformBuffer, 0, uniforms);
    const pipeline = pipelineFor(target);
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuffer } },
        { binding: 1, resource: textTexture.createView() },
        { binding: 2, resource: sampler },
      ],
    });
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3);
    pass.end();
    return encoder;
  };

  return {
    renderer: {
      lost: device.lost.then((info) => `${info.reason}: ${info.message || 'sem detalhe'}`),
      async compilationErrors() {
        const info = await module.getCompilationInfo();
        return info.messages
          .filter((m) => m.type === 'error')
          .map((m) => `${m.lineNum}:${m.linePos} ${m.message}`);
      },
      render(uniforms, width, height) {
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const view = context.getCurrentTexture().createView();
        device.queue.submit([encode(uniforms, view, format).finish()]);
      },
      async snapshot(uniforms, width, height) {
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
        const encoder = encode(uniforms, target.createView(), SNAPSHOT_FORMAT);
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
      dispose() {
        uniformBuffer.destroy();
        textTexture.destroy();
        device.destroy();
      },
    },
  };
}
