import { readToken } from '../token-values';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const motionToken = (name: string) => readToken(`--cd-motion-${name}`);
const duration = document.querySelector<HTMLSelectElement>('#motion-duration');
const easing = document.querySelector<HTMLSelectElement>('#motion-easing');
const intensity = document.querySelector<HTMLSelectElement>('#motion-intensity');
const motionControls = document.querySelector<HTMLFieldSetElement>('#motion-controls');
const motionStatus = document.querySelector('#motion-status');
const markers = document.querySelectorAll<HTMLElement>('[data-motion]');

if (duration && easing && intensity && motionControls && motionStatus) {
  const travel = Number(motionToken('phase-travel'));
  const accent = Number(motionToken('phase-accent'));
  const standard = motionToken('easing-standard');
  const end = 'translateX(calc(100% - var(--motion-marker-size) - 4px))';
  let animations: Animation[] = [];

  for (const option of duration.options) {
    option.textContent += ` · ${Number.parseFloat(motionToken(`duration-${option.value}`))} ms`;
  }
  motionControls.disabled = false;

  const stopAnimations = () => {
    for (const animation of animations) animation.cancel();
    animations = [];
  };

  const showFinalFrame = () => {
    stopAnimations();
    for (const marker of markers) marker.style.transform = end;
    motionStatus.textContent = 'Quadro final exibido sem transição.';
  };

  document.querySelector('#motion-play')?.addEventListener('click', () => {
    if (reducedMotion.matches || typeof Element.prototype.animate !== 'function') {
      showFinalFrame();
      return;
    }

    stopAnimations();
    const total = Number.parseFloat(motionToken(`duration-${duration.value}`));
    const curve = motionToken(`easing-${easing.value}`);
    const scale = motionToken(`scale-${intensity.value}`);
    animations = Array.from(markers, (marker) => {
      marker.style.transform = end;
      return marker.animate(
        [
          {
            transform: 'translateX(0)',
            easing: marker.dataset.motion === 'linear' ? 'linear' : curve,
          },
          { transform: end, offset: travel, easing: standard },
          { transform: `${end} scale(${scale})`, offset: accent, easing: standard },
          { transform: `${end} scale(1)` },
        ],
        { duration: total },
      );
    });
    motionStatus.textContent = `${total} ms · ${easing.selectedOptions[0]?.textContent} · destaque ${intensity.selectedOptions[0]?.textContent?.toLowerCase()}.`;
  });

  const updateMotionPreference = () => {
    if (reducedMotion.matches) showFinalFrame();
    else {
      motionStatus.textContent = 'Movimento disponível. Use Comparar curvas para reproduzir.';
    }
  };

  reducedMotion.addEventListener('change', updateMotionPreference);
  if (reducedMotion.matches) showFinalFrame();
}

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

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      if (entry && !entry.isIntersecting && !film.paused) film.pause();
    }).observe(film);
  }
}

const story = document.querySelector<HTMLElement>('#scroll-story');
const scrollToggle = document.querySelector<HTMLButtonElement>('#scroll-toggle');
const scrollStatus = document.querySelector('#scroll-status');

if (story && scrollToggle && scrollStatus) {
  let enabled = false;
  let visible = false;
  let frame = 0;

  const render = () => {
    frame = 0;
    const rect = story.getBoundingClientRect();
    const progress = (innerHeight - rect.top) / (innerHeight + rect.height);
    const clamped = Math.min(1, Math.max(0, progress));
    story.style.setProperty('--story-offset', String((clamped - 0.5) * 48));
  };
  const schedule = () => {
    if (enabled && visible && !frame) frame = requestAnimationFrame(render);
  };
  const reset = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    story.style.removeProperty('--story-offset');
  };
  const update = () => {
    scrollToggle.setAttribute('aria-pressed', String(enabled));
    scrollToggle.textContent = enabled ? 'Desativar parallax' : 'Ativar parallax';
    scrollStatus.textContent = reducedMotion.matches
      ? 'Movimento reduzido ativo. Os três quadros continuam estáticos.'
      : enabled
        ? 'Parallax ativo. Role para acompanhar os quadros.'
        : 'Quadros estáticos.';
    if (enabled) schedule();
    else reset();
  };

  scrollToggle.addEventListener('click', () => {
    enabled = !enabled && !reducedMotion.matches;
    update();
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) enabled = false;
    update();
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      schedule();
    }).observe(story);
  } else {
    visible = true;
  }
  addEventListener('scroll', schedule, { passive: true });
  addEventListener('resize', schedule);
  update();
}

const graphics = document.querySelectorAll<HTMLElement>('#creative-coding, #spatial-design');
const loadGraphic = async (section: HTMLElement) => {
  const { mountParticles, mountSpatial } = await import('./graphics');
  if (section.id === 'creative-coding') mountParticles(section);
  else mountSpatial(section);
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
