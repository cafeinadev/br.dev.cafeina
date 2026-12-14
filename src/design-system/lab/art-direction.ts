import { readToken } from '../token-values';
import cinematicSrc from './media/portraits/cinematic.webp';
import creativeDeveloperSrc from './media/portraits/creative-developer.webp';
import editorialSrc from './media/portraits/editorial.webp';

type PortraitId = 'creative-developer' | 'cinematic' | 'editorial';

interface PortraitPreset {
  id: PortraitId;
  src: string;
  alt: string;
  title: string;
  caption: string;
}

const PORTRAITS: Record<PortraitId, PortraitPreset> = {
  'creative-developer': {
    id: 'creative-developer',
    src: creativeDeveloperSrc,
    alt: 'Retrato Creative Developer de Thiago Prazeres com camiseta escura e recorte de luz âmbar para a abertura experimental',
    title: 'Creative Developer · Landing 3.0',
    caption: 'Retrato principal para abertura institucional · luz âmbar e 50 mm f/1.8.',
  },
  cinematic: {
    id: 'cinematic',
    src: cinematicSrc,
    alt: 'Retrato Cinematic Portrait de Thiago Prazeres com iluminação lateral quente e alto contraste',
    title: 'Cinematic Portrait · Hero',
    caption: 'Direção dramática de alto contraste para seções hero e lançamentos.',
  },
  editorial: {
    id: 'editorial',
    src: editorialSrc,
    alt: 'Retrato Editorial de Thiago Prazeres com jaqueta oliva da paleta Outono Profundo',
    title: 'Editorial · Outono Profundo',
    caption: 'Paleta terrosa Outono Profundo aplicada a textos longos e autoridade.',
  },
};

export function mountArtDirection(section: HTMLElement): void {
  const portraitImg = section.querySelector<HTMLImageElement>('#ad-portrait-img');
  const portraitCaption = section.querySelector<HTMLElement>('#ad-portrait-caption');
  const portraitButtons = Array.from(
    section.querySelectorAll<HTMLButtonElement>('[data-ad-portrait]'),
  );
  const replayBtn = section.querySelector<HTMLButtonElement>('#ad-replay-hero');
  const parallaxBtn = section.querySelector<HTMLButtonElement>('#ad-parallax-toggle');
  const openDialogBtn = section.querySelector<HTMLButtonElement>('#ad-open-briefing');
  const dialog = section.querySelector<HTMLDialogElement>('#ad-briefing-dialog');
  const closeDialogBtn = section.querySelector<HTMLButtonElement>('[data-ad-dialog-close]');
  const statusEl = section.querySelector<HTMLElement>('#ad-status');
  const brandSvg = section.querySelector<SVGElement>('#ad-brand-svg');
  const maskSpans = Array.from(section.querySelectorAll<HTMLElement>('.ad-mask-line > span'));

  if (!portraitImg) return;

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
      portraitImg.style.setProperty('--ad-parallax-y', '0px');
    }
  };

  const renderParallax = () => {
    rafId = 0;
    if (!visible || !parallaxActive || reducedMotion.matches) return;
    const rect = section.getBoundingClientRect();
    const progress =
      (innerHeight * 0.5 - (rect.top + rect.height * 0.5)) / Math.max(1, innerHeight);
    const offset = Math.max(-14, Math.min(14, progress * 24));
    portraitImg.style.setProperty('--ad-parallax-y', `${offset.toFixed(1)}px`);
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

  portraitButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.adPortrait as PortraitId | undefined;
      const preset = id ? PORTRAITS[id] : undefined;
      if (!preset) return;
      portraitImg.src = preset.src;
      portraitImg.alt = preset.alt;
      if (portraitCaption) {
        portraitCaption.replaceChildren();
        const strong = document.createElement('strong');
        strong.textContent = preset.title;
        portraitCaption.append(strong, document.createTextNode(preset.caption));
      }
      portraitButtons.forEach((item) => {
        item.setAttribute('aria-pressed', String(item === btn));
      });
      if (statusEl) {
        statusEl.textContent = `Retrato atualizado para ${preset.title}.`;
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
