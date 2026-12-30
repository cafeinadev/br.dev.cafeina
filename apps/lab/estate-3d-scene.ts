/**
 * Maquete 3D das plantas de /lab/real-estate/ (#171), baixada só depois do clique em "Ver
 * maquete 3D". As paredes, os pisos e as aberturas saem das mesmas medidas da planta SVG da
 * página (um retângulo por cômodo, em metros). Os móveis vêm do Blender, num só arquivo para as
 * quatro plantas (scripts/blender/moveis.py), com cor e oclusão assadas em textura. Cada cômodo é
 * uma peça: ao ser escolhido, sai da maquete com o piso e a mobília. A cena só desenha quando
 * algo muda.
 */
import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowNodeMaterial,
  Vector3,
} from 'three/webgpu';
import { type EstateView, INITIAL_VIEW } from './estate-3d-constants';
import {
  Boxes,
  buildWalls,
  CEILING,
  floorGeometry,
  floorKind,
  furniture,
  maquetteMaterials,
  readKit,
  type Room,
  SLAB,
  snapRooms,
  TINT,
  type Wall,
  walls,
} from './estate-3d-model';
import {
  createRenderer,
  fitRenderer,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export type { EstateView, Room };

export interface EstateScene {
  backend: 'WebGPU' | 'WebGL2';
  setPlan(rooms: Room[]): void;
  /** Altura das paredes de 0,15 (planta) a 1 (pé-direito inteiro). */
  setWallHeight(fraction: number): void;
  view(): EstateView;
  setView(next: Partial<EstateView>): void;
  select(id: string | null): void;
  /** Centro do cômodo em pixels do canvas, ou null se estiver atrás da câmera. */
  project(id: string): { x: number; y: number } | null;
  resize(): void;
  dispose(): void;
}

const ELEVATION: [number, number] = [18, 85];
const ZOOM: [number, number] = [0.7, 2.2];
/** Quanto o cômodo escolhido sobe acima do corte das paredes, em metros. */
const LIFT = 0.8;
const LIFT_MS = 420;
const clamp = (v: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, v));

export async function createEstateScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
  options: { instant: boolean; rooms: Room[]; onFrame(): void },
): Promise<EstateScene> {
  const setup = createRenderer(canvas, forceWebGL);
  const [{ renderer, backend }, gltf] = await Promise.all([
    setup,
    loadGltf(
      modelUrl,
      setup.then((created) => created.renderer),
    ),
  ]);
  const modest = isSoftwareGpu();
  if (modest) renderer.setPixelRatio(0.5);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.42);

  // Sol da manhã vindo do mar (leste, +x), como na sala do Real Estate Studio.
  const sun = new DirectionalLight(new Color('#fff0d2'), 3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(modest ? 1024 : 4096);
  sun.shadow.radius = 3;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  // Girar a câmera não muda a sombra: ela é refeita com a planta, as paredes e o cômodo que sobe.
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target, new HemisphereLight(0xe9f0fa, 0x4a4032, 0.7));

  const ground = new Mesh(new PlaneGeometry(60, 60), new ShadowNodeMaterial({ opacity: 0.4 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -SLAB;
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new PerspectiveCamera(35, 1, 0.1, 200);
  const model = new Group();
  scene.add(model);

  const { pieces, floors: floorMaterials } = readKit(gltf.scene);
  const {
    wall: wallMaterial,
    trim: trimMaterial,
    glass: glassMaterial,
    slab: slabMaterial,
  } = maquetteMaterials();
  const highlight = new MeshStandardMaterial({
    color: '#fdda0d',
    emissive: new Color('#fdda0d'),
    emissiveIntensity: 0.35,
    roughness: 0.6,
  });

  interface Part {
    group: Group;
    edge: Mesh;
    lift: number;
  }
  let rooms: Room[] = [];
  let wallList: Wall[] = [];
  let wallGroup = new Group();
  const parts = new Map<string, Part>();
  let center = new Vector3();
  let radius = 6;
  let wallFraction = 0.45;
  let selected: string | null = null;
  let raf = 0;
  let last = 0;
  const state: EstateView = { ...INITIAL_VIEW };

  const place = () => {
    const az = (state.azimuth * Math.PI) / 180;
    const el = (state.elevation * Math.PI) / 180;
    // Em telas estreitas o campo horizontal encolhe: a câmera recua para a planta caber.
    const narrow = camera.aspect < 1.3 ? (1.3 / camera.aspect) ** 0.75 : 1;
    const distance = (radius * 2.95 * narrow) / state.zoom;
    camera.position.set(
      center.x + distance * Math.cos(el) * Math.sin(az),
      center.y + distance * Math.sin(el),
      center.z + distance * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(center);
    camera.updateMatrixWorld();
  };

  const cutHeight = () => Math.max(0.15, CEILING * wallFraction);
  // Antes dos shaders compilados, desenhar travaria a página.
  let ready = false;
  const render = () => {
    if (!ready) return;
    const height = cutHeight() + LIFT;
    for (const part of parts.values()) {
      const t = part.lift;
      part.group.position.y = height * (t * t * (3 - 2 * t));
    }
    renderer.render(scene, camera);
    options.onFrame();
  };

  // Só há laço enquanto um cômodo sobe ou desce; com movimento reduzido ele troca na hora.
  const step = (now: number) => {
    raf = 0;
    const delta = options.instant ? 1 : Math.min(1, (now - last) / LIFT_MS);
    last = now;
    let moving = false;
    for (const [id, part] of parts) {
      const goal = id === selected ? 1 : 0;
      const gap = goal - part.lift;
      part.lift += Math.sign(gap) * Math.min(Math.abs(gap), delta);
      if (part.lift !== goal) moving = true;
    }
    sun.shadow.needsUpdate = true;
    render();
    if (moving) raf = requestAnimationFrame(step);
  };

  const applyWalls = () => {
    for (const child of wallGroup.children) (child as Mesh).geometry.dispose();
    model.remove(wallGroup);
    wallGroup = new Group();
    const { solid, trim, glass } = buildWalls(wallList, cutHeight());
    for (const [geometry, material] of [
      [solid, wallMaterial],
      [trim, trimMaterial],
      [glass, glassMaterial],
    ] as const) {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = material !== glassMaterial;
      mesh.receiveShadow = true;
      wallGroup.add(mesh);
    }
    model.add(wallGroup);
    sun.shadow.needsUpdate = true;
  };

  const furnish = (group: Group, room: Room) => {
    for (const { piece, x, z, turn } of furniture(room)) {
      const copy = new Group();
      copy.add(pieces.get(piece)!.clone());
      copy.position.set(x, 0, z);
      copy.rotation.y = turn;
      group.add(copy);
    }
  };

  const setPlan = (next: Room[]) => {
    for (const { group, edge } of parts.values()) {
      group.children.forEach((child) => {
        if (child.userData.own) (child as Mesh).geometry.dispose();
      });
      edge.geometry.dispose();
    }
    model.clear();
    parts.clear();
    rooms = snapRooms(next);
    const maxX = Math.max(...rooms.map((r) => r.x + r.w));
    const maxY = Math.max(...rooms.map((r) => r.y + r.h));
    const base = new Boxes();
    for (const r of rooms) {
      base.add(
        [r.x - 0.06, -SLAB, r.y - 0.06],
        [r.x + r.w + 0.06, -0.09, r.y + r.h + 0.06],
        TINT.slab,
      );
      const group = new Group();
      group.position.set(r.x + r.w / 2, 0, r.y + r.h / 2);
      const { material, tile } = floorMaterials.get(floorKind(r.id))!;
      const floor = new Mesh(floorGeometry(r.w, r.h, tile), material);
      floor.receiveShadow = true;
      floor.userData.own = true;
      const slab = new Boxes();
      slab.add([-r.w / 2, -0.09, -r.h / 2], [r.w / 2, -0.001, r.h / 2], TINT.slab);
      const edge = new Mesh(slab.build(), slabMaterial);
      edge.castShadow = edge.receiveShadow = true;
      group.add(floor, edge);
      furnish(group, r);
      parts.set(r.id, { group, edge, lift: 0 });
      model.add(group);
    }
    const plinth = new Mesh(base.build(), slabMaterial);
    plinth.receiveShadow = plinth.castShadow = true;
    model.add(plinth);
    wallList = walls(rooms);
    applyWalls();
    center = new Vector3(maxX / 2, 0.6, maxY / 2 + 0.35);
    radius = Math.hypot(maxX, maxY) / 2;
    sun.position.set(center.x + 9, 11, center.z + 3.5);
    sun.target.position.copy(center);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -radius - 1;
    cam.right = cam.top = radius + 1;
    cam.updateProjectionMatrix();
    if (selected && !parts.has(selected)) selected = null;
    if (selected) parts.get(selected)!.lift = 1;
    select(selected);
  };

  const select = (id: string | null) => {
    selected = id;
    for (const [roomId, part] of parts) {
      part.edge.material = roomId === id ? highlight : slabMaterial;
    }
    place();
    cancelAnimationFrame(raf);
    last = performance.now();
    step(last);
  };

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    place();
    render();
  };

  const projected = new Vector3();
  const project = (id: string) => {
    const r = rooms.find((room) => room.id === id);
    if (!r) return null;
    const y = parts.get(id)?.group.position.y ?? 0;
    projected.set(r.x + r.w / 2, y + 0.1, r.y + r.h / 2).project(camera);
    if (projected.z > 1) return null;
    return {
      x: ((projected.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - projected.y) / 2) * canvas.clientHeight,
    };
  };

  resize();
  setPlan(options.rooms);
  await renderer.compileAsync(scene, camera);
  ready = true;
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);

  return {
    backend,
    setPlan,
    setWallHeight(fraction) {
      wallFraction = Math.min(1, Math.max(0.06, fraction));
      applyWalls();
      render();
    },
    view: () => ({ ...state }),
    setView(next) {
      if (next.azimuth !== undefined) state.azimuth = ((next.azimuth % 360) + 360) % 360;
      if (next.elevation !== undefined) state.elevation = clamp(next.elevation, ELEVATION);
      if (next.zoom !== undefined) state.zoom = clamp(next.zoom, ZOOM);
      place();
      render();
    },
    select,
    project,
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      renderer.dispose();
      pmrem.dispose();
    },
  };
}
