const WIDTH = 640;
const HEIGHT = 360;

type Particle = { x: number; y: number; radius: number; opacity: number };
type Point = [x: number, y: number, z: number];
type Face = { points: Point[]; normal: Point };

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

function rotate([x, y, z]: Point, pitch: number, yaw: number): Point {
  const vertical = y * Math.cos(pitch) - z * Math.sin(pitch);
  const depth = y * Math.sin(pitch) + z * Math.cos(pitch);
  return [
    x * Math.cos(yaw) + depth * Math.sin(yaw),
    vertical,
    -x * Math.sin(yaw) + depth * Math.cos(yaw),
  ];
}

function ring(radius: number, tube: number, pitch: number, yaw: number): Face[] {
  const segments = 24;
  const sides = 8;
  const point = (segment: number, side: number): Point => {
    const theta = (segment * Math.PI * 2) / segments;
    const phi = (side * Math.PI * 2) / sides;
    const distance = radius + tube * Math.cos(phi);
    return rotate(
      [distance * Math.cos(theta), distance * Math.sin(theta), tube * Math.sin(phi)],
      pitch,
      yaw,
    );
  };

  return Array.from({ length: segments * sides }, (_, index) => {
    const segment = Math.floor(index / sides);
    const side = index % sides;
    const theta = ((segment + 0.5) * Math.PI * 2) / segments;
    const phi = ((side + 0.5) * Math.PI * 2) / sides;
    return {
      points: [
        point(segment, side),
        point(segment + 1, side),
        point(segment + 1, side + 1),
        point(segment, side + 1),
      ],
      normal: rotate(
        [Math.cos(theta) * Math.cos(phi), Math.sin(theta) * Math.cos(phi), Math.sin(phi)],
        pitch,
        yaw,
      ),
    };
  });
}

export function mountSpatial(section: HTMLElement) {
  const canvas = section.querySelector<HTMLCanvasElement>('canvas');
  const angle = section.querySelector<HTMLInputElement>('#spatial-angle');
  const lens = section.querySelector<HTMLInputElement>('#spatial-lens');
  const light = section.querySelector<HTMLInputElement>('#spatial-light');
  const material = section.querySelector<HTMLSelectElement>('#spatial-material');
  const context = canvas?.getContext('2d');
  if (!canvas || !context || !angle || !lens || !light || !material) return;

  const deep = getComputedStyle(section).getPropertyValue('--cd-color-background-deep');
  const scene = [
    ...ring(116, 10, 0.24, -0.58),
    ...ring(90, 9, 1.04, 0.86),
    ...ring(65, 8, -0.82, -0.87),
  ];

  const render = () => {
    const yaw = (angle.valueAsNumber * Math.PI) / 180;
    const focal = lens.valueAsNumber;
    const lightX = light.valueAsNumber / 125;
    const metallic = material.value === 'metal';

    const halo = context.createRadialGradient(300, 145, 12, 320, 180, 290);
    halo.addColorStop(0, '#38320f');
    halo.addColorStop(1, deep);
    context.fillStyle = halo;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const faces = scene
      .map(({ points, normal }) => {
        const world = points.map((point) => rotate(point, 0.24, yaw));
        const depth = world.reduce((sum, point) => sum + point[2], 0) / world.length;
        return { world, depth, normal: rotate(normal, 0.24, yaw) };
      })
      .sort((left, right) => right.depth - left.depth);

    for (const face of faces) {
      const [nx, ny, nz] = face.normal;
      const incidence = Math.min(1, Math.max(0, nx * lightX - ny * 0.42 - nz * 0.68));
      const shine = metallic ? Math.pow(incidence, 6) * 13 : 0;
      const value = 24 + incidence * (metallic ? 40 : 48) + shine;
      const color = `hsl(${metallic ? 46 : 48} ${metallic ? 91 : 78}% ${value}%)`;

      context.beginPath();
      for (const [index, [x, y, z]] of face.world.entries()) {
        const scale = focal / (440 + z);
        const projectedX = WIDTH / 2 + x * scale;
        const projectedY = HEIGHT / 2 + y * scale;
        if (index === 0) context.moveTo(projectedX, projectedY);
        else context.lineTo(projectedX, projectedY);
      }
      context.closePath();
      context.fillStyle = color;
      context.strokeStyle = color;
      context.lineWidth = 0.65;
      context.fill();
      context.stroke();
    }
  };

  const schedule = scheduleFrame(render);
  for (const input of [angle, lens, light]) input.addEventListener('input', schedule);
  material.addEventListener('change', schedule);
  render();
  const fallback = section.querySelector<HTMLElement>('.experiment__fallback');
  if (fallback) fallback.hidden = true;
  canvas.hidden = false;
}
