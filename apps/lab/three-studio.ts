/**
 * A parte das cenas Three.js que a landing também usa: o estúdio de softboxes e a espera da GPU.
 * Fica separada do three-runtime para não levar junto o transcodificador de texturas.
 */
import {
  BackSide,
  BoxGeometry,
  Color,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  type WebGPURenderer,
} from 'three/webgpu';
// Mesmos painéis dos pôsteres do Blender: as faixas compridas desenham o brilho do esmalte.
import lights from './studio-lights.json';

/** Ilumina a cena com o estúdio de softboxes pré-filtrado (PMREM); devolve o gerador para descarte. */
export function studioEnvironment(
  renderer: WebGPURenderer,
  scene: Scene,
  intensity: number,
): PMREMGenerator {
  const pmrem = new PMREMGenerator(renderer);
  const room = new Scene();
  const walls = new BoxGeometry(16, 14, 16);
  const panel = new PlaneGeometry(1, 1);
  const materials: MeshBasicMaterial[] = [];
  const paint = (color: Color, side: typeof BackSide | typeof DoubleSide) => {
    const material = new MeshBasicMaterial({ color, side });
    materials.push(material);
    return material;
  };
  room.add(new Mesh(walls, paint(new Color().fromArray(lights.room), BackSide)));
  // Chão claro: devolve um pouco de luz por baixo, como um rebatedor.
  const floor = new Mesh(panel, paint(new Color().fromArray(lights.floor), DoubleSide));
  floor.scale.set(12, 12, 1);
  floor.position.y = -3;
  floor.rotation.x = -Math.PI / 2;
  room.add(floor);
  for (const { at, size, power, color } of lights.softboxes) {
    const box = new Mesh(panel, paint(new Color(color).multiplyScalar(power), DoubleSide));
    box.position.fromArray(at);
    box.scale.set(size[0]!, size[1]!, 1);
    box.lookAt(0, 0, 0);
    room.add(box);
  }
  scene.environment = pmrem.fromScene(room, 0.02).texture;
  scene.environmentIntensity = intensity;
  walls.dispose();
  panel.dispose();
  for (const material of materials) material.dispose();
  return pmrem;
}

/**
 * Espera a GPU terminar o que já foi enfileirado, sem travar a página. Mostrar o canvas antes disso
 * faria a primeira interação esperar pelo primeiro quadro.
 */
export async function gpuIdle(renderer: WebGPURenderer): Promise<void> {
  const backend = renderer.backend as unknown as {
    gl?: WebGL2RenderingContext;
    device?: { queue: { onSubmittedWorkDone(): Promise<void> } };
  };
  if (backend.device) return backend.device.queue.onSubmittedWorkDone();
  const { gl } = backend;
  const fence = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!gl || !fence) return;
  gl.flush();
  while (!gl.isContextLost() && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED) {
    await new Promise((resolve) => setTimeout(resolve, 16));
  }
  gl.deleteSync(fence);
}
