export function initLabVideos(): MediaQueryList {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const videos = document.querySelectorAll('video');

  videos.forEach((v) => {
    for (const ev of ['pointerenter', 'focusin', 'touchstart'] as const) {
      v.addEventListener(
        ev,
        () => {
          if (!reduced.matches && v.preload === 'none') v.preload = 'metadata';
        },
        { once: true, passive: true },
      );
    }
  });

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((items) => {
      for (const { isIntersecting, target } of items) {
        if (!isIntersecting && target instanceof HTMLVideoElement && !target.paused) {
          target.pause();
        }
      }
    });
    videos.forEach((v) => io.observe(v));
  }

  reduced.addEventListener('change', ({ matches }) => {
    if (matches) videos.forEach((v) => v.pause());
  });

  return reduced;
}

let cmdReady = false;

export function initCommandPaletteHotkey(): void {
  if (cmdReady) return;
  cmdReady = true;

  const open = (trigger: HTMLElement | null) =>
    void import('./command-palette').then((m) => m.openCommandPalette({ trigger }));

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      open(document.activeElement as HTMLElement | null);
    }
  });

  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cmd-open]');
    if (el) {
      e.preventDefault();
      open(el);
    }
  });
}

export function observeSections(
  loaders: Record<string, (section: HTMLElement) => Promise<void>>,
): void {
  initCommandPaletteHotkey();
  const entries = Object.entries(loaders);
  if (!entries.length) return;

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (list) => {
        for (const { isIntersecting, target } of list) {
          if (!isIntersecting) continue;
          io.unobserve(target);
          void loaders[target.id]?.(target as HTMLElement).catch(() => {});
        }
      },
      { rootMargin: '240px' },
    );
    for (const [id] of entries) {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    }
  } else {
    for (const [id, fn] of entries) {
      const el = document.getElementById(id);
      if (el) void fn(el).catch(() => {});
    }
  }
}
