const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const film = document.querySelector<HTMLVideoElement>('#film');
const frame = document.querySelector<HTMLSelectElement>('#film-frame');
const loop = document.querySelector<HTMLInputElement>('#film-loop');

if (film && frame && loop) {
  const updateFilm = () => {
    film.dataset.frame = frame.value;
    film.loop = loop.checked && !reducedMotion.matches;
  };
  frame.addEventListener('change', updateFilm);
  loop.addEventListener('change', updateFilm);
  const updateLoopPolicy = () => {
    loop.disabled = reducedMotion.matches;
    if (loop.disabled) loop.checked = false;
    updateFilm();
  };
  reducedMotion.addEventListener('change', updateLoopPolicy);
  updateLoopPolicy();
}

const videos = document.querySelectorAll('video');
const warmVideo = (video: HTMLVideoElement) => {
  if (reducedMotion.matches) return;
  if (video.preload === 'none') video.preload = 'metadata';
};
videos.forEach((video) => {
  for (const eventName of ['pointerenter', 'focusin', 'touchstart'] as const) {
    video.addEventListener(eventName, () => warmVideo(video), { once: true, passive: true });
  }
});
if ('IntersectionObserver' in window) {
  const pauseOffscreen = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting && target instanceof HTMLVideoElement && !target.paused) {
        target.pause();
      }
    }
  });
  videos.forEach((video) => pauseOffscreen.observe(video));
}
reducedMotion.addEventListener('change', ({ matches }) => {
  if (matches) videos.forEach((video) => video.pause());
});

const scrollSection = document.querySelector<HTMLElement>('#scroll-experiences');
const story = document.querySelector<HTMLElement>('#scroll-story');
const scrollToggle = document.querySelector<HTMLButtonElement>('#scroll-toggle');
const scrollSticky = document.querySelector<HTMLInputElement>('#scroll-sticky');
const scrollStatus = document.querySelector('#scroll-status');

if (scrollSection && story && scrollToggle && scrollStatus) {
  const cards = Array.from(story.querySelectorAll<HTMLElement>('figure[data-step]'));
  const frames = cards.map((card) => card.querySelector<HTMLElement>('.scroll-frame'));
  const chapters = Array.from(
    scrollSection.querySelectorAll<HTMLElement>('#scroll-chapters [data-chapter]'),
  );

  let parallaxEnabled = !reducedMotion.matches;
  let stickyEnabled = !reducedMotion.matches;
  let visible = true;
  let rafId = 0;

  const render = () => {
    rafId = 0;
    const storyRect = story.getBoundingClientRect();
    const storyProgress = Math.min(
      1,
      Math.max(0, (innerHeight * 0.65 - storyRect.top) / Math.max(1, storyRect.height)),
    );
    scrollSection.style.setProperty('--story-progress', storyProgress.toFixed(4));

    const slotHeight = Math.max(1, storyRect.height / Math.max(1, cards.length));
    let activeIndex = 0;
    cards.forEach((_, index) => {
      const flowTop = storyRect.top + index * slotHeight;
      if (flowTop <= innerHeight * 0.45) activeIndex = index;

      const frameEl = frames[index];
      if (!frameEl) return;
      if (parallaxEnabled) {
        const p = Math.min(1, Math.max(0, (innerHeight - flowTop) / (innerHeight + slotHeight)));
        const offset = (p - 0.5) * 110;
        frameEl.style.setProperty('--frame-offset', offset.toFixed(1));
      } else {
        frameEl.style.removeProperty('--frame-offset');
      }
    });

    cards.forEach((card, index) => {
      card.dataset.active = String(index === activeIndex);
    });
    chapters.forEach((chapter, index) => {
      if (index === activeIndex) chapter.setAttribute('aria-current', 'step');
      else chapter.removeAttribute('aria-current');
    });
  };

  const schedule = () => {
    if (visible && !rafId) rafId = requestAnimationFrame(render);
  };

  const resetParallax = () => {
    cancelAnimationFrame(rafId);
    rafId = 0;
    frames.forEach((frameEl) => frameEl?.style.removeProperty('--frame-offset'));
  };

  const update = () => {
    scrollToggle.setAttribute('aria-pressed', String(parallaxEnabled));
    scrollToggle.textContent = parallaxEnabled ? 'Pausar parallax' : 'Ativar parallax';
    scrollSection.dataset.sticky = String(stickyEnabled);
    if (scrollSticky) {
      scrollSticky.disabled = reducedMotion.matches;
      scrollSticky.checked = stickyEnabled;
    }

    if (reducedMotion.matches && !parallaxEnabled && !stickyEnabled) {
      scrollStatus.textContent =
        'Movimento reduzido ativo. Os três quadros ficam estáticos na leitura.';
    } else if (parallaxEnabled && stickyEnabled) {
      scrollStatus.textContent = 'Parallax e fixação sticky ativos. Role para acompanhar.';
    } else if (parallaxEnabled) {
      scrollStatus.textContent = 'Parallax ativo com quadros soltos (sticky desativado).';
    } else if (stickyEnabled) {
      scrollStatus.textContent = 'Fixação sticky ativa com parallax pausado.';
    } else {
      scrollStatus.textContent = 'Quadros estáticos.';
    }

    if (!parallaxEnabled) resetParallax();
    render();
  };

  scrollToggle.addEventListener('click', () => {
    parallaxEnabled = !parallaxEnabled && !reducedMotion.matches;
    update();
  });

  scrollSticky?.addEventListener('change', () => {
    stickyEnabled = scrollSticky.checked && !reducedMotion.matches;
    update();
  });

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      parallaxEnabled = false;
      stickyEnabled = false;
    }
    update();
  });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      ([entry]) => {
        visible = entry?.isIntersecting ?? true;
        if (visible) schedule();
      },
      { rootMargin: '200px 0px' },
    ).observe(scrollSection);
  }

  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  update();
}

const graphics = document.querySelectorAll<HTMLElement>(
  '#movimento, #css-nativo, #cinematography-studio, #creative-coding, #spatial-design, #portrait-studio, #creative-automation, #motion-branding, #kinetic-typography, #art-direction',
);
const loadGraphic = async (section: HTMLElement) => {
  if (section.id === 'movimento') {
    const { mountMotion } = await import('./motion-lab');
    mountMotion(section);
    return;
  }
  if (section.id === 'css-nativo') {
    const { mountNativeCss } = await import('./native-css');
    mountNativeCss(section);
    return;
  }
  if (section.id === 'cinematography-studio') {
    const { mountProductStudio } = await import('./product-studio');
    mountProductStudio(section);
    return;
  }
  if (section.id === 'portrait-studio') {
    const { mountPortraitStudio } = await import('./portrait-studio');
    mountPortraitStudio(section);
    return;
  }
  if (section.id === 'spatial-design') {
    const { mountSpatial } = await import('./spatial-studio');
    mountSpatial(section);
    return;
  }
  if (section.id === 'creative-automation') {
    const { mountAutomationStudio } = await import('./automation-studio');
    mountAutomationStudio(section);
    return;
  }
  if (section.id === 'motion-branding') {
    const { mountMotionBranding } = await import('./motion-branding');
    mountMotionBranding(section);
    return;
  }
  if (section.id === 'kinetic-typography') {
    const { mountKineticTypography } = await import('./kinetic-typography');
    mountKineticTypography(section);
    return;
  }
  if (section.id === 'art-direction') {
    const { mountArtDirection } = await import('./art-direction');
    mountArtDirection(section);
    return;
  }
  const { mountParticles } = await import('./graphics');
  mountParticles(section);
};

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !(target instanceof HTMLElement)) continue;
        observer.unobserve(target);
        void loadGraphic(target).catch(() => {
          // O quadro estático permanece disponível se o módulo não carregar.
        });
      }
    },
    { rootMargin: '240px' },
  );
  graphics.forEach((section) => observer.observe(section));
} else {
  graphics.forEach((section) => void loadGraphic(section).catch(() => {}));
}
