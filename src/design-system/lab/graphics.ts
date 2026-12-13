const WIDTH = 640;
const HEIGHT = 360;

type Particle = { x: number; y: number; radius: number; opacity: number };

function scheduleFrame(render: () => void) {
  let pending = false;

  return () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      render();
    });
  };
}

function particleField(seed: number, count: number): Particle[] {
  let state = seed;

  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  return Array.from({ length: count }, (_, index) => {
    const radius = 17 + Math.sqrt(random()) * 151;
    const angle = (index % 3) * ((Math.PI * 2) / 3) + radius / 49 + (random() - 0.5) * 0.7;
    return {
      x: WIDTH / 2 + Math.cos(angle) * radius * 1.55,
      y: HEIGHT / 2 + Math.sin(angle) * radius * 0.92,
      radius: 1 + random() * 3,
      opacity: 0.35 + random() * 0.65,
    };
  });
}

export function mountParticles(section: HTMLElement) {
  const canvas = section.querySelector<HTMLCanvasElement>('canvas');
  const svg = section.querySelector<SVGSVGElement>('svg');
  const fallback = section.querySelector<HTMLElement>('.experiment__fallback');
  const density = section.querySelector<HTMLInputElement>('#particles-density');
  const medium = section.querySelector<HTMLSelectElement>('#particles-medium');
  const status = section.querySelector('#particles-status');
  const context = canvas?.getContext('2d');

  if (!canvas || !svg || !density || !medium || !status) return;
  const energy = getComputedStyle(section).getPropertyValue('--cd-color-brand-energy');
  let seed = 1;

  const render = () => {
    const count = density.valueAsNumber;
    const particles = particleField(seed, count);
    const useSvg = medium.value === 'SVG';
    if (fallback) fallback.hidden = useSvg || !!context;
    canvas.hidden = useSvg || !context;
    svg.toggleAttribute('hidden', !useSvg);

    if (useSvg) {
      const namespace = 'http://www.w3.org/2000/svg';
      svg.replaceChildren(
        ...particles.map(({ x, y, radius, opacity }) => {
          const dot = document.createElementNS(namespace, 'circle');
          dot.setAttribute('cx', x.toFixed(2));
          dot.setAttribute('cy', y.toFixed(2));
          dot.setAttribute('r', radius.toFixed(2));
          dot.setAttribute('fill', energy);
          dot.setAttribute('opacity', opacity.toFixed(3));
          return dot;
        }),
      );
    } else if (context) {
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.fillStyle = energy;
      for (const { x, y, radius, opacity } of particles) {
        context.globalAlpha = opacity;
        context.beginPath();
        context.arc(x, y, radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    }

    status.textContent =
      !useSvg && !context
        ? 'Canvas indisponível. Selecione SVG ou veja o quadro estático.'
        : `Semente ${String(seed).padStart(2, '0')} · ${count} partículas · ${medium.value}`;
  };

  const schedule = scheduleFrame(render);
  density.addEventListener('input', schedule);
  medium.addEventListener('change', render);
  section.querySelector('#particles-seed')?.addEventListener('click', () => {
    seed += 1;
    render();
  });
  render();
}
