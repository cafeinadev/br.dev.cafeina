export interface LampScrollChapter {
  index: number;
  title: string;
  description: string;
  progress: number;
}

export interface LampScrollVideoOptions {
  signal: AbortSignal;
  stageEl: HTMLElement;
  trackEl: HTMLElement;
  pinEl: HTMLElement;
  videoEl: HTMLVideoElement;
  engineEl: HTMLElement;
  captionTitleEl: HTMLElement;
  captionTextEl: HTMLElement;
  timeEl: HTMLElement;
  chapterButtons: HTMLButtonElement[];
}

export interface LampScrollVideoHandle {
  destroy: () => void;
}

const LAMP_CHAPTERS: LampScrollChapter[] = [
  {
    index: 0,
    title: 'Silhueta',
    description: 'A luz lateral desenha o contorno inteiro da luminária sobre a mesa texturizada.',
    progress: 0,
  },
  {
    index: 1,
    title: 'Vidro âmbar',
    description:
      'A câmera aproxima a transparência curva do vidro âmbar e o difusor quente interno.',
    progress: 0.5,
  },
  {
    index: 2,
    title: 'Encaixe da base',
    description:
      'O foco repousa no encontro preciso entre o vidro âmbar e a base cilíndrica grafite.',
    progress: 0.96,
  },
];

function chapterIndexForProgress(progress: number): number {
  if (progress < 0.33) return 0;
  if (progress < 0.67) return 1;
  return 2;
}

/** O que a rolagem conduz: quadros do WebCodecs no canvas ou o `<video>` nativo. */
interface LampEngine {
  duration: () => number;
  show: (progress: number) => void;
  destroy: () => void;
}

/** Motor de reserva: busca por `currentTime`, uma de cada vez. */
function openNativeVideo(videoEl: HTMLVideoElement, onReady: () => void, onError: () => void) {
  let destroyed = false;
  let pendingTime: number | null = null;
  let seekRaf = 0;

  const flushSeek = () => {
    seekRaf = 0;
    if (destroyed || pendingTime === null) return;
    if (videoEl.readyState < 1) return;
    if (videoEl.seeking) return;

    const targetTime = pendingTime;
    pendingTime = null;
    if (Math.abs(videoEl.currentTime - targetTime) > 0.016) {
      videoEl.currentTime = targetTime;
    }
  };

  const onSeeked = () => {
    if (pendingTime !== null && !seekRaf) seekRaf = requestAnimationFrame(flushSeek);
  };

  videoEl.addEventListener('seeked', onSeeked);
  videoEl.addEventListener('loadedmetadata', onReady);
  videoEl.addEventListener('error', onError);
  if (videoEl.readyState < 1) videoEl.load();
  // Tocar e pausar destrava a decodificação de quadros nos celulares. Sem áudio e com playsinline,
  // o navegador aceita mesmo quando o motor principal falha depois do clique.
  void videoEl
    .play()
    .then(() => videoEl.pause())
    .catch(() => {
      /* Sem o destravamento, os metadados e a busca ainda funcionam. */
    });

  const engine: LampEngine = {
    duration: () => videoEl.duration,
    show: (progress) => {
      if (!Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
      const maxTime = Math.max(0, videoEl.duration - 0.04);
      pendingTime = Math.min(maxTime, Math.max(0, progress * maxTime));
      if (!seekRaf) seekRaf = requestAnimationFrame(flushSeek);
    },
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(seekRaf);
      videoEl.pause();
      videoEl.removeEventListener('seeked', onSeeked);
      videoEl.removeEventListener('loadedmetadata', onReady);
      videoEl.removeEventListener('error', onError);
    },
  };
  return engine;
}

export async function mountLampScrollVideo(
  options: LampScrollVideoOptions,
): Promise<LampScrollVideoHandle> {
  const {
    stageEl,
    trackEl,
    pinEl,
    videoEl,
    engineEl,
    captionTitleEl,
    captionTextEl,
    timeEl,
    chapterButtons,
  } = options;

  const [{ gsap }, { ScrollTrigger }] = await Promise.all([
    import('gsap'),
    import('gsap/ScrollTrigger'),
  ]);
  options.signal.throwIfAborted();
  gsap.registerPlugin(ScrollTrigger);

  let destroyed = false;
  let currentProgress = 0;
  let engine: LampEngine | undefined;
  let activeChapterIndex = -1;

  const formatSeconds = (seconds: number) => `${seconds.toFixed(1)} s`;

  const applyTimeReadout = (progress: number) => {
    const known = engine?.duration() ?? 0;
    const duration = Number.isFinite(known) && known > 0 ? known : 8;
    const current = Math.min(duration, Math.max(0, progress * duration));
    timeEl.textContent = `${formatSeconds(current)} / ${formatSeconds(duration)}`;
  };

  const applyChapter = (progress: number) => {
    const nextIndex = chapterIndexForProgress(progress);
    if (nextIndex === activeChapterIndex) return;
    activeChapterIndex = nextIndex;
    const chapter = LAMP_CHAPTERS[nextIndex] ?? LAMP_CHAPTERS[0];
    captionTitleEl.textContent = chapter.title;
    captionTextEl.textContent = chapter.description;

    chapterButtons.forEach((btn, idx) => {
      if (idx === nextIndex) {
        btn.setAttribute('aria-current', 'step');
      } else {
        btn.removeAttribute('aria-current');
      }
    });
  };

  const sync = () => {
    applyTimeReadout(currentProgress);
    engine?.show(currentProgress);
  };

  const useNativeVideo = (reason: string) => {
    if (destroyed) return;
    stageEl.dataset.engine = 'video';
    engineEl.textContent = `Motor: vídeo nativo (${reason}).`;
    engine = openNativeVideo(videoEl, sync, () => {
      engineEl.textContent = 'O filme não carregou. Os capítulos continuam em texto.';
    });
    sync();
  };

  // O palco já responde à rolagem com o pôster enquanto o motor é preparado.
  const chooseEngine = async () => {
    if (typeof VideoDecoder === 'undefined' || typeof OffscreenCanvas === 'undefined') {
      useNativeVideo('este navegador não tem VideoDecoder');
      return;
    }
    engineEl.textContent = 'Preparando os quadros do filme...';
    try {
      const { openFrameScrubber } = await import('./frame-scrubber');
      if (destroyed) return;
      engine = openFrameScrubber({
        video: videoEl,
        onFirstFrame: () => {
          stageEl.dataset.engine = 'webcodecs';
          engineEl.textContent = 'Motor: WebCodecs, quadro a quadro nos dois sentidos.';
        },
        onError: useNativeVideo,
      });
      sync();
    } catch {
      useNativeVideo('não foi possível ler os quadros');
    }
  };

  const st = ScrollTrigger.create({
    trigger: trackEl,
    pin: pinEl,
    start: 'top 24px',
    end: '+=220%',
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate: (self) => {
      currentProgress = self.progress;
      stageEl.style.setProperty('--lamp-progress', self.progress.toFixed(4));
      applyChapter(self.progress);
      sync();
    },
  });

  const chapterClickHandlers: Array<{ btn: HTMLButtonElement; handler: () => void }> = [];
  chapterButtons.forEach((btn, index) => {
    const chapter = LAMP_CHAPTERS[index];
    if (!chapter) return;
    const handler = () => {
      const targetScroll = st.start + (st.end - st.start) * chapter.progress;
      // O filme acompanha a rolagem suave até o capítulo; só a legenda se adianta.
      applyChapter(chapter.progress);
      window.scrollTo({ top: targetScroll, behavior: 'smooth' });
    };
    btn.addEventListener('click', handler);
    chapterClickHandlers.push({ btn, handler });
  });

  currentProgress = st.progress;
  applyChapter(st.progress);
  applyTimeReadout(st.progress);
  stageEl.style.setProperty('--lamp-progress', st.progress.toFixed(4));
  void chooseEngine();

  return {
    destroy: () => {
      destroyed = true;
      engine?.destroy();
      engine = undefined;
      st.kill();
      delete stageEl.dataset.engine;
      engineEl.textContent = '';
      chapterClickHandlers.forEach(({ btn, handler }) => {
        btn.removeEventListener('click', handler);
      });
      stageEl.style.removeProperty('--lamp-progress');
    },
  };
}
