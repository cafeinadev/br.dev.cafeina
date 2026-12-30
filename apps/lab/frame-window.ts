// Contas da janela de quadros do frame-scrubber (#205), sem DOM para rodar nos testes de scripts.
const MIB = 1024 * 1024;
const BYTES_PER_PIXEL = 4;
/** GOP atual e um vizinho de cada lado: o mínimo para virar o sentido sem esperar. */
export const MIN_GOPS = 3;
const MIN_WIDTH = 480;

export interface CacheLayout {
  width: number;
  height: number;
  gops: number;
}

/** Tamanho dos quadros e da janela que cabem no orçamento, ou `null` se nem o mínimo couber. */
export function planCache(
  source: { width: number; height: number },
  displayWidth: number,
  gopLength: number,
  budgetBytes: number,
): CacheLayout | null {
  const ratio = source.height / source.width;
  const minimum = Math.min(MIN_WIDTH, source.width);
  const affordable = Math.sqrt(budgetBytes / (MIN_GOPS * gopLength * BYTES_PER_PIXEL * ratio));
  if (affordable < minimum) return null;
  const wanted = Math.max(minimum, Math.min(source.width, displayWidth));
  const width = Math.floor(Math.min(wanted, affordable) / 2) * 2;
  const height = Math.round((width * ratio) / 2) * 2;
  const gopBytes = width * height * BYTES_PER_PIXEL * gopLength;
  return { width, height, gops: Math.max(MIN_GOPS, Math.floor(budgetBytes / gopBytes)) };
}

/** Ordem de decodificação: o GOP atual, um à frente, um atrás e o resto da janela à frente. */
export function gopWindow(current: number, direction: 1 | -1, size: number, total: number) {
  const order = [current, current + direction, current - direction];
  for (let step = 2; order.length < size; step += 1) order.push(current + direction * step);
  return order.slice(0, size).filter((gop) => gop >= 0 && gop < total);
}

export function frameBudget(deviceMemory: number | undefined): number {
  if (deviceMemory !== undefined && deviceMemory <= 2) return 0;
  return deviceMemory !== undefined && deviceMemory <= 4 ? 64 * MIB : 128 * MIB;
}
