/**
 * Cena do estudo de luz de /lab/real-estate/ (#172): o prédio modelado no Blender
 * (scripts/blender/predio.py) com cor e oclusão assadas, e o sol em tempo real na direção
 * calculada para a hora e a data. Cada pavimento é uma peça: ao abrir um andar, os de cima saem do
 * desenho, mas continuam fazendo sombra, então a luz que entra no apartamento é a de verdade. A
 * cena só desenha quando algo muda.
 */
import {
  BackSide,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  TubeGeometry,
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
  /** Ventos predominantes: linhas de fluxo 3D no azimute informado (0° = N, 90° = L). */
  setWind(opts: { enabled: boolean; azimuthDeg: number }): void;
  /** Pausa ou retoma a animação dos ventos conforme a visibilidade na tela. */
  setRunning(running: boolean): void;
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
  let cameraMoving = false;

  // Linhas de fluxo dos ventos predominantes (#253): 12 filetes aerodinâmicos com setas que
  // contornam a torre do Prédio Maré Mansa. No referencial local o vento sopra de +X para -X
  // (azimute 90°, Leste); girar o grupo em Y alinha com qualquer azimute sem reconstruir malha.
  const windGroup = new Group();
  windGroup.visible = false;
  const windRibbonMat = new MeshBasicMaterial({
    color: '#7ce0ff',
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const windArrowMat = new MeshBasicMaterial({
    color: '#c8f5ff',
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const windConeGeo = new ConeGeometry(0.24, 0.78, 6);
  const windDisposables: Array<{ dispose(): void }> = [windRibbonMat, windArrowMat, windConeGeo];
  const windArrows: Array<{
    mesh: Mesh;
    curve: CatmullRomCurve3;
    baseU: number;
    speed: number;
  }> = [];
  const UP = new Vector3(0, 1, 0);
  const tmpPos = new Vector3();
  const tmpTan = new Vector3();

  const heights = [5, 11, 17];
  const lanes = [-8.5, -2.8, 2.8, 8.5];
  heights.forEach((y0, hi) => {
    lanes.forEach((z0, li) => {
      const pts: Vector3[] = [];
      const sign = z0 >= 0 ? 1 : -1;
      const hitsTower = Math.abs(z0) < 6.5;
      for (let i = 0; i <= 8; i += 1) {
        const x = 22 - (i / 8) * 42;
        const bell = Math.exp(-((x / 7.5) ** 2));
        const wake = x < -4 ? Math.exp(-(((x + 12) / 7) ** 2)) : 0;
        const z = z0 + sign * (hitsTower ? 4.8 : 1.5) * bell - sign * (hitsTower ? 0.9 : 0.2) * wake;
        const y = y0 + (hitsTower && y0 > 13 ? 3.2 : hitsTower ? 0.9 : 0.35) * bell;
        pts.push(new Vector3(x, y, z));
      }
      const curve = new CatmullRomCurve3(pts);
      const tube = new TubeGeometry(curve, 32, 0.085, 5, false);
      windDisposables.push(tube);
      const ribbon = new Mesh(tube, windRibbonMat);
      ribbon.renderOrder = 2;
      windGroup.add(ribbon);

      for (const offset of [0.22, 0.68]) {
        const arrow = new Mesh(windConeGeo, windArrowMat);
        arrow.renderOrder = 3;
        windGroup.add(arrow);
        windArrows.push({
          mesh: arrow,
          curve,
          baseU: (offset + hi * 0.09 + li * 0.06) % 1,
          speed: 0.16 + (hi % 2) * 0.03,
        });
      }
    });
  });
  scene.add(windGroup);

  const positionWindArrows = (elapsedSec: number) => {
    for (const item of windArrows) {
      const u = options.instant ? item.baseU : (item.baseU + elapsedSec * item.speed) % 1;
      item.curve.getPointAt(u, tmpPos);
      item.curve.getTangentAt(u, tmpTan).normalize();
      item.mesh.position.copy(tmpPos);
      item.mesh.quaternion.setFromUnitVectors(UP, tmpTan);
    }
    windRibbonMat.opacity = options.instant ? 0.62 : 0.5 + 0.14 * Math.sin(elapsedSec * 2.2);
  };
  positionWindArrows(0);

  let windEnabled = false;
  let running = true;
  let windClockStart = performance.now();

  // Antes dos shaders compilados, desenhar travaria a página.
  let ready = false;
  const draw = () => {
    if (!ready) return;
    camera.position.copy(eye);
    camera.lookAt(look);
    renderer.render(scene, camera);
  };
  const shouldAnimateWind = () => windEnabled && running && !options.instant;
  const tick = (now: number) => {
    raf = 0;
    if (cameraMoving) {
      const t = options.instant ? 1 : Math.min(1, (now - started) / MOVE_MS);
      const eased = t * t * (3 - 2 * t);
      eye.lerpVectors(from.eye, goal.eye, eased);
      look.lerpVectors(from.look, goal.look, eased);
      if (t >= 1) cameraMoving = false;
    }
    if (shouldAnimateWind()) {
      positionWindArrows((now - windClockStart) / 1000);
    }
    draw();
    if (cameraMoving || shouldAnimateWind()) raf = requestAnimationFrame(tick);
  };
  const ensureLoop = () => {
    if (!raf && (cameraMoving || shouldAnimateWind())) raf = requestAnimationFrame(tick);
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
    raf = 0;
    cameraMoving = true;
    started = performance.now();
    tick(started);
  };

  const setWind = ({ enabled, azimuthDeg }: { enabled: boolean; azimuthDeg: number }) => {
    windEnabled = enabled;
    windGroup.visible = enabled;
    windGroup.rotation.y = ((90 - azimuthDeg) * Math.PI) / 180;
    if (enabled) {
      if (options.instant) {
        positionWindArrows(0);
      } else {
        windClockStart = performance.now();
      }
    }
    if (!raf) draw();
    if (shouldAnimateWind()) {
      ensureLoop();
    } else if (!cameraMoving && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const setRunning = (isRunning: boolean) => {
    running = isRunning;
    if (shouldAnimateWind()) {
      ensureLoop();
    } else if (!cameraMoving && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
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
    setWind,
    setRunning,
    open,
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      for (const d of windDisposables) d.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
