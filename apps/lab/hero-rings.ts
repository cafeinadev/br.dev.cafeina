/**
 * Escultura de anéis do Hero da home do Lab, desenhada ao vivo num canvas 2D sobre a mesma ideia de
 * public/brand/aneis.webp. Ela gira ao entrar e repousa. Depois só se move em resposta: o ponteiro
 * inclina a peça e acende os anéis próximos, o clique solta um pulso que corre pelos anéis e cada
 * grupo do menu abaixo dá outra forma a ela.
 *
 * Sem movimento contínuo, não precisa de botão de pausa. Com prefers-reduced-motion fica a foto.
 */
const RINGS = 132;
const SIDES = 44;
const TAU = Math.PI * 2;
const INTRO_MS = 2600;

/** Lóbulos da trilha, amplitude deles, ondulação para fora do plano e espessura do tubo. */
type Form = readonly [lobes: number, bump: number, lift: number, tube: number];
const REST: Form = [3, 0.13, 0.34, 0.36];
/** Uma forma por grupo do menu: quatro torres, rolo aberto, cubo e o hexágono da marca. */
const FORMS: readonly Form[] = [
  [4, 0.05, 0.5, 0.26],
  [2, 0.02, 0.08, 0.46],
  [4, 0.16, 0.12, 0.34],
  [6, 0.07, 0.05, 0.3],
];

export function mountHeroRings(hero: HTMLElement): void {
  const art = hero.querySelector<HTMLElement>('.hub-hero__art');
  const canvas = art?.querySelector('canvas');
  const photo = art?.querySelector('img');
  const ctx = canvas?.getContext('2d');
  if (!art || !canvas || !photo || !ctx) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let still = reduced.matches;
  let visible = true;
  let frame = 0;
  let last = 0;
  let intro = 0;
  let width = 0;
  let height = 0;
  let form = REST;
  // Peso de cada número de lóbulos: a troca de forma mistura as ondas em vez de saltar.
  const lobes = [0, 0, 0, 1, 0, 0, 0];
  let [bump, lift, tube] = [REST[1], REST[2], REST[3]];
  let [turnX, turnY, aimX, aimY] = [0, 0, 0, 0];
  let heat = 0;
  let aimHeat = 0;
  const pointer = { x: 0, y: 0 };
  let pulse = -1;
  let spin = 0;

  const resize = () => {
    const ratio = Math.min(devicePixelRatio, 2);
    width = art.clientWidth;
    height = art.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };

  const draw = () => {
    ctx.clearRect(0, 0, width, height);
    const size = Math.min(width * 0.31, height * 0.345);
    const entry = 1 - (1 - intro) ** 3;
    const yaw = spin + turnX * 0.5 - (1 - entry) * 2.6;
    const pitch = 0.95 + turnY * 0.4 - (1 - entry) * 0.7;
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    const rings = Array.from({ length: Math.ceil(RINGS * Math.min(1, entry * 1.15)) }, (_, i) => {
      const a = (i / RINGS) * TAU;
      let wave = 0;
      for (let k = 2; k < lobes.length; k++) wave += lobes[k] * Math.sin(k * a + 0.6);
      const path = 1 + bump * wave;
      const rise = lift * Math.sin(2 * a + 0.4);
      // Distância até o pulso, dando a volta na peça.
      const gap = Math.abs(((i / RINGS - pulse + 1.5) % 1) - 0.5);
      const wavefront = pulse < 0 ? 0 : Math.exp(-((gap * 14) ** 2)) * (1 - pulse);
      const radius = tube * (1 + 0.22 * Math.sin(2 * a - 0.9) + wavefront * 0.55);
      const project = (x: number, y: number, z: number) => {
        const rx = x * cy - y * sy;
        const ry = x * sy + y * cy;
        const depth = ry * sp + z * cp;
        const near = 3.6 / (3.6 - depth);
        return [
          width / 2 + rx * size * near,
          height * 0.47 + (ry * cp - z * sp) * size * near,
          depth,
        ] as const;
      };
      const [x, y, depth] = project(path * Math.cos(a), path * Math.sin(a), rise);
      const points = Array.from({ length: SIDES }, (_, s) => {
        const t = (s / SIDES) * TAU;
        const out = path + radius * Math.cos(t);
        return project(out * Math.cos(a), out * Math.sin(a), rise + radius * Math.sin(t));
      });
      const reach = Math.hypot(x - pointer.x, y - pointer.y) / (size * 0.75);
      return { depth, points, glow: Math.min(1, heat * Math.exp(-reach * reach) + wavefront) };
    });
    rings.sort((a, b) => a.depth - b.depth);
    for (const { depth, points, glow } of rings) {
      ctx.beginPath();
      points.forEach(([x, y], s) => (s ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      // O miolo escurece o que está atrás e dá volume, como na foto.
      ctx.fillStyle = 'rgba(25, 27, 22, 0.42)';
      ctx.fill();
      const light = Math.max(0.18, Math.min(1, 0.58 + depth * 0.36)) + glow * 0.5;
      ctx.strokeStyle = `rgba(${253 + glow * 2}, ${218 + glow * 26}, ${13 + glow * 181}, ${light})`;
      ctx.lineWidth = 1.1 + glow * 0.9;
      ctx.stroke();
    }
  };

  const step = (now: number) => {
    const dt = Math.min(48, now - (last || now));
    last = now;
    const ease = 1 - Math.exp(-dt / 180);
    let moving = 0;
    const toward = (value: number, target: number) => {
      moving = Math.max(moving, Math.abs(target - value));
      return value + (target - value) * ease;
    };
    if (intro < 1) {
      intro = Math.min(1, intro + dt / INTRO_MS);
      moving = 1;
    }
    if (pulse >= 0) {
      pulse += dt / 1400;
      if (pulse > 1) pulse = -1;
      moving = 1;
    }
    lobes.forEach((value, k) => (lobes[k] = toward(value, k === form[0] ? 1 : 0)));
    bump = toward(bump, form[1]);
    lift = toward(lift, form[2]);
    tube = toward(tube, form[3]);
    turnX = toward(turnX, aimX);
    turnY = toward(turnY, aimY);
    heat = toward(heat, aimHeat);
    spin = toward(spin, form === REST ? 0 : 0.5);
    draw();
    frame = moving > 0.002 && visible && !still ? requestAnimationFrame(step) : 0;
  };
  const wake = () => {
    if (frame || still || !visible) return;
    last = 0;
    frame = requestAnimationFrame(step);
  };

  const show = () => {
    canvas.hidden = still;
    photo.hidden = !still;
    // Voltar da foto não repete a entrada.
    if (!still) resize();
    wake();
  };

  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const box = canvas.getBoundingClientRect();
    pointer.x = event.clientX - box.left;
    pointer.y = event.clientY - box.top;
    aimX = (pointer.x / box.width) * 2 - 1;
    aimY = (pointer.y / box.height) * 2 - 1;
    aimHeat = 1;
    wake();
  });
  hero.addEventListener('pointerleave', () => {
    [aimX, aimY, aimHeat] = [0, 0, 0];
    wake();
  });
  art.addEventListener('click', () => {
    pulse = 0;
    wake();
  });

  const groups = document.querySelectorAll('.hub-index .experience-index__group');
  const shape = (next: Form) => {
    form = next;
    wake();
  };
  groups.forEach((group, k) => {
    for (const enter of ['pointerenter', 'focusin'])
      group.addEventListener(enter, () => shape(FORMS[k] ?? REST));
    for (const leave of ['pointerleave', 'focusout'])
      group.addEventListener(leave, () => shape(REST));
  });

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    wake();
  }).observe(art);
  new ResizeObserver(() => {
    if (still) return;
    resize();
    draw();
  }).observe(art);
  reduced.addEventListener('change', (event) => {
    still = event.matches;
    show();
  });
  show();
}
