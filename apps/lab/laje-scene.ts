/**
 * Cena da laje pré-moldada (/lab/laje/), baixada só depois do clique. As peças vêm do Blender em
 * escala real (scripts/blender/laje.py) e a cena as repete conforme laje-math.ts. O concreto e a
 * malha dependem do vão e da largura, então são desenhados aqui, com os materiais do mesmo arquivo.
 *
 * A montagem é uma fila de cinco camadas: cada uma avança do fundo para a frente e só começa quando
 * a anterior termina. Desmontar segue a ordem inversa. A cena só desenha quando algo muda.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three/webgpu';
import { float, length, mix, positionWorld, smoothstep, step, uniform } from 'three/tsl';
import { laje as B } from '../../creative/3d/blueprint.json';
import type { SlabPlan } from './laje-math';
import {
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export type Layer = 'vigota' | 'enchimento' | 'malha' | 'capa';
export type Shot = 'inteira' | 'perto';

export interface SlabView {
  yaw: number;
  pitch: number;
  zoom: number;
}

export interface SlabSceneOptions {
  plan: SlabPlan;
  still(): boolean;
  onFrame(): void;
  onSettle(): void;
  onActiveStage?: (stage: number) => void;
}

export interface SlabScene {
  backend: 'WebGPU' | 'WebGL2';
  setPlan(plan: SlabPlan): void;
  /** Etapa de 1 (escoras) a 5 (concreto). Com `restart`, monta desde o chão. */
  setStage(stage: number, restart?: boolean): void;
  /** Recua as camadas para mostrar o que há embaixo. */
  setCut(on: boolean): void;
  setShot(shot: Shot): void;
  setCamera(next: { yaw: number; pitch: number; distanceScale?: number; shot?: Shot }): void;
  view(): SlabView;
  setView(next: Partial<SlabView>): void;
  /** Ponto da camada em pixels do canvas, ou null se ela não aparece. */
  anchor(layer: Layer): { x: number; y: number } | null;
  setRunning(on: boolean): void;
  resize(): void;
  dispose(): void;
}

const CM = 0.01;
const RAD = Math.PI / 180;
const PITCH: [number, number] = [8, 80];
const ZOOM: [number, number] = [0.7, 2.6];
const JOIST = B.vigota.largura * CM;
const BASE = B.vigota.base * CM;
const COURSE = B.parede.fiada * CM;
const DEPTH = COURSE * B.parede.fiadas;
const BLOCK = B.parede.bloco * CM;
const COVER = B.capa * CM;
/** Trecho em que cada lajota desce até o lugar, e a altura de onde ela vem. */
const SETTLE = 0.7;
const DROP = 0.55;
/** Lado da repetição das texturas da capa e do corte (scripts/blender/laje.py). */
const TILE = { capa: 2, corte: 0.5 };
/** Peças no maior vão e na maior largura da página. */
const CAPACITY = { block: 720, module: 720, wall: 200, prop: 40, beam: 8, wire: 140 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const ease = (t: number) => t * t * (3 - 2 * t);

/** Uma peça do glTF repetida: um InstancedMesh por material. */
class Copies {
  readonly group = new Group();
  private readonly parts: { mesh: InstancedMesh; local: Matrix4 }[] = [];
  private readonly work = new Matrix4();
  private count = 0;

  constructor(node: Object3D, capacity: number, tint = 0) {
    node.updateWorldMatrix(true, true);
    const color = new Color();
    node.traverse((child) => {
      const source = child as Mesh;
      if (!source.isMesh) return;
      const mesh = new InstancedMesh(source.geometry, source.material, capacity);
      mesh.castShadow = mesh.receiveShadow = true;
      // As cópias se espalham pela cena: a caixa da peça sozinha não serve para o recorte.
      mesh.frustumCulled = false;
      if (tint)
        for (let i = 0; i < capacity; i++) {
          // Tom próprio de cada peça, sempre o mesmo entre visitas.
          const noise = Math.abs(Math.sin(i * 127.1 + 3.7) * 43758.5) % 1;
          mesh.setColorAt(i, color.setScalar(1 - tint * noise));
        }
      this.parts.push({ mesh, local: source.matrixWorld.clone() });
      this.group.add(mesh);
    });
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: Matrix4): void {
    for (const { mesh, local } of this.parts)
      mesh.setMatrixAt(this.count, this.work.multiplyMatrices(matrix, local));
    this.count++;
  }

  reveal(): void {
    for (const { mesh } of this.parts) mesh.visible = true;
  }

  end(): void {
    for (const { mesh } of this.parts) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const { mesh } of this.parts) mesh.dispose();
  }
}

/** Concreto lançado: topo, laterais, fundo e a face da frente, que é o corte entre as lajotas. */
class Pour {
  readonly group = new Group();
  private readonly shell = new BufferGeometry();
  private readonly front: Mesh;
  private readonly plain: Mesh;
  private plan: SlabPlan | null = null;

  constructor(skin: Material, section: Material) {
    this.shell.setAttribute('position', new BufferAttribute(new Float32Array(16 * 3), 3));
    this.shell.setAttribute('normal', new BufferAttribute(new Float32Array(16 * 3), 3));
    this.shell.setAttribute('uv', new BufferAttribute(new Float32Array(16 * 2), 2));
    this.shell.setIndex([0, 4, 8, 12].flatMap((i) => [i, i + 1, i + 2, i, i + 2, i + 3]));
    this.front = new Mesh(new BufferGeometry(), section);
    this.plain = new Mesh(new BufferGeometry(), skin);
    for (const mesh of [new Mesh(this.shell, skin), this.front, this.plain]) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  setPlan(plan: SlabPlan): void {
    this.plan = plan;
    const fill = B.enchimentos[plan.filling];
    const [tooth, bevel] = [fill.encaixe * CM, fill.chanfro * CM];
    const inner = plan.width / 2 + tooth;
    const outer = plan.width / 2 + plan.wall;
    const points: [number, number][] = [
      [-outer, 0],
      [-inner, 0],
    ];
    for (const { x, scale } of plan.rows) {
      const half = (fill.largura * CM * scale) / 2;
      const [t, c, h] = [tooth * scale, bevel * scale, plan.fillHeight];
      points.push([x - half - t, BASE], [x - half - t, h - bevel], [x - half - t + c, h]);
      points.push([x + half + t - c, h], [x + half + t, h - bevel], [x + half + t, BASE]);
    }
    points.push([inner, 0], [outer, 0], [outer, plan.total], [-outer, plan.total]);
    const rect: [number, number][] = [
      [-outer, 0],
      [outer, 0],
      [outer, plan.total],
      [-outer, plan.total],
    ];
    for (const [mesh, outline, tile] of [
      [this.front, points, TILE.corte],
      [this.plain, rect, TILE.capa],
    ] as const) {
      mesh.geometry.dispose();
      const geometry = new ShapeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))));
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
      mesh.geometry = geometry;
    }
  }

  /** `z` é até onde o concreto chegou, a partir da face de fora da parede do fundo. */
  setFront(z: number): void {
    const plan = this.plan!;
    const back = -plan.span / 2 - plan.wall;
    this.group.visible = z > back + 1e-3;
    if (!this.group.visible) return;
    const x = plan.width / 2 + plan.wall;
    const y = plan.total;
    // Sobre as paredes de fundo e da frente, e nas nervuras de travamento, não há lajota: a face é lisa.
    const halfRib = (B.nervura * CM) / 2;
    const inRib = plan.ribs.some((rib) => Math.abs(z - rib) <= halfRib + 1e-4);
    const solid = z <= -plan.span / 2 || z >= plan.span / 2 || inRib;
    this.front.visible = !solid;
    this.plain.visible = solid;
    this.front.position.z = this.plain.position.z = z;
    const position = this.shell.getAttribute('position') as BufferAttribute;
    const normal = this.shell.getAttribute('normal') as BufferAttribute;
    const uv = this.shell.getAttribute('uv') as BufferAttribute;
    const quad = (
      at: number,
      corners: [number, number, number][],
      n: [number, number, number],
      map: (p: [number, number, number]) => [number, number],
    ) => {
      corners.forEach((corner, i) => {
        position.setXYZ(at + i, ...corner);
        normal.setXYZ(at + i, ...n);
        const [u, v] = map(corner);
        uv.setXY(at + i, u / TILE.capa, v / TILE.capa);
      });
    };
    const top: [number, number, number][] = [
      [-x, y, z],
      [x, y, z],
      [x, y, back],
      [-x, y, back],
    ];
    quad(0, top, [0, 1, 0], ([px, , pz]) => [px, -pz]);
    const right: [number, number, number][] = [
      [x, 0, z],
      [x, 0, back],
      [x, y, back],
      [x, y, z],
    ];
    quad(4, right, [1, 0, 0], ([, py, pz]) => [-pz, py]);
    const left: [number, number, number][] = [
      [-x, 0, back],
      [-x, 0, z],
      [-x, y, z],
      [-x, y, back],
    ];
    quad(8, left, [-1, 0, 0], ([, py, pz]) => [pz, py]);
    const rear: [number, number, number][] = [
      [x, 0, back],
      [-x, 0, back],
      [-x, y, back],
      [x, y, back],
    ];
    quad(12, rear, [0, 0, -1], ([px, py]) => [-px, py]);
    for (const attribute of [position, normal, uv]) attribute.needsUpdate = true;
  }

  dispose(): void {
    for (const child of this.group.children) (child as Mesh).geometry.dispose();
  }
}

/** Blocos de uma fiada, com a junta desencontrada da fiada de baixo. */
function course(run: number, odd: boolean): { at: number; size: number }[] {
  const count = Math.ceil(run / BLOCK - 1e-6);
  const size = run / count;
  const edges = [-run / 2];
  for (let j = 0; j < (odd ? count : count - 1); j++)
    edges.push(-run / 2 + (j + (odd ? 0.5 : 1)) * size);
  edges.push(run / 2);
  return edges.slice(1).map((end, i) => ({ at: (edges[i]! + end) / 2, size: end - edges[i]! }));
}

export async function createSlabScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
  options: SlabSceneOptions,
): Promise<SlabScene> {
  const [{ renderer, backend }, gltf] = await Promise.all([
    createRenderer(canvas, forceWebGL),
    loadGltf(modelUrl),
  ]);
  const modest = isSoftwareGpu();
  if (modest) renderer.setPixelRatio(0.5);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.5);
  const sun = new DirectionalLight(new Color('#fff7ea'), 3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(modest ? 1024 : 4096);
  sun.shadow.radius = 2.5;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.006;
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);

  // A luz do estúdio não entra debaixo da laje: até onde o enchimento chegou, o vão escurece.
  const covered = uniform(0);
  const inside = uniform(new Vector2(1, 1));
  const ribs = uniform(1);
  const room = step(positionWorld.x.abs(), inside.x.add(0.004)).mul(
    step(positionWorld.z.abs(), inside.y.add(0.004)),
  );
  const roof = smoothstep(covered.sub(0.25), covered.add(0.25), positionWorld.z).oneMinus();
  const cavity = mix(float(0.55), float(0.12), roof);
  const trench = mix(
    float(1),
    mix(float(0.4), float(1), smoothstep(0, ribs, positionWorld.y)),
    roof,
  );
  const shade = mix(float(1), mix(trench, cavity, step(positionWorld.y, -0.001)), room);
  const clipX = step(positionWorld.x.abs(), inside.x.add(0.001));
  const shaded = new Map<MeshStandardMaterial, MeshStandardNodeMaterial>();
  const toNodeMaterial = (source: MeshStandardMaterial, clipInside = false) => {
    let material = shaded.get(source);
    if (!material) {
      const { name, map, normalMap, aoMap, aoMapIntensity, normalScale, roughness, metalness } =
        source;
      material = new MeshStandardNodeMaterial({
        name,
        map,
        normalMap,
        aoMap,
        aoMapIntensity,
        roughness,
        metalness,
      });
      material.normalScale.copy(normalScale);
      material.color.copy(source.color);
      if (clipInside) {
        material.opacityNode = clipX;
        material.alphaTest = 0.5;
        material.transparent = false;
        material.side = DoubleSide;
      } else {
        material.aoNode = shade;
      }
      shaded.set(source, material);
    }
    return material;
  };

  const nodes = new Map<string, Object3D>();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (node.name) nodes.set(node.name, node);
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as MeshStandardMaterial;
    for (const map of [material.map, material.normalMap]) if (map) map.anisotropy = 8;
    // Lajota e EPS recebem recorte limpo nas paredes laterais (sem esmagar os furos nas bordas).
    if (/^(ceramica|eps)/.test(material.name)) {
      mesh.material = toNodeMaterial(material, true);
    } else if (!material.aoMap && !/^(capa|corte)/.test(material.name)) {
      // Escora já traz a oclusão do Blender.
      mesh.material = toNodeMaterial(material, false);
    }
  });
  const need = (name: string) => {
    const node = nodes.get(name);
    if (!node) throw new Error(`o modelo não tem a peça ${name}`);
    return node;
  };
  const skinOf = (name: string) => {
    let found: Material | null = null;
    need(name).traverse((child) =>
      (child as Mesh).isMesh ? (found = (child as Mesh).material as Material) : 0,
    );
    return found!;
  };

  const model = new Group();
  scene.add(model);
  const kit = {
    vigota: new Copies(need('vigota'), CAPACITY.module, 0.08),
    ponta: new Copies(need('ponta'), CAPACITY.prop),
    bloco: new Copies(need('bloco'), CAPACITY.wall, 0.16),
    guia: new Copies(need('guia'), CAPACITY.beam),
    tabua: new Copies(need('tabua'), CAPACITY.beam),
    escora: new Copies(need('escora'), CAPACITY.prop),
  };
  const trusses = new Map(
    B.alturas.map(({ trelica }) => [
      trelica,
      new Copies(need(`trelica-${trelica}`), CAPACITY.module),
    ]),
  );
  const fillings = new Map(
    B.alturas.flatMap(({ enchimento }) =>
      (['ceramica', 'eps'] as const).map((id) => {
        const key = `${id}-${enchimento}`;
        return [
          key,
          new Copies(need(key), CAPACITY.block, id === 'ceramica' ? 0.22 : 0.05),
        ] as const;
      }),
    ),
  );
  const wireGeometry = new CylinderGeometry((B.malha.fio * CM) / 2, (B.malha.fio * CM) / 2, 1, 6);
  const wireMaterial = new MeshStandardMaterial({
    color: '#c9c5bc',
    roughness: 0.4,
    metalness: 0.5,
  });
  const wires = new Copies(new Mesh(wireGeometry, wireMaterial), CAPACITY.wire);
  const pour = new Pour(skinOf('tex-capa'), skinOf('tex-corte'));
  const copies = [...Object.values(kit), ...trusses.values(), ...fillings.values(), wires];
  model.add(...copies.map(({ group }) => group), pour.group);

  // Chão que some nas bordas do palco, como no pôster.
  const floorMaterial = new MeshStandardNodeMaterial({ color: '#2b2d27', roughness: 0.9 });
  const reach = uniform(2.7);
  floorMaterial.transparent = true;
  floorMaterial.aoNode = shade;
  floorMaterial.opacityNode = smoothstep(
    reach.mul(0.96),
    reach.mul(2.2),
    length(positionWorld.xz),
  ).oneMinus();
  const floor = new Mesh(new CircleGeometry(1, 64), floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -DEPTH - 0.002;
  floor.receiveShadow = true;
  scene.add(floor);

  // --- Peças -----------------------------------------------------------------------------------
  let plan = options.plan;
  let stage = 5;
  let cut = true;
  /** Verdadeiro enquanto as camadas estão sendo retiradas. */
  let lifting = false;
  const back = () => -plan.span / 2;
  const until = (part: number) => (cut ? back() + plan.span * part : plan.span / 2);
  const matrix = new Matrix4();
  const at = new Vector3();
  const size = new Vector3(1, 1, 1);
  const straight = new Quaternion();
  const quarter = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
  const lying = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const across = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  const put = (
    copy: Copies,
    x: number,
    y: number,
    z: number,
    scale: [number, number, number] = [1, 1, 1],
    turn = straight,
  ) => copy.add(matrix.compose(at.set(x, y, z), turn, size.set(...scale)));

  const layWalls = () => {
    kit.bloco.begin();
    const { span, width, wall } = plan;
    for (let f = 0; f < B.parede.fiadas; f++) {
      const y = -COURSE * (f + 0.5);
      for (const side of [-1, 1]) {
        for (const { at: z, size: s } of course(span + 2 * wall, f % 2 === 1))
          put(kit.bloco, side * (width / 2 + wall / 2), y, z, [1, 1, s / BLOCK]);
        for (const { at: x, size: s } of course(width, f % 2 === 1))
          put(kit.bloco, x, y, side * (span / 2 + wall / 2), [1, 1, s / BLOCK], quarter);
      }
    }
    kit.bloco.end();
  };

  /** Escoras sobem do chão, todas juntas. */
  const layProps = (t: number) => {
    const { width } = plan;
    for (const copy of [kit.guia, kit.tabua, kit.escora]) copy.begin();
    if (t > 0) {
      const y = -(1 - ease(t)) * DEPTH;
      const count =
        (plan as SlabPlan & { propsPerLine?: number }).propsPerLine ??
        Math.max(2, Math.ceil(width / 1.2));
      for (const z of plan.props) {
        put(kit.guia, 0, y, z, [width - 0.04, 1, 1]);
        for (let j = 0; j < count; j++)
          put(kit.escora, -width / 2 + ((j + 0.5) * width) / count, y - DEPTH, z);
      }
      for (const z of plan.ribs) put(kit.tabua, 0, y, z, [width - 0.04, 1, 1]);
    }
    for (const copy of [kit.guia, kit.tabua, kit.escora]) copy.end();
  };

  /** Vigotas descem uma a uma; `t` vai de 0 a 1 para o conjunto. */
  const layJoists = (t: number) => {
    const { x: list, length: long } = plan.joists;
    const truss = trusses.get(plan.truss)!;
    const step = B.vigota.passo * CM;
    const modules = Math.round(long / step);
    const stretch = long / modules / step;
    for (const copy of [kit.vigota, kit.ponta, ...trusses.values()]) copy.begin();
    list.forEach((x, i) => {
      const local = clamp(t * (list.length * 0.45 + 1) - i * 0.45, 0, 1);
      if (local <= 0) return;
      const y = (1 - ease(local)) * DROP * 1.4;
      for (let j = 0; j < modules; j++) {
        const z = -long / 2 + ((j + 0.5) * long) / modules;
        put(kit.vigota, x, y, z, [1, 1, stretch]);
        put(truss, x, y, z, [1, 1, stretch]);
      }
      put(kit.ponta, x, y, long / 2);
    });
    for (const copy of [kit.vigota, kit.ponta, ...trusses.values()]) copy.end();
  };

  /**
   * Lajotas pousam conforme a frente `z` passa por elas, só até a linha do corte. Na desmontagem
   * elas saem inteiras, fileira por fileira, em vez de levantar.
   */
  const layFilling = (z: number) => {
    const limit = lifting ? z - SETTLE : until(B.corte.enchimento);
    const block = B.enchimentos[plan.filling].largura * CM;
    const lastRow = plan.rows.length - 1;
    const lastJoist = plan.joists.x.length - 1;
    for (const copy of fillings.values()) copy.begin();
    const copy = fillings.get(`${plan.filling}-${Math.round(plan.fillHeight / CM)}`)!;
    for (const [i, row] of plan.rows.entries()) {
      // Fileiras de borda mantêm a seção inteira (sem esmagar os furos) e são recortadas no shader na face da parede.
      const x =
        i === 0
          ? plan.joists.x[0]! - JOIST / 2 - block / 2
          : i === lastRow
            ? plan.joists.x[lastJoist]! + JOIST / 2 + block / 2
            : row.x;
      for (const piece of plan.pieces) {
        const end = piece.z + piece.length / 2;
        if (end > limit + 0.01) continue;
        const local = clamp((z - end - (i % 2) * 0.12) / (SETTLE - 0.12), 0, 1);
        if (local <= 0) continue;
        put(copy, x, (1 - ease(local)) * DROP, piece.z, [
          1,
          1,
          piece.length / plan.pieceLength,
        ]);
      }
    }
    for (const each of fillings.values()) each.end();
    covered.value = z - SETTLE;
  };

  /** A tela se estende do fundo até `z`. */
  const layMesh = (z: number) => {
    wires.begin();
    const back = -plan.span / 2 - plan.wall + 0.03;
    const half = plan.width / 2 + plan.wall - 0.03;
    const y = plan.fillHeight + COVER / 2;
    const gap = B.malha.passo * CM;
    const long = z - back;
    if (long > 0.01) {
      for (let x = -half; x <= half + 1e-6; x += gap)
        put(wires, x, y, back + long / 2, [1, long, 1], lying);
      for (let at = back; at <= z + 1e-6; at += gap)
        put(wires, 0, y + B.malha.fio * CM, at, [1, 2 * half, 1], across);
    }
    wires.end();
  };

  // --- Montagem --------------------------------------------------------------------------------
  interface Channel {
    value: number;
    from(): number;
    /** Valor com a camada inteira no lugar, e o valor que a etapa atual pede. */
    whole(): number;
    to(): number;
    /** Segundos para ir do começo ao fim. */
    seconds(): number;
    apply(value: number): void;
  }
  const channel = (
    level: number,
    from: () => number,
    to: () => number,
    seconds: () => number,
    apply: (value: number) => void,
  ): Channel => ({
    value: 0,
    from,
    whole: to,
    to: () => (stage >= level ? to() : from()),
    seconds,
    apply,
  });
  const zero = () => 0;
  const one = () => 1;
  const channels: Channel[] = [
    channel(1, zero, one, () => 0.6, layProps),
    channel(2, zero, one, () => 0.5 + plan.joists.x.length * 0.11, layJoists),
    channel(
      3,
      back,
      () => until(B.corte.enchimento) + SETTLE + 0.01,
      () => 0.9 + plan.span * 0.3,
      layFilling,
    ),
    channel(
      4,
      () => back() - plan.wall,
      () => (cut ? until(B.corte.malha) : plan.span / 2 + plan.wall - 0.03),
      () => 1.1,
      layMesh,
    ),
    channel(
      5,
      () => back() - plan.wall,
      () => (cut ? until(B.corte.capa) : plan.span / 2 + plan.wall),
      () => 1 + plan.span * 0.35,
      (z) => pour.setFront(z),
    ),
  ];
  let lastReportedStage = 0;
  const settled = () => channels.every((c) => Math.abs(c.value - c.to()) < 1e-6);
  const jump = () => {
    lifting = false;
    lastReportedStage = 0;
    for (const c of channels) c.apply((c.value = c.to()));
    sun.shadow.needsUpdate = true;
  };
  /** Avança uma camada por vez: monta de baixo para cima e desmonta de cima para baixo. */
  const advance = (seconds: number) => {
    const falling = [...channels].reverse().find((c) => c.value > c.to() + 1e-6);
    const active = falling ?? channels.find((c) => c.value < c.to() - 1e-6);
    if (!active) return;
    const activeStage = channels.indexOf(active) + 1;
    if (activeStage !== lastReportedStage) {
      lastReportedStage = activeStage;
      options.onActiveStage?.(activeStage);
    }
    lifting = falling !== undefined;
    const goal = active.to();
    // Desmontar é mais rápido: a pessoa quer ver a etapa que escolheu.
    const pace =
      (Math.abs(active.whole() - active.from()) / active.seconds()) * (falling ? 2.4 : 1) * seconds;
    active.value += clamp(goal - active.value, -pace, pace);
    if (Math.abs(goal - active.value) < 1e-6) active.value = goal;
    active.apply(active.value);
    sun.shadow.needsUpdate = true;
  };

  // --- Câmera ----------------------------------------------------------------------------------
  const camera = new PerspectiveCamera(B.camera.abertura, 16 / 9, 0.05, 80);
  const HOME: SlabView = { yaw: B.camera.giro, pitch: B.camera.inclinacao, zoom: 1 };
  const view: SlabView = { ...HOME };
  const look = { target: new Vector3(), distance: 5 };
  const goal = { target: new Vector3(), distance: 5, yaw: HOME.yaw, pitch: HOME.pitch };
  let shot: Shot = 'inteira';
  let travelling = false;
  const radius = () => Math.hypot(plan.span + 2 * plan.wall, plan.width + 2 * plan.wall) / 2;

  const aim = () => {
    // Em palco estreito o campo horizontal encolhe: a câmera recua para a laje caber.
    const narrow = camera.aspect < 4 / 3 ? (4 / 3 / camera.aspect) ** 0.85 : 1;
    if (shot === 'perto') {
      // A quina onde se veem as cinco camadas de uma vez.
      const z = back() + plan.span * B.corte.capa;
      const x = plan.joists.x[Math.floor(plan.joists.x.length / 2)]!;
      goal.target.set(x + 0.15, plan.total / 2, z + 0.22);
      goal.distance = 2.1 * (camera.aspect < 1 ? 1.3 : 1);
    } else {
      goal.target.set(0, B.camera.alvo * (radius() / 2.69), 0);
      goal.distance = radius() * B.camera.distancia * narrow;
    }
  };
  const place = () => {
    const [yaw, pitch] = [view.yaw * RAD, view.pitch * RAD];
    const distance = look.distance / view.zoom;
    camera.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(distance)
      .add(look.target);
    camera.lookAt(look.target);
    camera.updateMatrixWorld();
  };
  const arrive = () => {
    look.target.copy(goal.target);
    look.distance = goal.distance;
    travelling = false;
  };
  const travel = (seconds: number) => {
    const k = 1 - Math.exp(-seconds * 6);
    look.target.lerp(goal.target, k);
    look.distance += (goal.distance - look.distance) * k;
    view.yaw += (goal.yaw - view.yaw) * k;
    view.pitch += (goal.pitch - view.pitch) * k;
    view.zoom += (1 - view.zoom) * k;
    if (look.target.distanceTo(goal.target) < 0.002 && Math.abs(goal.yaw - view.yaw) < 0.05) {
      arrive();
      Object.assign(view, { yaw: goal.yaw, pitch: goal.pitch, zoom: 1 });
    }
  };

  // --- Laço ------------------------------------------------------------------------------------
  let raf = 0;
  let last = 0;
  let running = true;
  let ready = false;
  const render = () => {
    place();
    renderer.render(scene, camera);
    options.onFrame();
  };
  const frame = (now: number) => {
    raf = 0;
    const seconds = last ? Math.min((now - last) / 1000, 0.05) : 1 / 60;
    last = now;
    const building = !settled();
    if (building) advance(seconds);
    if (travelling) travel(seconds);
    render();
    if (building && settled()) options.onSettle();
    if (!settled() || travelling) request();
    else last = 0;
  };
  const request = () => {
    if (ready && running && !raf) raf = requestAnimationFrame(frame);
  };
  const change = () => {
    if (options.still() && !settled()) {
      jump();
      options.onSettle();
    }
    request();
  };

  const applyPlan = () => {
    pour.setPlan(plan);
    inside.value.set(plan.width / 2, plan.span / 2);
    ribs.value = plan.fillHeight;
    reach.value = radius();
    floor.scale.setScalar(radius() * 2.4);
    layWalls();
    jump();
    const r = radius();
    sun.position
      .fromArray(B.sol)
      .normalize()
      .multiplyScalar(r * 3);
    const lens = sun.shadow.camera;
    lens.left = lens.bottom = -r * 1.05;
    lens.right = lens.top = r * 1.05;
    lens.near = 0.1;
    lens.far = r * 6;
    lens.updateProjectionMatrix();
    aim();
    if (!travelling) arrive();
  };
  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    aim();
    if (!travelling) arrive();
  };

  resize();
  applyPlan();
  place();
  // O EPS e as outras alturas só aparecem se escolhidos, mas os shaders deles compilam agora.
  for (const copy of copies) copy.reveal();
  await renderer.compileAsync(scene, camera);
  jump();
  layWalls();
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  render();
  await gpuIdle(renderer);
  ready = true;

  const projected = new Vector3();
  return {
    backend,
    setPlan(next) {
      plan = next;
      applyPlan();
      request();
    },
    setStage(next, restart = false) {
      stage = next;
      lastReportedStage = 0;
      if (restart && !options.still()) {
        for (const c of channels) c.apply((c.value = c.from()));
        sun.shadow.needsUpdate = true;
      }
      change();
    },
    setCut(on) {
      cut = on;
      change();
    },
    setShot(next) {
      shot = next;
      aim();
      goal.yaw = next === 'perto' ? 24 : HOME.yaw;
      goal.pitch = next === 'perto' ? 24 : HOME.pitch;
      // O caminho mais curto até o giro de destino.
      view.yaw = goal.yaw + ((((view.yaw - goal.yaw) % 360) + 540) % 360) - 180;
      travelling = true;
      if (options.still()) {
        arrive();
        Object.assign(view, { yaw: goal.yaw, pitch: goal.pitch, zoom: 1 });
      }
      request();
    },
    setCamera(next) {
      shot = next.shot ?? 'inteira';
      aim();
      if (next.distanceScale) goal.distance *= next.distanceScale;
      goal.yaw = next.yaw;
      goal.pitch = clamp(next.pitch, ...PITCH);
      view.yaw = goal.yaw + ((((view.yaw - goal.yaw) % 360) + 540) % 360) - 180;
      travelling = true;
      if (options.still()) {
        arrive();
        Object.assign(view, { yaw: goal.yaw, pitch: goal.pitch, zoom: 1 });
      }
      request();
    },
    view: () => ({ ...view, yaw: ((view.yaw % 360) + 360) % 360 }),
    setView(next) {
      if (travelling) arrive();
      if (next.yaw !== undefined) view.yaw = next.yaw;
      if (next.pitch !== undefined) view.pitch = clamp(next.pitch, ...PITCH);
      if (next.zoom !== undefined) view.zoom = clamp(next.zoom, ...ZOOM);
      request();
    },
    anchor(layer) {
      const [, joists, filling, mesh, concrete] = channels.map((c) => c.value) as number[];
      const start = back();
      const near = (list: number[], ref: number) =>
        list.reduce((best, x) => (Math.abs(x - ref) < Math.abs(best - ref) ? x : best));
      let x: number;
      let y: number;
      let z: number;
      if (shot === 'perto') {
        // No enquadramento fechado, ancora as camadas visíveis ao redor do alvo da câmera.
        const tx = look.target.x;
        const tz = look.target.z;
        const closeSpans: Record<Layer, [from: number, to: number, y: number]> = {
          capa: [start - plan.wall, concrete!, plan.total],
          malha: [Math.max(concrete!, start), mesh!, plan.fillHeight + COVER / 2],
          enchimento: [Math.max(concrete!, start), filling! - SETTLE, plan.fillHeight],
          vigota: [Math.max(concrete!, start), joists === 1 ? plan.span / 2 : -99, BASE],
        };
        const [from, to, layerY] = closeSpans[layer];
        if (to - from < 0.12) return null;
        y = layerY;
        const zRanges: Record<Layer, [number, number]> = {
          capa: [Math.max(from, tz - 0.77), Math.min(to - 0.08, tz - 0.3)],
          malha: [Math.max(from, tz - 0.22), Math.min(to, tz + 0.43)],
          enchimento: [Math.max(from, tz - 0.1), Math.min(to, tz + 0.45)],
          vigota: [Math.max(from, tz + 0.05), Math.min(to, tz + 0.55)],
        };
        const [zf, zt] = zRanges[layer];
        z = zt > zf ? (zf + zt) / 2 : clamp(tz, from, to);
        x =
          layer === 'vigota'
            ? near(plan.joists.x, tx - 0.28)
            : layer === 'enchimento'
              ? near(
                  plan.rows.map((row) => row.x),
                  tx - 0.05,
                )
              : layer === 'malha'
                ? tx + 0.28
                : tx + 0.12;
      } else {
        // Cada nome fica no meio do trecho em que a camada está à vista.
        const spans: Record<Layer, [from: number, to: number, y: number, x: number]> = {
          capa: [start - plan.wall, concrete!, plan.total, 0.16],
          malha: [Math.max(concrete!, start), mesh!, plan.fillHeight + COVER / 2, 0.3],
          enchimento: [Math.max(mesh!, concrete!, start), filling! - SETTLE, plan.fillHeight, 0.02],
          vigota: [
            Math.max(filling! - SETTLE, mesh!, concrete!, start),
            joists === 1 ? plan.span / 2 : -99,
            BASE,
            -0.26,
          ],
        };
        const [from, to, layerY, side] = spans[layer];
        if (to - from < 0.12) return null;
        y = layerY;
        z = (from + to) / 2;
        x =
          layer === 'vigota'
            ? near(plan.joists.x, side * plan.width)
            : layer === 'enchimento'
              ? near(
                  plan.rows.map((row) => row.x),
                  side * plan.width,
                )
              : side * plan.width;
      }
      projected.set(x, y, z).project(camera);
      if (projected.z > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) return null;
      return {
        x: ((projected.x + 1) / 2) * canvas.clientWidth,
        y: ((1 - projected.y) / 2) * canvas.clientHeight,
      };
    },
    setRunning(on) {
      running = on;
      last = 0;
      if (on) request();
      else {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    resize() {
      resize();
      request();
    },
    dispose() {
      cancelAnimationFrame(raf);
      ready = false;
      for (const copy of copies) copy.dispose();
      pour.dispose();
      wireGeometry.dispose();
      wireMaterial.dispose();
      floor.geometry.dispose();
      for (const material of [...shaded.values(), floorMaterial]) material.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
