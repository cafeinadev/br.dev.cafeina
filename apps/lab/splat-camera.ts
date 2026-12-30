/** Câmera em órbita e ordem de profundidade das manchas (#210), sem DOM: vale na página e no worker. */
export interface SplatOrbit {
  /** Graus: 0 é de frente, positivo gira para a direita. */
  azimuth: number;
  elevation: number;
  /** Distância até o alvo, em tamanhos do objeto. */
  distance: number;
  target: readonly [x: number, y: number, z: number];
}

export interface SplatFrame {
  /** Matriz de visão por colunas; a câmera olha para -Z. */
  view: Float32Array<ArrayBuffer>;
  /** Distância focal em pixels. */
  focal: number;
  width: number;
  height: number;
  /** 1 desenha as manchas no tamanho capturado; menos que isso mostra os centros. */
  size: number;
}

/** Campo de visão do menor lado do palco, em radianos. */
const FOV = 0.62;
/** Valores distintos da chave de profundidade: 16 bits, nos dois motores. */
export const KEY_MAX = 65535;

export function viewMatrix(orbit: SplatOrbit): Float32Array<ArrayBuffer> {
  const yaw = (orbit.azimuth * Math.PI) / 180;
  const pitch = (orbit.elevation * Math.PI) / 180;
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const right = [cy, 0, -sy];
  const up = [-sy * sp, cp, -cy * sp];
  const back = [sy * cp, sp, cy * cp];
  const [x, y, z] = orbit.target;
  const at = (axis: number[]) => -(axis[0]! * x + axis[1]! * y + axis[2]! * z);
  // prettier-ignore
  return new Float32Array([
    right[0]!, up[0]!, back[0]!, 0,
    right[1]!, up[1]!, back[1]!, 0,
    right[2]!, up[2]!, back[2]!, 0,
    at(right), at(up), at(back) - orbit.distance, 1,
  ]);
}

export const focalFor = (width: number, height: number) =>
  Math.min(width, height) / 2 / Math.tan(FOV / 2);

/** Linha de profundidade da matriz: distância = -(z · ponto) - w. */
export function depthRange(view: Float32Array, radius: number): { far: number; scale: number } {
  return { far: radius - view[14]!, scale: KEY_MAX / (2 * radius) };
}

/** Ordem de trás para a frente, por contagem (radix de 16 bits em dois passos). */
export function depthOrder(
  positions: Float32Array,
  view: Float32Array,
  radius: number,
): Uint32Array<ArrayBuffer> {
  const count = positions.length / 3;
  const { far, scale } = depthRange(view, radius);
  const keys = new Uint16Array(count);
  let order = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    const distance = -(
      view[2]! * positions[i * 3]! +
      view[6]! * positions[i * 3 + 1]! +
      view[10]! * positions[i * 3 + 2]! +
      view[14]!
    );
    keys[i] = Math.min(KEY_MAX, Math.max(0, (far - distance) * scale));
    order[i] = i;
  }
  for (const shift of [0, 8]) {
    const starts = new Uint32Array(257);
    for (let i = 0; i < count; i++) starts[((keys[i]! >> shift) & 255) + 1]!++;
    for (let d = 0; d < 256; d++) starts[d + 1]! += starts[d]!;
    const next = new Uint32Array(count);
    for (const index of order) next[starts[(keys[index]! >> shift) & 255]!++] = index;
    order = next;
  }
  return order;
}
