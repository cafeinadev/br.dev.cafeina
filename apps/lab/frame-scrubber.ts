// Lado da página do quadro a quadro (#205): cria o canvas, entrega o desenho ao worker e repassa a
// posição da rolagem. O canvas é novo a cada abertura, porque a transferência não tem volta.
import type { OpenMessage, ScrubberReport } from './frame-scrubber-worker';

export interface FrameScrubberOptions {
  /** Fica no lugar deste vídeo, com a mesma descrição. */
  video: HTMLVideoElement;
  /** O canvas recebeu o primeiro quadro e já está na página. */
  onFirstFrame: () => void;
  /** Não abriu ou falhou no meio: quem chamou troca de motor. */
  onError: (reason: string) => void;
}

export interface FrameScrubber {
  duration: () => number;
  show: (progress: number) => void;
  destroy: () => void;
}

export function openFrameScrubber(options: FrameScrubberOptions): FrameScrubber {
  const { video, onFirstFrame, onError } = options;
  const canvas = document.createElement('canvas');
  canvas.width = video.width;
  canvas.height = video.height;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', video.getAttribute('aria-label') ?? '');
  const offscreen = canvas.transferControlToOffscreen();
  const worker = new Worker(new URL('./frame-scrubber-worker.ts', import.meta.url), {
    type: 'module',
  });
  let duration = 0;

  const destroy = () => {
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    canvas.remove();
    video.hidden = false;
  };
  const fail = (reason: string) => {
    destroy();
    onError(reason);
  };

  worker.onmessage = ({ data }: MessageEvent<ScrubberReport>) => {
    if ('error' in data) return fail(data.error);
    if ('duration' in data) {
      duration = data.duration;
      return;
    }
    canvas.dataset.frame = String(data.frame);
    if (canvas.isConnected) return;
    video.after(canvas);
    video.hidden = true;
    onFirstFrame();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail('não foi possível ler os quadros');
  };

  const message: OpenMessage = {
    url: video.src,
    canvas: offscreen,
    displayWidth: Math.round(video.clientWidth * devicePixelRatio),
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
  };
  worker.postMessage(message, [offscreen]);

  return { duration: () => duration, show: (progress) => worker.postMessage(progress), destroy };
}
