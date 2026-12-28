import { mountRenderer } from './canvas-renderer';
import type { ParticleMode } from './vfx-particles-gpu';
import { startParticles, type ParticleInput } from './vfx-particles-loop';

const KEY_STEP = 0.08;

export function mountVfxParticles(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('.vp-stage');
  const canvas = $<HTMLCanvasElement>('#vp-canvas');
  const fallback = $<HTMLElement>('#vp-static');
  const controls = $<HTMLElement>('#vp-controls');
  const playBtn = $<HTMLButtonElement>('#vp-play');
  const countSel = $<HTMLSelectElement>('#vp-count');
  const modeSel = $<HTMLSelectElement>('#vp-mode');
  const statusEl = $<HTMLElement>('#vp-status');
  const readout = $<HTMLElement>('#vp-readout');
  if (!stage || !canvas || !fallback || !controls || !playBtn || !countSel || !modeSel || !statusEl)
    return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state: ParticleInput = {
    count: Number(countSel.value),
    mode: modeSel.value as ParticleMode,
    pointerX: 0,
    pointerY: 0,
    pointerActive: false,
    playing: !reduced.matches,
    reduced: reduced.matches,
  };
  let ready = false;
  let paused = false;
  const count = () => state.count.toLocaleString('pt-BR');
  const syncPlay = () => {
    state.playing = ready && !paused && !state.reduced;
    playBtn.disabled = !ready || state.reduced;
    playBtn.setAttribute('aria-pressed', String(state.playing));
    playBtn.textContent = state.playing ? 'Pausar' : 'Reproduzir';
    if (readout && !state.playing)
      readout.textContent = ready ? `Quadro estático · ${count()} partículas` : '';
  };
  const fail = (reason: string) => {
    ready = false;
    fallback.hidden = false;
    countSel.disabled = true;
    modeSel.disabled = true;
    syncPlay();
    statusEl.textContent = `Quadro estático: ${reason}.`;
  };
  controls.hidden = false;
  if (!navigator.gpu) {
    canvas.dataset.renderer = 'static';
    fail('este navegador não expõe WebGPU (navigator.gpu)');
    return;
  }
  statusEl.textContent = 'Iniciando WebGPU…';
  const { sync, queue } = mountRenderer(
    stage,
    state,
    () => new Worker(new URL('./vfx-particles-worker.ts', import.meta.url), { type: 'module' }),
    async (target, report) => {
      const { createParticleEngine } = await import('./vfx-particles-gpu');
      return startParticles(await createParticleEngine(target), report);
    },
    (result) => {
      if ('error' in result) return fail(result.error);
      if ('fps' in result) {
        if (readout && state.playing)
          readout.textContent = `${result.fps} fps · ${count()} partículas`;
        return;
      }
      ready = true;
      fallback.hidden = true;
      syncPlay();
      statusEl.textContent = state.reduced
        ? 'WebGPU ativo · quadro estático (movimento reduzido).'
        : `WebGPU ativo (${result.ready}) · compute shader WGSL.`;
    },
  );
  playBtn.addEventListener('click', () => {
    paused = !paused;
    syncPlay();
    statusEl.textContent = state.playing ? 'Simulação em andamento.' : 'Simulação pausada.';
    sync();
  });
  countSel.addEventListener('change', () => {
    state.count = Number(countSel.value);
    statusEl.textContent = `${count()} partículas no compute pass.`;
    syncPlay();
    sync();
  });
  modeSel.addEventListener('change', () => {
    state.mode = modeSel.value as ParticleMode;
    statusEl.textContent = state.mode === 'vortex' ? 'Modo vórtice.' : 'Modo campo de fluxo.';
    sync();
  });
  stage.addEventListener('pointermove', (event) => {
    if (!state.playing) return;
    const rect = stage.getBoundingClientRect();
    state.pointerX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    state.pointerY = 1 - ((event.clientY - rect.top) / rect.height) * 2;
    state.pointerActive = true;
    queue();
  });
  stage.addEventListener('pointerleave', () => {
    state.pointerActive = false;
    queue();
  });
  stage.addEventListener('keydown', (event) => {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, KEY_STEP],
      ArrowDown: [0, -KEY_STEP],
    };
    if (event.key === 'Escape') {
      state.pointerActive = false;
      sync();
      return;
    }
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    state.pointerActive = true;
    state.pointerX = Math.max(-1, Math.min(1, state.pointerX + move[0]));
    state.pointerY = Math.max(-1, Math.min(1, state.pointerY + move[1]));
    sync();
  });
  reduced.addEventListener('change', () => {
    state.reduced = reduced.matches;
    syncPlay();
    if (ready)
      statusEl.textContent = state.playing ? 'Simulação em andamento.' : 'Simulação pausada.';
    sync();
  });
}
