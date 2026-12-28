/**
 * Maquete 3D das plantas de /lab/real-estate/ (#171), baixada só depois do clique em "Ver
 * maquete 3D". As paredes, os pisos e as aberturas saem das mesmas medidas da planta SVG da
 * página (um retângulo por cômodo, em metros). Os móveis vêm do Blender, num só arquivo para as
 * quatro plantas (scripts/blender/moveis.py), com cor e oclusão assadas em textura. Cada cômodo é
 * uma peça: ao ser escolhido, sai da maquete com o piso e a mobília. A cena só desenha quando
 * algo muda.
 */
import {
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  ShadowNodeMaterial,
  type Texture,
  Vector3,
} from 'three/webgpu';
import { maquete } from '../../creative/3d/blueprint.json';
import { type EstateView, INITIAL_VIEW } from './estate-3d-constants';
import { FURNITURE, type Placement } from './estate-3d-layout';
import {
  createRenderer,
  fitRenderer,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export type { EstateView };

export interface Room {
  id: string;
  name: string;
  area: string;
  /** Canto superior esquerdo e tamanho, em metros (eixo y da planta vira z na cena). */
  x: number;
  y: number;
  w: number;
  h: number;
}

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
const CEILING = maquete.peDireito;
const WALL = maquete.parede;
const DOOR = maquete.porta;
const WINDOW = maquete.janela;
const PARAPET = maquete.guardaCorpo;
/** Quanto o cômodo escolhido sobe acima do corte das paredes, em metros. */
const LIFT = 0.8;
const LIFT_MS = 420;
const SLAB = 0.16;
const clamp = (v: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, v));

const isBath = (id: string) => id.startsWith('banho');
const isBedroom = (id: string) => id.startsWith('suite') || id.startsWith('quarto');
const floorKind = (id: string) =>
  isBath(id) || id === 'cozinha' || id === 'servico'
    ? 'piso-porcelanato'
    : id === 'varanda'
      ? 'piso-deck'
      : 'piso-madeira';

const TINT = {
  wall: new Color('#f2eee6'),
  // Rente ao piso a parede escurece um pouco, como a oclusão assada nos móveis.
  wallBase: new Color('#b9b2a4'),
  cut: new Color('#33342f'),
  door: new Color('#b98a5a'),
  frame: new Color('#2a2b27'),
  slab: new Color('#8f8a7e'),
  glass: new Color('#ffffff'),
};

/** Junta caixas numa só malha, com cor por vértice. */
class Boxes {
  private position: number[] = [];
  private normal: number[] = [];
  private color: number[] = [];
  private index: number[] = [];

  /** Caixa pelos limites; matrix gira a peça (folhas de porta). */
  add(
    [x0, y0, z0]: number[],
    [x1, y1, z1]: number[],
    side: Color,
    top = side,
    base = side,
    matrix?: Matrix4,
  ): void {
    const lo = [x0!, y0!, z0!];
    const hi = [x1!, y1!, z1!];
    if (hi.some((v, i) => v - lo[i]! < 1e-4)) return;
    const point = new Vector3();
    for (let axis = 0; axis < 3; axis += 1) {
      for (const sign of [-1, 1]) {
        const u = (axis + 1) % 3;
        const v = (axis + 2) % 3;
        const start = this.position.length / 3;
        const normal = new Vector3().setComponent(axis, sign);
        if (matrix) normal.transformDirection(matrix);
        for (const [a, b] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]) {
          point.setComponent(axis, sign > 0 ? hi[axis]! : lo[axis]!);
          point.setComponent(u, a ? hi[u]! : lo[u]!);
          point.setComponent(v, b ? hi[v]! : lo[v]!);
          const low = point.y < 0.02;
          if (matrix) point.applyMatrix4(matrix);
          const tint = axis === 1 && sign > 0 ? top : low ? base : side;
          this.position.push(point.x, point.y, point.z);
          this.normal.push(normal.x, normal.y, normal.z);
          this.color.push(tint.r, tint.g, tint.b);
        }
        const quad = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
        for (const i of quad) this.index.push(start + i);
      }
    }
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normal, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

/** Piso em metros, com a textura repetida e a borda escurecida pela parede. */
function floorGeometry(w: number, h: number, tile: number): BufferGeometry {
  const cuts = (size: number) => [0, 0.06, 0.16, 0.4, size - 0.4, size - 0.16, size - 0.06, size];
  const xs = cuts(w);
  const zs = cuts(h);
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const shade = (d: number) => 0.55 + 0.45 * Math.min(1, d / 0.4) ** 0.6;
  for (const z of zs) {
    for (const x of xs) {
      position.push(x - w / 2, 0, z - h / 2);
      normal.push(0, 1, 0);
      uv.push(x / tile, z / tile);
      const tone = shade(Math.min(x, w - x)) * shade(Math.min(z, h - z));
      color.push(tone, tone, tone);
    }
  }
  const n = xs.length;
  for (let j = 0; j < n - 1; j += 1) {
    for (let i = 0; i < n - 1; i += 1) {
      const k = j * n + i;
      index.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

/** A planta tem 1 px entre alguns cômodos: bordas a menos de 5 cm viram a mesma parede. */
function snapRooms(rooms: Room[]): Room[] {
  const snapper = (values: number[]) => {
    const lines: number[] = [];
    for (const v of [...values].sort((a, b) => a - b)) {
      if (!lines.length || v - lines[lines.length - 1]! > 0.05) lines.push(v);
    }
    return (v: number) => lines.reduce((p, q) => (Math.abs(q - v) < Math.abs(p - v) ? q : p));
  };
  const sx = snapper(rooms.flatMap((r) => [r.x, r.x + r.w]));
  const sy = snapper(rooms.flatMap((r) => [r.y, r.y + r.h]));
  return rooms.map((r) => {
    const x = sx(r.x);
    const y = sy(r.y);
    return { ...r, x, y, w: sx(r.x + r.w) - x, h: sy(r.y + r.h) - y };
  });
}

interface Opening {
  a: number;
  b: number;
  bottom: number;
  top: number;
  kind: 'door' | 'window' | 'slide' | 'pass';
  /** Lado para onde a folha da porta abre. */
  swing: 1 | -1;
}

interface Wall {
  a: number;
  b: number;
  fixed: number;
  horizontal: boolean;
  parapet: boolean;
  openings: Opening[];
}

/** Portas, janelas e passagens de um trecho de parede entre dois cômodos (null é a rua). */
function openingsFor(
  before: string | null,
  after: string | null,
  a: number,
  b: number,
  horizontal: boolean,
): Opening[] {
  const ids = [before, after];
  const has = (id: string) => ids.includes(id);
  const length = b - a;
  const at = (center: number, width: number, rest: Partial<Opening>): Opening[] =>
    length < width + 0.1
      ? []
      : [
          {
            a: center - width / 2,
            b: center + width / 2,
            bottom: 0,
            top: DOOR.altura,
            kind: 'door',
            swing: 1,
            ...rest,
          },
        ];
  if (has('sala') && has('varanda')) {
    return at((a + b) / 2, length - 0.5, { kind: 'slide', top: maquete.portaCorrer.altura });
  }
  if (has('varanda')) return [];
  if (has('sala') && has('cozinha')) return at(a + 0.75, 1.3, { kind: 'pass' });
  if (has('cozinha') && has('servico')) return at(a + 1.5, DOOR.largura, { swing: 1 });
  if (!horizontal && ids.some((id) => id && isBath(id)) && ids.some((id) => id && isBedroom(id))) {
    // Só a suíte liga ao banheiro dela, que fica à direita.
    return before!.startsWith('suite') && after !== 'banho-social'
      ? at(a + 1.45, DOOR.largura, { swing: -1 })
      : [];
  }
  if (has('circulacao') && ids.some((id) => id && (isBedroom(id) || id === 'banho-social'))) {
    return at(b - 0.6, DOOR.largura, { swing: -1 });
  }
  const inside = before ?? after;
  if (before && after) return [];
  if (inside === 'circulacao') {
    // Porta de entrada na ponta da direita, janela na da esquerda.
    return before
      ? at((a + b) / 2, DOOR.largura, { swing: -1 })
      : at((a + b) / 2, 0.6, { kind: 'window', bottom: WINDOW.peitoril, top: 2.2 });
  }
  if (!horizontal || !inside) return [];
  const top = WINDOW.peitoril + WINDOW.altura;
  if (isBath(inside)) return at((a + b) / 2, 0.6, { kind: 'window', bottom: 1.6, top });
  const center = inside.startsWith('suite') ? a + 0.85 : (a + b) / 2;
  const width = inside.startsWith('suite') ? 1.2 : Math.min(WINDOW.largura, length - 0.6);
  return at(center, width, { kind: 'window', bottom: WINDOW.peitoril, top });
}

/** Divide as bordas dos cômodos em trechos sem sobreposição e decide o que cada trecho é. */
function walls(rooms: Room[]): Wall[] {
  const roomAt = (px: number, py: number) =>
    rooms.find((r) => px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h)?.id ?? null;
  const lines = new Map<string, { horizontal: boolean; fixed: number; cuts: number[] }>();
  const add = (horizontal: boolean, fixed: number, a: number, b: number) => {
    const key = `${horizontal ? 'h' : 'v'}${fixed.toFixed(3)}`;
    const line = lines.get(key) ?? { horizontal, fixed, cuts: [] };
    line.cuts.push(a, b);
    lines.set(key, line);
  };
  for (const r of rooms) {
    add(true, r.y, r.x, r.x + r.w);
    add(true, r.y + r.h, r.x, r.x + r.w);
    add(false, r.x, r.y, r.y + r.h);
    add(false, r.x + r.w, r.y, r.y + r.h);
  }
  const out: Wall[] = [];
  const eps = 0.02;
  for (const { horizontal, fixed, cuts } of lines.values()) {
    const points = [...new Set(cuts.map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      const mid = (a + b) / 2;
      const [one, two] = horizontal
        ? [roomAt(mid, fixed - eps), roomAt(mid, fixed + eps)]
        : [roomAt(fixed - eps, mid), roomAt(fixed + eps, mid)];
      if (one === two) continue;
      const pair = [one, two].sort().join('|');
      // Sala e cozinha abertas para a circulação.
      if (pair === 'circulacao|sala' || pair === 'circulacao|cozinha') continue;
      const parapet = pair === '|varanda';
      out.push({
        a,
        b,
        fixed,
        horizontal,
        parapet,
        openings: parapet ? [] : openingsFor(one, two, a, b, horizontal),
      });
    }
  }
  return out;
}

/** Monta as paredes cortadas na altura pedida, com portas, caixilhos e vidros. */
function buildWalls(list: Wall[], height: number) {
  const solid = new Boxes();
  const trim = new Boxes();
  const glass = new Boxes();
  for (const { a, b, fixed, horizontal, parapet, openings } of list) {
    // Caixa pelo trecho [s, e] ao longo da parede, de y0 a y1 e com espessura t.
    const put = (
      into: Boxes,
      s: number,
      e: number,
      y0: number,
      y1: number,
      t: number,
      side: Color,
      top = side,
      base = side,
    ) =>
      horizontal
        ? into.add([s, y0, fixed - t / 2], [e, y1, fixed + t / 2], side, top, base)
        : into.add([fixed - t / 2, y0, s], [fixed + t / 2, y1, e], side, top, base);
    if (parapet) {
      const h = Math.min(height, PARAPET);
      put(solid, a - 0.05, b + 0.05, 0, 0.1, 0.1, TINT.wall, TINT.wall, TINT.wallBase);
      put(glass, a, b, 0.1, h - 0.05, 0.016, TINT.glass);
      put(trim, a - 0.03, b + 0.03, h - 0.05, h, 0.06, TINT.frame);
      const posts = Math.max(1, Math.round((b - a) / 1.2));
      for (let i = 0; i <= posts; i += 1) {
        const s = a + ((b - a) * i) / posts;
        put(trim, s - 0.018, s + 0.018, 0.1, h - 0.05, 0.04, TINT.frame);
      }
      continue;
    }
    // Topo escuro onde a parede foi cortada, como numa maquete em corte.
    const wall = (s: number, e: number, y0: number, y1: number) =>
      put(
        solid,
        s,
        e,
        y0,
        Math.min(y1, height),
        WALL,
        TINT.wall,
        y1 >= height ? TINT.cut : TINT.wall,
        TINT.wallBase,
      );
    let from = a - WALL / 2;
    for (const o of openings) {
      wall(from, o.a, 0, CEILING);
      wall(o.a, o.b, 0, o.bottom);
      wall(o.a, o.b, o.top, CEILING);
      from = o.b;
      const top = Math.min(o.top, height);
      if (top - o.bottom < 0.05) continue;
      if (o.kind === 'window' || o.kind === 'slide') {
        put(glass, o.a, o.b, o.bottom, top, 0.012, TINT.glass);
        const panes = o.kind === 'slide' ? 4 : 2;
        for (let i = 0; i <= panes; i += 1) {
          const s = o.a + ((o.b - o.a) * i) / panes;
          const half = i % panes ? 0.022 : 0.03;
          put(trim, s - half, s + half, o.bottom, top, 0.06, TINT.frame);
        }
        put(trim, o.a, o.b, o.bottom, o.bottom + 0.04, 0.07, TINT.frame);
        if (o.top <= height) put(trim, o.a, o.b, o.top - 0.04, o.top, 0.07, TINT.frame);
      } else if (o.kind === 'door') {
        // Folha aberta a 78 graus, com a dobradiça no começo do vão.
        const angle = (horizontal ? 0 : -Math.PI / 2) - o.swing * 1.36;
        const matrix = new Matrix4()
          .makeRotationY(horizontal ? -o.swing * 1.36 : angle + o.swing * 2.72)
          .setPosition(horizontal ? o.a : fixed, 0, horizontal ? fixed : o.a);
        trim.add([0, 0.01, -0.02], [o.b - o.a, top, 0.02], TINT.door, TINT.door, TINT.door, matrix);
      }
    }
    wall(from, b + WALL / 2, 0, CEILING);
  }
  return { solid: solid.build(), trim: trim.build(), glass: glass.build() };
}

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

  // Peças do Blender: móveis pelo nome e materiais dos pisos, com a textura em repetição.
  const pieces = new Map<string, Object3D>();
  const floorMaterials = new Map<string, { material: MeshStandardMaterial; tile: number }>();
  for (const [name] of maquete.moveis) {
    const piece = gltf.scene.getObjectByName(name as string);
    if (!piece) throw new Error(`o modelo não tem o móvel ${name}`);
    piece.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.castShadow = !(mesh.material as MeshStandardMaterial).transparent;
    });
    pieces.set(name as string, piece);
  }
  for (const [name, tile] of [
    ['piso-madeira', 2.4],
    ['piso-porcelanato', 2.4],
    ['piso-deck', 1.2],
  ] as const) {
    let source: MeshStandardMaterial | null = null;
    gltf.scene.getObjectByName(name)?.traverse((child) => {
      if ((child as Mesh).isMesh) source = (child as Mesh).material as MeshStandardMaterial;
    });
    if (!source) throw new Error(`o modelo não tem o piso ${name}`);
    const material = (source as MeshStandardMaterial).clone();
    const map = material.map as Texture;
    map.wrapS = map.wrapT = RepeatWrapping;
    // O gltfpack guarda a escala do UV na textura; aqui o UV já vem em metros.
    map.repeat.set(1, 1);
    map.offset.set(0, 0);
    map.anisotropy = 8;
    material.vertexColors = true;
    floorMaterials.set(name, { material, tile });
  }

  const wallMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const trimMaterial = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  const glassMaterial = new MeshStandardMaterial({
    color: '#bcd7e0',
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    depthWrite: false,
  });
  const slabMaterial = new MeshStandardMaterial({ color: '#a39d90', roughness: 0.95 });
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
    const put = ({ piece, side, along, gap = 0, x, z, turn = 0 }: Placement) => {
      const source = pieces.get(piece);
      const size = maquete.moveis.find(([name]) => name === piece) as [string, number, number];
      if (!source || !size) return;
      const depth = size[2] / 2 + WALL / 2 + 0.015 + gap;
      const at = {
        n: [along!, depth, 0],
        s: [along!, room.h - depth, Math.PI],
        w: [depth, along!, Math.PI / 2],
        e: [room.w - depth, along!, -Math.PI / 2],
        free: [x!, z!, turn],
      }[side ?? 'free'] as [number, number, number];
      const copy = new Group();
      copy.add(source.clone());
      copy.position.set(at[0] - room.w / 2, 0, at[1] - room.h / 2);
      copy.rotation.y = at[2];
      group.add(copy);
    };
    for (const placement of FURNITURE(room.id, room.w, room.h)) put(placement);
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
