/**
 * Cena do estudo de luz de /lab/real-estate/ (#172): o prédio modelado no Blender
 * (scripts/blender/predio.py) com cor e oclusão assadas, e o sol em tempo real na direção
 * calculada para a hora e a data. Cada pavimento é uma peça: ao abrir um andar, os de cima saem do
 * desenho, mas continuam fazendo sombra, então a luz que entra no apartamento é a de verdade. A
 * cena só desenha quando algo muda.
 */
import {
  BackSide,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector3,
} from 'three/webgpu';
import { clamp, mix, positionLocal, texture, uniform, uv, vec3 } from 'three/tsl';
import { predio } from '../../creative/3d/blueprint.json';
import {
  type Backend,
  createRenderer,
  fitRenderer,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export interface SunScene {
  backend: Backend;
  /** Direção do sol: x leste, y para cima, z norte. */
  setSun(direction: readonly [number, number, number]): void;
  /** Abre o prédio num andar (1 é o térreo); 0 fecha. */
  open(level: number): void;
  resize(): void;
  dispose(): void;
}

const SKY = predio.sol;
const MOVE_MS = 700;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// No Three.js o norte é -z.
const point = ([x, y, z]: number[]) => new Vector3(x, y, -z!);
const HOME = { position: point(predio.camera.posicao), target: point(predio.camera.alvo) };

export async function createSunScene(
  canvas: HTMLCanvasElement,
  modelUrl: string,
  forceWebGL: boolean,
  options: { instant: boolean },
): Promise<SunScene> {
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
  // Só para o brilho do vidro e da água; a luz difusa vem do céu.
  const pmrem = studioEnvironment(renderer, scene, 0.12);
  const reflection = scene.environment;
  scene.environment = null;
  scene.add(gltf.scene);

  const sun = new DirectionalLight(0xffffff, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(modest ? 1024 : 4096);
  sun.shadow.radius = 2;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  // O prédio não se mexe: a sombra é refeita só quando o sol anda, não a cada passo da câmera.
  sun.shadow.autoUpdate = false;
  Object.assign(sun.shadow.camera, {
    left: -27,
    right: 27,
    top: 27,
    bottom: -27,
    near: 1,
    far: 160,
  });
  sun.target.position.set(2, 7, 0);
  // Céu por cima e o rebatimento da areia por baixo.
  const sky = new HemisphereLight(0xffffff, 0xffffff, 0);
  scene.add(sun, sun.target, sky);

  const skyLow = uniform(new Color());
  const skyHigh = uniform(new Color());
  const dome = new Mesh(new SphereGeometry(300, 32, 24), new MeshBasicNodeMaterial());
  const domeMaterial = dome.material as MeshBasicNodeMaterial;
  domeMaterial.side = BackSide;
  domeMaterial.depthWrite = false;
  domeMaterial.colorNode = mix(skyLow, skyHigh, clamp(positionLocal.normalize().y.div(0.6), 0, 1));
  scene.add(dome);

  // Piso das varandas: madeira na luz do céu e amarelo só no sol direto. O material é amarelo e a
  // parte do céu é trocada pela da madeira, com a mesma irradiância da luz ambiente.
  const ambient = uniform(new Color());
  const marked = new MeshStandardNodeMaterial();
  marked.roughness = 0.75;

  // Peças por andar. Fantasmas dividem a geometria e escrevem só no mapa de sombra.
  const levels: { parts: Object3D[]; above: Object3D[] }[] = [];
  const ghost = new MeshStandardMaterial({ colorWrite: false, depthWrite: false });
  const visible = new Map<Mesh, Material>();
  gltf.scene.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh) return;
    let material = mesh.material as Material;
    const own = material as MeshStandardMaterial;
    if (own.name === 'varanda-piso') {
      const wood = texture(own.map!);
      // É um marcador, não um piso real: rende mais que a tinta para se ler com o sol baixo.
      const yellow = vec3(...new Color('#fdda0d').multiplyScalar(1.5).toArray());
      const occlusion = texture(own.aoMap!, uv()).r;
      marked.colorNode = yellow;
      marked.aoNode = occlusion;
      marked.emissiveNode = wood.rgb.sub(yellow).mul(ambient).mul(occlusion);
      material = marked;
    }
    if (['vidro', 'esquadria', 'janela', 'agua'].includes(own.name)) {
      own.envMap = reflection;
      own.envMapIntensity = 0.12;
    }
    mesh.material = material;
    mesh.castShadow = !own.transparent && own.name !== 'terreno';
    mesh.receiveShadow = true;
    visible.set(mesh, material);
  });
  for (let level = 1; level <= predio.pavimentos; level += 1) {
    const find = (name: string) => {
      const node = gltf.scene.getObjectByName(`${name}-${level}`);
      if (!node) throw new Error(`o modelo não tem o nó ${name}-${level}`);
      return node;
    };
    levels.push({ parts: [find('andar'), find('varandas')], above: [find('teto')] });
  }

  const camera = new PerspectiveCamera(predio.camera.abertura, 16 / 9, 0.5, 700);
  const eye = HOME.position.clone();
  const look = HOME.target.clone();
  const goal = { eye: eye.clone(), look: look.clone() };
  const from = { eye: eye.clone(), look: look.clone() };
  let opened = 0;
  let raf = 0;
  let started = 0;

  // Antes dos shaders compilados, desenhar travaria a página.
  let ready = false;
  const draw = () => {
    if (!ready) return;
    camera.position.copy(eye);
    camera.lookAt(look);
    renderer.render(scene, camera);
  };
  const step = (now: number) => {
    raf = 0;
    const t = options.instant ? 1 : Math.min(1, (now - started) / MOVE_MS);
    const eased = t * t * (3 - 2 * t);
    eye.lerpVectors(from.eye, goal.eye, eased);
    look.lerpVectors(from.look, goal.look, eased);
    draw();
    if (t < 1) raf = requestAnimationFrame(step);
  };

  const hide = (node: Object3D, hidden: boolean) =>
    node.traverse((child) => {
      const mesh = child as Mesh;
      const material = visible.get(mesh);
      if (material) mesh.material = hidden ? ghost : material;
    });

  const setSun = ([x, y, z]: readonly [number, number, number]) => {
    const day = smooth(-0.08, 0.15, y);
    sun.shadow.needsUpdate = true;
    sun.position.set(x, Math.max(y, 0.02), -z).multiplyScalar(80).add(sun.target.position);
    sun.intensity = SKY.forca * smooth(-0.02, 0.25, y);
    sun.color.set(SKY.corBaixa).lerp(new Color(SKY.corAlta), smooth(0.05, 0.5, y));
    const horizon = new Color(SKY.poenteHorizonte).lerp(
      new Color(SKY.diaHorizonte),
      smooth(0.05, 0.4, y),
    );
    skyLow.value.set(SKY.noiteHorizonte).lerp(horizon, day);
    skyHigh.value.set(SKY.noiteAlto).lerp(new Color(SKY.diaAlto), day);
    // Uma face para cima vê a média do céu, com mais peso no alto (média pelo cosseno); uma face para baixo, o chão iluminado.
    sky.color.copy(skyLow.value).lerp(skyHigh.value, 0.86);
    sky.groundColor
      .set('#cdb98f')
      .multiply(sky.color.clone().addScalar((sun.intensity * Math.max(0, y)) / Math.PI))
      .multiplyScalar(0.75);
    sky.intensity = Math.PI * SKY.ceu;
    ambient.value.copy(sky.color).multiplyScalar(SKY.ceu);
    skyLow.value.multiplyScalar(SKY.ceu);
    skyHigh.value.multiplyScalar(SKY.ceu);
    if (!raf) draw();
  };

  const open = (level: number) => {
    if (level === opened) return;
    opened = level;
    levels.forEach(({ parts, above }, i) => {
      const n = i + 1;
      for (const node of parts) hide(node, level > 0 && n > level);
      for (const node of above) hide(node, level > 0 && n >= level);
    });
    from.eye.copy(eye);
    from.look.copy(look);
    if (level) {
      // De cima e do lado do mar, para ver o apartamento e a varanda juntos.
      const floor = (level - 1) * predio.peDireito;
      goal.look.set(0.6, floor + 0.6, 0.2);
      goal.eye.set(17.5, floor + 22, 13.5);
    } else {
      goal.eye.copy(HOME.position);
      goal.look.copy(HOME.target);
    }
    cancelAnimationFrame(raf);
    started = performance.now();
    step(started);
  };

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!raf) draw();
  };

  resize();
  await renderer.compileAsync(scene, camera);
  ready = true;
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);

  return {
    backend,
    setSun,
    open,
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
