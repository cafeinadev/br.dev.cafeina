export function mountProductStudio(section: HTMLElement): void {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const maskStage = section.querySelector<HTMLElement>('#lamp-mask-stage');
  const maskVideo = section.querySelector<HTMLVideoElement>('#lamp-mask-video');
  const maskToggle = section.querySelector<HTMLButtonElement>('#lamp-mask-toggle');
  const manualStatus = section.querySelector<HTMLElement>('#lamp-manual-status');
  const chapterReadout = section.querySelector<HTMLElement>('#lamp-chapter-readout');
  const jumpButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-lamp-jump]'));

  const lampDefaultVideo = section.querySelector<HTMLVideoElement>('#lamp-default-video');
  const lampToggle = section.querySelector<HTMLButtonElement>('#lamp-scroll-toggle');
  const lampStage = section.querySelector<HTMLElement>('#lamp-scroll-stage');
  const lampTrack = section.querySelector<HTMLElement>('#lamp-scroll-track');
  const lampPin = section.querySelector<HTMLElement>('#lamp-scroll-pin');
  const lampVideo = section.querySelector<HTMLVideoElement>('#lamp-scroll-video');
  const lampEngine = section.querySelector<HTMLElement>('#lamp-scroll-engine');
  const lampCaptionTitle = section.querySelector<HTMLElement>('#lamp-scroll-caption-title');
  const lampCaptionText = section.querySelector<HTMLElement>('#lamp-scroll-caption-text');
  const lampTime = section.querySelector<HTMLElement>('#lamp-scroll-time');
  const lampStatus = section.querySelector<HTMLElement>('#lamp-scroll-status');

  const openDialogBtn = section.querySelector<HTMLButtonElement>('#lamp-open-dialog');
  const dialog = section.querySelector<HTMLDialogElement>('#lamp-product-dialog');
  const closeDialogBtn = section.querySelector<HTMLButtonElement>('[data-lamp-dialog-close]');

  const syncMaskUi = (active: boolean) => {
    const enabled = active && !reducedMotion.matches;
    if (maskStage) {
      maskStage.dataset.videoActive = String(enabled);
    }
    if (maskToggle) {
      maskToggle.disabled = reducedMotion.matches;
      maskToggle.setAttribute('aria-pressed', String(enabled));
      maskToggle.textContent = enabled ? 'Pausar vídeo na máscara' : 'Ativar vídeo na máscara';
    }
  };

  if (maskToggle && maskVideo && maskStage) {
    const warmMaskVideo = () => {
      if (reducedMotion.matches || maskToggle.dataset.warmed === 'true') return;
      if (maskVideo.preload === 'none') {
        maskVideo.preload = 'metadata';
        maskVideo.load();
      }
      maskToggle.dataset.warmed = 'true';
    };

    for (const evName of ['pointerenter', 'focusin', 'touchstart'] as const) {
      maskToggle.addEventListener(evName, warmMaskVideo, { once: true, passive: true });
    }

    maskToggle.addEventListener('click', () => {
      if (reducedMotion.matches) return;
      if (!maskVideo.paused) {
        maskVideo.pause();
        syncMaskUi(false);
        if (manualStatus) {
          manualStatus.textContent = 'Máscara pausada em quadro estático.';
        }
        return;
      }
      warmMaskVideo();
      syncMaskUi(true);
      void maskVideo
        .play()
        .then(() => {
          if (manualStatus) {
            manualStatus.textContent = 'Vídeo reproduzindo dentro do estêncil tipográfico.';
          }
        })
        .catch(() => {
          syncMaskUi(false);
          if (manualStatus) {
            manualStatus.textContent = 'Não foi possível reproduzir o vídeo da máscara.';
          }
        });
    });

    maskVideo.addEventListener('pause', () => {
      syncMaskUi(false);
    });

    maskVideo.addEventListener('error', () => {
      syncMaskUi(false);
    });

    // Fora da viewport a máscara volta ao quadro estático: não depende da heurística do
    // navegador para vídeos mudos e poupa CPU e bateria. A cada play o alvo é observado de
    // novo, para que a primeira medição reflita a posição atual mesmo que a rolagem tenha
    // entrado e saído antes de qualquer cálculo de interseção.
    if ('IntersectionObserver' in window) {
      const visibility = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting) && !maskVideo.paused) {
            maskVideo.pause();
          }
        },
        { threshold: 0 },
      );
      maskVideo.addEventListener('play', () => {
        visibility.unobserve(maskStage);
        visibility.observe(maskStage);
      });
    }
  }

  const chapterLabels = [
    '01 · Silhueta — 0.0 s',
    '02 · Vidro âmbar — 4.0 s',
    '03 · Encaixe da base — 7.4 s',
  ];

  const syncChapterUi = (index: number) => {
    jumpButtons.forEach((btn, idx) => {
      btn.setAttribute('aria-pressed', String(idx === index));
    });
    if (chapterReadout) {
      chapterReadout.textContent = chapterLabels[index] ?? chapterLabels[0];
    }
  };

  if (lampDefaultVideo && jumpButtons.length > 0) {
    jumpButtons.forEach((btn) => {
      btn.disabled = false;
      btn.addEventListener('click', () => {
        const index = Number(btn.dataset.lampJump ?? '0');
        const target = Number(btn.dataset.lampTime ?? '0');
        syncChapterUi(index);

        const applySeek = () => {
          const duration =
            Number.isFinite(lampDefaultVideo.duration) && lampDefaultVideo.duration > 0
              ? lampDefaultVideo.duration
              : 8;
          lampDefaultVideo.currentTime = Math.min(Math.max(0, target), Math.max(0, duration - 0.1));
        };

        if (lampDefaultVideo.readyState >= 1) {
          applySeek();
        } else {
          lampDefaultVideo.preload = 'metadata';
          lampDefaultVideo.addEventListener('loadedmetadata', applySeek, { once: true });
          lampDefaultVideo.load();
        }

        if (manualStatus) {
          manualStatus.textContent = `Enquadramento selecionado: ${chapterLabels[index] ?? chapterLabels[0]}.`;
        }
      });
    });

    const syncFromVideoTime = () => {
      const t = lampDefaultVideo.currentTime;
      const index = t < 2.6 ? 0 : t < 6 ? 1 : 2;
      syncChapterUi(index);
    };

    lampDefaultVideo.addEventListener('timeupdate', syncFromVideoTime);
    lampDefaultVideo.addEventListener('seeked', syncFromVideoTime);
  }

  let activeScrollHandle: { destroy: () => void } | undefined;
  let pendingScroll: AbortController | undefined;

  if (
    lampToggle &&
    lampStage &&
    lampTrack &&
    lampPin &&
    lampVideo &&
    lampEngine &&
    lampCaptionTitle &&
    lampCaptionText &&
    lampTime &&
    lampStatus
  ) {
    const chapterButtons = Array.from(
      lampStage.querySelectorAll<HTMLButtonElement>('[data-lamp-chapter]'),
    );

    const deactivateLampScroll = () => {
      pendingScroll?.abort();
      activeScrollHandle?.destroy();
      activeScrollHandle = undefined;
      lampStage.hidden = true;
      lampToggle.setAttribute('aria-pressed', 'false');
      lampToggle.textContent = 'Explorar pela rolagem';
    };

    const syncLampPolicy = () => {
      if (reducedMotion.matches) {
        deactivateLampScroll();
        lampToggle.disabled = true;
        lampStatus.textContent =
          'Movimento reduzido ativo. Use os saltos por capítulo no player manual e as duas fotografias de referência.';
        return;
      }
      lampToggle.disabled = false;
      if (!activeScrollHandle) {
        lampStatus.textContent =
          'Player manual ativo. Use os capítulos acima ou ative Explorar pela rolagem para conduzir o filme.';
      }
    };

    lampToggle.addEventListener('click', async () => {
      if (pendingScroll || reducedMotion.matches) return;
      if (activeScrollHandle) {
        deactivateLampScroll();
        lampStatus.textContent = 'Modo de rolagem encerrado. Player manual disponível acima.';
        return;
      }

      const activation = new AbortController();
      pendingScroll = activation;
      lampToggle.disabled = true;
      lampStatus.textContent = 'Carregando GSAP + ScrollTrigger...';

      try {
        lampDefaultVideo?.pause();
        maskVideo?.pause();
        lampStage.hidden = false;
        const { mountLampScrollVideo } = await import('./scroll-video');
        if (activation.signal.aborted) return;
        activeScrollHandle = await mountLampScrollVideo({
          signal: activation.signal,
          stageEl: lampStage,
          trackEl: lampTrack,
          pinEl: lampPin,
          videoEl: lampVideo,
          engineEl: lampEngine,
          captionTitleEl: lampCaptionTitle,
          captionTextEl: lampCaptionText,
          timeEl: lampTime,
          chapterButtons,
        });
        lampToggle.setAttribute('aria-pressed', 'true');
        lampToggle.textContent = 'Sair da rolagem';
        lampStatus.textContent =
          'Modo rolagem ativo. Role para conduzir o filme ou use os três capítulos no teclado.';
        lampStage.scrollIntoView({ behavior: 'instant', block: 'start' });
        chapterButtons[0]?.focus({ preventScroll: true });
      } catch {
        if (activation.signal.aborted) return;
        deactivateLampScroll();
        lampStatus.textContent =
          'Não foi possível iniciar o modo de rolagem. O player manual continua disponível.';
      } finally {
        pendingScroll = undefined;
        lampToggle.disabled = reducedMotion.matches;
      }
    });

    lampStage.querySelector('#lamp-scroll-exit')?.addEventListener('click', () => {
      deactivateLampScroll();
      lampStatus.textContent = 'Modo de rolagem encerrado. Player manual disponível acima.';
      lampToggle.scrollIntoView({ behavior: 'instant', block: 'center' });
      lampToggle.focus({ preventScroll: true });
    });

    reducedMotion.addEventListener('change', syncLampPolicy);
    syncLampPolicy();
  }

  openDialogBtn?.addEventListener('click', () => {
    if (dialog && !dialog.open) dialog.showModal();
  });
  closeDialogBtn?.addEventListener('click', () => dialog?.close());
  dialog?.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });

  const syncReducedMotion = () => {
    if (reducedMotion.matches) {
      maskVideo?.pause();
      syncMaskUi(false);
    } else {
      syncMaskUi(Boolean(maskVideo && !maskVideo.paused));
    }
  };
  reducedMotion.addEventListener('change', syncReducedMotion);
  syncReducedMotion();
}
