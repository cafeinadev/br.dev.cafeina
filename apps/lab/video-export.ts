// Exportação de vídeo no navegador (#208). O tempo é o número do quadro, nunca o relógio: cada
// quadro é desenhado, codificado em H.264 pelo VideoEncoder e guardado, por mais lenta que esteja a
// tela. Sem codificador H.264, o MediaRecorder grava o mesmo desenho em tempo real.
import { muxMp4, type MuxSample } from './mp4-mux';

export const FPS = 60;

export interface Clip {
  width: number;
  height: number;
  /** Quantidade de quadros a 60 fps. */
  frames: number;
  draw: (context: CanvasRenderingContext2D, frame: number) => void;
}

export interface VideoFile {
  blob: Blob;
  extension: 'mp4' | 'webm';
  codec: string;
}

// High, Main e Baseline no nível 4.2, que cobre 1080 × 1920 a 60 fps.
const H264 = ['avc1.64002a', 'avc1.4d002a', 'avc1.42002a'];
// O Safari só grava MP4; nos outros, WebM.
const RECORDER_TYPES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4',
];
const MICROSECONDS = 1_000_000;
const MAX_QUEUE = 6;

const bitrateOf = ({ width, height }: Clip) => Math.round(width * height * FPS * 0.08);

/** Curva CSS avaliada pelo próprio navegador, para o vídeo usar os mesmos tokens de movimento. */
export function createEasing(css: string): (progress: number) => number {
  const effect = new KeyframeEffect(null, null, { duration: 1000, easing: css, fill: 'both' });
  const animation = new Animation(effect);
  animation.pause();
  return (progress) => {
    animation.currentTime = Math.min(1, Math.max(0, progress)) * 1000;
    return effect.getComputedTiming().progress ?? 0;
  };
}

/** O canvas não espera a fonte: sem isto, os primeiros quadros sairiam em Arial. */
export const loadBrandFonts = () =>
  Promise.all(['400', '600', '800'].map((weight) => document.fonts.load(`${weight} 32px Friends`)));

/** Devolve a vez à página sem depender de timers, que ficam lentos com a aba em segundo plano. */
const yieldToPage = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

function createCanvas({ width, height }: Clip) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Canvas 2D indisponível.');
  return { canvas, context };
}

async function findH264(clip: Clip): Promise<VideoEncoderConfig | undefined> {
  if (!('VideoEncoder' in window)) return undefined;
  for (const codec of H264) {
    const config: VideoEncoderConfig = {
      codec,
      width: clip.width,
      height: clip.height,
      framerate: FPS,
      bitrate: bitrateOf(clip),
      // `quality` nunca descarta quadros; `realtime` pode.
      latencyMode: 'quality',
      avc: { format: 'avc' },
    };
    const support = await VideoEncoder.isConfigSupported(config).catch(() => undefined);
    if (support?.supported) return config;
  }
  return undefined;
}

async function encodeMp4(
  clip: Clip,
  config: VideoEncoderConfig,
  onProgress: (progress: number) => void,
): Promise<VideoFile> {
  const { canvas, context } = createCanvas(clip);
  const samples: MuxSample[] = [];
  let decoderConfig: VideoDecoderConfig | undefined;
  let failure: DOMException | undefined;
  let wake: (() => void) | undefined;
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      decoderConfig ??= metadata?.decoderConfig;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, timestamp: chunk.timestamp, key: chunk.type === 'key' });
    },
    error: (error) => {
      failure = error;
      wake?.();
    },
  });
  encoder.ondequeue = () => wake?.();

  try {
    encoder.configure(config);
    let yieldedAt = performance.now();
    for (let frame = 0; frame < clip.frames; frame += 1) {
      while (!failure && encoder.encodeQueueSize > MAX_QUEUE)
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      if (failure) throw failure;
      clip.draw(context, frame);
      const picture = new VideoFrame(canvas, {
        timestamp: Math.round((frame * MICROSECONDS) / FPS),
        duration: Math.round(MICROSECONDS / FPS),
      });
      encoder.encode(picture, { keyFrame: frame % FPS === 0 });
      picture.close();
      onProgress((frame + 1) / clip.frames);
      if (performance.now() - yieldedAt > 12) {
        await yieldToPage();
        yieldedAt = performance.now();
      }
    }
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }

  const description = decoderConfig?.description;
  if (!description || samples.length !== clip.frames) throw new Error('Codificação incompleta.');
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description);
  const file = muxMp4({
    width: clip.width,
    height: clip.height,
    fps: FPS,
    description: bytes,
    colorSpace: decoderConfig?.colorSpace,
    samples,
  });
  return {
    blob: new Blob([file], { type: 'video/mp4' }),
    extension: 'mp4',
    codec: decoderConfig?.codec ?? config.codec,
  };
}

async function recordVideo(
  clip: Clip,
  mimeType: string,
  onProgress: (progress: number) => void,
): Promise<VideoFile> {
  const { canvas, context } = createCanvas(clip);
  clip.draw(context, 0);
  const stream = canvas.captureStream(FPS);
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrateOf(clip) });
  const parts: Blob[] = [];
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error('A gravação falhou.'));
  });
  recorder.start();
  const start = performance.now();
  // A gravação segue o relógio: um atraso pula quadros, mas não muda a duração da peça.
  await new Promise<void>((resolve) => {
    const tick = () => {
      const frame = Math.floor(((performance.now() - start) * FPS) / 1000);
      clip.draw(context, Math.min(frame, clip.frames - 1));
      onProgress(Math.min(1, (frame + 1) / clip.frames));
      if (frame >= clip.frames) resolve();
      else requestAnimationFrame(tick);
    };
    tick();
  });
  recorder.stop();
  await stopped;
  for (const track of stream.getTracks()) track.stop();
  const [type = mimeType, codec = ''] = mimeType.split(';codecs=');
  return {
    blob: new Blob(parts, { type }),
    extension: type === 'video/mp4' ? 'mp4' : 'webm',
    codec,
  };
}

/** `undefined` quando o navegador não tem nenhum dos dois caminhos. */
async function encodeClip(
  clip: Clip,
  onProgress: (progress: number) => void,
  onRecording: () => void,
): Promise<VideoFile | undefined> {
  const config = await findH264(clip);
  if (config) {
    try {
      return await encodeMp4(clip, config, onProgress);
    } catch {
      // Um codificador que se diz disponível e falha no meio também cai para a gravação.
    }
  }
  const mimeType =
    'MediaRecorder' in window && 'captureStream' in HTMLCanvasElement.prototype
      ? RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
      : undefined;
  if (!mimeType) return undefined;
  onRecording();
  return recordVideo(clip, mimeType, onProgress);
}

export interface VideoInfo {
  file: string;
  container: string;
  codec: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  frames: number;
  bytes: number;
}

const running = new WeakSet<HTMLElement>();

/** Codifica, baixa e conta o andamento no status. Um segundo clique durante a exportação não faz nada. */
export async function exportClip(options: {
  button: HTMLButtonElement;
  status: HTMLElement | null;
  /** Nome do arquivo, sem extensão. */
  name: string;
  createClip: () => Clip;
}): Promise<VideoInfo | undefined> {
  const { button, status, name } = options;
  if (running.has(button)) return undefined;
  running.add(button);
  // `aria-disabled`, e não `disabled`, para o foco do teclado continuar no botão.
  button.setAttribute('aria-disabled', 'true');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };

  try {
    await loadBrandFonts();
    const clip = options.createClip();
    const seconds = clip.frames / FPS;
    let verb = 'Gerando o vídeo';
    let quarter = 0;
    say(`${verb}: ${clip.frames} quadros a ${FPS} fps.`);
    const video = await encodeClip(
      clip,
      (progress) => {
        const next = Math.floor(progress * 4);
        if (next === quarter || next === 4) return;
        quarter = next;
        say(`${verb}: ${quarter * 25}%.`);
      },
      () => {
        verb = 'Gravando em tempo real';
        quarter = 0;
        say(`Este navegador não codifica H.264. ${verb}, por ${seconds} s.`);
      },
    );
    if (!video) {
      say('Este navegador não gera vídeo. Use o Chrome, o Edge ou o Safari atualizados.');
      return undefined;
    }

    const file = `${name}.${video.extension}`;
    const url = URL.createObjectURL(video.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);

    const size = (video.blob.size / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    say(
      `Vídeo ${video.extension.toUpperCase()} baixado: ${clip.width} × ${clip.height}, ${FPS} fps, ${seconds.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s, ${size} MB.`,
    );
    return {
      file,
      container: video.extension,
      codec: video.codec,
      width: clip.width,
      height: clip.height,
      fps: FPS,
      durationSeconds: Number(seconds.toFixed(3)),
      frames: clip.frames,
      bytes: video.blob.size,
    };
  } catch {
    say('Não foi possível gerar o vídeo. Tente de novo.');
    return undefined;
  } finally {
    running.delete(button);
    button.removeAttribute('aria-disabled');
  }
}
