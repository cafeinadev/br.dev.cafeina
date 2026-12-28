/**
 * Base comum das cenas Three.js do Lab (#71, #73, #74): WebGPURenderer com tone mapping neutro,
 * ambiente de estúdio fotográfico (softboxes) e a prova de vida do backend WebGPU. Só é importado por
 * chunks carregados sob demanda; nunca entra no JS inicial nem na landing.
 */
import {
  BackSide,
  BoxGeometry,
  type Camera,
  Color,
  DoubleSide,
  FileLoader,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PlaneGeometry,
  PMREMGenerator,
  RenderTarget,
  Scene,
  SRGBColorSpace,
  Vector2,
  WebGPURenderer,
} from 'three/webgpu';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// Mesmos painéis dos pôsteres do Blender: as faixas compridas desenham o brilho do esmalte.
import lights from './studio-lights.json';

export type Backend = 'WebGPU' | 'WebGL2';

/**
 * O navegador desenha sem placa de vídeo (SwiftShader, llvmpipe)? As cenas pesadas usam isso para
 * baixar a resolução e a sombra; com GPU a qualidade é sempre a cheia.
 */
export function isSoftwareGpu(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}

/**
 * Ajusta o renderer ao tamanho do canvas na página (ainda oculto, vale o palco em volta dele) e
 * devolve esse tamanho. Trocar o tamanho faz a página esperar a GPU, então só acontece se mudou.
 */
export function fitRenderer(
  renderer: WebGPURenderer,
  canvas: HTMLCanvasElement,
): { width: number; height: number } {
  const box = canvas.clientWidth ? canvas : canvas.parentElement;
  const width = box?.clientWidth || canvas.width;
  const height = box?.clientHeight || canvas.height;
  const ratio = renderer.getPixelRatio();
  if (
    canvas.width !== Math.floor(width * ratio) ||
    canvas.height !== Math.floor(height * ratio) ||
    renderer.getSize(new Vector2()).x !== width
  ) {
    renderer.setSize(width, height, false);
  }
  return { width, height };
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
  /** false quando o controlador da página já define a resolução do canvas. */
  fit = true,
): Promise<{ renderer: WebGPURenderer; backend: Backend }> {
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL });
  await renderer.init();
  if (fit) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  // Antes do ambiente de luz: trocar o tamanho depois faria a página esperar a GPU terminar.
  if (fit) fitRenderer(renderer, canvas);
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = lights.exposure;
  renderer.outputColorSpace = SRGBColorSpace;
  const info = renderer.backend as { isWebGPUBackend?: boolean };
  return { renderer, backend: info.isWebGPUBackend ? 'WebGPU' : 'WebGL2' };
}

/**
 * Carrega um glTF comprimido com meshopt (gltfpack -cc). O loader e o decoder vivem neste
 * módulo para ficarem no chunk three-runtime, e não num chunk solto, em toda rota que usa 3D.
 */
export async function loadGltf(
  url: string,
  /** Só para modelos com atlas KTX2: o formato da textura depende da GPU deste renderer. */
  renderer?: Promise<WebGPURenderer>,
): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  if (!renderer) return loader.loadAsync(url);
  // O modelo baixa enquanto o renderer inicia. O transcoder só vem depois, com os URLs locais que o
  // Vite resolve no próprio KTX2Loader.
  const [model, ready] = await Promise.all([
    new FileLoader().setResponseType('arraybuffer').loadAsync(url),
    renderer,
  ]);
  const ktx = new KTX2Loader().setWorkerLimit(2).detectSupport(ready);
  try {
    return await loader.setKTX2Loader(ktx).parseAsync(model as ArrayBuffer, '');
  } finally {
    ktx.dispose();
  }
}

/** Ilumina a cena com o estúdio de softboxes pré-filtrado (PMREM); devolve o gerador para descarte. */
export function studioEnvironment(
  renderer: WebGPURenderer,
  scene: Scene,
  intensity: number,
): PMREMGenerator {
  const pmrem = new PMREMGenerator(renderer);
  const room = new Scene();
  const walls = new BoxGeometry(16, 14, 16);
  const panel = new PlaneGeometry(1, 1);
  const materials: MeshBasicMaterial[] = [];
  const paint = (color: Color, side: typeof BackSide | typeof DoubleSide) => {
    const material = new MeshBasicMaterial({ color, side });
    materials.push(material);
    return material;
  };
  room.add(new Mesh(walls, paint(new Color().fromArray(lights.room), BackSide)));
  // Chão claro: devolve um pouco de luz por baixo, como um rebatedor.
  const floor = new Mesh(panel, paint(new Color().fromArray(lights.floor), DoubleSide));
  floor.scale.set(12, 12, 1);
  floor.position.y = -3;
  floor.rotation.x = -Math.PI / 2;
  room.add(floor);
  for (const { at, size, power, color } of lights.softboxes) {
    const box = new Mesh(panel, paint(new Color(color).multiplyScalar(power), DoubleSide));
    box.position.fromArray(at);
    box.scale.set(size[0]!, size[1]!, 1);
    box.lookAt(0, 0, 0);
    room.add(box);
  }
  scene.environment = pmrem.fromScene(room, 0.02).texture;
  scene.environmentIntensity = intensity;
  walls.dispose();
  panel.dispose();
  for (const material of materials) material.dispose();
  return pmrem;
}

/**
 * Espera a GPU terminar o que já foi enfileirado, sem travar a página. Mostrar o canvas antes disso
 * faria a primeira interação esperar pelo primeiro quadro.
 */
export async function gpuIdle(renderer: WebGPURenderer): Promise<void> {
  const backend = renderer.backend as unknown as {
    gl?: WebGL2RenderingContext;
    device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
  };
  if (backend.device) return backend.device.queue.onSubmittedWorkDone();
  const { gl } = backend;
  const fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!gl || !fence) return;
  gl.flush();
  while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) {
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  gl.deleteSync(fence);
}

/**
 * Prova de vida do WebGPU: alguns drivers (e o SwiftShader) aceitam o WGSL mas derrubam o
 * processo da GPU ao apresentar no canvas. Desenha no canvas, lê um quadro pequeno e lança um
 * erro com o motivo se a leitura falhar ou vier vazia; o controlador então reabre em WebGL2.
 */
export async function proveWebGpu(
  renderer: WebGPURenderer,
  scene: Scene,
  camera: Camera,
): Promise<void> {
  const probe = new RenderTarget(32, 18);
  try {
    renderer.render(scene, camera);
    renderer.setRenderTarget(probe);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    const pixels = (await Promise.race([
      renderer.readRenderTargetPixelsAsync(probe, 0, 0, 32, 18),
      new Promise((_, reject) =>
        window.setTimeout(() => reject(new Error('a leitura do quadro de teste expirou')), 4000),
      ),
    ])) as ArrayLike<number>;
    let drawn = false;
    for (let i = 3; i < pixels.length && !drawn; i += 4) drawn = pixels[i]! > 0;
    if (!drawn) throw new Error('o quadro de teste saiu vazio');
  } catch (error) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    throw new Error(
      `o desenho em WebGPU falhou: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    probe.dispose();
  }
}
