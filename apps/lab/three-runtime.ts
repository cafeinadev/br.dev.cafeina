/**
 * Base comum das cenas Three.js do Lab (#71, #73, #74): WebGPURenderer com tone mapping neutro,
 * ambiente de estúdio (RoomEnvironment) e a prova de vida do backend WebGPU. Só é importado por
 * chunks carregados sob demanda; nunca entra no JS inicial nem na landing.
 */
import {
  type Camera,
  NeutralToneMapping,
  PMREMGenerator,
  RenderTarget,
  type Scene,
  SRGBColorSpace,
  WebGPURenderer,
} from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { type GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type Backend = 'WebGPU' | 'WebGL2';

export async function createRenderer(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
): Promise<{ renderer: WebGPURenderer; backend: Backend }> {
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;
  const info = renderer.backend as { isWebGPUBackend?: boolean };
  return { renderer, backend: info.isWebGPUBackend ? 'WebGPU' : 'WebGL2' };
}

/**
 * Carrega um glTF comprimido com meshopt (gltfpack -cc). O loader e o decoder vivem neste
 * módulo para ficarem no chunk three-runtime, e não num chunk solto, em toda rota que usa 3D.
 */
export function loadGltf(url: string): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader.loadAsync(url);
}

/** Ilumina a cena com um estúdio neutro pré-filtrado (PMREM); devolve o gerador para descarte. */
export function studioEnvironment(
  renderer: WebGPURenderer,
  scene: Scene,
  intensity: number,
): PMREMGenerator {
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = intensity;
  room.dispose();
  return pmrem;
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
