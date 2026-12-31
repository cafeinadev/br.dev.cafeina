const section = document.getElementById('prototipador');

if (section) {
  let started = false;

  const boot = () => {
    if (started) return;
    started = true;
    io?.disconnect();
    for (const evt of events) section.removeEventListener(evt, boot);
    void import('./landing-prototyper.ts').then((mod) => mod.mountLandingPrototyper(section));
  };

  const events = ['focusin', 'pointerdown', 'change'] as const;
  for (const evt of events) section.addEventListener(evt, boot, { once: true, passive: true });

  const io =
    'IntersectionObserver' in window
      ? new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) boot();
          },
          { rootMargin: '240px 0px' },
        )
      : null;
  io?.observe(section);

  const params = new URLSearchParams(window.location.search);
  const hasProtoParam = ['empresa', 'cidade', 'segmento', 'motor', 'estilo', 'extras'].some((k) =>
    params.has(k),
  );
  if (window.location.hash === '#prototipador' || hasProtoParam) boot();
}
