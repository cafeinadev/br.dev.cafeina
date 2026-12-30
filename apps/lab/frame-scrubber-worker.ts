// Quadro exato nos dois sentidos com WebCodecs (#205). O filme é baixado uma vez e lido pelo
// demuxer; o VideoDecoder decodifica um GOP por vez e os quadros ficam numa janela em volta da
// posição atual, com o próximo GOP do sentido da rolagem sempre à frente. Tudo roda neste worker:
// decodificar, converter e desenhar não disputam a thread que rola a página. Encerrar o worker
// libera o decodificador, o download e o cache.
//
// O cache guarda cópias em ImageBitmap, e não os VideoFrame: a fila de saída de um decodificador por
// hardware é curta, e segurar os quadros dela trava a decodificação.
import { frameBudget, gopWindow, planCache } from './frame-window';
import { demuxMp4, type Mp4VideoTrack } from './mp4-demux';

export interface OpenMessage {
  url: string;
  canvas: OffscreenCanvas;
  displayWidth: number;
  deviceMemory: number | undefined;
}
export type ScrubberReport = { duration: number } | { frame: number } | { error: string };

const report = (message: ScrubberReport) => postMessage(message);

/** Motivo legível para trocar de motor; as outras falhas não chegam à tela. */
class ScrubberError extends Error {}

async function openFrameScrubber(options: OpenMessage): Promise<(progress: number) => void> {
  const { canvas } = options;
  const budget = frameBudget(options.deviceMemory);
  if (budget === 0) throw new ScrubberError('memória restrita');

  const response = await fetch(options.url).catch(() => undefined);
  if (!response?.ok) throw new ScrubberError('filme indisponível');
  const file = await response.arrayBuffer();
  const track: Mp4VideoTrack = demuxMp4(file);
  const { samples } = track;
  const config: VideoDecoderConfig = {
    codec: track.codec,
    codedWidth: track.width,
    codedHeight: track.height,
    description: track.description,
  };
  const support = await VideoDecoder.isConfigSupported(config);
  if (!support.supported) throw new ScrubberError('codec sem suporte');

  // GOPs em ordem de decodificação; o índice do quadro segue a ordem de apresentação.
  const starts = samples.flatMap((sample, i) => (sample.key ? [i] : []));
  const gops = starts.map((start, g) => samples.slice(start, starts[g + 1] ?? samples.length));
  const timeline = samples.map(({ timestamp }) => timestamp).sort((a, b) => a - b);
  const indexOf = new Map(timeline.map((timestamp, index) => [timestamp, index]));
  const gopOf: number[] = [];
  gops.forEach((gop, g) => {
    for (const { timestamp } of gop) gopOf[indexOf.get(timestamp) ?? 0] = g;
  });
  const longest = Math.max(...gops.map((gop) => gop.length));
  const layout = planCache(track, options.displayWidth, longest, budget);
  if (!layout) throw new ScrubberError('memória restrita');

  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new ScrubberError('canvas indisponível');
  canvas.width = layout.width;
  canvas.height = layout.height;

  const cache = new Map<number, ImageBitmap>();
  const ready = new Set<number>();
  let wanted: number[] = [];
  let decoder: VideoDecoder | undefined;
  /** Muda a cada interrupção; o que chega de uma decodificação antiga é descartado. */
  let epoch = 0;
  let decoding = -1;
  let copies: Promise<void>[] = [];
  let target = 0;
  let painted = -1;
  let direction: 1 | -1 = 1;
  let raf = 0;
  let failed = false;

  const fail = () => {
    if (failed) return;
    failed = true;
    stopDecoder();
    report({ error: 'a decodificação falhou' });
  };

  const stopDecoder = () => {
    epoch += 1;
    decoding = -1;
    copies = [];
    if (decoder && decoder.state !== 'closed') decoder.close();
    decoder = undefined;
  };

  const paint = () => {
    raf = 0;
    // Enquanto o quadro exato não chega, mostra o mais próximo que já existe.
    let best = -1;
    if (cache.has(target)) best = target;
    else
      for (const index of cache.keys())
        if (best < 0 || Math.abs(index - target) < Math.abs(best - target)) best = index;
    if (best < 0 || best === painted) return;
    const bitmap = cache.get(best);
    if (!bitmap) return;
    context.drawImage(bitmap, 0, 0);
    painted = best;
    report({ frame: best });
  };

  const requestPaint = () => {
    if (!raf) raf = requestAnimationFrame(paint);
  };

  const keep = async (frame: VideoFrame, run: number) => {
    try {
      const index = indexOf.get(frame.timestamp);
      if (run !== epoch || index === undefined) return;
      const bitmap = await createImageBitmap(frame, {
        resizeWidth: layout.width,
        resizeHeight: layout.height,
        resizeQuality: 'medium',
      });
      if (run !== epoch) {
        bitmap.close();
        return;
      }
      cache.get(index)?.close();
      cache.set(index, bitmap);
      requestPaint();
    } finally {
      frame.close();
    }
  };

  const createDecoder = () => {
    const run = epoch;
    const created = new VideoDecoder({
      output: (frame) => {
        const copy = keep(frame, run);
        // Quem espera é o pump; se a decodificação foi interrompida, ninguém mais observa a cópia.
        copy.catch(() => undefined);
        copies.push(copy);
      },
      error: (error) => {
        if (run !== epoch) return;
        // O navegador recolhe decodificadores parados (aba em segundo plano). O próximo pedido abre
        // outro; os quadros que já estão no cache continuam valendo.
        if (error.name === 'QuotaExceededError') stopDecoder();
        else fail();
      },
    });
    created.configure(config);
    return created;
  };

  const pump = async (): Promise<void> => {
    if (failed || decoding >= 0) return;
    const next = wanted.find((gop) => !ready.has(gop));
    const chunks = next === undefined ? undefined : gops[next];
    if (next === undefined || !chunks) return;
    decoding = next;
    const run = epoch;
    try {
      decoder ??= createDecoder();
      for (const { offset, size, timestamp, duration, key } of chunks) {
        decoder.decode(
          new EncodedVideoChunk({
            type: key ? 'key' : 'delta',
            timestamp,
            duration,
            data: new Uint8Array(file, offset, size),
          }),
        );
      }
      await decoder.flush();
      await Promise.all(copies);
    } catch {
      // Uma interrupção também rejeita o flush; só a decodificação vigente conta como falha.
      if (run === epoch) fail();
      return;
    }
    if (run !== epoch) return;
    copies = [];
    decoding = -1;
    ready.add(next);
    trim();
    void pump();
  };

  const trim = () => {
    const window = new Set(wanted);
    for (const gop of ready) if (!window.has(gop)) ready.delete(gop);
    for (const [index, bitmap] of cache) {
      const gop = gopOf[index] ?? -1;
      if (window.has(gop)) continue;
      bitmap.close();
      cache.delete(index);
    }
  };

  const gopCount = layout.gops;
  report({ duration: track.duration });
  return (progress) => {
    if (failed) return;
    const last = timeline.length - 1;
    const next = Math.round(Math.min(1, Math.max(0, progress)) * last);
    if (next !== target) direction = next > target ? 1 : -1;
    target = next;
    wanted = gopWindow(gopOf[target] ?? 0, direction, gopCount, gops.length);
    trim();
    // Um salto longe do GOP em andamento não espera por ele.
    if (decoding >= 0 && !wanted.includes(decoding)) stopDecoder();
    requestPaint();
    void pump();
  };
}

let show: ((progress: number) => void) | undefined;
let progress = 0;

self.onmessage = ({ data }: MessageEvent<OpenMessage | number>) => {
  if (typeof data === 'number') {
    progress = data;
    show?.(data);
    return;
  }
  openFrameScrubber(data).then(
    (opened) => {
      show = opened;
      show(progress);
    },
    (error: unknown) =>
      report({
        error: error instanceof ScrubberError ? error.message : 'não foi possível ler os quadros',
      }),
  );
};
