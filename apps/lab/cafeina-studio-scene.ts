/**
 * Cena do Cafeína Studio (CS14 / #295): um GLB por ambiente, com a luz da hora azul assada no Cycles
 * (scripts/blender/studio_web.py). O atlas já traz a cor final, então a cena não tem luz, sombra nem
 * tone mapping. Cada peça tem dois níveis de detalhe no mesmo atlas. Não há laço contínuo: a cena só
 * desenha quando a câmera muda ou quando um ambiente chega.
 */
import {
  AdditiveBlending,
  Box3,
  DoubleSide,
  type Group,
  type Material,
  MathUtils,
  Matrix4,
  type Mesh,
  type MeshBasicMaterial,
  NoToneMapping,
  type Object3D,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Sphere,
  type Texture,
  Vector3,
} from 'three/webgpu';
import {
  type Backend,
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  textureLoader,
} from './three-runtime';
import { cafeinaStudio } from '../../creative/3d/blueprint.json';
import { cameras as presets, sensorMm } from '../../creative/3d/cafeina-studio/presets.json';
import { cameras as needs, pecas } from '../../creative/3d/cafeina-studio/web.json';

export type CameraId = keyof typeof needs;
export type PieceId = keyof typeof pecas;
export type EnvId = (typeof needs)[CameraId][number] | 'cidade' | 'casca';
export type ViewId = CameraId | PieceId;

/** Bytes na GPU e triângulos de um ambiente. */
export interface EnvCost {
  geometry: number;
  textures: number;
  triangles: number;
}

export interface CafeinaStudio {
  backend: Backend;
  /** Vai até uma câmera ou peça; resolve quando o quadro está pronto. */
  go(id: ViewId): Promise<void>;
  /** Vira a cabeça sem sair do lugar, em graus. */
  look(yaw: number, pitch: number): void;
  center(): void;
  resize(): void;
  costs(): Partial<Record<EnvId, EnvCost>>;
  /** Triângulos e chamadas do último quadro. */
  frame(): { triangles: number; calls: number };
  dispose(): void;
}

interface Shot {
  position: Vector3;
  target: Vector3;
  /** Abertura horizontal em graus, no formato da câmera. */
  fov: number;
  aspect: number;
  envs: EnvId[];
}

const GLIDE_MS = 900;
/** Acima disto, ou de um andar para outro, a câmera corta em vez de atravessar os móveis. */
const GLIDE_MAX = 4.5;
const LOOK = { yaw: 20, pitch: 12 } as const;
/** Parte da altura da tela abaixo da qual o nível 1 basta, com folga para não piscar. */
const DETAIL = { near: 0.34, far: 0.3 } as const;

/** Blueprint (Z para cima) → Three.js (Y para cima). */
const three = ([x, y, z]: number[]) => new Vector3(x, z, -y!);

function shotOf(id: ViewId): Shot {
  if (id in pecas) {
    const piece = pecas[id as PieceId];
    return {
      position: three(piece.posicao),
      target: three(piece.alvo),
      fov: piece.abertura,
      aspect: 16 / 9,
      envs: [...new Set<EnvId>(['casca', id.split('-')[0] as EnvId])],
    };
  }
  const preset = presets[id as CameraId];
  const base =
    'blueprint' in preset
      ? cafeinaStudio.cameras[preset.blueprint as keyof typeof cafeinaStudio.cameras]
      : preset;
  const [w, h] = base.formato.split(':').map(Number);
  return {
    position: three(base.posicao),
    target: three(base.alvo),
    fov:
      'abertura' in base
        ? base.abertura
        : MathUtils.radToDeg(2 * Math.atan(sensorMm / (2 * base.lenteMm))),
    aspect: w! / h!,
    envs: needs[id as CameraId] as EnvId[],
  };
}

export async function createCafeinaStudio(
  canvas: HTMLCanvasElement,
  urls: Record<EnvId, string>,
  start: ViewId,
  forceWebGL: boolean,
  options: {
    instant: boolean;
    /** Baixa os outros ambientes em sequência depois do primeiro quadro. */
    ahead: boolean;
    onLost(reason: string): void;
  },
): Promise<CafeinaStudio> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  // O AgX e a exposição do preset já estão no atlas.
  renderer.toneMapping = NoToneMapping;
  const software = isSoftwareGpu();
  if (software) renderer.setPixelRatio(0.5);
  const textures = textureLoader(renderer);
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 16 / 9, 0.05, 90);
  const levels: { sphere: Sphere; near: Object3D; far: Object3D }[] = [];
  const costs: Partial<Record<EnvId, EnvCost>> = {};
  const loading = new Map<EnvId, Promise<void>>();
  let disposed = false;

  const prepare = (env: EnvId, root: Group) => {
    const cost: EnvCost = { geometry: 0, textures: 0, triangles: 0 };
    const maps = new Set<Texture>();
    root.updateMatrixWorld(true);
    root.traverse((child) => {
      const far = child.children.find((item) => item.name.endsWith('-LOD1'));
      const near = child.children.find((item) => item.name.endsWith('-LOD0'));
      if (near && far) {
        levels.push({
          sphere: new Box3().setFromObject(near).getBoundingSphere(new Sphere()),
          near,
          far,
        });
      }
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      // As peças são poucas e quase todas estão na tela.
      mesh.matrixAutoUpdate = false;
      const { attributes, index } = mesh.geometry;
      for (const attribute of [...Object.values(attributes), index]) {
        if (attribute) cost.geometry += attribute.array.byteLength;
      }
      cost.triangles += (index ?? attributes.position!).count / 3;
      const material = mesh.material as MeshBasicMaterial;
      material.side = DoubleSide;
      if (material.map) maps.add(material.map);
      if (material.name === 'reflexo') {
        // Reflexo do vidro: só soma luz ao que está atrás.
        material.transparent = true;
        material.blending = AdditiveBlending;
        material.depthWrite = false;
        mesh.renderOrder = 2;
      } else if (material.name === 'copas') {
        material.transparent = true;
        material.depthWrite = false;
        mesh.renderOrder = 1;
      }
    });
    for (const map of maps) {
      map.anisotropy = software ? 1 : 8;
      for (const level of map.mipmaps ?? []) {
        cost.textures += (level as { data?: { byteLength: number } }).data?.byteLength ?? 0;
      }
    }
    costs[env] = cost;
  };

  const load = (env: EnvId): Promise<void> => {
    let job = loading.get(env);
    if (!job) {
      job = loadGltf(urls[env], Promise.resolve(renderer), textures).then(async (gltf) => {
        if (disposed) return;
        prepare(env, gltf.scene);
        await renderer.compileAsync(gltf.scene, camera, scene);
        scene.add(gltf.scene);
      });
      // Uma queda de rede não pode condenar a câmera: a próxima visita tenta de novo.
      job.catch(() => loading.delete(env));
      loading.set(env, job);
    }
    return job;
  };

  let shot = shotOf(start);
  const head = { yaw: 0, pitch: 0 };
  const pose = { position: new Vector3(), turn: new Quaternion(), fov: 50, aspect: 1 };
  const look = new Matrix4();
  const aim = (from: Vector3, to: Vector3) =>
    new Quaternion().setFromRotationMatrix(look.lookAt(from, to, camera.up));

  const place = () => {
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.turn);
    camera.rotateOnWorldAxis(camera.up, MathUtils.degToRad(head.yaw));
    camera.rotateX(MathUtils.degToRad(head.pitch));
    // Enche o palco como o object-fit do pôster: cover. A câmera em pé cabe inteira (contain).
    const half = Math.tan(MathUtils.degToRad(pose.fov / 2));
    const upright = half / pose.aspect;
    const tall = pose.aspect < 1 || camera.aspect < pose.aspect;
    camera.fov = MathUtils.radToDeg(2 * Math.atan(tall ? upright : half / camera.aspect));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };

  const detail = () => {
    const reach = Math.tan(MathUtils.degToRad(camera.fov / 2));
    for (const { sphere, near, far } of levels) {
      const size =
        sphere.radius / (Math.max(sphere.distanceToPoint(camera.position), 0.01) * reach);
      const close = size > (near.visible ? DETAIL.far : DETAIL.near);
      near.visible = close && !software;
      far.visible = !near.visible;
    }
  };

  const draw = () => {
    place();
    detail();
    renderer.render(scene, camera);
  };

  let raf = 0;
  const schedule = () => {
    raf ||= requestAnimationFrame(() => {
      raf = 0;
      if (!disposed) draw();
    });
  };

  const settle = (next: Shot) => {
    shot = next;
    pose.position.copy(next.position);
    pose.turn.copy(aim(next.position, next.target));
    pose.fov = next.fov;
    pose.aspect = next.aspect;
  };

  let trip = 0;
  const glide = (next: Shot, ticket: number) =>
    new Promise<void>((resolve) => {
      const from = {
        position: pose.position.clone(),
        turn: camera.quaternion.clone(),
        fov: pose.fov,
        aspect: pose.aspect,
      };
      const turn = aim(next.position, next.target);
      const begin = performance.now();
      const step = () => {
        if (ticket !== trip || disposed) return resolve();
        const t = Math.min(1, (performance.now() - begin) / GLIDE_MS);
        const ease = t * t * (3 - 2 * t);
        pose.position.lerpVectors(from.position, next.position, ease);
        pose.turn.slerpQuaternions(from.turn, turn, ease);
        pose.fov = MathUtils.lerp(from.fov, next.fov, ease);
        pose.aspect = MathUtils.lerp(from.aspect, next.aspect, ease);
        if (t === 1) settle(next);
        draw();
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
  };

  const dispose = () => {
    disposed = true;
    cancelAnimationFrame(raf);
    scene.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).map?.dispose();
      (mesh.material as Material).dispose();
    });
    textures.dispose();
    renderer.dispose();
  };

  try {
    await Promise.all(shot.envs.map(load));
    resize();
    settle(shot);
    place();
    detail();
    await renderer.compileAsync(scene, camera);
    if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
    draw();
    await gpuIdle(renderer);
  } catch (error) {
    dispose();
    throw error;
  }

  const lost = (reason: string) => {
    if (disposed) return;
    dispose();
    options.onLost(reason);
  };
  canvas.addEventListener('webglcontextlost', () => lost('o contexto de vídeo foi perdido'));
  renderer.onDeviceLost = () => lost('o dispositivo de vídeo foi perdido');

  if (options.ahead) {
    void (async () => {
      for (const env of Object.keys(urls) as EnvId[]) {
        if (disposed) return;
        await load(env).then(schedule, () => undefined);
      }
    })();
  }

  return {
    backend,
    async go(id) {
      const next = shotOf(id);
      trip += 1;
      const ticket = trip;
      await Promise.all(next.envs.map(load));
      if (ticket !== trip || disposed) return;
      const apart = pose.position.distanceTo(next.position);
      const floors = Math.abs(pose.position.y - next.position.y) > 2;
      const cut = options.instant || floors || apart > GLIDE_MAX;
      if (!cut) {
        const held = { ...head };
        head.yaw = head.pitch = 0;
        // Parte de onde a pessoa está olhando, não do centro da câmera anterior.
        if (held.yaw || held.pitch) pose.turn.copy(camera.quaternion);
        return glide(next, ticket);
      }
      head.yaw = head.pitch = 0;
      settle(next);
      draw();
    },
    look(yaw, pitch) {
      head.yaw = MathUtils.clamp(head.yaw + yaw, -LOOK.yaw, LOOK.yaw);
      head.pitch = MathUtils.clamp(head.pitch + pitch, -LOOK.pitch, LOOK.pitch);
      schedule();
    },
    center() {
      head.yaw = head.pitch = 0;
      schedule();
    },
    resize() {
      resize();
      schedule();
    },
    costs: () => costs,
    frame: () => ({
      triangles: renderer.info.render.triangles,
      calls: renderer.info.render.drawCalls,
    }),
    dispose,
  };
}
