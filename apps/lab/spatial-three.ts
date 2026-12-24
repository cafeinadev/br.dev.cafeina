/**
 * Spatial Design em Three.js (PBR e sombras): o mesmo par de cenas do motor GLSL (escultura de
 * anéis e Luz de estúdio 3D), agora com materiais físicos, reflexo do ambiente de estúdio e
 * sombra suave no palco, no padrão da caneca (#71) e do Estúdio 3D (#74).
 *
 * Só é baixado sob demanda (chunk próprio + three-runtime); o controlador (spatial-studio)
 * continua dono dos controles, da órbita e do fallback para o GLSL puro e o Canvas 2D.
 */
import {
  DirectionalLight,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshNormalNodeMaterial,
  MeshPhysicalNodeMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowNodeMaterial,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  Vector2,
  Vector3,
  Color,
} from 'three/webgpu';
import {
  type Backend,
  createRenderer,
  gpuIdle,
  proveWebGpu,
  studioEnvironment,
} from './three-runtime';
import type { SpatialRenderParams } from './webgl-studio';

export interface SpatialThreeRenderer {
  readonly backend: Backend;
  /** Compila os shaders e espera o primeiro quadro na GPU, sem travar a página. */
  prepare(params: SpatialRenderParams): Promise<void>;
  render(params: SpatialRenderParams): void;
  resize(width: number, height: number): void;
  /** Quadro atual em PNG, copiado do canvas logo depois do desenho (WebGPU e WebGL2). */
  exportPng(params: SpatialRenderParams): Promise<{ url: string; width: number; height: number }>;
  dispose(): void;
}

const GOLD = new Color('#fdda0d');
const AMBER = new Color('#e8901a');

const physical = (props: ConstructorParameters<typeof MeshPhysicalNodeMaterial>[0]) =>
  new MeshPhysicalNodeMaterial(props);

/** Perfil (raio, altura) girado em torno de Y, como o buildLatheRaw do motor GLSL. */
const lathe = (profile: Array<[number, number]>, segments: number) =>
  new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    segments,
  );

export async function createSpatialThree(
  canvas: HTMLCanvasElement,
  forceWebGL: boolean,
): Promise<SpatialThreeRenderer> {
  const { renderer, backend } = await createRenderer(canvas, forceWebGL, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  const pmrem = studioEnvironment(renderer, scene, 0.9);

  const key = new DirectionalLight(0xffffff, 2.6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.radius = 5;
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 12 });
  const rim = new DirectionalLight(0xffffff, 1.2);
  const hemi = new HemisphereLight(0xffffff, 0x14150f, 0.25);
  scene.add(key, rim, hemi);

  // Chão que só recebe sombra, sobre o gradiente do palco (canvas transparente).
  const ground = new Mesh(new PlaneGeometry(12, 12), new ShadowNodeMaterial());
  (ground.material as ShadowNodeMaterial).opacity = 0.5;
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Escultura: três anéis entrelaçados com as mesmas inclinações do motor GLSL.
  const rings = new Group();
  const ringMaterial = physical({ color: GOLD, metalness: 1, roughness: 0.22 });
  for (const [major, minor, tiltX, tiltY] of [
    [1.04, 0.092, 0.24, -0.58],
    [0.81, 0.084, 1.04, 0.86],
    [0.59, 0.076, -0.82, -0.87],
  ] as const) {
    const geometry = new TorusGeometry(major, minor, 28, 160);
    geometry.rotateX(Math.PI / 2 + tiltX); // o toro do GLSL nasce no plano XZ
    geometry.rotateY(tiltY);
    rings.add(new Mesh(geometry, ringMaterial));
  }

  // Luz de estúdio 3D: base grafite, difusor quente, alça e cúpula de vidro âmbar.
  const lamp = new Group();
  const lampBody = physical({ color: '#2c2e29', metalness: 0.6, roughness: 0.35, clearcoat: 0.6 });
  const diffuserMaterial = physical({
    color: '#ffe2a8',
    emissive: new Color('#ffc766'),
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  const domeMaterial = physical({
    color: AMBER,
    metalness: 0,
    roughness: 0.08,
    clearcoat: 1,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  lamp.add(
    new Mesh(
      lathe(
        [
          [0.001, -1.04],
          [0.54, -1.04],
          [0.555, -1.01],
          [0.555, -0.44],
          [0.54, -0.41],
          [0.44, -0.41],
          [0.44, -0.45],
          [0.001, -0.45],
        ],
        64,
      ),
      lampBody,
    ),
    new Mesh(
      lathe(
        [
          [0.001, -0.45],
          [0.24, -0.45],
          [0.245, -0.42],
          [0.245, 0.18],
          [0.23, 0.24],
          [0.16, 0.27],
          [0.001, 0.275],
        ],
        48,
      ),
      diffuserMaterial,
    ),
  );
  const arch = new CatmullRomCurve3(
    Array.from({ length: 17 }, (_, i) => {
      const t = -0.14 + (i / 16) * (Math.PI + 0.28);
      return new Vector3(0.39 * Math.cos(t), 0.48 + 0.39 * Math.sin(t), 0);
    }),
  );
  lamp.add(new Mesh(new TubeGeometry(arch, 40, 0.036, 12), lampBody));
  const dome = new Mesh(
    lathe(
      [
        [0.001, -0.41],
        [0.48, -0.405],
        [0.64, -0.34],
        [0.73, -0.2],
        [0.75, 0],
        [0.73, 0.22],
        [0.62, 0.4],
        [0.44, 0.49],
        [0.2, 0.51],
        [0.001, 0.51],
      ],
      72,
    ),
    domeMaterial,
  );
  dome.renderOrder = 1;
  lamp.add(dome);
  const bulb = new Mesh(new SphereGeometry(0.09, 24, 12), diffuserMaterial);
  bulb.position.y = 0.33;
  lamp.add(bulb);
  for (const group of [rings, lamp]) {
    group.traverse((node) => {
      if ((node as Mesh).isMesh) (node as Mesh).castShadow = node !== dome;
    });
    scene.add(group);
  }

  const solid = [ringMaterial, lampBody, diffuserMaterial, domeMaterial];
  const normals = new MeshNormalNodeMaterial();
  const camera = new PerspectiveCamera(46, 16 / 9, 0.05, 30);

  // Trocar material ou sombreamento refaz o shader; girar e mover a luz, não.
  let built = '';
  const apply = (params: SpatialRenderParams) => {
    const lighting = params.lighting ?? 'amber';
    const shading = params.shading ?? 'shaded';
    const isLamp = params.scene === 'lamp';
    rings.visible = !isLamp;
    lamp.visible = isLamp;
    const model = isLamp ? lamp : rings;
    // Mesma rotação do GLSL: R = Ry(yaw) · Rx(pitch), com a câmera parada em +Z.
    model.rotation.set(
      (params.pitchDeg * Math.PI) / 180,
      (params.yawDeg * Math.PI) / 180,
      0,
      'YXZ',
    );
    model.position.y = isLamp ? 0.04 : 0;
    ground.position.y = isLamp ? -1.0 : -1.08; // a lâmpada pousa; a escultura paira

    camera.fov = (2 * Math.atan(180 / params.focal) * 180) / Math.PI;
    camera.position.set(0, 0, isLamp ? 4.35 : 3.75);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();

    // Material dos anéis: metal polido, cerâmica fosca ou vidro âmbar.
    ringMaterial.color.copy(params.material === 'glass' ? AMBER : GOLD);
    ringMaterial.metalness = params.material === 'metal' ? 1 : 0;
    ringMaterial.roughness =
      params.material === 'metal' ? 0.22 : params.material === 'glass' ? 0.06 : 0.82;
    ringMaterial.clearcoat = params.material === 'glass' ? 1 : 0;
    ringMaterial.transparent = params.material === 'glass';
    ringMaterial.opacity = params.material === 'glass' ? 0.6 : 1;
    lampBody.metalness = params.material === 'metal' ? 0.6 : 0.1;
    lampBody.roughness = params.material === 'matte' ? 0.8 : 0.35;
    domeMaterial.opacity =
      params.material === 'matte' ? 0.86 : params.material === 'glass' ? 0.42 : 0.55;
    domeMaterial.roughness = params.material === 'matte' ? 0.6 : 0.08;
    const variant = `${params.material} ${shading}`;
    if (variant !== built) for (const material of solid) material.needsUpdate = true;
    built = variant;

    // Luzes: a direção segue o controle "Luz"; os presets trocam cor e lado.
    const back = lighting === 'backlight';
    key.position.set(params.lightX * 3, back ? 1.2 : 2.6, back ? -2.4 : 2.8);
    key.color.set(lighting === 'cool-rim' ? '#d6e6ff' : back ? '#ffd27a' : '#ffe6b8');
    key.intensity = back ? 3.4 : 2.6;
    rim.position.set(-params.lightX * 2.4 - 1.2, 1.4, back ? 2.4 : -2.6);
    rim.color.set(lighting === 'cool-rim' ? '#8ec5ff' : '#fdda0d');
    rim.intensity = lighting === 'cool-rim' ? 2.4 : back ? 0.5 : 1.1;
    scene.environmentIntensity = back ? 0.45 : 0.9;

    const wire = shading === 'wireframe';
    for (const material of solid) material.wireframe = wire;
    scene.overrideMaterial = shading === 'normals' ? normals : null;
    ground.visible = shading === 'shaded';
  };

  const resize = (width: number, height: number) => {
    // O controlador já entrega a resolução com o dpr.
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  resize(canvas.width, canvas.height);

  if (backend === 'WebGPU') await proveWebGpu(renderer, scene, camera);

  return {
    backend,
    async prepare(params) {
      apply(params);
      await renderer.compileAsync(scene, camera);
      renderer.render(scene, camera);
      await gpuIdle(renderer);
    },
    render(params) {
      apply(params);
      renderer.render(scene, camera);
    },
    resize,
    async exportPng(params) {
      // Copia o canvas na mesma tarefa do desenho: o quadro ainda está no buffer (WebGPU e
      // WebGL2), com o tone mapping e o sRGB da tela, sem preserveDrawingBuffer.
      apply(params);
      renderer.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = canvas.width;
      out.height = canvas.height;
      out.getContext('2d')!.drawImage(canvas, 0, 0);
      return { url: out.toDataURL('image/png'), width: out.width, height: out.height };
    },
    dispose() {
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
