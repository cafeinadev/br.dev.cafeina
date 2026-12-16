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

export async function mountLampScrollVideo(
  options: LampScrollVideoOptions,
): Promise<LampScrollVideoHandle> {
  const {
    stageEl,
    trackEl,
    pinEl,
    videoEl,
    captionTitleEl,
    captionTextEl,
    timeEl,
    chapterButtons,
  } = options;

  // Unlock mobile video frame decoding inside the user's opt-in gesture if possible.
  if (videoEl.readyState < 1) {
    videoEl.load();
  }
  try {
    const playAttempt = videoEl.play();
    if (playAttempt && typeof playAttempt.then === 'function') {
      void playAttempt
        .then(() => {
          videoEl.pause();
        })
        .catch(() => {
          /* Decoding unlock not required or blocked; metadata/seek fallback handles it. */
        });
    }
  } catch {
    /* Ignore synchronous play errors */
  }

  const [{ gsap }, { ScrollTrigger }] = await Promise.all([
    import('gsap'),
    import('gsap/ScrollTrigger'),
  ]);
  options.signal.throwIfAborted();
  gsap.registerPlugin(ScrollTrigger);

  let destroyed = false;
  let currentProgress = 0;
  let pendingTime: number | null = null;
  let seekRaf = 0;
  let activeChapterIndex = -1;

  const formatSeconds = (seconds: number) => `${seconds.toFixed(1)} s`;

  const applyTimeReadout = (progress: number) => {
    const duration =
      Number.isFinite(videoEl.duration) && videoEl.duration > 0 ? videoEl.duration : 8;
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

  const scheduleSeek = (progress: number) => {
    if (!Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
    const maxTime = Math.max(0, videoEl.duration - 0.04);
    pendingTime = Math.min(maxTime, Math.max(0, progress * maxTime));
    if (!seekRaf) {
      seekRaf = requestAnimationFrame(flushSeek);
    }
  };

  const onSeeked = () => {
    if (pendingTime !== null && !seekRaf) {
      seekRaf = requestAnimationFrame(flushSeek);
    }
  };

  const onLoadedMetadata = () => {
    applyTimeReadout(currentProgress);
    scheduleSeek(currentProgress);
    ScrollTrigger.refresh();
  };

  videoEl.addEventListener('seeked', onSeeked);
  videoEl.addEventListener('loadedmetadata', onLoadedMetadata);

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
      applyTimeReadout(self.progress);
      scheduleSeek(self.progress);
    },
  });

  const chapterClickHandlers: Array<{ btn: HTMLButtonElement; handler: () => void }> = [];
  chapterButtons.forEach((btn, index) => {
    const chapter = LAMP_CHAPTERS[index];
    if (!chapter) return;
    const handler = () => {
      const targetScroll = st.start + (st.end - st.start) * chapter.progress;
      currentProgress = chapter.progress;
      stageEl.style.setProperty('--lamp-progress', chapter.progress.toFixed(4));
      applyChapter(chapter.progress);
      applyTimeReadout(chapter.progress);
      scheduleSeek(chapter.progress);
      window.scrollTo({ top: targetScroll, behavior: 'smooth' });
    };
    btn.addEventListener('click', handler);
    chapterClickHandlers.push({ btn, handler });
  });

  currentProgress = st.progress;
  scheduleSeek(currentProgress);
  applyChapter(st.progress);
  applyTimeReadout(st.progress);
  stageEl.style.setProperty('--lamp-progress', st.progress.toFixed(4));

  return {
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(seekRaf);
      seekRaf = 0;
      pendingTime = null;
      st.kill();
      videoEl.pause();
      videoEl.removeEventListener('seeked', onSeeked);
      videoEl.removeEventListener('loadedmetadata', onLoadedMetadata);
      chapterClickHandlers.forEach(({ btn, handler }) => {
        btn.removeEventListener('click', handler);
      });
      stageEl.style.removeProperty('--lamp-progress');
    },
  };
}
