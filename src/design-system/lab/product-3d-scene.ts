/**
 * Cena Three.js do Produto 3D (2.9 / #71), carregada só depois do clique em "Carregar cena 3D".
 * É a exceção documentada à regra de zero dependências: o Three.js vive apenas neste chunk,
 * nunca na landing nem no JS inicial das rotas (check-budgets).
 *
 * WebGPURenderer com o backend WebGPU quando há adaptador; senão o mesmo renderer roda em
 * WebGL2 (forceWebGL) e, se nem isso abrir, o controlador mantém o pôster.
 */
import {
  NeutralToneMapping,
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Mesh,
  type MeshStandardMaterial,
  PerspectiveCamera,
  PMREMGenerator,
  RenderTarget,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export type FinishId = 'grafite' | 'amarelo' | 'branco';

export interface ProductView {
  /** Graus em torno do eixo vertical; 0 = emblema de frente. */
  azimuth: number;
  /** Graus acima do horizonte. */
  elevation: number;
  /** 1 = enquadramento inicial; maior aproxima. */
  zoom: number;
  /** Deslocamento lateral do alvo da câmera, em unidades do modelo (narrativa #73). */
  panX: number;
}

export interface ProductScene {
  backend: 'WebGPU' | 'WebGL2';
  view(): ProductView;
  setView(next: Partial<ProductView>): void;
  setFinish(id: FinishId): void;
  /** Mistura dois acabamentos (0 = from, 1 = to); usado pela narrativa de rolagem (#73). */
  blendFinish(from: FinishId, to: FinishId, t: number): void;
  /** Multiplicadores da luz principal e do recorte âmbar. */
  setLighting(key: number, rim: number): void;
  setWireframe(on: boolean): void;
  setSpin(on: boolean): void;
  setRunning(on: boolean): void;
  resize(): void;
  dispose(): void;
}

export const INITIAL_VIEW: ProductView = { azimuth: -18, elevation: 16, zoom: 1, panX: 0 };
export const ELEVATION_RANGE = [-10, 60] as const;
export const ZOOM_RANGE = [0.7, 2.2] as const;

const FINISHES: Record<FinishId, { body: string; roughness: number; emblem: string }> = {
  grafite: { body: '#333530', roughness: 0.42, emblem: '#fdda0d' },
  amarelo: { body: '#fdda0d', roughness: 0.34, emblem: '#333530' },
  branco: { body: '#efece4', roughness: 0.5, emblem: '#fdda0d' },
};

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, value));

export async function createProductScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
): Promise<ProductScene> {
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL });
  await renderer.init();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;
  const backendInfo = renderer.backend as { isWebGPUBackend?: boolean };
  const backend = backendInfo.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.55;
  room.dispose();

  const key = new DirectionalLight(new Color('#fff4e0'), 2.2);
  key.position.set(-2, 2.4, 2.2);
  const rim = new DirectionalLight(new Color('#fdda0d'), 1.4);
  rim.position.set(2.2, 1.4, -1.6);
  scene.add(key, rim, new HemisphereLight(0xffffff, 0x1a1b18, 0.35));

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(modelUrl);
  const model = gltf.scene;
  const box = new Box3().setFromObject(model);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  model.position.sub(center);
  scene.add(model);

  const materials = new Map<string, MeshStandardMaterial>();
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    for (const material of [mesh.material].flat() as MeshStandardMaterial[]) {
      materials.set(material.name, material);
    }
  });

  const camera = new PerspectiveCamera(32, 16 / 9, 0.05, 20);
  const baseDistance = Math.max(size.x, size.y, size.z) * 2.6;
  const view: ProductView = { ...INITIAL_VIEW, azimuth: (INITIAL_VIEW.azimuth + 360) % 360 };
  let spin = false;
  let running = false;
  let last = 0;

  const place = () => {
    const az = (view.azimuth * Math.PI) / 180;
    const el = (view.elevation * Math.PI) / 180;
    const distance = baseDistance / view.zoom;
    // O emblema fica em +Z no glTF (o Blender exporta -Y como +Z); azimute 0 olha para ele.
    camera.position.set(
      view.panX + Math.sin(az) * Math.cos(el) * distance,
      Math.sin(el) * distance,
      Math.cos(az) * Math.cos(el) * distance,
    );
    camera.lookAt(view.panX, 0, 0);
  };

  const resize = () => {
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  const frame = (time: number) => {
    if (spin) {
      const dt = last ? Math.min(time - last, 50) : 16;
      view.azimuth = (view.azimuth + dt * 0.02) % 360;
    }
    last = time;
    place();
    renderer.render(scene, camera);
  };

  const setRunning = (on: boolean) => {
    if (on === running) return;
    running = on;
    last = 0;
    void renderer.setAnimationLoop(on ? frame : null);
  };

  const colorA = new Color();
  const colorB = new Color();
  const blendFinish = (from: FinishId, to: FinishId, t: number) => {
    const a = FINISHES[from];
    const b = FINISHES[to];
    const body = materials.get('corpo');
    const emblem = materials.get('emblema');
    if (body) {
      body.color.lerpColors(colorA.set(a.body), colorB.set(b.body), t);
      body.roughness = a.roughness + (b.roughness - a.roughness) * t;
    }
    emblem?.color.lerpColors(colorA.set(a.emblem), colorB.set(b.emblem), t);
  };
  const setFinish = (id: FinishId) => blendFinish(id, id, 1);
  const KEY_INTENSITY = key.intensity;
  const RIM_INTENSITY = rim.intensity;
  // Várias mudanças no mesmo quadro (rolagem, teclado) viram um único desenho.
  let pending = 0;
  const redraw = () => {
    if (running || pending) return;
    pending = requestAnimationFrame((time) => {
      pending = 0;
      frame(time);
    });
  };

  resize();
  place();
  setFinish('grafite');

  if (backend === 'WebGPU') {
    // Prova de vida: alguns drivers (e o SwiftShader) aceitam o WGSL mas derrubam o processo
    // da GPU ao apresentar no canvas. Desenha no canvas, lê um quadro pequeno e, se a leitura
    // falhar ou vier vazia, o controlador cai para WebGL2 com o motivo visível.
    const probe = new RenderTarget(32, 18);
    try {
      renderer.render(scene, camera); // apresentação no canvas, onde o SwiftShader cai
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
  renderer.render(scene, camera);

  return {
    backend,
    view: () => ({ ...view }),
    setView(next) {
      if (next.azimuth !== undefined) view.azimuth = ((next.azimuth % 360) + 360) % 360;
      if (next.elevation !== undefined) view.elevation = clamp(next.elevation, ELEVATION_RANGE);
      if (next.zoom !== undefined) view.zoom = clamp(next.zoom, ZOOM_RANGE);
      if (next.panX !== undefined) view.panX = next.panX;
      redraw();
    },
    setFinish(id) {
      setFinish(id);
      redraw();
    },
    blendFinish(from, to, t) {
      blendFinish(from, to, Math.min(1, Math.max(0, t)));
      redraw();
    },
    setLighting(keyScale, rimScale) {
      key.intensity = KEY_INTENSITY * keyScale;
      rim.intensity = RIM_INTENSITY * rimScale;
      redraw();
    },
    setWireframe(on) {
      for (const material of materials.values()) material.wireframe = on;
      redraw();
    },
    setSpin(on) {
      spin = on;
    },
    setRunning,
    resize() {
      resize();
      redraw();
    },
    dispose() {
      setRunning(false);
      cancelAnimationFrame(pending);
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
