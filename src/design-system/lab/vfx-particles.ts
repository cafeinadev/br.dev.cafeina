/**
 * Interface do experimento de partículas em compute WGSL (#58). Sem WebGPU, o quadro estático
 * do HTML continua no lugar e o motivo aparece no status. O motor (vfx-particles-gpu) só é
 * baixado quando navigator.gpu existe.
 */
import type { ParticleEngine, ParticleFrame, ParticleMode } from './vfx-particles-gpu';

const STEP = 1 / 60;
const KEY_STEP = 0.08;

export function mountVfxParticles(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const canvas = $<HTMLCanvasElement>('#vp-canvas');
  const fallback = $<HTMLElement>('#vp-static');
  const controls = $<HTMLElement>('#vp-controls');
  const playBtn = $<HTMLButtonElement>('#vp-play');
  const countSel = $<HTMLSelectElement>('#vp-count');
  const modeSel = $<HTMLSelectElement>('#vp-mode');
  const statusEl = $<HTMLElement>('#vp-status');
  const readout = $<HTMLElement>('#vp-readout');
  if (!canvas || !fallback || !controls || !playBtn || !countSel || !modeSel || !statusEl) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state: ParticleFrame = {
    dt: STEP,
    time: 0,
    count: Number(countSel.value),
    mode: modeSel.value as ParticleMode,
    pointerX: 0,
    pointerY: 0,
    pointerActive: false,
  };
  let engine: ParticleEngine | null = null;
  let playing = false;
  let inView = false;
  let raf = 0;
  let last = 0;
  let fpsTime = 0;
  let fpsFrames = 0;
  const formatCount = (n: number) => n.toLocaleString('pt-BR');
  const setStatus = (text: string) => {
    statusEl.textContent = text;
  };

  const size = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    return {
      width: Math.max(1, Math.round(canvas.clientWidth * ratio)),
      height: Math.max(1, Math.round(canvas.clientHeight * ratio)),
    };
  };

  const draw = () => {
    if (!engine) return;
    const { width, height } = size();
    engine.frame(state, width, height);
  };

  const tick = (now: number) => {
    raf = 0;
    if (!engine || !playing || !inView || document.hidden) return;
    const elapsed = last ? Math.min((now - last) / 1000, 0.05) : STEP;
    last = now;
    state.dt = elapsed;
    state.time += elapsed;
    draw();
    fpsFrames++;
    if (now - fpsTime >= 500) {
      const fps = Math.round((fpsFrames * 1000) / (now - fpsTime));
      if (readout) readout.textContent = `${fps} fps · ${formatCount(state.count)} partículas`;
      fpsTime = now;
      fpsFrames = 0;
    }
    raf = requestAnimationFrame(tick);
  };

  const schedule = () => {
    if (raf || !engine || !playing || !inView || document.hidden) return;
    last = 0;
    fpsTime = performance.now();
    fpsFrames = 0;
    raf = requestAnimationFrame(tick);
  };

  const syncPlay = () => {
    playBtn.setAttribute('aria-pressed', String(playing));
    playBtn.textContent = playing ? 'Pausar' : 'Reproduzir';
  };

  const settleStill = () => {
    if (!engine) return;
    // Quadro estático determinístico: avança a simulação sem animar e desenha uma vez.
    const { width, height } = size();
    state.dt = STEP;
    engine.step(state, 90, width, height);
    state.time += 90 * STEP;
    draw();
    if (readout) readout.textContent = `Quadro estático · ${formatCount(state.count)} partículas`;
  };

  const applyReduced = () => {
    playBtn.disabled = !engine || reduced.matches;
    if (reduced.matches) {
      playing = false;
      syncPlay();
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      settleStill();
    }
  };

  const fallBack = (reason: string) => {
    engine = null;
    playing = false;
    canvas.hidden = true;
    fallback.hidden = false;
    playBtn.disabled = true;
    countSel.disabled = true;
    modeSel.disabled = true;
    syncPlay();
    setStatus(`Quadro estático: ${reason}.`);
  };

  playBtn.addEventListener('click', () => {
    if (!engine || reduced.matches) return;
    playing = !playing;
    syncPlay();
    setStatus(playing ? 'Simulação em andamento.' : 'Simulação pausada.');
    schedule();
  });

  countSel.addEventListener('change', () => {
    state.count = Number(countSel.value);
    setStatus(`${formatCount(state.count)} partículas no compute pass.`);
    if (!playing) settleStill();
  });

  modeSel.addEventListener('change', () => {
    state.mode = modeSel.value as ParticleMode;
    setStatus(state.mode === 'vortex' ? 'Modo vórtice.' : 'Modo campo de fluxo.');
    if (!playing) settleStill();
  });

  const toClip = (event: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    state.pointerX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    state.pointerY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
  };
  canvas.addEventListener('pointermove', (event) => {
    toClip(event);
    state.pointerActive = true;
  });
  canvas.addEventListener('pointerleave', () => {
    state.pointerActive = false;
  });
  canvas.addEventListener('keydown', (event) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, KEY_STEP],
      ArrowDown: [0, -KEY_STEP],
    };
    if (event.key === 'Escape') {
      state.pointerActive = false;
      return;
    }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    state.pointerActive = true;
    state.pointerX = Math.max(-1, Math.min(1, state.pointerX + move[0]));
    state.pointerY = Math.max(-1, Math.min(1, state.pointerY + move[1]));
    if (!playing) draw();
  });

  new IntersectionObserver(([entry]) => {
    inView = Boolean(entry?.isIntersecting);
    if (inView) schedule();
  }).observe(canvas);
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', () => {
    applyReduced();
    if (!reduced.matches && engine) {
      playing = true;
      syncPlay();
      schedule();
    }
  });

  controls.hidden = false;
  if (!('gpu' in navigator)) {
    fallBack('este navegador não expõe WebGPU (navigator.gpu)');
    return;
  }
  setStatus('Iniciando WebGPU…');
  void import('./vfx-particles-gpu')
    .then(({ createParticleEngine }) => createParticleEngine(canvas))
    .then(async (result) => {
      if ('reason' in result) {
        fallBack(result.reason);
        return;
      }
      const errors = await result.engine.compilationErrors();
      if (errors.length) {
        result.engine.destroy();
        fallBack(`o WGSL não compilou (${errors[0]})`);
        return;
      }
      engine = result.engine;
      engine.lost.then((reason) => {
        if (engine) fallBack(`o dispositivo WebGPU foi perdido (${reason})`);
      });
      canvas.hidden = false;
      fallback.hidden = true;
      playing = !reduced.matches;
      syncPlay();
      applyReduced();
      setStatus(
        reduced.matches
          ? 'WebGPU ativo · quadro estático (movimento reduzido).'
          : `WebGPU ativo (${engine.adapterLabel}) · compute shader WGSL.`,
      );
      if (!reduced.matches) {
        draw();
        schedule();
      }
    })
    .catch((error: unknown) =>
      fallBack(error instanceof Error ? error.message : 'falha ao iniciar o WebGPU'),
    );
}
