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
  MeshBasicNodeMaterial,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
} from 'three/webgpu';
import { dot, fract, screenCoordinate, sin, texture, vec2 } from 'three/tsl';
import {
  type Backend,
  createRenderer,
  fitRenderer,
  gpuIdle,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';
import { estudio } from '../../creative/3d/blueprint.json';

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
  /**
   * Câmera entra no objeto antes de abrir o case; resolve quando chega (na hora, com
   * movimento reduzido). Depois, focus(id) devolve o enquadramento do objeto.
   */
  enter(id: string): Promise<void>;
  highlight(id: string | null): void;
  reset(): void;
  resize(): void;
  dispose(): void;
}

// Mesmo enquadramento inicial do pôster renderizado no Blender (estudio.py).
const CAMERA = estudio.camera;
const HOME_TARGET = new Vector3().fromArray(CAMERA.alvo);
export const INITIAL_STUDIO_VIEW: StudioView = {
  azimuth: 0,
  elevation: CAMERA.inclinacao,
  distance: CAMERA.distancia,
};
export const STUDIO_LIMITS = {
  azimuth: [-35, 35],
  elevation: [8, 40],
  distance: [2.2, 6],
} as const;
const HIGHLIGHT = new Color('#fdda0d');
/** Brilho do filete do plinto: apagado, aceso no destaque. */
const RING_OFF = 0;
const ENV_INTENSITY = 0.55;
const RING_ON = 2.4;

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
  // A sombra assenta os objetos nos plintos e os plintos no chão. A cena só desenha quando a
  // câmera ou o destaque mudam, então o mapa de sombra não pesa num laço contínuo.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, ENV_INTENSITY);
  // Mesmas direções das luzes do pôster (estudio.py), em Y para cima.
  const key = new DirectionalLight(new Color('#fff4e0'), 2.2);
  key.position.set(-2.2, 3.2, 2.4);
  key.target.position.set(0, 0.3, -0.6);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  // A sombra só muda enquanto um objeto gira no plinto.
  key.shadow.autoUpdate = false;
  key.shadow.needsUpdate = true;
  Object.assign(key.shadow.camera, {
    left: -2.6,
    right: 2.6,
    top: 2.6,
    bottom: -2.6,
    near: 0.5,
    far: 9,
  });
  key.shadow.camera.updateProjectionMatrix();
  const rim = new DirectionalLight(new Color('#fff1cc'), 1);
  rim.position.set(2.6, 2.4, -2.6);
  const fill = new DirectionalLight(new Color('#dfe6ff'), 0.4);
  fill.position.set(2.4, 1, 2.8);
  scene.add(key, key.target, rim, fill);

  const gltf = await loadGltf(modelUrl, Promise.resolve(renderer));
  scene.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    const own = mesh.material as MeshStandardMaterial;
    if (own.name.startsWith('cenario')) {
      // Luz, sombra e cor já vêm assadas do Cycles, com um ganho que protege os tons escuros na compressão. Um grão fino evita as faixas do degradê escuro.
      const baked = new MeshBasicNodeMaterial();
      const grain = fract(sin(dot(screenCoordinate, vec2(12.9898, 78.233))).mul(43758.5453));
      baked.colorNode = texture(own.map!).div(estudio.ganhoAssado).add(grain.sub(0.5).mul(0.0022));
      mesh.material = baked;
      return;
    }
    // Só os objetos têm luz em tempo real: eles giram no destaque.
    mesh.castShadow = !own.transparent;
    // Os grãos são menores que um texel do mapa de sombra: só projetam.
    mesh.receiveShadow = !own.transparent && !/grao|arroz/.test(own.name);
    // O reflexo do estúdio não sabe que a caneca faz sombra no café.
    if (own.name === 'cafe-escuro') (own as MeshPhysicalMaterial).specularIntensity = 0.12;
  });

  // O destaque acende o filete do plinto (material próprio por anel) e deixa o material do
  // objeto intacto: o amarelo não lava a cor nem o brilho de quem está em foco.
  const objects = new Map<string, { node: Object3D; box: Box3; ring: MeshStandardMaterial[] }>();
  for (const id of ids) {
    const node = gltf.scene.getObjectByName(`obj-${id}`);
    if (!node) throw new Error(`o modelo não tem o objeto obj-${id}`);
    // Filete amarelo do plinto: material próprio, apagado até o destaque.
    const ring: MeshStandardMaterial[] = [];
    gltf.scene.getObjectByName(`anel-${id}`)?.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      const clone = (mesh.material as MeshStandardMaterial).clone();
      clone.emissive.copy(HIGHLIGHT);
      clone.emissiveIntensity = RING_OFF;
      mesh.material = clone;
      ring.push(clone);
    });
    objects.set(id, { node, box: new Box3().setFromObject(node), ring });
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

  // Giro de apresentação: ao receber foco, o objeto dá uma volta no plinto (4 s) e para.
  // Termina sozinho em menos de 5 s (WCAG 2.2.2) e não acontece com movimento reduzido.
  const SPIN_MS = 4000;
  let spin: { node: Object3D; from: number; start: number } | null = null;
  const startSpin = (id: string | null) => {
    if (spin) {
      spin.node.rotation.y = spin.from;
      key.shadow.needsUpdate = true;
    }
    spin = null;
    const entry = id ? objects.get(id) : null;
    if (!entry || options.instant) return;
    spin = { node: entry.node, from: entry.node.rotation.y, start: performance.now() };
  };
  const stepSpin = () => {
    if (!spin) return false;
    const t = Math.min(1, (performance.now() - spin.start) / SPIN_MS);
    const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    spin.node.rotation.y = spin.from + eased * Math.PI * 2;
    key.shadow.needsUpdate = true;
    if (t < 1) return true;
    spin.node.rotation.y = spin.from;
    spin = null;
    return false;
  };
  let arrived: (() => void) | null = null;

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
    const spinning = stepSpin();
    draw();
    const moving =
      target.distanceTo(goal.target) > 1e-3 ||
      Math.abs(goal.view.azimuth - view.azimuth) > 0.05 ||
      Math.abs(goal.view.elevation - view.elevation) > 0.05 ||
      Math.abs(goal.view.distance - view.distance) > 1e-3;
    if (!moving && arrived) {
      arrived();
      arrived = null;
    }
    if (moving || spinning) raf = requestAnimationFrame(settle);
  };
  const schedule = () => {
    raf ||= requestAnimationFrame(settle);
  };

  const paint = () => {
    for (const [id, { ring }] of objects) {
      const on = id === highlighted || id === focused;
      for (const material of ring) material.emissiveIntensity = on ? RING_ON : RING_OFF;
    }
  };

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };

  resize();
  place();
  // Compila os shaders sem travar a página antes do primeiro quadro.
  await renderer.compileAsync(scene, camera);
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  draw();
  await gpuIdle(renderer);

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
      if (id !== focused) startSpin(id);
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
    enter(id) {
      const entry = objects.get(id);
      if (!entry) return Promise.resolve();
      startSpin(null);
      focused = id;
      entry.box.getCenter(goal.target);
      const az = Math.atan2(goal.target.x, 4) * (180 / Math.PI);
      // Mais perto que o limite do arrasto: é a câmera entrando no case.
      goal.view = { azimuth: clamp(az, STUDIO_LIMITS.azimuth), elevation: 10, distance: 1.5 };
      paint();
      arrived?.();
      const done = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      schedule();
      return done;
    },
    highlight(id) {
      highlighted = id;
      paint();
      schedule();
    },
    reset() {
      startSpin(null);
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
      arrived?.();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
