import { readToken } from '../../src/shared/token-values';
// Direções do pôster tipográfico da abertura (sem fotografia: só tipografia e tokens).
type DirectionId = 'monograma' | 'manifesto' | 'contorno';

const DIRECTIONS: Record<DirectionId, { title: string; caption: string }> = {
  monograma: {
    title: 'Monograma · Landing 3.0',
    caption: 'Monograma Cd em Friends UltraBold sobre âmbar para a abertura institucional.',
  },
  manifesto: {
    title: 'Manifesto · Hero',
    caption: 'Frase da marca em blocos sobre grafite, com acento âmbar para lançamentos.',
  },
  contorno: {
    title: 'Contorno · Editorial',
    caption: 'Letras vazadas em traço âmbar sobre grade de linhas para textos longos.',
  },
};

export function mountArtDirection(section: HTMLElement): void {
  const poster = section.querySelector<HTMLElement>('#ad-poster');
  const posterCaption = section.querySelector<HTMLElement>('#ad-poster-caption');
  const directionButtons = Array.from(
    section.querySelectorAll<HTMLButtonElement>('button[data-ad-direction]'),
  );
  const replayBtn = section.querySelector<HTMLButtonElement>('#ad-replay-hero');
  const parallaxBtn = section.querySelector<HTMLButtonElement>('#ad-parallax-toggle');
  const openDialogBtn = section.querySelector<HTMLButtonElement>('#ad-open-briefing');
  const dialog = section.querySelector<HTMLDialogElement>('#ad-briefing-dialog');
  const closeDialogBtn = section.querySelector<HTMLButtonElement>('[data-ad-dialog-close]');
  const statusEl = section.querySelector<HTMLElement>('#ad-status');
  const brandSvg = section.querySelector<SVGElement>('#ad-brand-svg');
  const maskSpans = Array.from(section.querySelectorAll<HTMLElement>('.ad-mask-line > span'));

  if (!poster) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let parallaxActive = !reducedMotion.matches;
  let visible = true;
  let rafId = 0;

  const syncParallaxUi = () => {
    if (parallaxBtn) {
      parallaxBtn.disabled = reducedMotion.matches;
      parallaxBtn.setAttribute('aria-pressed', String(parallaxActive && !reducedMotion.matches));
      parallaxBtn.textContent =
        parallaxActive && !reducedMotion.matches ? 'Parallax sutil: ativo' : 'Parallax sutil: off';
    }
    if (!parallaxActive || reducedMotion.matches) {
      poster.style.setProperty('--ad-parallax-y', '0px');
    }
  };

  const renderParallax = () => {
    rafId = 0;
    if (!visible || !parallaxActive || reducedMotion.matches) return;
    const rect = section.getBoundingClientRect();
    const progress =
      (innerHeight * 0.5 - (rect.top + rect.height * 0.5)) / Math.max(1, innerHeight);
    const offset = Math.max(-14, Math.min(14, progress * 24));
    poster.style.setProperty('--ad-parallax-y', `${offset.toFixed(1)}px`);
  };

  const scheduleParallax = () => {
    if (visible && parallaxActive && !reducedMotion.matches && !rafId) {
      rafId = requestAnimationFrame(renderParallax);
    }
  };

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      ([entry]) => {
        visible = entry?.isIntersecting ?? true;
        if (visible) scheduleParallax();
      },
      { rootMargin: '120px 0px' },
    ).observe(section);
  }

  addEventListener('scroll', scheduleParallax, { passive: true });

  const runHeroEntrance = () => {
    if (reducedMotion.matches) {
      maskSpans.forEach((span) => {
        span.style.transform = 'none';
        span.style.clipPath = 'none';
      });
      if (statusEl) {
        statusEl.textContent = 'Movimento reduzido ativo: composição exibida em estado estático.';
      }
      return;
    }

    const easing = readToken('--cd-motion-easing-entrance') || 'cubic-bezier(0.16, 1, 0.3, 1)';
    maskSpans.forEach((span, idx) => {
      span.animate(
        [
          { transform: 'translate3d(0, 108%, 0)', clipPath: 'inset(100% 0 0 0)' },
          { transform: 'translate3d(0, 0, 0)', clipPath: 'inset(0 0 0 0)' },
        ],
        { duration: 480, delay: idx * 70, easing, fill: 'backwards' },
      );
    });

    if (brandSvg) {
      const paths = brandSvg.querySelectorAll<SVGGeometryElement>('path, polygon');
      paths.forEach((p, idx) => {
        p.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 360, delay: idx * 18, easing, fill: 'backwards' },
        );
      });
    }

    if (statusEl) {
      statusEl.textContent = 'Entrada tipográfica e assinatura reproduzidas (0 dependências).';
    }
  };

  directionButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.adDirection as DirectionId | undefined;
      const preset = id ? DIRECTIONS[id] : undefined;
      if (!id || !preset) return;
      poster.dataset.adDirection = id;
      if (posterCaption) {
        posterCaption.replaceChildren();
        const strong = document.createElement('strong');
        strong.textContent = preset.title;
        posterCaption.append(strong, document.createTextNode(preset.caption));
      }
      directionButtons.forEach((item) => {
        item.setAttribute('aria-pressed', String(item === btn));
      });
      if (statusEl) {
        statusEl.textContent = `Direção tipográfica atualizada para ${preset.title}.`;
      }
    });
  });

  replayBtn?.addEventListener('click', runHeroEntrance);

  parallaxBtn?.addEventListener('click', () => {
    if (reducedMotion.matches) return;
    parallaxActive = !parallaxActive;
    syncParallaxUi();
    if (parallaxActive) scheduleParallax();
  });

  openDialogBtn?.addEventListener('click', () => {
    if (dialog && !dialog.open) dialog.showModal();
  });

  closeDialogBtn?.addEventListener('click', () => dialog?.close());

  dialog?.addEventListener('click', (ev) => {
    if (ev.target === dialog) dialog.close();
  });

  reducedMotion.addEventListener('change', () => {
    parallaxActive = !reducedMotion.matches;
    syncParallaxUi();
  });

  syncParallaxUi();
}
