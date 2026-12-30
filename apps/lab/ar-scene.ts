/**
 * Sessão WebXR immersive-ar (#209), baixada só depois do toque. O anel segue a superfície que o
 * hit-test encontra e o toque pousa nela o objeto em metros: os mesmos .glb do Produto 3D, ou a
 * maquete da planta montada com as medidas da página. Usa o three-runtime em WebGL2, o caminho do
 * WebXR em todos os navegadores que têm immersive-ar.
 */
import {
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  RingGeometry,
  Scene,
  Vector3,
  type WebGPURenderer,
} from 'three/webgpu';
import type { ArSubject } from './ar-view';
import type { Room } from './estate-3d-model';
import { createRenderer, loadGltf, studioEnvironment } from './three-runtime';

const TURN = Math.PI / 8;

/** Produto do Blender com a base em y = 0, no centro. */
async function product(url: string): Promise<Object3D> {
  const { scene } = await loadGltf(url);
  const box = new Box3();
  scene.updateMatrixWorld(true);
  scene.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as MeshStandardMaterial;
    if (material.name === 'sombra') {
      // A sombra de contato assada pousa o objeto na mesa de verdade.
      mesh.material = new MeshBasicMaterial({
        map: material.map,
        transparent: true,
        depthWrite: false,
      });
      mesh.renderOrder = -1;
      return;
    }
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    box.expandByObject(mesh);
  });
  const center = box.getCenter(new Vector3());
  scene.position.sub(new Vector3(center.x, box.min.y, center.z));
  return scene;
}

/** Maquete da planta, com o piso (ou a base da laje) em y = 0. */
async function plan(
  url: string,
  renderer: WebGPURenderer,
  sizes: { rooms: Room[]; walls: number; slab: boolean },
): Promise<Object3D> {
  const [{ scene: kit }, maquette] = await Promise.all([
    loadGltf(url, Promise.resolve(renderer)),
    import('./estate-3d-model'),
  ]);
  const { pieces, floors } = maquette.readKit(kit);
  const materials = maquette.maquetteMaterials();
  const rooms = maquette.snapRooms(sizes.rooms);
  const group = new Group();
  const add = (mesh: Mesh, casts = true) => {
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const base = new maquette.Boxes();
  for (const room of rooms) {
    const { x, y, w, h } = room;
    const [cx, cz] = [x + w / 2, y + h / 2];
    const { material, tile } = floors.get(maquette.floorKind(room.id))!;
    const floor = new Mesh(maquette.floorGeometry(w, h, tile), material);
    floor.position.set(cx, 0.002, cz);
    add(floor, false);
    base.add(
      [x - 0.06, -maquette.SLAB, y - 0.06],
      [x + w + 0.06, -0.001, y + h + 0.06],
      maquette.TINT.slab,
    );
    for (const { piece, x: px, z, turn } of maquette.furniture(room)) {
      const copy = new Group();
      copy.add(pieces.get(piece)!.clone());
      copy.position.set(cx + px, 0, cz + z);
      copy.rotation.y = turn;
      group.add(copy);
    }
  }
  if (sizes.slab) add(new Mesh(base.build(), materials.slab));
  const { solid, trim, glass } = maquette.buildWalls(
    maquette.walls(rooms),
    maquette.CEILING * sizes.walls,
  );
  add(new Mesh(solid, materials.wall));
  add(new Mesh(trim, materials.trim));
  add(new Mesh(glass, materials.glass), false);
  const center = new Box3().setFromObject(group).getCenter(new Vector3());
  group.position.set(-center.x, sizes.slab ? maquette.SLAB : 0, -center.z);
  return group;
}

/** Conduz a sessão até ela acabar. */
export async function runAr(
  session: XRSession,
  subject: ArSubject,
  overlay: HTMLElement,
  say: (text: string) => void,
): Promise<void> {
  let over = false;
  const ended = new Promise<void>((resolve) =>
    session.addEventListener('end', () => {
      over = true;
      resolve();
    }),
  );
  const { renderer } = await createRenderer(document.createElement('canvas'), true, false);
  try {
    if (over) return;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setClearColor(0x000000, 0);
    const scene = new Scene();
    const environment = studioEnvironment(renderer, scene, 0.8);
    const camera = new PerspectiveCamera(50, 1, 0.02, 60);
    const sun = new DirectionalLight(new Color('#fff4e0'), 2);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(2048);
    sun.shadow.radius = 4;
    sun.shadow.autoUpdate = false;
    scene.add(sun, sun.target, new HemisphereLight(0xffffff, 0x4a4032, 0.6));
    const ring = new Mesh(
      new RingGeometry(0.05, 0.06, 48).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ color: '#fdda0d' }),
    );
    ring.visible = false;
    ring.matrixAutoUpdate = false;
    const anchor = new Group();
    anchor.visible = false;
    scene.add(ring, anchor);

    const [move, turn] = ['move', 'turn'].map((name) =>
      overlay.querySelector<HTMLButtonElement>(`[data-ar-${name}]`)!,
    ) as [HTMLButtonElement, HTMLButtonElement];
    let loaded = false;
    let aiming = true;
    let radius = 0;
    let source: XRHitTestSource | undefined;
    const pose = new Matrix4();
    const eye = new Vector3();

    const aim = () => {
      aiming = true;
      anchor.visible = false;
      move.hidden = turn.hidden = true;
      say('Aponte para uma mesa ou para o chão e mova o celular devagar.');
    };
    const light = () => {
      sun.target.position.copy(anchor.position);
      sun.position
        .copy(anchor.position)
        .add(new Vector3(-0.8, 1.6, 0.9).multiplyScalar(radius * 2));
      sun.shadow.needsUpdate = true;
    };
    const place = () => {
      if (!loaded || !ring.visible) return;
      anchor.position.setFromMatrixPosition(ring.matrix);
      // A frente do objeto olha para quem está com o celular.
      anchor.rotation.y = Math.atan2(eye.x - anchor.position.x, eye.z - anchor.position.z);
      aiming = false;
      ring.visible = false;
      anchor.visible = true;
      move.hidden = turn.hidden = false;
      light();
      say('Pronto. Ande em volta para ver de outros ângulos.');
    };
    move.addEventListener('click', aim);
    turn.addEventListener('click', () => {
      anchor.rotation.y += TURN;
      light();
    });
    session.addEventListener('select', () => {
      if (aiming) place();
      // Sem dom-overlay não há botões: outro toque volta a procurar um lugar.
      else if (!session.domOverlayState) aim();
    });

    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    let told = false;
    await renderer.setAnimationLoop(((_: number, frame?: XRFrame) => {
      const space = renderer.xr.getReferenceSpace();
      if (frame && space) {
        const viewer = frame.getViewerPose(space);
        if (viewer) eye.setFromMatrixPosition(pose.fromArray(viewer.transform.matrix));
        const hit = source && frame.getHitTestResults(source)[0]?.getPose(space);
        ring.visible = Boolean(aiming && loaded && hit);
        if (hit) ring.matrix.fromArray(hit.transform.matrix);
        if (ring.visible && !told) {
          told = true;
          say('Toque na tela para pousar o modelo no anel.');
        } else if (!aiming) told = false;
      }
      renderer.render(scene, camera);
    }) as Parameters<typeof renderer.setAnimationLoop>[0]);
    await renderer.xr.setSession(session);
    const viewerSpace = await session.requestReferenceSpace('viewer');
    source = await session.requestHitTestSource?.({ space: viewerSpace });

    const model =
      'rooms' in subject ? await plan(subject.url, renderer, subject) : await product(subject.url);
    if (over) return;
    const sized = new Group();
    sized.scale.setScalar(subject.scale);
    sized.add(model);
    anchor.add(sized);
    radius = new Box3().setFromObject(sized).getSize(new Vector3()).length() / 2;
    const { camera: shadow } = sun.shadow;
    shadow.left = shadow.bottom = -radius;
    shadow.right = shadow.top = radius;
    shadow.near = radius * 0.5;
    shadow.far = radius * 8;
    shadow.updateProjectionMatrix();
    // Folga da sombra proporcional ao tamanho: a caneca tem 10 cm e o apartamento, 10 m.
    sun.shadow.normalBias = radius * 0.004;
    loaded = true;
    aim();
    await ended;
    environment.dispose();
  } finally {
    await renderer.setAnimationLoop(null);
    renderer.dispose();
  }
}
