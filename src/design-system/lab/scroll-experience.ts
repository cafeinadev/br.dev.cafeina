// Scroll Experiences (#scroll-experiences). Parallax and reading progress run in CSS
// (animation-timeline, see scroll-experience.css); this module tracks the active chapter, wires the
// chapter links and controls, and only drives the motion where scroll-driven animations are missing.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

export function mountScrollExperience(section: HTMLElement) {
  const story = section.querySelector<HTMLElement>('#scroll-story');
  const toggle = section.querySelector<HTMLButtonElement>('#scroll-toggle');
  const sticky = section.querySelector<HTMLInputElement>('#scroll-sticky');
  const status = section.querySelector<HTMLElement>('#scroll-status');
  if (!story || !toggle || !sticky || !status) return;

  const cards = Array.from(story.querySelectorAll<HTMLElement>('figure[data-step]'));
  const frames = cards.map((card) => card.querySelector<HTMLElement>('.scroll-frame'));
  const links = Array.from(section.querySelectorAll<HTMLAnchorElement>('#scroll-chapters a'));
  const cssEngine = CSS.supports('animation-timeline: view()');
  section.dataset.engine = cssEngine ? 'css' : 'js';

  let parallaxEnabled = !reducedMotion.matches;
  let stickyEnabled = !reducedMotion.matches;

  const setActive = (index: number) => {
    cards.forEach((card, i) => {
      card.dataset.active = String(i === index);
    });
    links.forEach((link, i) => {
      if (i === index) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    });
  };

  // Active chapter: the last frame that reached the top 45% of the viewport. Stuck frames stay in
  // that band, so the newest one on the stack wins; no scroll listener needed.
  const inBand = new Set<number>();
  if ('IntersectionObserver' in window) {
    const bandObserver = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          const index = cards.indexOf(target as HTMLElement);
          if (isIntersecting) inBand.add(index);
          else inBand.delete(index);
        }
        if (inBand.size) setActive(Math.max(...inBand));
        else if ((cards[0]?.getBoundingClientRect().top ?? 0) > 0) setActive(0);
      },
      { rootMargin: '0px 0px -55% 0px' },
    );
    cards.forEach((card) => bandObserver.observe(card));
  }

  // Chapter links jump to where each frame settles (its sticky top), not where it sits in flow.
  links.forEach((link) => {
    link.addEventListener('click', (event) => {
      const index = Number(link.dataset.chapter);
      const card = cards[index];
      if (!card) return;
      event.preventDefault();
      const gap = Number.parseFloat(getComputedStyle(story).rowGap) || 0;
      let flowTop = story.getBoundingClientRect().top + scrollY;
      for (let i = 0; i < index; i += 1) flowTop += (cards[i]?.offsetHeight ?? 0) + gap;
      const cardStyle = getComputedStyle(card);
      const settle =
        cardStyle.position === 'sticky'
          ? Number.parseFloat(cardStyle.top)
          : Number.parseFloat(cardStyle.scrollMarginTop);
      scrollTo({
        top: Math.max(0, flowTop - (settle || 0)),
        behavior: reducedMotion.matches ? 'instant' : 'smooth',
      });
      card.focus({ preventScroll: true });
      setActive(index);
    });
  });

  // Fallback engine: only where animation-timeline is unsupported.
  let visible = true;
  let rafId = 0;
  const render = () => {
    rafId = 0;
    const storyRect = story.getBoundingClientRect();
    const progress = Math.min(
      1,
      Math.max(0, -storyRect.top / Math.max(1, storyRect.height - innerHeight)),
    );
    section.style.setProperty('--story-progress', progress.toFixed(4));
    frames.forEach((frame) => {
      if (!frame) return;
      if (!parallaxEnabled) {
        frame.style.removeProperty('--frame-offset');
        return;
      }
      const rect = frame.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, (innerHeight - rect.top) / (innerHeight + rect.height)));
      frame.style.setProperty('--frame-offset', ((p - 0.5) * 110).toFixed(1));
    });
  };
  const schedule = () => {
    if (!cssEngine && visible && !rafId) rafId = requestAnimationFrame(render);
  };
  if (!cssEngine) {
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(
        ([entry]) => {
          visible = entry?.isIntersecting ?? true;
          schedule();
        },
        { rootMargin: '200px 0px' },
      ).observe(section);
    }
    addEventListener('scroll', schedule, { passive: true });
    addEventListener('resize', schedule);
  }

  const engineLabel = cssEngine ? 'CSS nativo' : 'JavaScript (navegador sem animation-timeline)';
  const update = () => {
    const reduced = reducedMotion.matches;
    toggle.disabled = reduced;
    toggle.setAttribute('aria-pressed', String(parallaxEnabled));
    toggle.textContent = parallaxEnabled ? 'Pausar parallax' : 'Ativar parallax';
    sticky.disabled = reduced;
    sticky.checked = stickyEnabled;
    section.dataset.parallax = String(parallaxEnabled);
    section.dataset.sticky = String(stickyEnabled);

    if (reduced) {
      status.textContent =
        'Movimento reduzido: quadros estáticos, sem parallax nem fixação. Use os capítulos para navegar.';
    } else if (parallaxEnabled && stickyEnabled) {
      status.textContent = `Parallax em ${engineLabel} e fixação sticky ativos. Role ou escolha um quadro.`;
    } else if (parallaxEnabled) {
      status.textContent = `Parallax em ${engineLabel} com quadros soltos (sticky desativado).`;
    } else if (stickyEnabled) {
      status.textContent = 'Fixação sticky ativa com parallax pausado.';
    } else {
      status.textContent = 'Quadros estáticos.';
    }
    schedule();
  };

  toggle.addEventListener('click', () => {
    parallaxEnabled = !parallaxEnabled && !reducedMotion.matches;
    update();
  });
  sticky.addEventListener('change', () => {
    stickyEnabled = sticky.checked && !reducedMotion.matches;
    update();
  });
  reducedMotion.addEventListener('change', () => {
    parallaxEnabled = !reducedMotion.matches;
    stickyEnabled = !reducedMotion.matches;
    update();
  });

  update();
}
