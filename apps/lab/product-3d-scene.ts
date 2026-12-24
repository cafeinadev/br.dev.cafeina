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
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowNodeMaterial,
  type Texture,
  Vector3,
} from 'three/webgpu';
import {
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

/** Caneca clássica (caneca.py): a da narrativa e do Estúdio. */
export type ClassicFinishId = 'grafite' | 'amarelo' | 'branco';
/** Caneca cônica de sublimação (caneca_conica.py): cor do interior e da alça e logo. */
export type ConicaFinishId =
  'conica-amarela' | 'conica-amarela-mono' | 'conica-preta' | 'conica-preta-mono';
/** Copo térmico (copo_termico.py): cor da pintura, com a assinatura gravada a laser. */
export type TermicoFinishId = 'termico-preto' | 'termico-amarelo';
export type FinishId = ClassicFinishId | ConicaFinishId | TermicoFinishId;
export type ModelId = 'classica' | 'conica' | 'termico';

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
  /** Troca o acabamento; o da cônica e o do copo baixam o modelo na primeira vez. */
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
  grafite: { body: '#333530', roughness: 0.34, emblem: '#fdda0d' },
  amarelo: { body: '#fdda0d', roughness: 0.34, emblem: '#333530' },
  branco: { body: '#efece4', roughness: 0.5, emblem: '#fdda0d' },
};
// Interior e alça esmaltados; a estampa é a assinatura colorida ou toda em preto.
const CONICA: Record<ConicaFinishId, { color: string; mono: boolean }> = {
  'conica-amarela': { color: '#fdda0d', mono: false },
  'conica-amarela-mono': { color: '#fdda0d', mono: true },
  'conica-preta': { color: '#1f201e', mono: false },
  'conica-preta-mono': { color: '#1f201e', mono: true },
};
const MONO_INK = '#1f201e';
// Pintura eletrostática fosca; a tampa é do mesmo tom, em plástico mais brilhante.
const TERMICO: Record<TermicoFinishId, { paint: string; lid: string }> = {
  'termico-preto': { paint: '#2b2c29', lid: '#1f201e' },
  'termico-amarelo': { paint: '#fdda0d', lid: '#f0cf0c' },
};
const isConica = (id: FinishId): id is ConicaFinishId => id in CONICA;
const isTermico = (id: FinishId): id is TermicoFinishId => id in TERMICO;

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, value));

export interface ProductSceneOptions {
  /** Distância da câmera em múltiplos do maior lado do modelo; menor enquadra mais perto. */
  framing?: number;
  /** Compila também a malha aramada antes do primeiro quadro (narrativa de Film). */
  wireframe?: boolean;
  /** URL do glTF da caneca cônica; sem ele, os acabamentos dela falham. */
  conicaUrl?: string;
  /** URL do glTF do copo térmico; sem ele, os acabamentos dele falham. */
  termicoUrl?: string;
}

interface Variant {
  root: Object3D;
  size: Vector3;
  materials: Map<string, MeshStandardMaterial>;
  meshes: Mesh[];
}

export async function createProductScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
  options: ProductSceneOptions = {},
): Promise<ProductScene> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  if (isSoftwareGpu()) renderer.setPixelRatio(0.5);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const ENV_INTENSITY = 0.95;
  const pmrem = studioEnvironment(renderer, scene, ENV_INTENSITY);

  // Luz principal alta e à esquerda (faz a sombra no chão), recorte quente por trás para
  // separar a silhueta do fundo e um preenchimento frio e fraco do lado da alça.
  const key = new DirectionalLight(new Color('#fff4e0'), 2.4);
  key.position.set(-1.6, 3, 1.8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.025;
  // Só a câmera se move: o mapa de sombra é refeito quando o modelo ou a malha mudam.
  key.shadow.autoUpdate = false;
  const rim = new DirectionalLight(new Color('#ffe7a3'), 1.6);
  rim.position.set(2, 1.6, -2);
  const fill = new DirectionalLight(new Color('#dfe6ff'), 0.45);
  fill.position.set(2.4, 0.6, 1.6);
  scene.add(key, key.target, rim, fill, new HemisphereLight(0xffffff, 0x1a1b18, 0.2));

  // Cada modelo fica centrado na origem, com o chão sob a base; a câmera não muda entre eles.
  const prepare = (root: Object3D): Variant => {
    const box = new Box3();
    const materials = new Map<string, MeshStandardMaterial>();
    const meshes: Mesh[] = [];
    root.updateMatrixWorld(true);
    root.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const own = [mesh.material].flat() as MeshStandardMaterial[];
      // Sombra de contato assada no Blender: fica fora da medida e das luzes da cena.
      if (own[0]?.name === 'sombra') {
        const { map } = own[0];
        mesh.material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false });
        mesh.renderOrder = -1;
        return;
      }
      mesh.receiveShadow = true;
      box.expandByObject(mesh);
      // A estampa transparente não projeta sombra própria sobre a parede.
      mesh.castShadow = !own.some((material) => material.transparent);
      meshes.push(mesh);
      for (const material of own) materials.set(material.name, material);
    });
    root.position.sub(box.getCenter(new Vector3()));
    return { root, size: box.getSize(new Vector3()), materials, meshes };
  };

  const classic = prepare((await loadGltf(modelUrl)).scene);
  const size = classic.size;
  let active = classic;
  let conica: Promise<Variant> | null = null;
  let termico: Promise<Variant> | null = null;
  let monoStamp: Texture | null = null;

  // Chão invisível que só recebe a sombra: a caneca pousa no palco em vez de flutuar.
  const ground = new MeshObject(new PlaneGeometry(1, 1), new ShadowNodeMaterial());
  (ground.material as ShadowNodeMaterial).opacity = 0.4;
  ground.rotation.x = -Math.PI / 2;
  ground.scale.setScalar(Math.max(size.x, size.z) * 6);
  ground.receiveShadow = true;
  scene.add(ground);
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 8;

  const show = (variant: Variant) => {
    scene.remove(active.root);
    active = variant;
    scene.add(variant.root);
    ground.position.y = -variant.size.y / 2;
    // O copo é mais alto que as canecas: câmera e sombra acompanham o tamanho de cada modelo.
    // A altura pesa menos que a largura: o palco é horizontal e a câmera olha de cima.
    const extent = Math.max(variant.size.x, variant.size.y, variant.size.z);
    baseDistance = Math.max(variant.size.x, variant.size.z, variant.size.y * 0.85) * framing;
    const reach = extent * 1.1;
    key.shadow.camera.left = key.shadow.camera.bottom = -reach;
    key.shadow.camera.right = key.shadow.camera.top = reach;
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.needsUpdate = true;
    for (const mesh of variant.meshes) {
      const own = [mesh.material].flat() as MeshStandardMaterial[];
      for (const material of own) material.wireframe = wireframe;
      mesh.castShadow = !wireframe && !own.some((material) => material.transparent);
    }
  };
  let wireframe = false;
  const framing = options.framing ?? 2.6;
  let baseDistance = 0;
  show(classic);

  // Assinatura monocromática: a mesma textura com a tinta preta no lugar das cores.
  const monoFrom = (map: Texture): Texture => {
    if (monoStamp) return monoStamp;
    const image = map.image as CanvasImageSource & { width: number; height: number };
    const canvas2d = document.createElement('canvas');
    canvas2d.width = image.width;
    canvas2d.height = image.height;
    const ctx = canvas2d.getContext('2d');
    if (!ctx) return map;
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = MONO_INK;
    ctx.fillRect(0, 0, canvas2d.width, canvas2d.height);
    const texture = new CanvasTexture(canvas2d);
    // Mesma amostragem da original, inclusive o KHR_texture_transform da quantização.
    texture.flipY = map.flipY;
    texture.colorSpace = map.colorSpace;
    texture.anisotropy = map.anisotropy;
    texture.channel = map.channel;
    texture.offset.copy(map.offset);
    texture.repeat.copy(map.repeat);
    texture.rotation = map.rotation;
    texture.center.copy(map.center);
    monoStamp = texture;
    return texture;
  };

  const camera = new PerspectiveCamera(32, 16 / 9, 0.05, 20);
  let colorStamp: Texture | null = null;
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
    const { width, height } = fitRenderer(renderer, canvas);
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
    if (isTermico(id)) {
      if (!options.termicoUrl) throw new Error('modelo do copo térmico ausente');
      termico ??= loadGltf(options.termicoUrl).then((gltf) => prepare(gltf.scene));
      const variant = await termico;
      const finish = TERMICO[id];
      variant.materials.get('pintura')?.color.set(finish.paint);
      variant.materials.get('tampa')?.color.set(finish.lid);
      if (active !== variant) show(variant);
      return;
    }
    if (!isConica(id)) {
      blendFinish(id, id, 1);
      return;
    }
    if (!options.conicaUrl) throw new Error('modelo da caneca cônica ausente');
    conica ??= loadGltf(options.conicaUrl).then((gltf) => prepare(gltf.scene));
    const variant = await conica;
    const finish = CONICA[id];
    variant.materials.get('cor')?.color.set(finish.color);
    const stamp = variant.materials.get('estampa');
    if (stamp?.map) {
      colorStamp ??= stamp.map;
      stamp.map = finish.mono ? monoFrom(colorStamp) : colorStamp;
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

  // Compila os shaders sem travar a página antes do primeiro quadro.
  // A malha aramada é outro pipeline: sem isto, ele compilaria no meio da rolagem.
  if (options.wireframe) {
    wireframe = true;
    show(classic);
    await renderer.compileAsync(scene, camera);
    wireframe = false;
    show(classic);
  }
  await renderer.compileAsync(scene, camera);
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  renderer.render(scene, camera);
  await gpuIdle(renderer);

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
      if (on === wireframe) return;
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
      monoStamp?.dispose();
      ground.geometry.dispose();
      (ground.material as ShadowNodeMaterial).dispose();
      renderer.dispose();
    },
  };
}
