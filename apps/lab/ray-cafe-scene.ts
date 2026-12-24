/**
 * Cena de "Do grão ao raio" (/lab/vfx/#ray-cafe): malha e ray marching no mesmo quadro.
 *
 * O Blender (scripts/blender/redoma.py) entrega a redoma em glTF e quatro formas em campos de
 * distância de 80³. Aqui o Three.js desenha a redoma como malha e o café marchando pelos campos,
 * com TSL: um código só, que vira WGSL no WebGPU e GLSL no WebGL2. As quatro distâncias moram nos
 * quatro canais de uma textura 3D, então uma leitura basta para misturar qualquer par de formas.
 * A poça reflete o café e a base recebe a sombra dele marchando pelo mesmo campo.
 */
import {
  BackSide,
  Color,
  Data3DTexture,
  DataUtils,
  DirectionalLight,
  FrontSide,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  type MeshStandardMaterial,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  Plane,
  Raycaster,
  RGBAFormat,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
} from 'three/webgpu';
import {
  Break,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  fract,
  If,
  int,
  length,
  Loop,
  max,
  min,
  mix,
  normalize,
  normalWorld,
  output,
  pmremTexture,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  sqrt,
  texture3D,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { decodeField } from './ray-cafe-field';
import { redoma } from '../../creative/3d/blueprint.json';
import {
  type Backend,
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export const VIEWS = ['cafe', 'campo', 'passos', 'normais'] as const;
export type RayView = (typeof VIEWS)[number];

export interface CafeOrbit {
  /** Graus em torno do eixo vertical. */
  azimuth: number;
  /** Graus acima do horizonte. */
  elevation: number;
  /** 1 = enquadramento do pôster. */
  zoom: number;
}

export interface CafeScene {
  backend: Backend;
  orbit(): CafeOrbit;
  setOrbit(next: Partial<CafeOrbit>): void;
  /** Ponto do percurso: 0 grão, 1 cafeteira, 2 xícara, 3 raio; frações são a passagem. */
  course(): number;
  setCourse(value: number): void;
  /** Escorre até uma forma. */
  goTo(index: number): void;
  setView(view: RayView): void;
  /** Ponteiro no palco (-1 a 1), ou null quando ele sai. */
  setPointer(point: readonly [number, number] | null): void;
  /** Pulso: uma onda atravessa o café e a poça. */
  pulse(): void;
  setPlaying(on: boolean): void;
  setRunning(on: boolean): void;
  describe(): string;
  resize(): void;
  dispose(): void;
}

export interface CafeOptions {
  modelUrl: string;
  fieldUrl: string;
  forceWebGL: boolean;
  /** Movimento reduzido: sem laço, sem ondulação e com troca direta de forma. */
  still: () => boolean;
  onCourse: (value: number) => void;
}

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const HOME: CafeOrbit = {
  azimuth: redoma.camera.giro,
  elevation: redoma.camera.inclinacao,
  zoom: 1,
};
const COUNT = redoma.formas.length;
const CENTER = new Vector3(0, redoma.campo.centro, 0);
/** Esfera que contém o café, a gota que cai e a do ponteiro; cabe dentro do vidro. */
const REACH = 1.25;
const HOLD_S = 2.8;
const MORPH_S = 2.6;
const GO_S = 1.7;
const FALL_S = 3.4;
const QUALITY = [
  { scale: 0.55, steps: 40, mirror: 14 },
  { scale: 0.75, steps: 56, mirror: 22 },
  { scale: 1, steps: 80, mirror: 32 },
] as const;
const MAX_DPR = 1.5;
const SLOW_MS = 22;
const WINDOW = 40;
const RAD = Math.PI / 180;

const range = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

async function loadField(url: string): Promise<Data3DTexture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`o campo de distância não chegou (${response.status})`);
  const { size, channels } = await decodeField(await response.arrayBuffer());
  const data = new Uint16Array(size ** 3 * 4);
  channels.forEach((channel, c) => {
    for (let i = 0; i < channel.length; i++) data[i * 4 + c] = DataUtils.toHalfFloat(channel[i]!);
  });
  const volume = new Data3DTexture(data, size, size, size);
  volume.format = RGBAFormat;
  volume.type = HalfFloatType;
  volume.minFilter = volume.magFilter = LinearFilter;
  volume.unpackAlignment = 1;
  volume.needsUpdate = true;
  return volume;
}

export async function createCafeScene(
  canvas: HTMLCanvasElement,
  options: CafeOptions,
): Promise<CafeScene> {
  const [{ renderer, backend }, gltf, volume] = await Promise.all([
    createRenderer(canvas, options.forceWebGL),
    loadGltf(options.modelUrl),
    loadField(options.fieldUrl),
  ]);
  let quality = isSoftwareGpu() ? 0 : QUALITY.length - 1;
  const applyRatio = () =>
    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, MAX_DPR) * QUALITY[quality]!.scale,
    );
  applyRatio();

  const scene = new Scene();
  const ENV = 0.95;
  const pmrem = studioEnvironment(renderer, scene, ENV);
  const environment = scene.environment!;
  const key = new DirectionalLight(new Color(redoma.luz.cor), redoma.luz.forca);
  key.position.fromArray(redoma.luz.posicao);
  key.target.position.set(0, 1, 0);
  scene.add(key, key.target, new HemisphereLight(0xffffff, 0x1a1b18, 0.2));
  const toLight = key.position.clone().sub(key.target.position).normalize();

  // ── Uniforms ────────────────────────────────────────────────────────────────────────────
  const u = {
    weights: uniform(new Vector4(1, 0, 0, 0)),
    time: uniform(0),
    /** 0 numa forma, 1 no meio da passagem. */
    melt: uniform(0),
    ripple: uniform(0),
    wave: uniform(9),
    pulse: uniform(0),
    turn: uniform(0),
    view: uniform(0),
    steps: uniform(QUALITY[quality]!.steps, 'int'),
    mirror: uniform(QUALITY[quality]!.mirror, 'int'),
    pixel: uniform(0.002),
  };
  // Três gotas em órbita, a que cai na poça e a que segue o ponteiro: xyz e raio.
  const drops = Array.from({ length: 5 }, () => new Vector4(0, 9, 0, 0.01));
  const dropNodes = uniformArray<'vec4'>(drops, 'vec4');

  // ── Campo ───────────────────────────────────────────────────────────────────────────────
  const cells = redoma.campo.voxels;
  const smin = (a: F, b: F, k: number): F => {
    const h = max(float(k).sub(a.sub(b).abs()), 0).div(k);
    return min(a, b).sub(h.mul(h).mul(k * 0.25));
  };
  /** Distância até o café, no espaço do campo (centro da redoma na origem). */
  const field = (p: V3): F => {
    const angle = u.turn.add(p.y.mul(u.melt).mul(1.9));
    const c = cos(angle);
    const s = sin(angle);
    const q = vec3(p.x.mul(c).sub(p.z.mul(s)), p.y, p.x.mul(s).add(p.z.mul(c)));
    const inside = clamp(q, -0.98, 0.98);
    const at = inside
      .mul(0.5)
      .add(0.5)
      .mul((cells - 1) / cells)
      .add(0.5 / cells);
    const shape = dot(texture3D(volume, at).level(int(0)), u.weights);
    // No meio da passagem o café junta numa bola antes de abrir na forma seguinte.
    const blob = length(q).sub(0.56);
    const t = u.time;
    const swell = sin(q.x.mul(4.1).add(t.mul(1.3)))
      .mul(sin(q.y.mul(4.7).sub(t.mul(1.7))))
      .mul(sin(q.z.mul(4.4).add(t.mul(1.1))));
    const ring = sin(q.y.mul(16).sub(u.pulse.mul(14)))
      .mul(u.pulse)
      .mul(0.022);
    let d: F = mix(shape, blob, u.melt.mul(0.42))
      .add(length(q.sub(inside)))
      .add(swell.mul(u.ripple))
      .add(ring);
    for (let i = 0; i < drops.length; i++) {
      const drop = dropNodes.element(int(i)) as unknown as V4;
      d = smin(d, length(p.sub(drop.xyz)).sub(drop.w), 0.2);
    }
    return d;
  };
  const E = 0.026;
  const fieldNormal = (p: V3): V3 => {
    const tap = (x: number, y: number, z: number) =>
      vec3(x, y, z).mul(field(p.add(vec3(x * E, y * E, z * E))));
    return normalize(
      tap(1, -1, -1)
        .add(tap(-1, -1, 1))
        .add(tap(-1, 1, -1))
        .add(tap(1, 1, 1)),
    );
  };

  // ── Café: esmalte escuro, âmbar onde é fino, creme na xícara, amarelo no raio ───────────
  const lin = (hex: string) => vec3(...new Color(hex).toArray());
  const COFFEE = lin('#240e06');
  const CREMA = lin('#b9793a');
  const YELLOW = lin('#fdda0d');
  const AMBER = vec3(1, 0.36, 0.05);
  const sun = vec3(...toLight.toArray());
  const sky = (direction: V3, rough: number | F): V3 =>
    pmremTexture(environment, direction, typeof rough === 'number' ? float(rough) : rough).mul(
      ENV,
    ) as unknown as V3;

  const shade = (p: V3, n: V3, rd: V3): V3 => {
    const facing = max(dot(n, rd.negate()), 0);
    const fresnel = pow(facing.oneMinus(), 5).mul(0.95).add(0.05);
    // Quanto café a luz atravessa: três amostras para dentro bastam para acender as bordas.
    const inward = normalize(rd.sub(n.mul(0.6)));
    const depth = max(field(p.add(inward.mul(0.08))).negate(), 0)
      .add(max(field(p.add(inward.mul(0.2))).negate(), 0))
      .add(max(field(p.add(inward.mul(0.4))).negate(), 0));
    const thin = exp(depth.mul(-11));
    const open = clamp(field(p.add(n.mul(0.22))).div(0.22), 0.15, 1);
    const top = smoothstep(0.62, 0.96, n.y);
    const crema = top.mul(u.weights.z.mul(0.9).add(0.05));
    const gold = u.weights.w;
    const base = mix(mix(COFFEE, CREMA, crema), YELLOW.mul(0.62), gold);
    const lambert = max(dot(n, sun), 0).mul(redoma.luz.forca / Math.PI);
    const diffuse = base.mul(sky(n, 1).add(vec3(...key.color.toArray()).mul(lambert)));
    const through = AMBER.mul(thin).mul(sky(inward, 0.7)).mul(gold.oneMinus()).mul(0.3);
    const glow = YELLOW.mul(gold.mul(0.03).add(u.pulse.mul(0.12)));
    const half = normalize(sun.sub(rd));
    const spark = pow(max(dot(n, half), 0), 160).mul(redoma.luz.forca * 1.4);
    // Nas faces planas do raio, um reflexo nítido ampliaria o grão do campo: ele é acetinado.
    const gloss = sky(reflect(rd, n), mix(float(0.09), float(0.42), gold))
      .add(spark)
      .mul(fresnel.mul(1.25));
    return diffuse
      .add(through)
      .mul(open)
      .add(glow)
      .add(gloss.mul(open.mul(0.5).add(0.5)));
  };

  /** Marcha de `origin` por `rd`; devolve cor e cobertura (a borda sai suave sem MSAA). */
  const march = (origin: V3, rd: V3, steps: Node<'int'>, mirror: boolean) =>
    Fn(() => {
      const ro = origin.sub(vec3(...CENTER.toArray())).toVar();
      const b = dot(ro, rd).toVar();
      const disc = b
        .mul(b)
        .sub(dot(ro, ro).sub(REACH * REACH))
        .toVar();
      const result = vec4(0).toVar();
      If(disc.greaterThan(0), () => {
        const root = sqrt(disc);
        const t = max(b.negate().sub(root), 0).toVar();
        const far = b.negate().add(root).toVar();
        const near = float(1e3).toVar();
        const best = t.toVar();
        const used = float(0).toVar();
        Loop({ start: int(0), end: steps, type: 'int', condition: '<' }, () => {
          const d = field(ro.add(rd.mul(t))).toVar();
          // Menor distância em raios de pixel: abaixo de 1, o pixel toca a borda.
          const cone = d.div(t.add(mirror ? 6 : 0).mul(u.pixel));
          If(cone.lessThan(near), () => {
            near.assign(cone);
            best.assign(t);
          });
          If(d.lessThan(0.0012), () => {
            // Acertou: cobre o pixel inteiro; a cobertura parcial é só de quem passa raspando.
            near.assign(0);
            best.assign(t);
            Break();
          });
          t.addAssign(d.mul(0.82));
          used.addAssign(1);
          If(t.greaterThan(far), () => {
            Break();
          });
        });
        const cover = clamp(near.oneMinus(), 0, 1).toVar();
        const paint = () => {
          const p = ro.add(rd.mul(best)).toVar();
          const n = fieldNormal(p).toVar();
          return { p, n };
        };
        if (mirror) {
          If(cover.greaterThan(0), () => {
            const { p, n } = paint();
            result.assign(vec4(shade(p, n, rd), cover));
          });
          return;
        }
        If(u.view.lessThan(0.5), () => {
          If(cover.greaterThan(0), () => {
            const { p, n } = paint();
            result.assign(vec4(shade(p, n, rd), cover));
          });
        })
          .ElseIf(u.view.lessThan(1.5), () => {
            // Corte: curvas de nível da distância num plano vertical de frente para a câmera.
            const facing = normalize(vec3(ro.x, 0, ro.z));
            const hit = dot(ro, facing).div(dot(rd, facing)).negate();
            const p = ro.add(rd.mul(hit)).toVar();
            const d = field(p).toVar();
            const band = fract(d.mul(14)).sub(0.5).abs();
            const line = smoothstep(0.38, 0.47, band);
            const rim = smoothstep(0.02, 0.008, d.abs());
            const tone = mix(
              mix(vec3(0.012, 0.013, 0.008), vec3(0.32, 0.3, 0.2), line),
              mix(vec3(0.12, 0.045, 0.012), YELLOW.mul(0.62), line),
              smoothstep(0.006, -0.006, d),
            );
            const edge = smoothstep(REACH, REACH - 0.03, length(p));
            result.assign(vec4(mix(tone, vec3(1, 0.93, 0.7), rim), edge.mul(0.94)));
          })
          .ElseIf(u.view.lessThan(2.5), () => {
            const load = clamp(used.div(float(steps)), 0, 1);
            const heat = mix(
              mix(vec3(0.012, 0.013, 0.008), vec3(0.42, 0.1, 0.012), smoothstep(0.05, 0.45, load)),
              YELLOW,
              smoothstep(0.4, 1, load),
            );
            result.assign(vec4(heat, 0.94));
          })
          .Else(() => {
            If(cover.greaterThan(0), () => {
              const { n } = paint();
              result.assign(vec4(n.mul(0.5).add(0.5), cover));
            });
          });
      });
      return result;
    })();

  const viewRay = normalize(positionWorld.sub(cameraPosition)) as unknown as V3;
  const liquid = new MeshBasicNodeMaterial();
  liquid.colorNode = march(cameraPosition as unknown as V3, viewRay, u.steps, false);
  liquid.transparent = true;
  liquid.depthWrite = false;
  const bubble = new Mesh(new SphereGeometry(REACH + 0.02, 48, 32), liquid);
  bubble.position.copy(CENTER);
  bubble.renderOrder = 2;
  scene.add(bubble);

  // ── Redoma ──────────────────────────────────────────────────────────────────────────────
  /** Sombra suave do café na base, marchada até a luz. */
  const softShadow = Fn(() => {
    const ro = positionWorld.sub(vec3(...CENTER.toArray())).toVar();
    const t = float(0.12).toVar();
    const lit = float(1).toVar();
    Loop({ start: int(0), end: int(18), type: 'int', condition: '<' }, () => {
      const d = field(ro.add(sun.mul(t))).toVar();
      lit.assign(min(lit, d.mul(6).div(t)));
      t.addAssign(clamp(d, 0.05, 0.3));
      If(lit.lessThan(0.02).or(t.greaterThan(3.2)), () => {
        Break();
      });
    });
    return smoothstep(-0.05, 1, lit).mul(0.62).add(0.38);
  });

  /** Poça: espelho escuro com ondas, que marcha o reflexo do café. */
  const poolColor = Fn(() => {
    const at = vec2(positionWorld.x, positionWorld.z).toVar();
    const r = length(at).toVar();
    const front = u.wave.mul(0.85);
    const envelope = exp(r.sub(front).mul(r.sub(front)).mul(-26)).mul(exp(u.wave.mul(-1.5)));
    const calm = sin(r.mul(9).sub(u.time.mul(1.6)))
      .mul(u.ripple)
      .mul(0.18);
    const slope = sin(r.sub(front).mul(38)).mul(envelope).mul(0.16).add(calm);
    const out = at.div(max(r, 0.001));
    const n = normalize(vec3(out.x.mul(slope), 1, out.y.mul(slope))).toVar();
    const rd = reflect(viewRay, n).toVar();
    const facing = max(dot(n, viewRay.negate()), 0);
    const fresnel = pow(facing.oneMinus(), 3).mul(0.7).add(0.22);
    const image = march(positionWorld as unknown as V3, rd, u.mirror, true).toVar();
    const seen = mix(sky(rd, 0.05).mul(0.12), image.rgb.mul(1.5), image.a);
    return vec4(lin('#140803').add(seen.mul(fresnel)), 1);
  });

  const pins: MeshStandardMaterial[] = [];
  const own: Material[] = [liquid];
  gltf.scene.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  gltf.scene.traverse((node) => {
    if ((node as Mesh).isMesh) meshes.push(node as Mesh);
  });
  for (const mesh of meshes) {
    const material = mesh.material as MeshStandardMaterial;
    if (material.name === 'sombra') {
      const flat = new MeshBasicMaterial({ map: material.map, transparent: true });
      flat.depthWrite = false;
      mesh.material = flat;
      mesh.renderOrder = -1;
      own.push(flat);
    } else if (material.name === 'base') {
      const lit = new MeshStandardNodeMaterial();
      lit.color.copy(material.color);
      lit.roughness = material.roughness;
      lit.metalness = material.metalness;
      lit.aoMap = material.aoMap;
      lit.outputNode = vec4(output.rgb.mul(softShadow()), output.a);
      mesh.material = lit;
      own.push(lit);
    } else if (material.name === 'poca') {
      const mirror = new MeshBasicNodeMaterial();
      mirror.colorNode = poolColor();
      mesh.material = mirror;
      own.push(mirror);
    } else if (material.name === 'vidro') {
      // Fundo e frente em passes separados, com o café no meio: só o reflexo, mais forte na borda.
      const pane = (side: typeof FrontSide | typeof BackSide) => {
        const glass = new MeshBasicNodeMaterial();
        glass.side = side;
        glass.transparent = true;
        glass.depthWrite = false;
        // A normal já vem virada para a câmera nas duas faces.
        const n = normalize(normalWorld) as unknown as V3;
        const facing = max(dot(n, viewRay.negate()), 0);
        const fresnel = pow(facing.oneMinus(), 4).mul(0.82).add(0.034);
        glass.colorNode = vec4(sky(reflect(viewRay, n), 0.03), fresnel);
        own.push(glass);
        return glass;
      };
      mesh.material = pane(FrontSide);
      mesh.renderOrder = 3;
      const back = mesh.clone();
      back.material = pane(BackSide);
      back.renderOrder = 1;
      mesh.parent!.add(back);
    } else if (material.name.startsWith('pino-')) {
      material.emissive.set('#fdda0d');
      pins[redoma.formas.indexOf(material.name.slice(5))] = material;
    }
  }
  if (pins.filter(Boolean).length !== COUNT) throw new Error('o modelo não tem os quatro pinos');
  scene.add(gltf.scene);

  // ── Estado ──────────────────────────────────────────────────────────────────────────────
  const camera = new PerspectiveCamera(redoma.camera.abertura, 16 / 9, 0.1, 40);
  const orbit: CafeOrbit = { ...HOME };
  let course = 0;
  let playing = false;
  let running = false;
  let hold = 0;
  let glide: { from: number; to: number; t: number } | null = null;
  let last = 0;
  let clock = 0;
  let fall = 0;
  let pending = 0;
  let frames = 0;
  let spent = 0;
  let follow = 0;
  const pointer = new Vector2();
  let hovering = false;
  const guide = new Vector3();
  const caster = new Raycaster();
  const sheet = new Plane();

  const place = () => {
    const az = orbit.azimuth * RAD;
    const el = orbit.elevation * RAD;
    const distance = redoma.camera.distancia / orbit.zoom;
    camera.position.set(
      Math.sin(az) * Math.cos(el) * distance,
      redoma.camera.alvo + Math.sin(el) * distance,
      Math.cos(az) * Math.cos(el) * distance,
    );
    camera.lookAt(0, redoma.camera.alvo, 0);
    camera.updateMatrixWorld();
  };

  const applyCourse = () => {
    const wrapped = ((course % COUNT) + COUNT) % COUNT;
    const from = Math.floor(wrapped) % COUNT;
    const t = ease(wrapped - Math.floor(wrapped));
    const weights = [0, 0, 0, 0];
    weights[from] = 1 - t;
    weights[(from + 1) % COUNT]! += t;
    u.weights.value.fromArray(weights);
    u.melt.value = 4 * t * (1 - t);
    pins.forEach((pin, i) => (pin.emissiveIntensity = weights[i]! * 1.6));
  };

  const advance = (dt: number) => {
    const still = options.still();
    if (!still) clock += dt;
    if (glide) {
      glide.t = still ? 1 : Math.min(1, glide.t + dt / GO_S);
      course = glide.from + (glide.to - glide.from) * glide.t;
      if (glide.t >= 1) {
        course = ((glide.to % COUNT) + COUNT) % COUNT;
        glide = null;
        hold = 0;
      }
      options.onCourse(course % COUNT);
    } else if (playing && !still) {
      const whole = Math.abs(course - Math.round(course)) < 1e-4;
      if (whole && hold < HOLD_S) hold += dt;
      else {
        const next = Math.floor(course + 1e-4) + 1;
        course = Math.min(next, course + dt / MORPH_S);
        if (course >= next) {
          course = next % COUNT;
          hold = 0;
        }
        options.onCourse(course % COUNT);
      }
    }
    applyCourse();
    u.time.value = clock;
    u.ripple.value = still ? 0 : 0.012 + u.melt.value * 0.05;
    u.pulse.value = still ? 0 : u.pulse.value * Math.exp(-dt * 2.4);
    // A forma balança devagar, sem nunca mostrar as costas.
    u.turn.value = still ? 0 : Math.sin(clock * 0.45) * 0.42;

    redoma.gotas.forEach(([x, y, z, r], i) => {
      const a = still ? 0 : clock * (0.32 + i * 0.07);
      const bob = still ? 0 : Math.sin(clock * 1.1 + i * 2) * 0.09;
      drops[i]!.set(
        x! * Math.cos(a) - z! * Math.sin(a),
        y! + bob,
        x! * Math.sin(a) + z! * Math.cos(a),
        r! * (1 + u.melt.value * 0.4),
      );
    });

    // Gota que cai: incha embaixo da forma, solta e abre uma onda na poça.
    const floor = -redoma.campo.centro;
    if (!still) {
      const before = fall;
      fall = (fall + dt / FALL_S) % 1;
      const swell = Math.min(1, fall / 0.55);
      const drop = Math.max(0, (fall - 0.55) / 0.2);
      const y = -0.62 + drop * drop * (floor + 0.62);
      if (fall < 0.75) drops[3]!.set(0, y, 0, 0.03 + swell * 0.035);
      else drops[3]!.set(0, 9, 0, 0.01);
      if (before < 0.75 && fall >= 0.75) u.wave.value = 0;
      u.wave.value += dt;
    } else {
      drops[3]!.set(0, 9, 0, 0.01);
      u.wave.value = 9;
    }

    // Gota do ponteiro: corre num plano de frente para a câmera e gruda no café quando encosta.
    follow += ((hovering ? 1 : 0) - follow) * (still ? 1 : 1 - Math.exp(-dt * 6));
    if (hovering) {
      caster.setFromCamera(pointer, camera);
      sheet.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), CENTER);
      const hit = caster.ray.intersectPlane(sheet, new Vector3());
      if (hit) {
        hit.sub(CENTER).clampLength(0, 1.02);
        guide.lerp(hit, still ? 1 : 1 - Math.exp(-dt * 7));
      }
    }
    if (follow > 0.02) drops[4]!.set(guide.x, guide.y, guide.z, 0.13 * follow);
    else drops[4]!.set(0, 9, 0, 0.01);
  };

  const applyQuality = () => {
    u.steps.value = QUALITY[quality]!.steps;
    u.mirror.value = QUALITY[quality]!.mirror;
    applyRatio();
    resize();
  };
  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    // Palco estreito: abre o ângulo para a redoma caber na largura.
    const fit = Math.max(1, 1.02 / camera.aspect);
    camera.fov = (2 * Math.atan(Math.tan((redoma.camera.abertura * RAD) / 2) * fit)) / RAD;
    camera.updateProjectionMatrix();
    u.pixel.value =
      (2 * Math.tan((camera.fov * RAD) / 2)) / (height * renderer.getPixelRatio()) / 1.4;
  };

  const frame = (now: number) => {
    const ms = last ? now - last : 16;
    last = now;
    advance(Math.min(ms, 50) / 1000);
    place();
    renderer.render(scene, camera);
    if (!running) return;
    frames += 1;
    spent += ms;
    if (frames < WINDOW) return;
    // Só desce: num monitor de 60 Hz não há como saber se sobraria tempo para subir.
    if (spent / frames > SLOW_MS && quality > 0) {
      quality -= 1;
      applyQuality();
    }
    frames = spent = 0;
  };

  const redraw = () => {
    if (running || pending) return;
    pending = requestAnimationFrame((now) => {
      pending = 0;
      last = 0;
      frame(now);
      if (glide) redraw();
    });
  };

  resize();
  advance(0);
  place();
  await renderer.compileAsync(scene, camera);
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  renderer.render(scene, camera);
  await gpuIdle(renderer);

  return {
    backend,
    orbit: () => ({ ...orbit }),
    setOrbit(next) {
      if (next.azimuth !== undefined) orbit.azimuth = ((next.azimuth + 540) % 360) - 180;
      if (next.elevation !== undefined) orbit.elevation = range(next.elevation, 3, 55);
      if (next.zoom !== undefined) orbit.zoom = range(next.zoom, 0.75, 2);
      redraw();
    },
    course: () => course % COUNT,
    setCourse(value) {
      glide = null;
      hold = 0;
      course = range(value, 0, COUNT - 1);
      redraw();
    },
    goTo(index) {
      const from = course % COUNT;
      glide = { from, to: index, t: 0 };
      // Do raio de volta ao grão, segue adiante em vez de passar por tudo.
      if (from - index > COUNT / 2) glide.to = index + COUNT;
      else if (index - from > COUNT / 2) glide.from = from + COUNT;
      redraw();
    },
    setView(view) {
      u.view.value = VIEWS.indexOf(view);
      redraw();
    },
    setPointer(point) {
      if (point && !hovering && follow < 0.02) guide.set(0, 0, 0);
      hovering = point !== null;
      if (point) pointer.set(point[0], point[1]);
      redraw();
    },
    pulse() {
      if (!options.still()) {
        u.pulse.value = 1;
        u.wave.value = 0;
      }
      redraw();
    },
    setPlaying(on) {
      playing = on;
    },
    setRunning(on) {
      if (on === running) return;
      running = on;
      last = frames = spent = 0;
      void renderer.setAnimationLoop(on ? frame : null);
    },
    describe: () =>
      `${Math.round(QUALITY[quality]!.scale * 100)}% da resolução · até ${QUALITY[quality]!.steps} passos por pixel`,
    resize() {
      resize();
      redraw();
    },
    dispose() {
      void renderer.setAnimationLoop(null);
      cancelAnimationFrame(pending);
      pmrem.dispose();
      volume.dispose();
      bubble.geometry.dispose();
      for (const material of own) material.dispose();
      renderer.dispose();
    },
  };
}
