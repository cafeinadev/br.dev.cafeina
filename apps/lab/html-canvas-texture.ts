/**
 * HTML vivo como textura (HTML-in-Canvas, Chrome e Edge 157+). O elemento mora dentro do <canvas>,
 * o navegador continua cuidando de foco, seleção e digitação, e a GPU recebe os pixels dele.
 *
 * O HTMLTexture do Three.js 0.187 ainda chama os nomes do origin trial, que saíram do Chrome. Por
 * isso o envio é feito aqui, numa textura externa, em WebGPU ou WebGL2.
 */
import { ExternalTexture, type Texture, type WebGPURenderer } from 'three/webgpu';

export interface DrawableCanvas extends HTMLCanvasElement {
  content: string;
  requestPaint(): void;
  getElementImageDefaultSize(element: Element): { width: number; height: number };
  updateElementGeometry(
    element: Element,
    options: { canvasTransform: DOMMatrix; preserveHitTestOrder?: boolean },
  ): void;
  clearElementGeometry(element: Element): void;
}

export interface CanvasPaintEvent extends Event {
  readonly changedElements?: readonly Element[];
}

interface ElementQueue extends GPUQueue {
  drawElementImageToTexture(
    source: { source: Element },
    destination: { texture: GPUTexture; size: { width: number; height: number } },
  ): void;
}

interface ElementGL extends WebGL2RenderingContext {
  texElementSubImage2D(
    target: number,
    level: number,
    x: number,
    y: number,
    element: Element,
    size?: { width: number; height: number },
  ): void;
}

interface Backend {
  isWebGPUBackend?: boolean;
  device?: GPUDevice;
  gl?: ElementGL;
  state?: { bindTexture(type: number, texture: WebGLTexture | null): void };
}

/** COPY_DST | TEXTURE_BINDING | RENDER_ATTACHMENT, os três usos que o envio exige. */
const USAGE = 0x02 | 0x04 | 0x10;

/** A API estável tem as três peças; os nomes antigos do origin trial não contam. */
export function supportsHtmlInCanvas(): boolean {
  const canvas = HTMLCanvasElement.prototype;
  return (
    'content' in canvas &&
    'updateElementGeometry' in canvas &&
    'texElementSubImage2D' in WebGL2RenderingContext.prototype
  );
}

export interface LiveTexture {
  texture: Texture;
  /** Envia o elemento para a GPU; true quando a textura trocou de tamanho. */
  upload(): boolean;
  dispose(): void;
}

export function liveTexture(
  renderer: WebGPURenderer,
  canvas: DrawableCanvas,
  element: HTMLElement,
): LiveTexture {
  const backend = renderer.backend as unknown as Backend;
  const { device, gl } = backend;
  let width = 0;
  let height = 0;
  let gpu: GPUTexture | null = null;
  let raw: WebGLTexture | null = null;

  const free = () => {
    gpu?.destroy();
    if (raw) gl?.deleteTexture(raw);
  };
  const allocate = () => {
    free();
    if (device) {
      gpu = device.createTexture({
        size: { width, height },
        format: 'rgba8unorm',
        usage: USAGE,
      });
    } else if (gl) {
      raw = gl.createTexture();
      backend.state?.bindTexture(gl.TEXTURE_2D, raw);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [name, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ] as const)
        gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    live.texture = new ExternalTexture(gpu ?? raw);
  };

  const live: LiveTexture = {
    texture: new ExternalTexture(null),
    upload() {
      const size = canvas.getElementImageDefaultSize(element);
      const next = [Math.ceil(size.width), Math.ceil(size.height)] as const;
      if (!next[0] || !next[1]) return false;
      const resized = next[0] !== width || next[1] !== height;
      if (resized) {
        [width, height] = next;
        allocate();
      }
      if (device && gpu) {
        (device.queue as ElementQueue).drawElementImageToTexture(
          { source: element },
          { texture: gpu, size: { width, height } },
        );
      } else if (gl && raw) {
        backend.state?.bindTexture(gl.TEXTURE_2D, raw);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texElementSubImage2D(gl.TEXTURE_2D, 0, 0, 0, element, { width, height });
      }
      return resized;
    },
    dispose: free,
  };
  return live;
}
