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
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Mesh,
  Mesh as MeshObject,
  type MeshStandardMaterial,
  type Object3D,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowNodeMaterial,
  type Texture,
  Vector3,
} from 'three/webgpu';
import { createRenderer, loadGltf, proveWebGpu, studioEnvironment } from './three-runtime';

/** Caneca clássica (caneca.py): a da narrativa e do Estúdio. */
export type ClassicFinishId = 'grafite' | 'amarelo' | 'branco';
/** Canecas de sublimação (caneca_conica.py): cônica das fotos e xícara do mockup do DS. */
export type SublimationFinishId =
  | 'conica-amarela'
  | 'conica-amarela-mono'
  | 'conica-preta'
  | 'conica-preta-mono'
  | 'xicara-branca'
  | 'xicara-preta';
export type FinishId = ClassicFinishId | SublimationFinishId;
export type SublimationModelId = 'conica' | 'xicara';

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
  /** Troca o acabamento; o da cônica baixa o modelo dela na primeira vez. */
  setFinish(id: FinishId): Promise<void>;
  /** Mistura dois acabamentos (0 = from, 1 = to); usado pela narrativa de rolagem (#73). */
  blendFinish(from: ClassicFinishId, to: ClassicFinishId, t: number): void;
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

const FINISHES: Record<ClassicFinishId, { body: string; roughness: number; emblem: string }> = {
  grafite: { body: '#333530', roughness: 0.42, emblem: '#fdda0d' },
  amarelo: { body: '#fdda0d', roughness: 0.34, emblem: '#333530' },
  branco: { body: '#efece4', roughness: 0.5, emblem: '#fdda0d' },
};
type StampMode = 'color' | 'mono' | 'light';
const WHITE = '#f6f5f1';
const INK = '#1f201e';
const YELLOW = '#fdda0d';
// Corpo, interior e alça esmaltados. A estampa é a assinatura colorida, toda em preto ou, sobre
// cerâmica preta, com "cafeína" em branco (como no mockup).
const SUBLIMATION: Record<
  SublimationFinishId,
  { model: SublimationModelId; exterior: string; color: string; stamp: StampMode }
> = {
  'conica-amarela': { model: 'conica', exterior: WHITE, color: YELLOW, stamp: 'color' },
  'conica-amarela-mono': { model: 'conica', exterior: WHITE, color: YELLOW, stamp: 'mono' },
  'conica-preta': { model: 'conica', exterior: WHITE, color: INK, stamp: 'color' },
  'conica-preta-mono': { model: 'conica', exterior: WHITE, color: INK, stamp: 'mono' },
  'xicara-branca': { model: 'xicara', exterior: WHITE, color: YELLOW, stamp: 'color' },
  'xicara-preta': { model: 'xicara', exterior: INK, color: INK, stamp: 'light' },
};
const isSublimation = (id: FinishId): id is SublimationFinishId => id in SUBLIMATION;

/** Cópia da estampa com as cores trocadas, mesma amostragem (inclusive o KHR_texture_transform). */
const recolor = (map: Texture, mode: Exclude<StampMode, 'color'>): Texture => {
  const image = map.image as CanvasImageSource & { width: number; height: number };
  const canvas2d = document.createElement('canvas');
  canvas2d.width = image.width;
  canvas2d.height = image.height;
  const ctx = canvas2d.getContext('2d', { willReadFrequently: mode === 'light' });
  if (!ctx) return map;
  ctx.drawImage(image, 0, 0);
  if (mode === 'mono') {
    // Toda a tinta em preto.
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, canvas2d.width, canvas2d.height);
  } else {
    // Para fundo escuro: o grafite das letras vira branco, o amarelo fica.
    const pixels = ctx.getImageData(0, 0, canvas2d.width, canvas2d.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      if (Math.max(r, g, b) - Math.min(r, g, b) < 60 && r < 200) {
        data[i] = 246;
        data[i + 1] = 245;
        data[i + 2] = 241;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }
  const texture = new CanvasTexture(canvas2d);
  texture.flipY = map.flipY;
  texture.colorSpace = map.colorSpace;
  texture.anisotropy = map.anisotropy;
  texture.channel = map.channel;
  texture.offset.copy(map.offset);
  texture.repeat.copy(map.repeat);
  texture.rotation = map.rotation;
  texture.center.copy(map.center);
  return texture;
};

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, value));

export interface ProductSceneOptions {
  /** Distância da câmera em múltiplos do maior lado do modelo; menor enquadra mais perto. */
  framing?: number;
  /** URLs dos glTF das canecas de sublimação; sem elas, só os acabamentos da clássica. */
  models?: Partial<Record<SublimationModelId, string>>;
}

interface Variant {
  root: Object3D;
  size: Vector3;
  materials: Map<string, MeshStandardMaterial>;
  meshes: Mesh[];
  /** Estampas por modo, criadas na primeira vez que o modo aparece. */
  stamps: Map<StampMode, Texture>;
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

  // Cada modelo fica centrado na origem, com o chão sob a base; a câmera não muda entre eles.
  const prepare = (root: Object3D): Variant => {
    const box = new Box3().setFromObject(root);
    root.position.sub(box.getCenter(new Vector3()));
    const materials = new Map<string, MeshStandardMaterial>();
    const meshes: Mesh[] = [];
    root.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const own = [mesh.material].flat() as MeshStandardMaterial[];
      // A estampa transparente não projeta sombra própria sobre a parede.
      mesh.castShadow = !own.some((material) => material.transparent);
      meshes.push(mesh);
      for (const material of own) materials.set(material.name, material);
    });
    const stamps = new Map<StampMode, Texture>();
    const map = materials.get('estampa')?.map;
    if (map) stamps.set('color', map);
    return { root, size: box.getSize(new Vector3()), materials, meshes, stamps };
  };

  const classic = prepare((await loadGltf(modelUrl)).scene);
  const size = classic.size;
  let active = classic;
  const variants = new Map<SublimationModelId, Promise<Variant>>();

  // Chão invisível que só recebe a sombra: a caneca pousa no palco em vez de flutuar.
  const ground = new MeshObject(new PlaneGeometry(1, 1), new ShadowNodeMaterial());
  (ground.material as ShadowNodeMaterial).opacity = 0.55;
  ground.rotation.x = -Math.PI / 2;
  ground.scale.setScalar(Math.max(size.x, size.z) * 6);
  ground.receiveShadow = true;
  scene.add(ground);
  const reach = Math.max(size.x, size.y, size.z) * 1.1;
  key.shadow.camera.left = key.shadow.camera.bottom = -reach;
  key.shadow.camera.right = key.shadow.camera.top = reach;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 8;
  key.shadow.camera.updateProjectionMatrix();

  const show = (variant: Variant) => {
    scene.remove(active.root);
    active = variant;
    scene.add(variant.root);
    ground.position.y = -variant.size.y / 2;
    for (const mesh of variant.meshes) {
      const own = [mesh.material].flat() as MeshStandardMaterial[];
      for (const material of own) material.wireframe = wireframe;
      mesh.castShadow = !wireframe && !own.some((material) => material.transparent);
    }
  };
  let wireframe = false;
  show(classic);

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
  const blendFinish = (from: ClassicFinishId, to: ClassicFinishId, t: number) => {
    if (active !== classic) show(classic);
    const a = FINISHES[from];
    const b = FINISHES[to];
    const body = classic.materials.get('corpo');
    const emblem = classic.materials.get('emblema');
    if (body) {
      body.color.lerpColors(colorA.set(a.body), colorB.set(b.body), t);
      body.roughness = a.roughness + (b.roughness - a.roughness) * t;
    }
    emblem?.color.lerpColors(colorA.set(a.emblem), colorB.set(b.emblem), t);
  };
  const setFinish = async (id: FinishId) => {
    if (!isSublimation(id)) {
      blendFinish(id, id, 1);
      return;
    }
    const finish = SUBLIMATION[id];
    const url = options.models?.[finish.model];
    if (!url) throw new Error(`modelo ${finish.model} ausente`);
    let pending = variants.get(finish.model);
    if (!pending) {
      pending = loadGltf(url).then((gltf) => prepare(gltf.scene));
      // Uma falha de rede não fica guardada: a próxima escolha tenta de novo.
      pending.catch(() => variants.delete(finish.model));
      variants.set(finish.model, pending);
    }
    const variant = await pending;
    variant.materials.get('exterior')?.color.set(finish.exterior);
    variant.materials.get('cor')?.color.set(finish.color);
    const stamp = variant.materials.get('estampa');
    const original = variant.stamps.get('color');
    if (stamp && original) {
      let map = variant.stamps.get(finish.stamp);
      if (!map && finish.stamp !== 'color') {
        map = recolor(original, finish.stamp);
        variant.stamps.set(finish.stamp, map);
      }
      stamp.map = map ?? original;
      stamp.needsUpdate = true;
    }
    if (active !== variant) show(variant);
  };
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
  blendFinish('grafite', 'grafite', 1);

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
    async setFinish(id) {
      await setFinish(id);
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
      // A malha não projeta a sombra do sólido.
      wireframe = on;
      show(active);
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
      void Promise.allSettled([...variants.values()]).then((all) => {
        for (const result of all) {
          if (result.status !== 'fulfilled') continue;
          for (const [mode, texture] of result.value.stamps)
            if (mode !== 'color') texture.dispose();
        }
      });
      ground.geometry.dispose();
      (ground.material as ShadowNodeMaterial).dispose();
      renderer.dispose();
    },
  };
}
