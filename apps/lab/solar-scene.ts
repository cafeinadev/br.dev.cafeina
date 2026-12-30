/**
 * Cena paramétrica 3D de Energia Solar (/lab/solar/), zero arquivos .glb externos.
 * Constrói telhado residencial inclinado com telha cerâmica procedural, paredes de apoio,
 * trilhos de alumínio e módulos fotovoltaicos 550 Wp via InstancedMesh, com sol direcional
 * guiado por hora (7h–17h) e orientação.
 */
import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three/webgpu';
import { MODULE_SPEC, ORIENTATIONS, type SolarPlan } from './solar-math';
import {
  createRenderer,
  fitRenderer,
  gpuIdle,
  isSoftwareGpu,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';

export interface SolarView {
  yaw: number;
  pitch: number;
  distanceScale: number;
}

export interface SolarSceneOptions {
  plan: SolarPlan;
  hour?: number;
  stage?: number;
  still(): boolean;
  onSettle?(): void;
}

export interface SolarScene {
  backend: 'WebGPU' | 'WebGL2';
  setPlan(plan: SolarPlan): void;
  setSun(hour: number): void;
  setStage(stage: number): void;
  setCamera(next: Partial<SolarView>): void;
  setView(next: Partial<SolarView>): void;
  view(): SolarView;
  setRunning(on: boolean): void;
  resize(): void;
  dispose(): void;
}

const RAD = Math.PI / 180;
const PITCH: [number, number] = [10, 82];
const DIST_SCALE: [number, number] = [0.55, 2.2];
const MAX_MODULES = 128;
const MAX_RAILS = 48;
const WALL_HEIGHT = 2.6;
const EAVE_OVERHANG = 0.28;
const RAIL_OFFSET = 0.09;
const PANEL_THICKNESS = 0.038;
const PANEL_OFFSET = RAIL_OFFSET + 0.045;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function makeTileTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#6f3f2c';
  ctx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 8;
  const cw = 256 / cols;
  const ch = 256 / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const shade = ((r * 7 + k * 13) % 5) - 2;
      const g = ctx.createLinearGradient(k * cw, 0, (k + 1) * cw, 0);
      g.addColorStop(0, `rgb(${86 + shade * 4}, ${46 + shade * 2}, ${32 + shade * 2})`);
      g.addColorStop(0.5, `rgb(${132 + shade * 5}, ${74 + shade * 3}, ${52 + shade * 2})`);
      g.addColorStop(1, `rgb(${82 + shade * 4}, ${43 + shade * 2}, ${30 + shade * 2})`);
      ctx.fillStyle = g;
      ctx.fillRect(k * cw, r * ch, cw, ch - 2);
      ctx.fillStyle = 'rgba(20, 12, 8, 0.35)';
      ctx.fillRect(k * cw, (r + 1) * ch - 3, cw, 3);
    }
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePanelTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f2038';
  ctx.fillRect(0, 0, 256, 512);

  // Subgrade monocristalina 6 × 12 células
  const cols = 6;
  const rows = 12;
  const pad = 6;
  const cw = (256 - pad * 2) / cols;
  const ch = (512 - pad * 2) / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const x = pad + k * cw;
      const y = pad + r * ch;
      const g = ctx.createLinearGradient(x, y, x + cw, y + ch);
      g.addColorStop(0, '#102849');
      g.addColorStop(0.5, '#193b68');
      g.addColorStop(1, '#0d223f');
      ctx.fillStyle = g;
      ctx.fillRect(x + 1.5, y + 1.5, cw - 3, ch - 3);
      // Busbars finas prateadas
      ctx.fillStyle = 'rgba(180, 210, 240, 0.25)';
      ctx.fillRect(x + cw * 0.33, y + 2, 1, ch - 4);
      ctx.fillRect(x + cw * 0.67, y + 2, 1, ch - 4);
    }
  }
  // Borda do vidro
  ctx.strokeStyle = '#c8d1dc';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 508);

  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export async function createSolarScene(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
  options: SolarSceneOptions,
): Promise<SolarScene> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL);
  const modest = isSoftwareGpu();
  if (modest) renderer.setPixelRatio(0.6);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.55);

  const hemi = new HemisphereLight('#d8e8ff', '#4b4536', 0.55);
  const ambient = new AmbientLight('#fff8eb', 0.16);
  const sun = new DirectionalLight(new Color('#fff3d6'), 2.8);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(modest ? 1024 : 2048);
  sun.shadow.radius = 2.4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(hemi, ambient, sun, sun.target);

  // Esfera sutil para representar o sol no céu quando em estágio 4.
  const sunOrbGeo = new SphereGeometry(0.42, 18, 14);
  const sunOrbMat = new MeshStandardMaterial({
    color: '#ffe066',
    emissive: '#fdda0d',
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const sunOrb = new Mesh(sunOrbGeo, sunOrbMat);
  scene.add(sunOrb);

  // Base do terreno.
  const groundGeo = new CircleGeometry(22, 64);
  const groundMat = new MeshStandardMaterial({ color: '#262922', roughness: 0.96, metalness: 0 });
  const ground = new Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Conjunto da casa (paredes + telhado inclinado + trilhos + módulos).
  const house = new Group();
  scene.add(house);

  const wallGeo = new BoxGeometry(1, 1, 1);
  const wallMat = new MeshStandardMaterial({ color: '#d8d2c5', roughness: 0.92, metalness: 0.02 });
  const walls = new Mesh(wallGeo, wallMat);
  walls.castShadow = true;
  walls.receiveShadow = true;
  house.add(walls);

  const slabEdgeMat = new MeshStandardMaterial({
    color: '#3c3e37',
    roughness: 0.85,
    metalness: 0.08,
  });
  const plinth = new Mesh(wallGeo, slabEdgeMat);
  plinth.receiveShadow = true;
  house.add(plinth);

  // Pivô do telhado (inclinado ao redor do eixo X).
  const roofPivot = new Group();
  house.add(roofPivot);

  const tileTex = makeTileTexture();
  const roofMat = new MeshStandardMaterial({
    map: tileTex,
    roughness: 0.78,
    metalness: 0.04,
  });
  const roofGeo = new BoxGeometry(1, 0.14, 1);
  const roofSlab = new Mesh(roofGeo, roofMat);
  roofSlab.castShadow = true;
  roofSlab.receiveShadow = true;
  roofPivot.add(roofSlab);

  // Cumeeira decorativa no topo do plano inclinado.
  const ridgeGeo = new BoxGeometry(1, 0.12, 0.18);
  const ridgeMat = new MeshStandardMaterial({ color: '#583222', roughness: 0.82 });
  const ridge = new Mesh(ridgeGeo, ridgeMat);
  ridge.castShadow = true;
  roofPivot.add(ridge);

  // Trilhos de alumínio (InstancedMesh).
  const railGeo = new BoxGeometry(1, 0.045, 0.045);
  const aluMat = new MeshStandardMaterial({ color: '#c9d0d6', roughness: 0.32, metalness: 0.85 });
  const rails = new InstancedMesh(railGeo, aluMat, MAX_RAILS);
  rails.castShadow = true;
  rails.receiveShadow = true;
  rails.frustumCulled = false;
  roofPivot.add(rails);

  // Módulos fotovoltaicos (moldura + vidro monocristalino via InstancedMesh).
  const panelTex = makePanelTexture();
  const frameGeo = new BoxGeometry(MODULE_SPEC.widthM, PANEL_THICKNESS, MODULE_SPEC.lengthM);
  const frames = new InstancedMesh(frameGeo, aluMat, MAX_MODULES);
  frames.castShadow = true;
  frames.receiveShadow = true;
  frames.frustumCulled = false;

  const cellGeo = new PlaneGeometry(MODULE_SPEC.widthM - 0.055, MODULE_SPEC.lengthM - 0.055);
  cellGeo.rotateX(-Math.PI / 2);
  const cellMat = new MeshStandardMaterial({
    map: panelTex,
    roughness: 0.14,
    metalness: 0.38,
    emissive: new Color('#0c2038'),
    emissiveIntensity: 0.15,
  });
  const cells = new InstancedMesh(cellGeo, cellMat, MAX_MODULES);
  cells.receiveShadow = true;
  cells.frustumCulled = false;
  roofPivot.add(frames, cells);

  // --- Estado ---
  let plan = options.plan;
  let sunHour = clamp(options.hour ?? 10.5, 7, 17);
  let stage = clamp(Math.round(options.stage ?? 4), 1, 4);
  const view: SolarView = { yaw: 34, pitch: 29, distanceScale: 1 };
  const targetView: SolarView = { ...view };

  const camera = new PerspectiveCamera(38, 16 / 9, 0.1, 120);
  const target = new Vector3(0, 1.9, 0);
  const mat = new Matrix4();
  const quat = new Quaternion();
  const pos = new Vector3();
  const scl = new Vector3(1, 1, 1);

  const rebuildGeometry = () => {
    const rw = plan.input.roofWidth;
    const rl = plan.input.roofLength;
    const tilt = plan.input.tiltDeg * RAD;

    // Paredes com proporção realista sob o telhado.
    const wallW = Math.max(2, rw - 0.5);
    const wallL = Math.max(2, rl * Math.cos(tilt) - 0.45);
    walls.scale.set(wallW, WALL_HEIGHT, wallL);
    walls.position.set(0, WALL_HEIGHT / 2, 0);

    plinth.scale.set(wallW + 0.3, 0.18, wallL + 0.3);
    plinth.position.set(0, 0.09, 0);

    // Telhado inclinado com face voltada para +Z (ajustado pela orientação no sol).
    const roofW = rw + EAVE_OVERHANG * 2;
    const roofL = rl + EAVE_OVERHANG * 2;
    tileTex.repeat.set(Math.max(2, Math.round(rw)), Math.max(2, Math.round(rl)));

    const centerY = WALL_HEIGHT + Math.sin(tilt) * (rl / 2) * 0.72 + 0.12;
    roofPivot.position.set(0, centerY, 0);
    roofPivot.rotation.set(tilt, 0, 0);

    roofSlab.scale.set(roofW, 0.14, roofL);
    roofSlab.position.set(0, -0.07, 0);

    ridge.scale.set(roofW + 0.04, 0.12, 0.18);
    ridge.position.set(0, 0.04, -roofL / 2 + 0.09);

    // Trilhos (2 por fileira de módulos).
    let railCount = 0;
    const rowZs = [...new Set(plan.slots.map((s) => s.z))];
    for (const rz of rowZs) {
      const rowSlots = plan.slots.filter((s) => Math.abs(s.z - rz) < 0.01);
      if (!rowSlots.length) continue;
      const minX = Math.min(...rowSlots.map((s) => s.x)) - MODULE_SPEC.widthM / 2 - 0.08;
      const maxX = Math.max(...rowSlots.map((s) => s.x)) + MODULE_SPEC.widthM / 2 + 0.08;
      const railLen = maxX - minX;
      const midX = (minX + maxX) / 2;
      for (const dz of [-0.58, 0.58]) {
        if (railCount >= MAX_RAILS) break;
        mat.compose(pos.set(midX, RAIL_OFFSET, rz + dz), quat, scl.set(railLen, 1, 1));
        rails.setMatrixAt(railCount++, mat);
      }
    }
    rails.count = railCount;
    rails.instanceMatrix.needsUpdate = true;

    // Módulos (InstancedMesh).
    const count = Math.min(plan.slots.length, MAX_MODULES);
    for (let i = 0; i < count; i++) {
      const s = plan.slots[i]!;
      mat.compose(pos.set(s.x, PANEL_OFFSET, s.z), quat, scl.set(1, 1, 1));
      frames.setMatrixAt(i, mat);
      mat.compose(
        pos.set(s.x, PANEL_OFFSET + PANEL_THICKNESS / 2 + 0.002, s.z),
        quat,
        scl.set(1, 1, 1),
      );
      cells.setMatrixAt(i, mat);
    }
    frames.count = count;
    cells.count = count;
    frames.instanceMatrix.needsUpdate = true;
    cells.instanceMatrix.needsUpdate = true;

    applyStageVisibility();
    updateSun();
  };

  const applyStageVisibility = () => {
    rails.visible = stage >= 2;
    frames.visible = stage >= 3;
    cells.visible = stage >= 3;
    sunOrb.visible = stage >= 4;
    cellMat.emissiveIntensity = stage >= 4 ? 0.28 : 0.12;
  };

  const updateSun = () => {
    // Hora 7..17 -> progresso 0..1 ao longo do arco solar.
    const t = (sunHour - 7) / 10;
    const elevDeg = 18 + Math.sin(t * Math.PI) * 56;
    const baseAzDeg = (0.5 - t) * 140;
    const orientOffset = ORIENTATIONS[plan.input.orientation].azimuthDeg;
    const azRad = (baseAzDeg - orientOffset) * RAD;
    const elRad = elevDeg * RAD;
    const radius = Math.max(12, Math.hypot(plan.input.roofWidth, plan.input.roofLength) * 1.45);

    const sx = Math.sin(azRad) * Math.cos(elRad) * radius;
    const sy = Math.sin(elRad) * radius + 1.5;
    const sz = Math.cos(azRad) * Math.cos(elRad) * radius;

    sun.position.set(sx, sy, sz);
    sunOrb.position.set(sx * 0.65, Math.min(11, sy * 0.65), sz * 0.65);

    // Temperatura e intensidade conforme altura solar.
    const noonFactor = Math.sin(t * Math.PI);
    sun.intensity = (stage >= 4 ? 3.2 : 2.3) * (0.62 + noonFactor * 0.45);
    sun.color.setRGB(1, 0.84 + noonFactor * 0.14, 0.62 + noonFactor * 0.34);
    hemi.intensity = 0.38 + noonFactor * 0.28;

    const r = Math.max(7, Math.hypot(plan.input.roofWidth, plan.input.roofLength) * 0.72);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 1;
    cam.far = radius * 3;
    cam.updateProjectionMatrix();
  };

  const placeCamera = () => {
    const rw = plan.input.roofWidth;
    const rl = plan.input.roofLength;
    const radius = Math.hypot(rw, rl) * 1.25;
    const narrow = camera.aspect < 1.2 ? (1.2 / camera.aspect) ** 0.7 : 1;
    const dist = radius * narrow * view.distanceScale;
    const yRad = view.yaw * RAD;
    const pRad = view.pitch * RAD;
    target.set(0, WALL_HEIGHT * 0.68, 0);
    camera.position
      .set(Math.sin(yRad) * Math.cos(pRad), Math.sin(pRad), Math.cos(yRad) * Math.cos(pRad))
      .multiplyScalar(dist)
      .add(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
  };

  let raf = 0;
  let running = true;
  let ready = false;

  const isSettled = () =>
    Math.abs(view.yaw - targetView.yaw) < 0.05 &&
    Math.abs(view.pitch - targetView.pitch) < 0.05 &&
    Math.abs(view.distanceScale - targetView.distanceScale) < 0.005;

  const renderNow = () => {
    placeCamera();
    renderer.render(scene, camera);
  };

  const tick = () => {
    raf = 0;
    if (options.still()) {
      Object.assign(view, targetView);
    } else {
      view.yaw += (targetView.yaw - view.yaw) * 0.22;
      view.pitch += (targetView.pitch - view.pitch) * 0.22;
      view.distanceScale += (targetView.distanceScale - view.distanceScale) * 0.22;
    }
    renderNow();
    if (!isSettled() && running) {
      raf = requestAnimationFrame(tick);
    } else {
      Object.assign(view, targetView);
      options.onSettle?.();
    }
  };

  const request = () => {
    if (ready && running && !raf) raf = requestAnimationFrame(tick);
  };

  const resize = () => {
    const { width, height } = fitRenderer(renderer, canvas);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
    placeCamera();
  };

  resize();
  rebuildGeometry();
  placeCamera();
  await renderer.compileAsync(scene, camera);
  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);
  renderNow();
  await gpuIdle(renderer);
  ready = true;

  const setCameraImpl = (next: Partial<SolarView>) => {
    if (next.yaw !== undefined) targetView.yaw = next.yaw;
    if (next.pitch !== undefined) targetView.pitch = clamp(next.pitch, ...PITCH);
    if (next.distanceScale !== undefined)
      targetView.distanceScale = clamp(next.distanceScale, ...DIST_SCALE);
    if (options.still()) {
      Object.assign(view, targetView);
      renderNow();
      return;
    }
    request();
  };

  return {
    backend,
    setPlan(next) {
      plan = next;
      rebuildGeometry();
      request();
    },
    setSun(hour) {
      sunHour = clamp(hour, 7, 17);
      updateSun();
      request();
    },
    setStage(next) {
      stage = clamp(Math.round(next), 1, 4);
      applyStageVisibility();
      updateSun();
      request();
    },
    setCamera: setCameraImpl,
    setView: setCameraImpl,
    view: () => ({ ...targetView }),
    setRunning(on) {
      running = on;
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
      tileTex.dispose();
      panelTex.dispose();
      for (const geo of [groundGeo, wallGeo, roofGeo, ridgeGeo, railGeo, frameGeo, cellGeo, sunOrbGeo])
        geo.dispose();
      for (const matItem of [groundMat, wallMat, slabEdgeMat, roofMat, ridgeMat, aluMat, cellMat, sunOrbMat])
        matItem.dispose();
      rails.dispose();
      frames.dispose();
      cells.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
