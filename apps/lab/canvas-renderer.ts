/** O DOM envia só o estado de entrada ao mudar. Cada motor controla seu próprio relógio. */
export interface Viewport {
  width: number;
  height: number;
  ratio: number;
  visible: boolean;
}

export type Renderer<State> = (state: State & Viewport) => void;
type Report = { ready: string } | { fps: number } | { error: string };
type Start<State> = (
  canvas: HTMLCanvasElement | OffscreenCanvas,
  report: (result: Report) => void,
) => Promise<Renderer<State>>;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Entrada dos workers dedicados. Não há mensagens de animação nem cópia de pixels. */
export function runWorker<State>(start: Start<State>) {
  self.onmessage = async ({ data }: MessageEvent<OffscreenCanvas>) => {
    try {
      if (typeof requestAnimationFrame !== 'function') throw new Error('Worker sem animação');
      const update = await start(data, (result) => postMessage(result));
      self.onmessage = ({ data }) => update(data);
    } catch (error) {
      postMessage({ error: reason(error) });
    }
  };
}

export function mountRenderer<State extends object>(
  stage: HTMLElement,
  state: State,
  createWorker: () => Worker,
  startMain: Start<State>,
  report: (result: Report) => void,
) {
  let canvas = stage.querySelector('canvas')!;
  let send: Renderer<State> | undefined;
  let worker: Worker | undefined;
  let inView = false;
  let pending = 0;
  const sync = () => {
    if (pending) cancelAnimationFrame(pending);
    pending = 0;
    send?.({
      ...state,
      width: stage.clientWidth,
      height: stage.clientHeight,
      ratio: Math.min(devicePixelRatio || 1, 2),
      visible: inView && !document.hidden,
    });
  };
  const queue = () => {
    if (!pending) pending = requestAnimationFrame(sync);
  };
  new ResizeObserver(queue).observe(stage);
  new IntersectionObserver((entries) => {
    inView = entries.at(-1)!.isIntersecting;
    sync();
  }).observe(stage);
  document.addEventListener('visibilitychange', sync);

  const receive = (result: Report) => {
    if ('error' in result) {
      if (worker) {
        void fallback();
        return;
      }
      send = undefined;
      canvas.dataset.renderer = 'static';
      canvas.hidden = true;
    } else if ('ready' in result) {
      canvas.dataset.renderer = worker ? 'worker' : 'main';
      canvas.hidden = false;
    }
    report(result);
  };

  const fallback = async () => {
    send = undefined;
    if (worker) {
      worker.terminate();
      worker = undefined;
      // A transferência é irreversível. Os listeners ficam no palco, que não muda.
      const replacement = canvas.cloneNode(true) as HTMLCanvasElement;
      delete replacement.dataset.renderer;
      const focused = document.activeElement === canvas;
      canvas.replaceWith(replacement);
      canvas = replacement;
      if (focused) canvas.focus({ preventScroll: true });
    }
    try {
      send = await startMain(canvas, receive);
      sync();
    } catch (error) {
      receive({ error: reason(error) });
    }
  };

  try {
    if (typeof OffscreenCanvas === 'undefined' || !canvas.transferControlToOffscreen)
      throw new Error('OffscreenCanvas indisponível');
    const dedicated = createWorker();
    worker = dedicated;
    dedicated.onmessage = ({ data }: MessageEvent<Report>) => {
      if (worker !== dedicated) return;
      if ('ready' in data) {
        send = (input) => dedicated.postMessage(input);
      }
      receive(data);
      if ('ready' in data) sync();
    };
    dedicated.onerror = (event) => {
      event.preventDefault();
      if (worker === dedicated) void fallback();
    };
    const offscreen = canvas.transferControlToOffscreen();
    dedicated.postMessage(offscreen, [offscreen]);
  } catch {
    void fallback();
  }
  return { sync, queue };
}
