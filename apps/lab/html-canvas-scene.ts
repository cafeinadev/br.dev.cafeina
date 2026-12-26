/**
 * Cena de /lab/html-vivo/: um computador do Blender com uma página de verdade na tela e a caneca ao
 * lado, com o nome digitado impresso na louça. Os dois são HTML vivo dentro do canvas.
 *
 * Onde a API existe, todo o desenho acontece no evento `paint` do canvas: assim a digitação, o
 * cursor e a cena saem no mesmo quadro. Sem ela, a tela mostra um cartão desenhado em canvas 2D e a
 * página fica ao lado, em HTML comum, com os mesmos controles.
 */
import {
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardMaterial,
  MeshStandardNodeMaterial,
  type Node,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three/webgpu';
import {
  dFdx,
  dFdy,
  float,
  Fn,
  length,
  lights,
  mix,
  positionWorld,
  reflector,
  sin,
  smoothstep,
  sRGBTransferEOTF,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import blueprint from '../../creative/3d/blueprint.json';
import {
  type CanvasPaintEvent,
  type DrawableCanvas,
  type LiveTexture,
  liveTexture,
  supportsHtmlInCanvas,
} from './html-canvas-texture';
import {
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  loadGltf,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

const PC = blueprint.computador;
const RAD = Math.PI / 180;
const TILT = -PC.inclinacao * RAD;

export type Finish = 'grafite' | 'amarelo' | 'branco';
export type Effect = 'nitida' | 'tubo' | 'liquida';
export type Shot = 'mesa' | 'tela';

const FINISHES: Record<Finish, { body: string; ink: string; roughness: number }> = {
  grafite: { body: '#333530', ink: '#fdda0d', roughness: 0.34 },
  amarelo: { body: '#fdda0d', ink: '#333530', roughness: 0.34 },
  branco: { body: '#efece4', ink: '#fdda0d', roughness: 0.5 },
};

export const YAW_RANGE = [-42, 42] as const;
const HOME = { yaw: PC.camera.giro, pitch: PC.camera.inclinacao };

export interface HtmlSceneOptions {
  computerUrl: string;
  mugUrl: string;
  /** A página que vai para a tela e o nome que vai para a caneca. */
  page: HTMLElement;
  label: HTMLElement;
  forceWebGL: boolean;
  still: () => boolean;
}

export interface HtmlScene {
  backend: 'WebGPU' | 'WebGL2';
  /** A página está dentro do canvas? */
  live: boolean;
  setFinish(finish: Finish): void;
  setEffect(effect: Effect): void;
  setStudioLight(on: boolean): void;
  /** Nome e cor da página, para o cartão da versão sem a API e para a luz da tela. */
  setPage(name: string, background: string): void;
  setShot(shot: Shot): void;
  shot(): Shot;
  yaw(): number;
  orbit(yaw: number, pitch?: number): void;
  /** Onda que sai de um ponto da tela, em 0..1 a partir do canto de cima. */
  pulse(x: number, y: number): void;
  setRunning(on: boolean): void;
  resize(): void;
  dispose(): void;
}

const ease = (from: number, to: number, dt: number, rate: number) =>
  Math.abs(to - from) < 1e-4 ? to : to + (from - to) * Math.exp(-dt * rate);

/** Textura 2D da versão sem a API: o cartão da tela e o nome na caneca. */
function painted(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const map = new CanvasTexture(canvas);
  map.flipY = false;
  return { map, ctx: canvas.getContext('2d')! };
}

export async function createHtmlScene(
  target: HTMLCanvasElement,
  options: HtmlSceneOptions,
): Promise<HtmlScene> {
  const canvas = target as DrawableCanvas;
  const live = supportsHtmlInCanvas();
  const { renderer, backend } = await createRenderer(canvas, options.forceWebGL);
  const soft = isSoftwareGpu();
  if (soft) renderer.setPixelRatio(0.75);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.85);
  const key = new DirectionalLight(new Color('#fff4e0'), 2.3);
  key.position.set(-4, 7.5, 5.5);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(soft ? 1024 : 2048);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  key.shadow.autoUpdate = false;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4.4, bottom: -4, near: 1, far: 18 });
  const rim = new DirectionalLight(new Color('#ffe7a3'), 1.3);
  rim.position.set(4, 4, -5);
  const sky = new HemisphereLight(0xffffff, 0x1a1b18, 0.2);
  scene.add(key, rim, sky);

  // --- Modelos ---
  const [pc, cup] = await Promise.all([loadGltf(options.computerUrl), loadGltf(options.mugUrl)]);
  const mug = cup.scene as Object3D;
  const mugMaterials = new Map<string, MeshStandardMaterial>();
  const dress = (root: Object3D, onMaterial?: (material: MeshStandardMaterial) => void) =>
    root.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as MeshStandardMaterial;
      if (material.name === 'sombra') {
        mesh.material = new MeshBasicMaterial({
          map: material.map,
          transparent: true,
          depthWrite: false,
          opacity: 0.85,
        });
        mesh.renderOrder = 1;
        return;
      }
      if (material.name === 'vidro') {
        // Só o brilho do vidro: a página passa inteira por ele.
        const glass = new MeshPhysicalNodeMaterial({
          color: '#000000',
          roughness: 0.08,
          transparent: true,
          opacity: 0.07,
          depthWrite: false,
          envMapIntensity: 1.4,
        });
        // As lâmpadas que imitam a luz da tela não aparecem como pontos no vidro.
        glass.lightsNode = lights([rim]);
        mesh.material = glass;
        mesh.renderOrder = 3;
        return;
      }
      mesh.castShadow = mesh.receiveShadow = true;
      onMaterial?.(material);
    });
  dress(pc.scene);
  dress(mug, (material) => mugMaterials.set(material.name, material));
  const [mugX, mugZ, mugTurn] = PC.caneca as [number, number, number];
  // O glTF da caneca é centrado; a base sobe para o tampo.
  mug.position.set(mugX, 0.4828, mugZ);
  mug.rotation.y = mugTurn * RAD;
  scene.add(pc.scene, mug);

  // --- Mesa: escura, com o reflexo da cena (e da página) que some com a distância ---
  const mirror = reflector({ resolutionScale: soft ? 0.25 : 0.6, samples: 4 });
  mirror.target.rotation.x = -Math.PI / 2;
  scene.add(mirror.target);
  const desk = new MeshStandardNodeMaterial({ roughness: 0.55, transparent: true });
  const far = smoothstep(3.4, 7.2, length(positionWorld.xz.sub(vec2(0, 0.6))));
  desk.color.set('#28241f');
  // Tampo acetinado: oito amostras em volta borram o reflexo.
  const at = mirror.uvNode as unknown as Node<'vec2'>;
  let soften: Node<'vec4'> = vec4(0);
  for (let i = 0; i < 8; i++) {
    const [turn, reach] = [i * 2.4, 0.0052 * Math.sqrt((i + 0.5) / 8)];
    soften = soften.add(
      // Sem o teto, um brilho isolado vira um ponto aceso no borrão.
      mirror.sample(at.add(vec2(Math.cos(turn) * reach, Math.sin(turn) * reach * 1.8))).min(1),
    );
  }
  desk.emissiveNode = soften.rgb.mul(0.17 / 8).mul(far.oneMinus());
  desk.opacityNode = far.oneMinus();
  const table = new Mesh(new CircleGeometry(7.4, 72), desk);
  table.rotation.x = -Math.PI / 2;
  table.receiveShadow = true;
  scene.add(table);

  // --- Tela ---
  const [, screenY, screenZ] = PC.tela.centro as [number, number, number];
  const { largura: SW, altura: SH } = PC.tela;
  const front = screenZ + 0.2;
  // Mesma inclinação do gerador: gira em torno da quina da frente, na altura do pé.
  const tilt = new Matrix4()
    .makeTranslation(0, PC.pe, front)
    .multiply(new Matrix4().makeRotationX(TILT))
    .multiply(new Matrix4().makeTranslation(0, -PC.pe, -front));
  const screen = new Mesh(new PlaneGeometry(SW, SH));
  screen.matrixAutoUpdate = false;
  screen.matrix.copy(tilt).multiply(new Matrix4().makeTranslation(0, screenY, front - 0.196));
  screen.renderOrder = 2;
  scene.add(screen);

  const time = uniform(0);
  const tube = uniform(0);
  const liquid = uniform(0);
  const power = uniform(1);
  const wave = uniform(new Vector3(0.5, 0.5, 9)); // centro e idade do pulso
  const card = live ? null : painted(1040, 780);
  const tag = live ? null : painted(512, 128);
  const pageLive: LiveTexture | null = live ? liveTexture(renderer, canvas, options.page) : null;
  const tagLive: LiveTexture | null = live ? liveTexture(renderer, canvas, options.label) : null;
  const blank = painted(4, 4).map;
  const pageNode = texture((card?.map ?? blank) as Texture);
  const tagNode = texture((tag?.map ?? blank) as Texture);

  // A página é desenhada de cima para baixo, então o V da malha é invertido. Quatro amostras por
  // pixel fazem o papel dos mipmaps que a textura viva não tem.
  const smooth = (node: typeof pageNode, at: Node<'vec2'>) => {
    const dx = dFdx(at).mul(0.25);
    const dy = dFdy(at).mul(0.25);
    return node
      .sample(at.add(dx).add(dy))
      .add(node.sample(at.add(dx).sub(dy)))
      .add(node.sample(at.sub(dx).add(dy)))
      .add(node.sample(at.sub(dx).sub(dy)))
      .mul(0.25);
  };
  const face = new MeshBasicNodeMaterial();
  face.colorNode = Fn(() => {
    const at = vec2(uv().x, uv().y.oneMinus()).toVar();
    const flat = at.sub(0.5);
    // Pulso: um anel que se abre e empurra os pixels da página.
    const reach = at.sub(wave.xy).mul(vec2(SW / SH, 1));
    const distance = length(reach);
    const age = wave.z;
    const ring = distance.sub(age.mul(0.95));
    const swell = ring
      .mul(ring)
      .mul(-130)
      .exp()
      .mul(age.mul(-2.1).exp())
      .mul(smoothstep(1.8, 1.4, age));
    at.addAssign(reach.div(distance.max(0.001)).mul(swell).mul(0.045));
    // Líquida: a página ondula como se estivesse sob água.
    at.addAssign(
      vec2(
        sin(at.y.mul(17).add(time.mul(1.7))).add(sin(at.y.mul(7).sub(time.mul(1.1)))),
        sin(at.x.mul(13).sub(time.mul(1.4))),
      )
        .mul(0.0032)
        .mul(liquid),
    );
    const split = flat.mul(tube).mul(0.0035).add(reach.mul(swell).mul(0.02));
    const base = smooth(pageNode, at);
    const color = vec3(
      smooth(pageNode, at.add(split)).r,
      base.g,
      smooth(pageNode, at.sub(split)).b,
    ).toVar();
    color.assign(sRGBTransferEOTF(color));
    const lines = sin(at.y.mul(1500)).mul(0.5).add(0.5);
    const roll = smoothstep(0.0, 0.12, at.y.sub(time.mul(0.12)).fract())
      .mul(0.06)
      .add(0.94);
    const vignette = float(1).sub(length(flat).pow(2.6).mul(0.95));
    color.mulAssign(
      mix(float(1), lines.mul(0.32).add(0.76).mul(roll).mul(vignette).mul(1.22), tube),
    );
    color.addAssign(vec3(1, 0.86, 0.1).mul(swell).mul(0.35));
    return vec4(color.mul(power), 1);
  })() as unknown as Node<'vec4'>;
  screen.material = face;

  // --- Nome na caneca: um pedaço de cilindro logo abaixo do emblema ---
  // O glTF é centrado pela caixa, que inclui a alça: o eixo do corpo fica à esquerda da origem.
  const LABEL = { width: 0.56, height: 0.14, at: 0.215, axis: -0.1317 };
  const wall = (h: number) => 0.398 + (h - 0.05) * 0.0379;
  const strip = new PlaneGeometry(LABEL.width, LABEL.height, 32, 1);
  const points = strip.attributes.position!;
  for (let i = 0; i < points.count; i++) {
    const h = LABEL.at + points.getY(i);
    const r = wall(h) + 0.004;
    const a = points.getX(i) / r;
    points.setXYZ(i, LABEL.axis + Math.sin(a) * r, h - 0.4828, Math.cos(a) * r);
  }
  strip.computeVertexNormals();
  const print = new MeshStandardNodeMaterial({
    transparent: true,
    depthWrite: false,
    roughness: 0.32,
  });
  const ink = smooth(tagNode, vec2(uv().x, uv().y.oneMinus()));
  print.colorNode = sRGBTransferEOTF(
    ink.rgb.div(ink.a.max(0.001)).clamp(0, 1),
  ) as unknown as Node<'vec3'>;
  print.opacityNode = ink.a;
  const label = new Mesh(strip, print);
  label.renderOrder = 2;
  mug.add(label);

  // A tela ilumina a mesa, o teclado e a caneca com a cor da página.
  const glow = new Color('#f6f1e2');
  const lamps = [-0.7, 0.7].map((x) => {
    const lamp = new PointLight(glow, 0, 7, 1.6);
    lamp.position.set(x, 1.75, front + 0.75);
    scene.add(lamp);
    return lamp;
  });

  // --- Câmera ---
  const camera = new PerspectiveCamera(PC.camera.abertura, 16 / 9, 0.1, 60);
  const target3 = new Vector3().fromArray(PC.camera.alvo);
  const screenCenter = new Vector3().setFromMatrixPosition(screen.matrix);
  const screenNormal = new Vector3(0, 0, 1).transformDirection(screen.matrix);
  const view = { yaw: HOME.yaw, pitch: HOME.pitch, near: 0, light: 1 };
  const goal = { ...view };
  let shot: Shot = 'mesa';
  const eyeDesk = new Vector3();
  const eyeScreen = new Vector3();
  const look = new Vector3();
  const lookScreen = new Vector3();

  const place = () => {
    const half = Math.tan((camera.fov * RAD) / 2);
    const portrait = Math.max(1, 1.3 / camera.aspect);
    const d = PC.camera.distancia * portrait;
    const [yaw, pitch] = [view.yaw * RAD, view.pitch * RAD];
    eyeDesk
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(d)
      .add(target3);
    // De perto a câmera fica de frente para a tela, com a página inteira no quadro.
    const close = Math.max(SH / (0.9 * 2 * half), SW / (0.96 * 2 * half * camera.aspect));
    eyeScreen.copy(screenNormal).multiplyScalar(close).add(screenCenter);
    const t = view.near * view.near * (3 - 2 * view.near);
    camera.position.lerpVectors(eyeDesk, eyeScreen, t);
    look.lerpVectors(target3, lookScreen.copy(screenCenter), t);
    camera.lookAt(look);
    camera.updateMatrixWorld();
  };

  // --- Geometria dos elementos: onde cada um aparece na página, para clique, foco e leitor ---
  const matrix = new Matrix4();
  const locate = (element: HTMLElement, world: Matrix4, width: number, height: number) => {
    const w = element.offsetWidth;
    const h = element.offsetHeight;
    const [cw, ch] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h || !cw) return;
    // prettier-ignore
    const pixels = new Matrix4().set(
      width / w, 0, 0, -width / 2,
      0, -height / h, 0, height / 2,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    // prettier-ignore
    const viewport = new Matrix4().set(
      cw / 2, 0, 0, cw / 2,
      0, -ch / 2, 0, ch / 2,
      0, 0, 1, 0,
      0, 0, 0, 1,
    );
    matrix
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(world)
      .multiply(pixels)
      .premultiply(viewport);
    canvas.updateElementGeometry(element, {
      canvasTransform: new DOMMatrix(matrix.elements as unknown as number[]),
    });
  };
  const labelWorld = new Matrix4();
  const labelFlat = new Matrix4().makeTranslation(LABEL.axis, LABEL.at - 0.4828, wall(LABEL.at));
  const sync = () => {
    if (!live) return;
    screen.updateMatrixWorld();
    locate(options.page, screen.matrixWorld, SW, SH);
    locate(
      options.label,
      labelWorld.copy(mug.matrixWorld).multiply(labelFlat),
      LABEL.width,
      LABEL.height,
    );
  };

  // --- Quadro ---
  let running = false;
  let pending = 0;
  let last = 0;
  let effect: Effect = 'nitida';
  let dirty = true;
  const color = new Color();

  const settle = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0.016;
    last = now;
    const still = options.still();
    let moving = false;
    for (const name of ['yaw', 'pitch', 'near', 'light'] as const) {
      const rate = name === 'near' ? 5 : 9;
      view[name] = still ? goal[name] : ease(view[name], goal[name], dt, rate);
      if (name === 'near' && Math.abs(view.near - goal.near) < 0.002) view.near = goal.near;
      if (Math.abs(view[name] - goal[name]) > 0.002) moving = true;
      else view[name] = goal[name];
    }
    for (const [node, to] of [
      [tube, effect === 'tubo' ? 1 : 0],
      [liquid, effect === 'liquida' ? 1 : 0],
    ] as const) {
      node.value = still ? to : ease(node.value, to, dt, 8);
      if (Math.abs(node.value - to) > 0.002) moving = true;
      else node.value = to;
    }
    if (wave.value.z < 1.8) {
      wave.value.z += dt;
      moving = true;
    }
    if (!still && effect !== 'nitida') {
      time.value += dt;
      moving = true;
    }
    const { light } = view;
    key.intensity = 2.3 * light;
    rim.intensity = 0.25 + 1.05 * light;
    sky.intensity = 0.05 + 0.15 * light;
    scene.environmentIntensity = 0.07 + 0.78 * light;
    power.value = 0.94 + 0.06 * light;
    for (const lamp of lamps) {
      lamp.color.copy(glow);
      lamp.intensity = 2.6 - 1.7 * light;
    }
    return moving;
  };

  const draw = (now: number) => {
    const moving = settle(now);
    place();
    renderer.render(scene, camera);
    sync();
    if (moving && running) request();
    else last = 0;
  };

  /** Pede um quadro: com a API, pelo `paint`, junto com o HTML; sem ela, pelo rAF. */
  function request(): void {
    if (live) {
      canvas.requestPaint();
      return;
    }
    if (pending) return;
    pending = requestAnimationFrame((now) => {
      pending = 0;
      draw(now);
    });
  }

  const upload = (changed?: readonly Element[]) => {
    if (!pageLive || !tagLive) return;
    for (const [source, element, node] of [
      [pageLive, options.page, pageNode],
      [tagLive, options.label, tagNode],
    ] as const) {
      if (!dirty && changed && !changed.includes(element)) continue;
      if (source.upload()) node.value = source.texture;
    }
    dirty = false;
  };
  const onPaint = (event: Event) => {
    upload((event as CanvasPaintEvent).changedElements);
    draw(performance.now());
  };

  // --- Versão sem a API: cartão e nome em canvas 2D ---
  let pageName = '';
  let pageColor = '#f6f1e2';
  const paintCard = () => {
    if (!card || !tag) return;
    const dark = color.set(pageColor).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    const { ctx } = card;
    ctx.fillStyle = pageColor;
    ctx.fillRect(0, 0, 1040, 780);
    ctx.fillStyle = dark ? '#ffffff' : '#191b16';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 44px Friends, Arial, sans-serif';
    ctx.fillText('Esta caneca é de', 520, 300);
    ctx.font = '800 150px Friends, Arial, sans-serif';
    ctx.fillText(pageName || '…', 520, 420, 960);
    card.map.needsUpdate = true;
    tag.ctx.clearRect(0, 0, 512, 128);
    tag.ctx.fillStyle = getComputedStyle(options.label).color;
    tag.ctx.textAlign = 'center';
    tag.ctx.textBaseline = 'middle';
    tag.ctx.font = '800 92px Friends, Arial, sans-serif';
    tag.ctx.fillText(pageName, 256, 68, 500);
    tag.map.needsUpdate = true;
  };

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (live) {
      // A página tem o tamanho com que aparece de perto: um pixel do CSS vira um pixel na tela.
      const shown = Math.min(height * 0.9 * (SW / SH), width * 0.96);
      const css = Math.round(Math.min(1000, Math.max(430, shown)));
      options.page.style.inlineSize = `${css}px`;
      options.page.style.blockSize = `${Math.round((css * SH) / SW)}px`;
    }
    dirty = true;
  };

  if (live) {
    canvas.content = 'drawable';
    for (const element of [options.page, options.label]) {
      element.setAttribute('drawable', '');
      canvas.append(element);
    }
  }
  key.shadow.needsUpdate = true;
  resize();
  place();
  await renderer.compileAsync(scene, camera);
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  if (live) {
    canvas.addEventListener('paint', onPaint);
    await new Promise<void>((done) => {
      canvas.addEventListener('paint', () => done(), { once: true });
      canvas.requestPaint();
    });
  } else {
    paintCard();
    draw(performance.now());
  }
  await gpuIdle(renderer);

  return {
    backend,
    live,
    setFinish(finish) {
      const { body, ink: emblem, roughness } = FINISHES[finish];
      const material = mugMaterials.get('corpo');
      material?.color.set(body);
      if (material) material.roughness = roughness;
      mugMaterials.get('emblema')?.color.set(emblem);
      request();
    },
    setEffect(next) {
      effect = next;
      request();
    },
    setStudioLight(on) {
      goal.light = on ? 1 : 0;
      request();
    },
    setPage(name, background) {
      pageName = name;
      pageColor = background;
      glow.set(background);
      paintCard();
      request();
    },
    setShot(next) {
      shot = next;
      goal.near = next === 'tela' ? 1 : 0;
      request();
    },
    shot: () => shot,
    yaw: () => goal.yaw,
    orbit(yaw, pitch = goal.pitch) {
      goal.yaw = Math.min(YAW_RANGE[1], Math.max(YAW_RANGE[0], yaw));
      goal.pitch = Math.min(38, Math.max(3, pitch));
      request();
    },
    pulse(x, y) {
      if (options.still()) return;
      wave.value.set(x, y, 0);
      request();
    },
    setRunning(on) {
      running = on;
      if (on) request();
    },
    resize() {
      resize();
      request();
    },
    dispose() {
      running = false;
      cancelAnimationFrame(pending);
      canvas.removeEventListener('paint', onPaint);
      pageLive?.dispose();
      tagLive?.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
