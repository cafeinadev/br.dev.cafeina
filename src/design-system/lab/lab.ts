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

const graphics = document.querySelectorAll<HTMLElement>(
  '#movimento, #scroll-experiences, #css-nativo, #cinematography-studio, #creative-coding, #spatial-design, #portrait-studio, #creative-automation, #motion-branding, #kinetic-typography, #art-direction, #industrial-pilot',
);
const loadGraphic = async (section: HTMLElement) => {
  if (section.id === 'movimento') {
    const { mountMotion } = await import('./motion-lab');
    mountMotion(section);
    return;
  }
  if (section.id === 'scroll-experiences') {
    const { mountScrollExperience } = await import('./scroll-experience');
    mountScrollExperience(section);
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
  if (section.id === 'industrial-pilot') {
    const { mountIndustrialPilot } = await import('./industrial-pilot');
    mountIndustrialPilot(section);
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
