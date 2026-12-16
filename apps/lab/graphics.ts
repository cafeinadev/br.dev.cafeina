// Creative Coding (#creative-coding): a seeded particle field drawn in Canvas or SVG.
// The same seed and density always give the same field; both are kept in the URL to share it.
const WIDTH = 640;
const HEIGHT = 360;
const MAX_DPR = 2;
const MIN_SEED = 1;
const MAX_SEED = 9999;

type Particle = { angle: number; orbit: number; size: number; opacity: number; speed: number };

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function particleField(seed: number, count: number): Particle[] {
  let state = seed;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  return Array.from({ length: count }, (_, index) => {
    const orbit = 17 + Math.sqrt(random()) * 151;
    const angle = (index % 3) * ((Math.PI * 2) / 3) + orbit / 49 + (random() - 0.5) * 0.7;
    return {
      angle,
      orbit,
      size: 1 + random() * 3,
      opacity: 0.35 + random() * 0.65,
      // Inner particles turn faster, so the spiral arms wind up as the field moves.
      speed: 0.9 / (1 + orbit / 40),
    };
  });
}

function position({ angle, orbit, speed }: Particle, seconds: number) {
  const a = angle + speed * seconds;
  return { x: WIDTH / 2 + Math.cos(a) * orbit * 1.55, y: HEIGHT / 2 + Math.sin(a) * orbit * 0.92 };
}

// Radius in CSS pixels: never below a visible floor, while keeping the size variety on small screens.
const visibleRadius = (size: number, scale: number) => Math.max(size * scale, 0.9 + size * 0.35);

const clampSeed = (value: number) =>
  Math.min(MAX_SEED, Math.max(MIN_SEED, Math.round(Number.isFinite(value) ? value : MIN_SEED)));

export function mountParticles(section: HTMLElement) {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('.generative-stage');
  const canvas = $<HTMLCanvasElement>('#particles-canvas');
  const svg = $<SVGSVGElement>('#particles-svg');
  const fallback = $<HTMLElement>('.experiment__fallback');
  const controls = $<HTMLFieldSetElement>('#particles-controls');
  const medium = $<HTMLSelectElement>('#particles-medium');
  const density = $<HTMLInputElement>('#particles-density');
  const seedInput = $<HTMLInputElement>('#particles-seed-input');
  const newSeed = $<HTMLButtonElement>('#particles-seed');
  const animate = $<HTMLInputElement>('#particles-animate');
  const copyLink = $<HTMLButtonElement>('#particles-copy');
  const downloadPng = $<HTMLButtonElement>('#particles-png');
  const downloadSvg = $<HTMLButtonElement>('#particles-svg-download');
  const status = $<HTMLElement>('#particles-status');
  const context = canvas?.getContext('2d');
  if (
    !stage ||
    !canvas ||
    !svg ||
    !controls ||
    !medium ||
    !density ||
    !seedInput ||
    !newSeed ||
    !animate ||
    !status
  ) {
    return;
  }

  const energy = getComputedStyle(section).getPropertyValue('--cd-color-brand-energy').trim();
  const deep = getComputedStyle(section).getPropertyValue('--cd-color-background-deep').trim();

  // Restore a shared composition from the URL (?seed=42&density=120&medium=svg).
  const params = new URLSearchParams(location.search);
  if (params.has('seed')) seedInput.value = String(clampSeed(Number(params.get('seed'))));
  if (params.has('density')) {
    const value = Number(params.get('density'));
    if (Number.isFinite(value)) density.value = String(value);
  }
  if (params.get('medium') === 'svg') medium.value = 'svg';

  let particles: Particle[] = [];
  let seconds = 0;
  let rafId = 0;
  let lastTime = 0;
  let inView = true;
  const seed = () => clampSeed(seedInput.valueAsNumber);
  const useSvg = () => medium.value === 'svg';
  const scale = () => (stage.clientWidth || WIDTH) / WIDTH;

  const sizeCanvas = () => {
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const width = Math.round((stage.clientWidth || WIDTH) * dpr);
    const height = Math.round((stage.clientHeight || HEIGHT) * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  };

  const drawCanvas = () => {
    if (!context) return;
    sizeCanvas();
    const s = scale();
    const ratio = canvas.width / (WIDTH * s || 1);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.setTransform(s * ratio, 0, 0, s * ratio, 0, 0);
    context.fillStyle = energy;
    for (const particle of particles) {
      const { x, y } = position(particle, seconds);
      context.globalAlpha = particle.opacity;
      context.beginPath();
      context.arc(x, y, visibleRadius(particle.size, s) / s, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
  };

  const svgDots = (s: number) =>
    particles.map((particle) => {
      const { x, y } = position(particle, seconds);
      return { x, y, r: visibleRadius(particle.size, s) / s, opacity: particle.opacity };
    });

  const drawSvg = () => {
    const namespace = 'http://www.w3.org/2000/svg';
    const dots = svgDots(scale());
    if (svg.childElementCount !== dots.length) {
      svg.replaceChildren(
        ...dots.map(() => {
          const dot = document.createElementNS(namespace, 'circle');
          dot.setAttribute('fill', energy);
          return dot;
        }),
      );
    }
    dots.forEach(({ x, y, r, opacity }, index) => {
      const dot = svg.children[index];
      dot?.setAttribute('cx', x.toFixed(2));
      dot?.setAttribute('cy', y.toFixed(2));
      dot?.setAttribute('r', r.toFixed(2));
      dot?.setAttribute('opacity', opacity.toFixed(3));
    });
  };

  const draw = () => {
    if (useSvg()) drawSvg();
    else drawCanvas();
  };

  const shareUrl = () => {
    const url = new URL(location.href);
    url.searchParams.set('seed', String(seed()));
    url.searchParams.set('density', density.value);
    url.searchParams.set('medium', medium.value);
    url.hash = 'creative-coding';
    return url;
  };

  const updateStatus = () => {
    const engine = useSvg() ? 'SVG' : 'Canvas';
    const motion = animate.checked && !reducedMotion.matches ? ' · em movimento' : '';
    status.textContent =
      !useSvg() && !context
        ? 'Canvas indisponível. Selecione SVG ou veja o quadro estático.'
        : `Semente ${seed()} · ${density.value} partículas · ${engine}${motion}`;
  };

  // syncUrl: only after the visitor changes something, so a plain visit keeps a clean URL.
  const render = (syncUrl = true) => {
    seedInput.value = String(seed());
    particles = particleField(seed(), density.valueAsNumber);
    density.setAttribute('aria-valuetext', `${density.value} partículas`);
    if (fallback) fallback.hidden = useSvg() || !!context;
    canvas.hidden = useSvg() || !context;
    svg.toggleAttribute('hidden', !useSvg());
    if (useSvg()) svg.replaceChildren();
    draw();
    updateStatus();
    if (syncUrl) history.replaceState(history.state, '', shareUrl());
  };

  // Optional motion: the field turns around its centre, only while visible and allowed.
  const tick = (now: number) => {
    rafId = 0;
    if (lastTime) seconds += Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    draw();
    schedule();
  };
  const running = () => animate.checked && !reducedMotion.matches && inView && !document.hidden;
  function schedule() {
    if (running() && !rafId) rafId = requestAnimationFrame(tick);
    if (!running()) {
      cancelAnimationFrame(rafId);
      rafId = 0;
      lastTime = 0;
    }
  }

  let scheduled = false;
  const renderSoon = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      render();
    });
  };

  density.addEventListener('input', renderSoon);
  medium.addEventListener('change', () => render());
  seedInput.addEventListener('change', () => {
    seconds = 0;
    render();
  });
  newSeed.addEventListener('click', () => {
    let next = seed();
    while (next === seed()) next = MIN_SEED + Math.floor(Math.random() * MAX_SEED);
    seedInput.value = String(next);
    seconds = 0;
    render();
  });
  animate.addEventListener('change', () => {
    updateStatus();
    schedule();
  });

  copyLink?.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API indisponível');
      await navigator.clipboard.writeText(shareUrl().href);
      status.textContent = `Link da semente ${seed()} copiado.`;
    } catch {
      status.textContent = `Copie o endereço da página: ele já contém a semente ${seed()}.`;
    }
  });

  const save = (blob: Blob, extension: string) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `cafeina-particulas-semente-${seed()}.${extension}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  // Exports always use the full 1280 × 720 frame on the dark background, whatever the screen.
  downloadPng?.addEventListener('click', () => {
    const out = document.createElement('canvas');
    out.width = WIDTH * 2;
    out.height = HEIGHT * 2;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.scale(2, 2);
    ctx.fillStyle = deep;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = energy;
    for (const particle of particles) {
      const { x, y } = position(particle, seconds);
      ctx.globalAlpha = particle.opacity;
      ctx.beginPath();
      ctx.arc(x, y, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    out.toBlob((blob) => {
      if (blob) save(blob, 'png');
      status.textContent = `PNG da semente ${seed()} gerado (1280 × 720).`;
    }, 'image/png');
  });

  downloadSvg?.addEventListener('click', () => {
    const dots = particles
      .map((particle) => {
        const { x, y } = position(particle, seconds);
        return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${particle.size.toFixed(2)}" opacity="${particle.opacity.toFixed(3)}"/>`;
      })
      .join('');
    const file = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH * 2}" height="${HEIGHT * 2}"><title>Campo de partículas Cafeína Dev, semente ${seed()}</title><rect width="100%" height="100%" fill="${deep}"/><g fill="${energy}">${dots}</g></svg>`;
    save(new Blob([file], { type: 'image/svg+xml' }), 'svg');
    status.textContent = `SVG da semente ${seed()} gerado.`;
  });

  new ResizeObserver(() => draw()).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true;
    schedule();
  }).observe(stage);
  document.addEventListener('visibilitychange', schedule);
  const syncMotion = () => {
    animate.disabled = reducedMotion.matches;
    if (reducedMotion.matches) animate.checked = false;
    updateStatus();
    schedule();
  };
  reducedMotion.addEventListener('change', syncMotion);

  controls.disabled = false;
  for (const button of [copyLink, downloadPng, downloadSvg]) if (button) button.disabled = false;
  render(false);
  syncMotion();
}
