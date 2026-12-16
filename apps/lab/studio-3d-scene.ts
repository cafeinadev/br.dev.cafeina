/**
 * Cena do Estúdio 3D (2.9 / #74): o glTF do Blender (scripts/blender/estudio.py) com seis
 * objetos obj-<id>, cada um ligado a um projeto. A cena não tem laço contínuo: desenha só
 * quando a câmera ou o destaque mudam e, a cada quadro, informa ao controlador onde cada
 * objeto aparece na tela para posicionar os botões HTML focáveis por Tab.
 */
import {
  Box3,
  Color,
  DirectionalLight,
  type Mesh,
  type MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { type Backend, createRenderer, proveWebGpu, studioEnvironment } from './three-runtime';

export interface StudioView {
  azimuth: number;
  elevation: number;
  distance: number;
}

/** Retângulo do objeto na tela, em frações do palco (0 a 1). */
export interface ScreenBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface StudioScene {
  backend: Backend;
  view(): StudioView;
  setView(next: Partial<StudioView>): void;
  /** Leva a câmera até o objeto (ou de volta ao conjunto, com null) e o destaca. */
  focus(id: string | null): void;
  highlight(id: string | null): void;
  reset(): void;
  resize(): void;
  dispose(): void;
}

// Mesmo enquadramento inicial do pôster renderizado no Blender (estudio.py).
const HOME_TARGET = new Vector3(0, 0.42, -0.45);
export const INITIAL_STUDIO_VIEW: StudioView = { azimuth: 0, elevation: 18.4, distance: 5 };
export const STUDIO_LIMITS = {
  azimuth: [-35, 35],
  elevation: [8, 40],
  distance: [2.2, 6],
} as const;
const HIGHLIGHT = new Color('#fdda0d');

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, value));

export async function createStudioScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  ids: string[],
  forceWebGL: boolean,
  options: { instant: boolean; onFrame(boxes: Map<string, ScreenBox>): void },
): Promise<StudioScene> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.45);
  const key = new DirectionalLight(new Color('#fff4e0'), 2);
  key.position.set(-2.2, 3, 2.4);
  const rim = new DirectionalLight(new Color('#fdda0d'), 1.2);
  rim.position.set(2.6, 2.4, -2.4);
  scene.add(key, rim);

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(modelUrl);
  scene.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);

  // Materiais próprios por objeto, para o destaque não vazar para os vizinhos.
  const original = new Map<MeshStandardMaterial, { color: Color; intensity: number }>();
  const objects = new Map<
    string,
    { node: Object3D; box: Box3; materials: MeshStandardMaterial[] }
  >();
  for (const id of ids) {
    const node = gltf.scene.getObjectByName(`obj-${id}`);
    if (!node) throw new Error(`o modelo não tem o objeto obj-${id}`);
    const materials: MeshStandardMaterial[] = [];
    node.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      const own = ([mesh.material].flat() as MeshStandardMaterial[]).map((m) => {
        const clone = m.clone();
        materials.push(clone);
        original.set(clone, { color: clone.emissive.clone(), intensity: clone.emissiveIntensity });
        return clone;
      });
      mesh.material = own.length === 1 ? own[0]! : own;
    });
    objects.set(id, { node, box: new Box3().setFromObject(node), materials });
  }

  const camera = new PerspectiveCamera(32, 16 / 9, 0.05, 40);
  const view: StudioView = { ...INITIAL_STUDIO_VIEW };
  const target = HOME_TARGET.clone();
  const goal = { view: { ...view }, target: target.clone() };
  let raf = 0;
  let highlighted: string | null = null;
  let focused: string | null = null;

  const place = () => {
    const az = (view.azimuth * Math.PI) / 180;
    const el = (view.elevation * Math.PI) / 180;
    camera.position.set(
      target.x + Math.sin(az) * Math.cos(el) * view.distance,
      target.y + Math.sin(el) * view.distance,
      target.z + Math.cos(az) * Math.cos(el) * view.distance,
    );
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  const corner = new Vector3();
  const project = () => {
    const boxes = new Map<string, ScreenBox>();
    for (const [id, { box }] of objects) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < 8; i += 1) {
        corner
          .set(
            i & 1 ? box.max.x : box.min.x,
            i & 2 ? box.max.y : box.min.y,
            i & 4 ? box.max.z : box.min.z,
          )
          .project(camera);
        minX = Math.min(minX, corner.x);
        maxX = Math.max(maxX, corner.x);
        minY = Math.min(minY, corner.y);
        maxY = Math.max(maxY, corner.y);
      }
      boxes.set(id, {
        x: (minX + 1) / 2,
        y: (1 - maxY) / 2,
        width: (maxX - minX) / 2,
        height: (maxY - minY) / 2,
      });
    }
    return boxes;
  };

  const draw = () => {
    place();
    renderer.render(scene, camera);
    options.onFrame(project());
  };

  const settle = () => {
    raf = 0;
    const ease = options.instant ? 1 : 0.14;
    target.lerp(goal.target, ease);
    view.azimuth += (goal.view.azimuth - view.azimuth) * ease;
    view.elevation += (goal.view.elevation - view.elevation) * ease;
    view.distance += (goal.view.distance - view.distance) * ease;
    draw();
    const moving =
      target.distanceTo(goal.target) > 1e-3 ||
      Math.abs(goal.view.azimuth - view.azimuth) > 0.05 ||
      Math.abs(goal.view.elevation - view.elevation) > 0.05 ||
      Math.abs(goal.view.distance - view.distance) > 1e-3;
    if (moving) raf = requestAnimationFrame(settle);
  };
  const schedule = () => {
    raf ||= requestAnimationFrame(settle);
  };

  const paint = () => {
    for (const [id, { materials }] of objects) {
      const on = id === highlighted || id === focused;
      for (const material of materials) {
        const base = original.get(material)!;
        if (on) material.emissive.copy(HIGHLIGHT);
        else material.emissive.copy(base.color);
        material.emissiveIntensity = on ? 0.28 : base.intensity;
      }
    }
  };

  const resize = () => {
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  resize();
  place();
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  draw();

  return {
    backend,
    view: () => ({ ...goal.view }),
    setView(next) {
      if (next.azimuth !== undefined)
        goal.view.azimuth = clamp(next.azimuth, STUDIO_LIMITS.azimuth);
      if (next.elevation !== undefined) {
        goal.view.elevation = clamp(next.elevation, STUDIO_LIMITS.elevation);
      }
      if (next.distance !== undefined) {
        goal.view.distance = clamp(next.distance, STUDIO_LIMITS.distance);
      }
      schedule();
    },
    focus(id) {
      focused = id;
      const entry = id ? objects.get(id) : null;
      if (entry) {
        entry.box.getCenter(goal.target);
        // Aproxima de frente para o objeto, mantendo o azimute dentro dos limites.
        const az = Math.atan2(goal.target.x, 4) * (180 / Math.PI);
        goal.view = { azimuth: clamp(az, STUDIO_LIMITS.azimuth), elevation: 16, distance: 2.4 };
      } else {
        goal.target.copy(HOME_TARGET);
        goal.view = { ...INITIAL_STUDIO_VIEW };
      }
      paint();
      schedule();
    },
    highlight(id) {
      highlighted = id;
      paint();
      schedule();
    },
    reset() {
      focused = null;
      highlighted = null;
      goal.target.copy(HOME_TARGET);
      goal.view = { ...INITIAL_STUDIO_VIEW };
      paint();
      schedule();
    },
    resize() {
      resize();
      schedule();
    },
    dispose() {
      cancelAnimationFrame(raf);
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
