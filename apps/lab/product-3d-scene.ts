/**
 * Cena Three.js do Produto 3D (2.9 / #71), carregada só depois do clique em "Carregar cena 3D".
 * É a exceção documentada à regra de zero dependências: o Three.js vive apenas neste chunk,
 * nunca na landing nem no JS inicial das rotas (check-budgets).
 *
 * WebGPURenderer com o backend WebGPU quando há adaptador; senão o mesmo renderer roda em
 * WebGL2 (forceWebGL) e, se nem isso abrir, o controlador mantém o pôster.
 */
import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Mesh,
  Mesh as MeshObject,
  type MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowNodeMaterial,
  Vector3,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createRenderer, proveWebGpu, studioEnvironment } from './three-runtime';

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

export interface ProductSceneOptions {
  /** Distância da câmera em múltiplos do maior lado do modelo; menor enquadra mais perto. */
  framing?: number;
}

export async function createProductScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
  options: ProductSceneOptions = {},
): Promise<ProductScene> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene();
  const ENV_INTENSITY = 0.6;
  const pmrem = studioEnvironment(renderer, scene, ENV_INTENSITY);

  // Luz principal alta e à esquerda (faz a sombra no chão), recorte quente por trás para
  // separar a silhueta do fundo e um preenchimento frio e fraco do lado da alça.
  const key = new DirectionalLight(new Color('#fff4e0'), 2.4);
  key.position.set(-1.6, 3, 1.8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.01;
  const rim = new DirectionalLight(new Color('#ffe7a3'), 1.6);
  rim.position.set(2, 1.6, -2);
  const fill = new DirectionalLight(new Color('#dfe6ff'), 0.45);
  fill.position.set(2.4, 0.6, 1.6);
  scene.add(key, key.target, rim, fill, new HemisphereLight(0xffffff, 0x1a1b18, 0.3));

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(modelUrl);
  const model = gltf.scene;
  const box = new Box3().setFromObject(model);
  const center = box.getCenter(new Vector3());
  const size = box.getSize(new Vector3());
  model.position.sub(center);
  scene.add(model);

  // Chão invisível que só recebe a sombra: a caneca pousa no palco em vez de flutuar.
  const ground = new MeshObject(new PlaneGeometry(1, 1), new ShadowNodeMaterial());
  (ground.material as ShadowNodeMaterial).opacity = 0.55;
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -size.y / 2;
  ground.scale.setScalar(Math.max(size.x, size.z) * 6);
  ground.receiveShadow = true;
  scene.add(ground);
  const reach = Math.max(size.x, size.y, size.z);
  key.shadow.camera.left = key.shadow.camera.bottom = -reach;
  key.shadow.camera.right = key.shadow.camera.top = reach;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 8;
  key.shadow.camera.updateProjectionMatrix();

  const materials = new Map<string, MeshStandardMaterial>();
  const meshes: Mesh[] = [];
  model.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    meshes.push(mesh);
    for (const material of [mesh.material].flat() as MeshStandardMaterial[]) {
      materials.set(material.name, material);
    }
  });

  const camera = new PerspectiveCamera(32, 16 / 9, 0.05, 20);
  const baseDistance = Math.max(size.x, size.y, size.z) * (options.framing ?? 2.6);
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
  const FILL_INTENSITY = fill.intensity;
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

  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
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
      fill.intensity = FILL_INTENSITY * keyScale;
      // O ambiente acompanha a luz principal: na penumbra, só o recorte desenha a borda.
      scene.environmentIntensity = ENV_INTENSITY * (0.2 + 0.8 * Math.min(1, keyScale));
      redraw();
    },
    setWireframe(on) {
      for (const material of materials.values()) material.wireframe = on;
      // A malha não projeta a sombra do sólido.
      for (const mesh of meshes) mesh.castShadow = !on;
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
      ground.geometry.dispose();
      (ground.material as ShadowNodeMaterial).dispose();
      renderer.dispose();
    },
  };
}
