/** Abre o CSDF de scripts/blender/redoma.py: soma os resíduos do preditor nos três eixos. */
export async function decodeField(source: ArrayBuffer): Promise<{
  size: number;
  channels: Float32Array[];
}> {
  const head = new Uint8Array(source, 0, 2);
  // Um servidor pode já ter aberto o gzip no caminho.
  const packed = head[0] === 0x1f && head[1] === 0x8b;
  const buffer = packed
    ? await new Response(
        new Blob([source]).stream().pipeThrough(new DecompressionStream('gzip')),
      ).arrayBuffer()
    : source;
  const view = new DataView(buffer);
  if (view.getUint32(0, false) !== 0x43534446) throw new Error('campo de distância inválido');
  const n = view.getUint16(4, true);
  const count = view.getUint16(6, true);
  const step = view.getFloat32(8, true);
  const cells = n * n * n;
  if (buffer.byteLength !== 12 + count * cells * 2) throw new Error('campo de distância truncado');
  const channels = Array.from({ length: count }, (_, c) => {
    const low = new Uint8Array(buffer, 12 + c * cells * 2, cells);
    const high = new Uint8Array(buffer, 12 + c * cells * 2 + cells, cells);
    const q = new Int32Array(cells);
    for (let i = 0; i < cells; i++) {
      const z = low[i]! | (high[i]! << 8);
      q[i] = z & 1 ? -(z + 1) / 2 : z / 2;
    }
    for (const stride of [1, n, n * n]) {
      for (let i = 0; i < cells; i++) {
        if (Math.floor(i / stride) % n) q[i]! += q[i - stride]!;
      }
    }
    return Float32Array.from(q, (v) => v * step);
  });
  return { size: n, channels };
}
