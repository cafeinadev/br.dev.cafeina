export function initLabVideos(): MediaQueryList {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const videos = document.querySelectorAll('video');

  videos.forEach((video) => {
    for (const eventName of ['pointerenter', 'focusin', 'touchstart'] as const) {
      video.addEventListener(
        eventName,
        () => {
          if (!reducedMotion.matches && video.preload === 'none') video.preload = 'metadata';
        },
        { once: true, passive: true },
      );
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

  return reducedMotion;
}

export function observeSections(
  loaders: Record<string, (section: HTMLElement) => Promise<void>>,
): void {
  const selector = Object.keys(loaders)
    .map((id) => `#${id}`)
    .join(', ');
  if (!selector) return;

  const targets = document.querySelectorAll<HTMLElement>(selector);
  const run = (target: HTMLElement) => {
    const loader = loaders[target.id];
    if (!loader) return;
    void loader(target).catch(() => {
      // A alternativa estática permanece visível caso o módulo opcional falhe.
    });
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting || !(target instanceof HTMLElement)) continue;
          observer.unobserve(target);
          run(target);
        }
      },
      { rootMargin: '240px' },
    );
    targets.forEach((section) => observer.observe(section));
  } else {
    targets.forEach(run);
  }
}
