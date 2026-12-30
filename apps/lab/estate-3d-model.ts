/**
 * A maquete das plantas de /lab/real-estate/ sem câmera nem renderer: paredes, aberturas, pisos e
 * posição dos móveis, a partir de um retângulo por cômodo, em metros. É usada pela cena da página
 * (estate-3d-scene), pela realidade aumentada (ar-scene) e pelos USDZ (scripts/ar-build.mjs).
 */
import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Matrix4,
  type Mesh,
  MeshStandardMaterial,
  type Object3D,
  RepeatWrapping,
  type Texture,
  Vector3,
} from 'three/webgpu';
import { maquete } from '../../creative/3d/blueprint.json';
import { FURNITURE, type Placement } from './estate-3d-layout';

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

export const CEILING = maquete.peDireito;
const WALL = maquete.parede;
const DOOR = maquete.porta;
const WINDOW = maquete.janela;
const PARAPET = maquete.guardaCorpo;
export const SLAB = 0.16;

const isBath = (id: string) => id.startsWith('banho');
const isBedroom = (id: string) => id.startsWith('suite') || id.startsWith('quarto');
export const floorKind = (id: string) =>
  isBath(id) || id === 'cozinha' || id === 'servico'
    ? 'piso-porcelanato'
    : id === 'varanda'
      ? 'piso-deck'
      : 'piso-madeira';

export const TINT = {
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
export class Boxes {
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
export function floorGeometry(w: number, h: number, tile: number): BufferGeometry {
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
export function snapRooms(rooms: Room[]): Room[] {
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

export interface Opening {
  a: number;
  b: number;
  bottom: number;
  top: number;
  kind: 'door' | 'window' | 'slide' | 'pass';
  /** Lado para onde a folha da porta abre. */
  swing: 1 | -1;
}

export interface Wall {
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
export function walls(rooms: Room[]): Wall[] {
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
export function buildWalls(list: Wall[], height: number) {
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
    // Na quina a parede avança meia espessura; se ela continua reta, os trechos só se encostam
    // (faces repetidas no mesmo plano saem pretas na oclusão assada dos USDZ).
    const reach = (end: number) =>
      list.some(
        (other) =>
          other.horizontal === horizontal &&
          other.fixed === fixed &&
          !other.parapet &&
          (end === a ? other.b : other.a) === end,
      )
        ? 0
        : WALL / 2 - 0.001;
    let from = a - reach(a);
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
    wall(from, b + reach(b), 0, CEILING);
  }
  return { solid: solid.build(), trim: trim.build(), glass: glass.build() };
}

/** Peças do Blender: móveis pelo nome e materiais dos pisos, com a textura em repetição. */
export function readKit(kit: Object3D) {
  const pieces = new Map<string, Object3D>();
  const floorMaterials = new Map<string, { material: MeshStandardMaterial; tile: number }>();
  for (const [name] of maquete.moveis) {
    const piece = kit.getObjectByName(name as string);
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
    kit.getObjectByName(name)?.traverse((child) => {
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

  return { pieces, floors: floorMaterials };
}

/** Materiais do que sai das medidas da planta, com a cor nos vértices. */
export function maquetteMaterials() {
  const wall = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const trim = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  const glass = new MeshStandardMaterial({
    color: '#bcd7e0',
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    depthWrite: false,
  });
  const slab = new MeshStandardMaterial({ color: '#a39d90', roughness: 0.95 });
  return { wall, trim, glass, slab };
}

/** Móveis de um cômodo, em metros a partir do centro dele. */
export function furniture(room: Room): { piece: string; x: number; z: number; turn: number }[] {
  return FURNITURE(room.id, room.w, room.h).map((placement: Placement) => {
    const { piece, side, along, gap = 0, x, z, turn = 0 } = placement;
    const size = maquete.moveis.find(([name]) => name === piece) as [string, number, number];
    const depth = size[2] / 2 + WALL / 2 + 0.015 + gap;
    const at = {
      n: [along!, depth, 0],
      s: [along!, room.h - depth, Math.PI],
      w: [depth, along!, Math.PI / 2],
      e: [room.w - depth, along!, -Math.PI / 2],
      free: [x!, z!, turn],
    }[side ?? 'free'] as [number, number, number];
    return { piece, x: at[0] - room.w / 2, z: at[1] - room.h / 2, turn: at[2] };
  });
}
