import './kinetic-spatial.css';
import type { KineticDirection, KineticIntensity, KineticUnit } from './kinetic-snippets';

export interface SpatialSegmentPart {
  text: string;
  isToken: boolean;
}

export interface SpatialMountContext {
  stage: HTMLElement;
  visualEl: HTMLElement;
  rawText: string;
  trimmed: string;
  unit: KineticUnit;
  duration: number;
  intensity: KineticIntensity;
  direction: KineticDirection;
  reducedMotion: boolean;
  scrub: number;
  scrubInput: HTMLInputElement | null;
  scrubValueEl: HTMLElement | null;
  countBadge: HTMLElement | null;
  signal: AbortSignal;
  isPaused: () => boolean;
  segmentGraphemes: (text: string) => SpatialSegmentPart[];
  segmentWords: (text: string) => SpatialSegmentPart[];
  buildTokens: (unit: KineticUnit, extraClass: string) => HTMLElement[];
}

export interface SpatialHandle {
  setScrub: (pct: number) => void;
  setPaused: (paused: boolean) => void;
}

function clamp01(val: number): number {
  return Math.min(1, Math.max(0, val));
}

export function mount3dEffect(ctx: SpatialMountContext): SpatialHandle {
  const { stage, visualEl, trimmed, intensity, reducedMotion, scrub, scrubInput, scrubValueEl } =
    ctx;
  const depthStep = intensity === 'subtle' ? 2.2 : intensity === 'expressive' ? 5 : 3.5;
  const maxYaw = intensity === 'subtle' ? 14 : intensity === 'expressive' ? 30 : 22;
  const maxPitch = intensity === 'subtle' ? 10 : intensity === 'expressive' ? 22 : 16;

  const wrap = document.createElement('div');
  wrap.className = 'kt-3d-wrap';

  const grid = document.createElement('div');
  grid.className = 'kt-3d-grid';
  grid.setAttribute('aria-hidden', 'true');

  const rig = document.createElement('div');
  rig.className = 'kt-3d-rig';

  const totalSlices = 8;
  for (let i = totalSlices; i >= 1; i--) {
    const slice = document.createElement('span');
    const tier =
      i <= 2
        ? 'kt-3d-slice--bevel'
        : i === totalSlices
          ? 'kt-3d-slice--shadow'
          : 'kt-3d-slice--body';
    slice.className = `kt-3d-slice ${tier} kt-phrase`;
    slice.setAttribute('aria-hidden', 'true');
    slice.style.setProperty('--kt-z', `${(-i * depthStep).toFixed(1)}px`);
    slice.textContent = trimmed;
    rig.appendChild(slice);
  }

  const face = document.createElement('span');
  face.className = 'kt-3d-face kt-phrase';
  face.textContent = trimmed;
  rig.appendChild(face);

  wrap.append(grid, rig);
  visualEl.replaceChildren(wrap);

  let targetYaw = ((scrub - 50) / 50) * maxYaw * 0.7;
  let targetPitch = -((scrub - 50) / 50) * maxPitch * 0.45;
  let curYaw = targetYaw;
  let curPitch = targetPitch;
  let hovering = false;
  let manualLock = false;
  let rafId = 0;

  const applyPose = (pitch: number, yaw: number) => {
    if (reducedMotion) {
      rig.style.setProperty('--kt-rx', '0deg');
      rig.style.setProperty('--kt-ry', '0deg');
      return;
    }
    rig.style.setProperty('--kt-rx', `${pitch.toFixed(2)}deg`);
    rig.style.setProperty('--kt-ry', `${yaw.toFixed(2)}deg`);
  };

  const applyFromPct = (pct: number) => {
    const ratio = (Math.min(100, Math.max(0, pct)) - 50) / 50;
    targetYaw = ratio * maxYaw;
    targetPitch = -ratio * maxPitch * 0.65;
    stage.style.setProperty('--kt-light-x', `${(50 + ratio * 38).toFixed(1)}%`);
    stage.style.setProperty('--kt-light-y', `${(38 - ratio * 22).toFixed(1)}%`);
  };

  if (reducedMotion) {
    applyPose(0, 0);
    return { setScrub: () => {}, setPaused: () => {} };
  }

  const tick = (now: number) => {
    if (ctx.signal.aborted) return;
    if (!ctx.isPaused() && !hovering && !manualLock) {
      targetYaw = Math.sin(now * 0.0016) * maxYaw * 0.85;
      targetPitch = Math.cos(now * 0.0012) * maxPitch * 0.65;
      stage.style.setProperty('--kt-light-x', `${(50 + Math.sin(now * 0.0016) * 32).toFixed(1)}%`);
      stage.style.setProperty('--kt-light-y', `${(40 - Math.cos(now * 0.0012) * 20).toFixed(1)}%`);
    }
    curYaw += (targetYaw - curYaw) * 0.14;
    curPitch += (targetPitch - curPitch) * 0.14;
    applyPose(curPitch, curYaw);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  // Touch drives the rig too: the stage is `touch-action: pan-y`, so horizontal
  // drags reach these handlers while vertical swipes still scroll the page.
  const followPointer = (ev: PointerEvent) => {
    hovering = true;
    manualLock = false;
    const r = stage.getBoundingClientRect();
    const nx = clamp01((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
    const ny = clamp01((ev.clientY - r.top) / Math.max(1, r.height)) * 2 - 1;
    targetYaw = nx * maxYaw;
    targetPitch = -ny * maxPitch;
    stage.style.setProperty('--kt-light-x', `${((nx + 1) * 50).toFixed(1)}%`);
    stage.style.setProperty('--kt-light-y', `${((ny + 1) * 50).toFixed(1)}%`);
  };
  stage.addEventListener('pointerdown', followPointer, { signal: ctx.signal });
  stage.addEventListener('pointermove', followPointer, { signal: ctx.signal });

  stage.addEventListener(
    'pointerleave',
    () => {
      hovering = false;
    },
    { signal: ctx.signal },
  );

  stage.addEventListener(
    'keydown',
    (ev) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(ev.key)) return;
      ev.preventDefault();
      manualLock = true;
      let val = Number(scrubInput?.value ?? 50);
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') val = Math.max(0, val - 10);
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') val = Math.min(100, val + 10);
      if (ev.key === 'Home') {
        val = 50;
        manualLock = false;
      }
      if (scrubInput) scrubInput.value = String(val);
      if (scrubValueEl) scrubValueEl.textContent = `${val}%`;
      applyFromPct(val);
    },
    { signal: ctx.signal },
  );

  ctx.signal.addEventListener('abort', () => cancelAnimationFrame(rafId));

  return {
    setScrub: (pct) => {
      manualLock = true;
      applyFromPct(pct);
    },
    setPaused: (paused) => {
      if (!paused) manualLock = false;
    },
  };
}

export function mountScrollEffect(ctx: SpatialMountContext): SpatialHandle {
  const {
    stage,
    visualEl,
    unit,
    intensity,
    direction,
    reducedMotion,
    scrubInput,
    scrubValueEl,
    countBadge,
  } = ctx;

  const root = document.createElement('div');
  root.className = 'kt-scroll-stage';

  const hud = document.createElement('div');
  hud.className = 'kt-scroll-hud';
  hud.innerHTML =
    '<span>Rolagem na tela: <strong data-kt-scroll-pct>0%</strong></span><span class="kt-scroll-bar" aria-hidden="true"><i data-kt-scroll-fill></i></span>';
  const hudPctEl = hud.querySelector<HTMLElement>('[data-kt-scroll-pct]');
  const hudFillEl = hud.querySelector<HTMLElement>('[data-kt-scroll-fill]');

  const body = document.createElement('div');
  body.className = 'kt-scroll-body';
  visualEl.replaceChildren(body);
  const tokens = ctx.buildTokens(unit === 'line' ? 'word' : unit, 'kt-token--scroll');
  const renderedNodes = Array.from(visualEl.childNodes);
  body.replaceChildren(...renderedNodes);
  root.append(hud, body);
  visualEl.replaceChildren(root);

  const liftMax = intensity === 'subtle' ? 14 : intensity === 'expressive' ? 38 : 24;
  const xDrift = direction === 'left' ? 18 : direction === 'right' ? -18 : 0;

  const computeScrollRatio = () => {
    const r = stage.getBoundingClientRect();
    const center = r.top + r.height * 0.5;
    return clamp01((innerHeight * 0.84 - center) / Math.max(1, innerHeight * 0.66));
  };

  let visible = true;
  let scrollRaf = 0;
  let introRaf = 0;

  const applyProgress = (ratio: number, syncSlider = false) => {
    const clamped = clamp01(ratio);
    const pct = Math.round(clamped * 100);
    if (hudPctEl) hudPctEl.textContent = `${pct}%`;
    if (hudFillEl) hudFillEl.style.transform = `scaleX(${clamped.toFixed(4)})`;
    if (countBadge) countBadge.textContent = `${pct}%`;
    if (syncSlider) {
      if (scrubInput) scrubInput.value = String(pct);
      if (scrubValueEl) scrubValueEl.textContent = `${pct}%`;
    }

    tokens.forEach((tk, idx) => {
      if (reducedMotion) {
        tk.dataset.scrollState = 'solid';
        tk.style.transform = 'none';
        return;
      }
      const pos = tokens.length > 1 ? idx / (tokens.length - 1) : 0;
      const local = clamp01((clamped * 1.35 - pos * 0.55) / 0.45);
      const y = (1 - local) * liftMax;
      const x = (1 - local) * xDrift;
      const rx = (1 - local) * -36;
      const sc = 0.86 + local * 0.14;
      tk.style.transform = `perspective(500px) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotateX(${rx.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
      tk.dataset.scrollState = local < 0.25 ? 'outline' : local < 0.88 ? 'crest' : 'solid';
    });
  };

  if (reducedMotion) {
    applyProgress(1, false);
    return { setScrub: () => {}, setPaused: () => {} };
  }

  // Sweep curto inicial para demonstrar imediatamente o efeito wavefront ao clicar na aba
  const targetRatio = Math.max(0.55, computeScrollRatio());
  const t0 = performance.now();
  const sweep = (now: number) => {
    if (ctx.signal.aborted) return;
    const u = clamp01((now - t0) / Math.max(380, Math.min(900, ctx.duration * 1.4)));
    const eased = 1 - (1 - u) ** 3;
    applyProgress(eased * targetRatio, true);
    if (u < 1) {
      introRaf = requestAnimationFrame(sweep);
    } else {
      introRaf = 0;
    }
  };
  introRaf = requestAnimationFrame(sweep);

  const onScroll = () => {
    if (!visible || scrollRaf) return;
    if (introRaf) {
      cancelAnimationFrame(introRaf);
      introRaf = 0;
    }
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      applyProgress(computeScrollRatio(), true);
    });
  };

  window.addEventListener('scroll', onScroll, { passive: true, signal: ctx.signal });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry?.isIntersecting ?? true;
      },
      { threshold: 0 },
    );
    io.observe(stage);
    ctx.signal.addEventListener('abort', () => io.disconnect());
  }

  stage.addEventListener(
    'keydown',
    (ev) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key))
        return;
      ev.preventDefault();
      if (introRaf) {
        cancelAnimationFrame(introRaf);
        introRaf = 0;
      }
      let val = Number(scrubInput?.value ?? 50);
      if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') val = Math.max(0, val - 10);
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') val = Math.min(100, val + 10);
      if (ev.key === 'Home') val = 0;
      if (ev.key === 'End') val = 100;
      applyProgress(val / 100, true);
    },
    { signal: ctx.signal },
  );

  ctx.signal.addEventListener('abort', () => {
    cancelAnimationFrame(introRaf);
    cancelAnimationFrame(scrollRaf);
  });

  return {
    setScrub: (pct) => {
      if (introRaf) {
        cancelAnimationFrame(introRaf);
        introRaf = 0;
      }
      applyProgress(pct / 100, false);
    },
    setPaused: () => {},
  };
}

export function mountInteractiveEffect(ctx: SpatialMountContext): SpatialHandle {
  const {
    stage,
    visualEl,
    rawText,
    intensity,
    reducedMotion,
    scrubInput,
    scrubValueEl,
    countBadge,
  } = ctx;

  const container = document.createElement('div');
  container.className = 'kt-interactive-stage';

  const halo = document.createElement('div');
  halo.className = 'kt-interactive-halo';
  halo.setAttribute('aria-hidden', 'true');

  const hint = document.createElement('p');
  hint.className = 'kt-interactive-hint';
  hint.textContent = reducedMotion
    ? 'Campo magnético desativado com movimento reduzido.'
    : 'Passe o cursor, arraste com o dedo ou navegue com as setas ← → ↑ ↓.';

  const textWrap = document.createElement('div');
  textWrap.className = 'kt-interactive-text';

  interface Particle {
    el: HTMLElement;
    cx: number;
    cy: number;
    tx: number;
    ty: number;
    sc: number;
    rot: number;
    w: number;
    line: number;
  }

  const particles: Particle[] = [];
  const paragraphs = rawText.split(/\r?\n/);

  paragraphs.forEach((pText, pIdx) => {
    const pEl = document.createElement('span');
    pEl.className = 'kt-paragraph';
    if (!pText.trim()) {
      pEl.textContent = pIdx < paragraphs.length - 1 ? '\u00a0' : '';
      textWrap.appendChild(pEl);
      return;
    }

    for (const part of ctx.segmentWords(pText)) {
      if (!part.isToken) {
        const space = document.createElement('span');
        space.className = 'kt-space';
        space.textContent = part.text;
        pEl.appendChild(space);
        continue;
      }

      const wordKeep = document.createElement('span');
      wordKeep.className = 'kt-word-keep';
      for (const ch of ctx.segmentGraphemes(part.text)) {
        const tk = document.createElement('span');
        tk.className = 'kt-token kt-token--interactive';
        tk.textContent = ch.text;
        wordKeep.appendChild(tk);
        particles.push({ el: tk, cx: 0, cy: 0, tx: 0, ty: 0, sc: 1, rot: 0, w: 0, line: 0 });
      }
      pEl.appendChild(wordKeep);
    }

    textWrap.appendChild(pEl);
  });

  container.append(halo, hint, textWrap);
  visualEl.replaceChildren(container);

  if (countBadge) countBadge.textContent = `${particles.length} grafemas`;
  if (reducedMotion || particles.length === 0) {
    return { setScrub: () => {}, setPaused: () => {} };
  }

  const radius = intensity === 'subtle' ? 110 : intensity === 'expressive' ? 210 : 155;
  const maxPush = intensity === 'subtle' ? 12 : intensity === 'expressive' ? 30 : 20;
  const maxScale = intensity === 'subtle' ? 0.2 : intensity === 'expressive' ? 0.48 : 0.34;

  let focalX = -9999;
  let focalY = -9999;
  let active = false;
  let rafId = 0;

  const measureCenters = () => {
    const stageRect = container.getBoundingClientRect();
    for (const p of particles) {
      const r = p.el.getBoundingClientRect();
      p.cx = r.left - stageRect.left + r.width * 0.5;
      p.cy = r.top - stageRect.top + r.height * 0.5;
      p.w = r.width;
      p.line = Math.round(r.top - stageRect.top);
    }
  };

  measureCenters();
  const ro = new ResizeObserver(measureCenters);
  ro.observe(container);
  ctx.signal.addEventListener('abort', () => ro.disconnect());

  const goalX = new Float32Array(particles.length);
  const goalY = new Float32Array(particles.length);
  const goalSc = new Float32Array(particles.length);
  const goalRot = new Float32Array(particles.length);

  /**
   * Magnified glyphs grow around their centre, so on each line the neighbours are pushed
   * outward by the accumulated growth between them and the most magnified glyph. This keeps
   * letters (and the gaps between words) from overlapping while the field is active.
   */
  const spreadLines = () => {
    let a = 0;
    while (a < particles.length) {
      let b = a + 1;
      while (b < particles.length && particles[b].line === particles[a].line) b++;
      let peak = a;
      for (let i = a + 1; i < b; i++) if (goalSc[i] > goalSc[peak]) peak = i;
      const growth = (i: number) => particles[i].w * (goalSc[i] - 1);
      let offset = 0;
      for (let i = peak + 1; i < b; i++) {
        offset += (growth(i - 1) + growth(i)) / 2;
        goalX[i] += offset;
      }
      offset = 0;
      for (let i = peak - 1; i >= a; i--) {
        offset += (growth(i + 1) + growth(i)) / 2;
        goalX[i] -= offset;
      }
      a = b;
    }
  };

  const stepPhysics = () => {
    if (ctx.signal.aborted) return;
    let moving = active;

    particles.forEach((p, i) => {
      goalX[i] = 0;
      goalY[i] = 0;
      goalSc[i] = 1;
      goalRot[i] = 0;
      if (!active) {
        delete p.el.dataset.magnet;
        return;
      }
      const dx = p.cx - focalX;
      const dy = p.cy - focalY;
      const dist = Math.hypot(dx, dy);
      if (dist >= radius) {
        delete p.el.dataset.magnet;
        return;
      }
      const force = (1 - dist / radius) ** 2;
      const angle = Math.atan2(dy, dx);
      goalY[i] = Math.sin(angle) * force * maxPush * 0.65 - force * (maxPush * 0.85);
      goalSc[i] = 1 + force * maxScale;
      goalRot[i] = Math.max(-14, Math.min(14, -(dx / radius) * force * 24));
      p.el.dataset.magnet = force > 0.32 ? 'hot' : 'warm';
    });
    if (active) spreadLines();

    for (const [i, p] of particles.entries()) {
      p.tx += (goalX[i] - p.tx) * 0.2;
      p.ty += (goalY[i] - p.ty) * 0.2;
      p.sc += (goalSc[i] - p.sc) * 0.2;
      p.rot += (goalRot[i] - p.rot) * 0.2;

      const settled =
        Math.abs(p.tx) < 0.08 &&
        Math.abs(p.ty) < 0.08 &&
        Math.abs(p.sc - 1) < 0.002 &&
        Math.abs(p.rot) < 0.08;

      if (!settled) moving = true;
      p.el.style.transform = settled
        ? ''
        : `translate3d(${p.tx.toFixed(2)}px, ${p.ty.toFixed(2)}px, 0) scale(${p.sc.toFixed(3)}) rotate(${p.rot.toFixed(1)}deg)`;
    }

    if (moving) {
      rafId = requestAnimationFrame(stepPhysics);
    } else {
      rafId = 0;
    }
  };

  const wake = () => {
    if (!rafId && !ctx.signal.aborted) {
      rafId = requestAnimationFrame(stepPhysics);
    }
  };

  const setFocalPoint = (x: number, y: number, show: boolean) => {
    active = show;
    focalX = x;
    focalY = y;
    halo.style.setProperty('--kt-hx', `${x.toFixed(1)}px`);
    halo.style.setProperty('--kt-hy', `${y.toFixed(1)}px`);
    halo.dataset.active = String(show);
    wake();
  };

  // Pulso inicial ao abrir Interactive Typography para revelar o campo magnético
  const introStart = performance.now();
  let pointerEngaged = false;
  const runIntroWave = (now: number) => {
    if (ctx.signal.aborted || pointerEngaged) return;
    const progress = (now - introStart) / 850;
    if (progress <= 1) {
      const box = container.getBoundingClientRect();
      setFocalPoint(
        box.width * (0.08 + progress * 0.84),
        box.height * 0.55 + Math.sin(progress * Math.PI * 2) * 14,
        true,
      );
      requestAnimationFrame(runIntroWave);
    } else {
      setFocalPoint(-9999, -9999, false);
    }
  };
  requestAnimationFrame(runIntroWave);

  const followPointer = (ev: PointerEvent) => {
    pointerEngaged = true;
    const box = container.getBoundingClientRect();
    const x = ev.clientX - box.left;
    const y = ev.clientY - box.top;
    setFocalPoint(x, y, true);
    if (countBadge && box.width > 0) {
      countBadge.textContent = `${Math.round(clamp01(x / box.width) * 100)}%`;
    }
  };
  // Touch included (see the 3D rig above); lifting the finger relaxes the field.
  stage.addEventListener('pointerdown', followPointer, { signal: ctx.signal });
  stage.addEventListener('pointermove', followPointer, { signal: ctx.signal });

  stage.addEventListener(
    'pointerleave',
    () => {
      setFocalPoint(-9999, -9999, false);
      if (countBadge) countBadge.textContent = `${particles.length} grafemas`;
    },
    { signal: ctx.signal },
  );

  let vx = Number(scrubInput?.value ?? 50);
  let vy = 55;

  const applyVirtual = () => {
    pointerEngaged = true;
    const box = container.getBoundingClientRect();
    setFocalPoint((vx / 100) * Math.max(1, box.width), (vy / 100) * Math.max(1, box.height), true);
    if (scrubInput) scrubInput.value = String(vx);
    if (scrubValueEl) scrubValueEl.textContent = `${vx}%`;
    if (countBadge) countBadge.textContent = `${vx}%`;
  };

  stage.addEventListener(
    'keydown',
    (ev) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key))
        return;
      ev.preventDefault();
      if (ev.key === 'ArrowLeft') vx = Math.max(0, vx - 10);
      if (ev.key === 'ArrowRight') vx = Math.min(100, vx + 10);
      if (ev.key === 'ArrowUp') vy = Math.max(15, vy - 15);
      if (ev.key === 'ArrowDown') vy = Math.min(90, vy + 15);
      if (ev.key === 'Home') {
        vx = 50;
        vy = 55;
        setFocalPoint(-9999, -9999, false);
        return;
      }
      if (ev.key === 'End') vx = 100;
      applyVirtual();
    },
    { signal: ctx.signal },
  );

  ctx.signal.addEventListener('abort', () => cancelAnimationFrame(rafId));

  return {
    setScrub: (pct) => {
      vx = Math.min(100, Math.max(0, pct));
      applyVirtual();
    },
    setPaused: () => {},
  };
}
