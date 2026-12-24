/**
 * Maquete 3D das plantas de /lab/real-estate/ (#171), baixada só depois do clique em "Ver
 * maquete 3D". A geometria sai das mesmas medidas da planta SVG da página (um retângulo por
 * cômodo, em metros), então as quatro plantas não custam nenhum modelo para baixar: o chão, as
 * paredes, o vidro da varanda e alguns móveis-bloco são montados aqui, no chunk que divide o
 * three-runtime com as outras cenas do Lab. A cena só desenha quando algo muda.
 */
import {
  BoxGeometry,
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
import { createRenderer, proveWebGpu, studioEnvironment } from './three-runtime';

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
const CEILING = 2.6;
const WALL = 0.12;
const PARAPET = 1.05;
const clamp = (v: number, [min, max]: [number, number]) => Math.min(max, Math.max(min, v));

// Piso por tipo de cômodo: madeira nos ambientes secos, porcelanato nas áreas molhadas e deck na
// varanda. Paredes claras e foscas, para a luz desenhar a profundidade.
const FLOOR: Record<string, string> = {
  wood: '#b98b5e',
  tile: '#d9d4c8',
  deck: '#8a6a4a',
  hall: '#c9a27a',
};
const floorKind = (id: string) =>
  id.startsWith('banho') || id === 'cozinha' || id === 'servico'
    ? 'tile'
    : id === 'varanda'
      ? 'deck'
      : id === 'circulacao'
        ? 'hall'
        : 'wood';

// Móveis-bloco para dar escala, em metros: [largura, profundidade, altura, cor].
type Block = [number, number, number, string];
const FURNITURE: Record<string, Block[]> = {
  suite: [[1.6, 2.0, 0.5, '#e9e4d8']],
  suite2: [[1.6, 2.0, 0.5, '#e9e4d8']],
  quarto2: [[0.9, 1.9, 0.45, '#e9e4d8']],
  quarto3: [[0.9, 1.9, 0.45, '#e9e4d8']],
  sala: [
    [2.2, 0.9, 0.8, '#7d7a6e'],
    [1.2, 0.8, 0.75, '#5b4632'],
  ],
  cozinha: [[0.6, 2.0, 0.9, '#efece4']],
  varanda: [[0.8, 0.8, 0.72, '#5b4632']],
};

interface Segment {
  a: number;
  b: number;
  fixed: number;
  horizontal: boolean;
}

/** Divide as bordas dos cômodos em trechos sem sobreposição e decide o que cada trecho é. */
function walls(rooms: Room[]) {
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
  const out: (Segment & { kind: 'wall' | 'glass' | 'parapet' })[] = [];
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
      if (!one && !two) continue;
      const pair = [one, two].sort().join('|');
      // Sala aberta para a circulação; vidro entre sala e varanda; guarda-corpo na varanda.
      if (pair === 'circulacao|sala' || pair === 'circulacao|cozinha') continue;
      const kind =
        pair === 'sala|varanda'
          ? 'glass'
          : one === 'varanda' || two === 'varanda'
            ? 'parapet'
            : 'wall';
      out.push({ a, b, fixed, horizontal, kind });
    }
  }
  return out;
}

export async function createEstateScene(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
): Promise<EstateScene> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.55);

  // Sol de fim de tarde vindo do mar (leste, +x), como na sala do Real Estate Studio.
  const sun = new DirectionalLight(new Color('#fff1d6'), 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, new HemisphereLight(0xf4efe6, 0x2a2b26, 0.5));

  const ground = new Mesh(new PlaneGeometry(60, 60), new ShadowNodeMaterial({ opacity: 0.35 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.001;
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new PerspectiveCamera(35, 1, 0.1, 200);
  const model = new Group();
  scene.add(model);

  const materials = new Map<string, MeshStandardMaterial>();
  const material = (color: string, extra: Partial<MeshStandardMaterial> = {}) => {
    const key = `${color}${JSON.stringify(extra)}`;
    let m = materials.get(key);
    if (!m) {
      m = new MeshStandardMaterial({ color, roughness: 0.82, ...extra });
      materials.set(key, m);
    }
    return m;
  };
  const wallMaterial = material('#f2eee6');
  const glassMaterial = material('#bcd7e0', {
    transparent: true,
    opacity: 0.28,
    roughness: 0.05,
    metalness: 0.1,
  });
  const highlight = new MeshStandardMaterial({
    color: '#fdda0d',
    emissive: new Color('#fdda0d'),
    emissiveIntensity: 0.35,
    roughness: 0.6,
  });

  const box = new BoxGeometry(1, 1, 1);
  let rooms: Room[] = [];
  const floors = new Map<string, Mesh>();
  const wallMeshes: { mesh: Mesh; full: number }[] = [];
  let center = new Vector3();
  let radius = 6;
  let wallFraction = 0.45;
  let selected: string | null = null;
  const state: EstateView = { ...INITIAL_VIEW };

  const render = () => renderer.render(scene, camera);

  const place = () => {
    const az = (state.azimuth * Math.PI) / 180;
    const el = (state.elevation * Math.PI) / 180;
    // Em telas estreitas o campo horizontal encolhe: a câmera recua para a planta caber.
    const narrow = camera.aspect < 1.3 ? (1.3 / camera.aspect) ** 0.75 : 1;
    const distance = (radius * 2.75 * narrow) / state.zoom;
    camera.position.set(
      center.x + distance * Math.cos(el) * Math.sin(az),
      center.y + distance * Math.sin(el),
      center.z + distance * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(center);
  };

  const applyWalls = () => {
    for (const { mesh, full } of wallMeshes) {
      const h = Math.max(0.15, Math.min(full, CEILING * wallFraction));
      mesh.scale.y = h;
      mesh.position.y = h / 2;
    }
  };

  const clear = () => {
    for (const child of [...model.children]) model.remove(child);
    floors.clear();
    wallMeshes.length = 0;
  };

  const setPlan = (next: Room[]) => {
    clear();
    rooms = next;
    const maxX = Math.max(...rooms.map((r) => r.x + r.w));
    const maxY = Math.max(...rooms.map((r) => r.y + r.h));
    for (const r of rooms) {
      const floor = new Mesh(box, material(FLOOR[floorKind(r.id)]!));
      floor.scale.set(r.w, 0.06, r.h);
      floor.position.set(r.x + r.w / 2, 0.03, r.y + r.h / 2);
      floor.receiveShadow = true;
      floor.userData.base = floor.material;
      floors.set(r.id, floor);
      model.add(floor);
      for (const [index, [w, d, h, color]] of (FURNITURE[r.id] ?? []).entries()) {
        // O primeiro bloco encosta na parede de cima do cômodo; os outros ficam no centro.
        const piece = new Mesh(box, material(color));
        const first = index === 0;
        piece.scale.set(Math.min(w, r.w - 0.4), h, Math.min(d, r.h - 0.4));
        const z = first ? r.y + 0.25 + piece.scale.z / 2 : r.y + r.h / 2 + 0.3;
        piece.position.set(r.x + r.w / 2, 0.06 + h / 2, z);
        piece.castShadow = true;
        piece.receiveShadow = true;
        model.add(piece);
      }
    }
    for (const s of walls(rooms)) {
      const length = s.b - s.a + (s.kind === 'glass' ? 0 : WALL);
      const mesh = new Mesh(box, s.kind === 'glass' ? glassMaterial : wallMaterial);
      const mid = (s.a + s.b) / 2;
      const thick = s.kind === 'glass' ? 0.04 : WALL;
      if (s.horizontal) {
        mesh.scale.set(length, 1, thick);
        mesh.position.set(mid, 0, s.fixed);
      } else {
        mesh.scale.set(thick, 1, length);
        mesh.position.set(s.fixed, 0, mid);
      }
      mesh.castShadow = s.kind !== 'glass';
      mesh.receiveShadow = true;
      wallMeshes.push({ mesh, full: s.kind === 'parapet' ? PARAPET : CEILING });
      model.add(mesh);
    }
    applyWalls();
    center = new Vector3(maxX / 2, 0.6, maxY / 2);
    radius = Math.hypot(maxX, maxY) / 2;
    sun.position.set(center.x + 8, 10, center.z - 4);
    sun.target.position.copy(center);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -radius - 1;
    cam.right = cam.top = radius + 1;
    cam.updateProjectionMatrix();
    if (selected && !floors.has(selected)) selected = null;
    select(selected);
  };

  const select = (id: string | null) => {
    selected = id;
    for (const [roomId, floor] of floors) {
      floor.material = roomId === id ? highlight : (floor.userData.base as MeshStandardMaterial);
    }
    place();
    render();
  };

  const resize = () => {
    const width = canvas.clientWidth || 640;
    const height = canvas.clientHeight || 400;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    place();
    render();
  };

  const projected = new Vector3();
  const project = (id: string) => {
    const r = rooms.find((room) => room.id === id);
    if (!r) return null;
    projected.set(r.x + r.w / 2, 0.1, r.y + r.h / 2).project(camera);
    if (projected.z > 1) return null;
    return {
      x: ((projected.x + 1) / 2) * canvas.clientWidth,
      y: ((1 - projected.y) / 2) * canvas.clientHeight,
    };
  };

  resize();
  place();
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
      renderer.dispose();
      pmrem.dispose();
      box.dispose();
      for (const m of materials.values()) m.dispose();
      highlight.dispose();
    },
  };
}
