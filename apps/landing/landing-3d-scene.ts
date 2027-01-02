// O computador da seção "tela", ao vivo: os mesmos modelos do Lab em Three.js (WebGPU, ou WebGL2).
// O módulo só é baixado quando a seção se aproxima. A página da tela continua HTML: a cena devolve
// onde os quatro cantos dela caíram, na medida da foto parada (1700 × 1090).
import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PointLight,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import blueprint from '../../creative/3d/blueprint.json';
import { isSoftwareGpu, webgl2Ready } from '../lab/gpu-support.ts';
import luzes from '../lab/studio-lights.json';
import { gpuIdle, studioEnvironment } from '../lab/three-studio.ts';
import computador from '../lab/media/computador.glb?url&no-inline';
import caneca from '../lab/media/caneca.glb?url&no-inline';

const PC = blueprint.computador;
const RAD = Math.PI / 180;

export type Ponto = readonly [number, number];
export type Caixa = { x: number; y: number; largura: number };
export type Cantos = readonly [Ponto, Ponto, Ponto, Ponto];

/** Cantos da tela no mundo, em decímetros. A tela é inclinada 5° para trás. */
const [ST, CT] = [Math.sin(-5 * RAD), Math.cos(-5 * RAD)];
const canto = (x: number, y: number) =>
  new Vector3(x, 0.2 + (y - 0.2) * CT + 0.196 * ST, 1.185 + (y - 0.2) * ST - 0.196 * CT);
const TELA = [canto(-1.3, 2.905), canto(1.3, 2.905), canto(1.3, 0.955), canto(-1.3, 0.955)];

export async function criarCena(canvas: HTMLCanvasElement, webgl: boolean) {
  if (webgl && !(await webgl2Ready())) throw new Error('este navegador não abriu WebGL2');
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: webgl });
  await renderer.init();
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = luzes.exposure;
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setPixelRatio(isSoftwareGpu() ? 0.75 : Math.min(devicePixelRatio || 1, 2));
  const cena = new Scene();
  const pmrem = studioEnvironment(renderer, cena, 0.85);
  const chave = new DirectionalLight(new Color('#fff4e0'), 2.3);
  chave.position.set(-4, 7.5, 5.5);
  const recorte = new DirectionalLight(new Color('#ffe7a3'), 1.3);
  recorte.position.set(4, 4, -5);
  const ceu = new HemisphereLight(0xffffff, 0x1a1b18, 0.2);
  // A própria tela ilumina o teclado e a caneca.
  const brilho = new PointLight(new Color('#f6f1e2'), 0, 7, 1.6);
  brilho.position.set(0, 1.75, 2);
  cena.add(chave, recorte, ceu, brilho);

  // Sem o loadGltf do Lab, que traria junto o transcodificador de texturas.
  const modelos = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [pc, xicara] = await Promise.all([
    modelos.loadAsync(computador),
    modelos.loadAsync(caneca),
  ]);
  for (const raiz of [pc.scene, xicara.scene])
    raiz.traverse((no) => {
      const malha = no as Mesh;
      if (!malha.isMesh) return;
      const material = malha.material as MeshStandardMaterial;
      if (material.name === 'sombra')
        malha.material = new MeshBasicMaterial({
          map: material.map,
          transparent: true,
          depthWrite: false,
          opacity: 0.6,
        });
      // A página cobre o vidro.
      if (material.name === 'vidro') malha.visible = false;
    });
  const [cx, cz, giroDaCaneca] = PC.caneca as [number, number, number];
  xicara.scene.position.set(cx, 0.4828, cz);
  xicara.scene.rotation.y = giroDaCaneca * RAD;
  cena.add(pc.scene, xicara.scene);

  // Só o gabinete e o teclado: o plano da sombra é bem maior que eles.
  const caixaPc = new Box3();
  pc.scene.updateMatrixWorld(true);
  pc.scene.traverse((no) => {
    const malha = no as Mesh;
    if (malha.isMesh && !(malha.material as MeshBasicMaterial).transparent)
      caixaPc.expandByObject(malha);
  });
  const tamanho = caixaPc.getSize(new Vector3());
  const meio = caixaPc.getCenter(new Vector3());
  const parado = new Vector3(0.55, 1.3, 0.75);
  const camera = new PerspectiveCamera(27, 1, 0.1, 60);
  const alvo = new Vector3();
  const ponto = new Vector3();

  /**
   * Desenha um quadro. Com `perto` em 0, o enquadramento é o da foto parada, na caixa dada; em 1, o
   * computador está de frente e inteiro no meio da janela.
   */
  const desenhar = (
    giro: number,
    perto: number,
    luz: number,
    caixa: Caixa,
    /** Começo e altura da parte do canvas que está na janela. */
    inicio: number,
    alto: number,
  ): Cantos => {
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    const densidade = renderer.getPixelRatio();
    if (canvas.width !== Math.floor(w * densidade) || canvas.height !== Math.floor(h * densidade))
      renderer.setSize(w, h, false);
    const k = caixa.largura / 1700;
    // Distância focal, em px da janela, de uma foto com 27° de abertura em 1400 de altura.
    const foco = (700 * k) / Math.tan(13.5 * RAD);
    const t = perto;
    const mistura = (a: number, b: number) => a + (b - a) * t;
    const longe = Math.max((foco * tamanho.x) / (w * 0.94), (foco * tamanho.y) / (alto * 0.9));
    const distancia = mistura(12, longe + tamanho.z / 2);
    const volta = Math.round(giro / 360) * 360;
    const g = mistura(giro, volta) * RAD;
    const i = mistura(10, 7) * RAD;
    alvo.lerpVectors(parado, meio, t);
    camera.position
      .set(Math.sin(g) * Math.cos(i), Math.sin(i), Math.cos(g) * Math.cos(i))
      .multiplyScalar(distancia)
      .add(alvo);
    camera.lookAt(alvo);
    // O ponto principal sai do lugar dele na foto e chega ao meio da janela.
    const px = mistura(caixa.x + 850 * k, w / 2);
    const py = mistura(caixa.y + 468 * k, inicio + alto / 2);
    camera.setViewOffset(
      2 * foco * Math.tan(13.5 * RAD),
      2 * foco * Math.tan(13.5 * RAD),
      0,
      0,
      w,
      h,
    );
    camera.view!.offsetX = camera.view!.fullWidth / 2 - px;
    camera.view!.offsetY = camera.view!.fullHeight / 2 - py;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    chave.intensity = 2.3 * luz;
    recorte.intensity = 0.25 + 1.05 * luz;
    ceu.intensity = 0.05 + 0.15 * luz;
    cena.environmentIntensity = 0.07 + 0.78 * luz;
    brilho.intensity = 2.6 - 1.9 * luz;
    renderer.render(cena, camera);
    return TELA.map((v) => {
      ponto.copy(v).project(camera);
      return [((ponto.x + 1) / 2) * w, ((1 - ponto.y) / 2) * h] as const;
    }) as unknown as Cantos;
  };

  return {
    desenhar,
    pronta: () => gpuIdle(renderer),
    descartar() {
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
