/**
 * Produto 3D do /lab/spatial/ (2.9 / #71). Este módulo leve só liga os controles; o Three.js
 * (product-3d-scene) é baixado depois do clique em "Carregar cena 3D". Sem JavaScript, com
 * falha de GPU ou antes do clique, fica o pôster renderizado no Blender.
 */
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import type { FinishId, ProductScene, ProductView } from './product-3d-scene';

const MODEL_URL = new URL('./media/caneca.glb', import.meta.url).href;
// A cônica e o copo só são baixados quando um acabamento deles é escolhido.
const CONICA_URL = new URL('./media/caneca-conica.glb', import.meta.url).href;
const TERMICO_URL = new URL('./media/copo-termico.glb', import.meta.url).href;
// Mesmo enquadramento do pôster (scripts/blender/caneca.py, POSTER_FRAMING).
const FRAMING = 2.5;
const FINISH_LABEL: Record<FinishId, string> = {
  grafite: 'Grafite',
  amarelo: 'Esmalte amarelo',
  branco: 'Cerâmica branca',
  'conica-amarela': 'Cônica amarela',
  'conica-amarela-mono': 'Cônica amarela, logo preto',
  'conica-preta': 'Cônica preta',
  'conica-preta-mono': 'Cônica preta, logo preto',
  'termico-preto': 'Copo térmico preto, gravação a laser',
  'termico-amarelo': 'Copo térmico amarelo, gravação a laser',
};
const FINISH_KEYS: Record<string, FinishId> = {
  '1': 'grafite',
  '2': 'amarelo',
  '3': 'branco',
  '4': 'conica-amarela',
  '5': 'conica-amarela-mono',
  '6': 'conica-preta',
  '7': 'conica-preta-mono',
  '8': 'termico-preto',
  '9': 'termico-amarelo',
};
const OPTIONS = { framing: FRAMING, conicaUrl: CONICA_URL, termicoUrl: TERMICO_URL };
// Modelos baixados sob demanda: prefixo do acabamento, nome no status e marca no palco.
const LAZY_MODELS = [
  { prefix: 'conica', name: 'a caneca cônica' },
  { prefix: 'termico', name: 'o copo térmico' },
] as const;
const ROTATE_STEP = 15;
const TILT_STEP = 8;
const ZOOM_STEP = 1.15;

export function mountProduct3d(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('#p3d-stage');
  const poster = $<HTMLImageElement>('#p3d-poster');
  const firstCanvas = $<HTMLCanvasElement>('#p3d-canvas');
  const loadBtn = $<HTMLButtonElement>('#p3d-load');
  const finishSet = $<HTMLFieldSetElement>('#p3d-finish');
  const spinBtn = $<HTMLButtonElement>('#p3d-spin');
  const resetBtn = $<HTMLButtonElement>('#p3d-reset');
  const statusEl = $<HTMLElement>('#p3d-status');
  if (
    !stage ||
    !poster ||
    !firstCanvas ||
    !loadBtn ||
    !finishSet ||
    !spinBtn ||
    !resetBtn ||
    !statusEl
  ) {
    return;
  }

  let canvas: HTMLCanvasElement = firstCanvas;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: ProductScene | null = null;
  let finish: FinishId = 'grafite';
  let spin = false;
  let inView = true;
  let announceTimer = 0;
  let reason = '';

  const setStatus = (text: string) => {
    statusEl.textContent = text;
  };

  const describe = (view: ProductView) =>
    `Ângulo ${Math.round(view.azimuth)}°, inclinação ${Math.round(view.elevation)}°, zoom ${Math.round(view.zoom * 100)}%, acabamento ${FINISH_LABEL[finish]}.`;

  const announce = () => {
    if (!scene) return;
    window.clearTimeout(announceTimer);
    announceTimer = window.setTimeout(() => {
      if (!scene) return;
      const view = scene.view();
      stage.dataset.azimuth = String(Math.round(view.azimuth));
      stage.dataset.zoom = view.zoom.toFixed(2);
      setStatus(describe(view));
    }, 250);
  };

  const sync = () => {
    scene?.setRunning(spin && inView && !document.hidden);
  };

  const setSpin = (on: boolean) => {
    spin = on;
    spinBtn.setAttribute('aria-pressed', String(on));
    scene?.setSpin(on);
    sync();
  };

  let finishRequest = 0;
  const setFinish = async (id: FinishId) => {
    finish = id;
    for (const input of finishSet.querySelectorAll<HTMLInputElement>('input')) {
      input.checked = input.value === id;
    }
    if (!scene) {
      stage.dataset.finish = id;
      return;
    }
    const request = ++finishRequest;
    const lazy = LAZY_MODELS.find((model) => id.startsWith(model.prefix));
    const loading = lazy !== undefined && !(lazy.prefix in stage.dataset);
    if (lazy && loading) {
      stage.setAttribute('aria-busy', 'true');
      setStatus(`Carregando ${lazy.name}…`);
    }
    try {
      await scene.setFinish(id);
      if (lazy) stage.dataset[lazy.prefix] = '';
    } catch (error) {
      if (lazy && request === finishRequest) {
        const name = lazy.name.charAt(0).toUpperCase() + lazy.name.slice(1);
        setStatus(
          `${name} não abriu: ${error instanceof Error ? error.message : 'falha de rede'}.`,
        );
      }
      return;
    } finally {
      if (loading) stage.removeAttribute('aria-busy');
    }
    // Só o último pedido marca o palco (duas escolhas rápidas não se atropelam).
    if (request !== finishRequest) return;
    stage.dataset.finish = id;
    announce();
  };

  const nudge = (next: Partial<ProductView>) => {
    if (!scene) return;
    scene.setView(next);
    announce();
  };

  const fail = (why: string) => {
    canvas.hidden = true;
    poster.hidden = false;
    stage.dataset.backend = 'poster';
    reportBackend('poster', why);
    loadBtn.hidden = true;
    setStatus(`Pôster estático: ${why}.`);
  };

  const load = async () => {
    loadBtn.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    setStatus('Carregando Three.js e o modelo glTF…');
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createProductScene } = await import('./product-3d-scene');
      canvas.hidden = false;
      overlay(canvas);
      try {
        scene = await createProductScene(canvas, MODEL_URL, reason !== '', OPTIONS);
      } catch (error) {
        if (reason) throw error;
        // O canvas já tem contexto webgpu: um canvas novo recebe o WebGL2.
        reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        canvas = fresh;
        bindCanvas(canvas);
        scene = await createProductScene(canvas, MODEL_URL, true, OPTIONS);
      }
    } catch (error) {
      scene = null;
      fail(error instanceof Error ? error.message : 'a cena 3D não abriu');
      return;
    } finally {
      stage.removeAttribute('aria-busy');
    }
    // A cena abre no enquadramento do pôster e aparece por cima dele.
    dissolve(poster, canvas, reduced.matches);
    loadBtn.hidden = true;
    stage.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    stage.dataset.interactive = '';
    finishSet.disabled = false;
    spinBtn.disabled = false;
    resetBtn.disabled = false;
    // Sem anúncio: o status abaixo diz que a cena abriu.
    await scene.setFinish(finish).catch(() => undefined);
    stage.dataset.finish = finish;
    setSpin(!reduced.matches);
    const via =
      scene.backend === 'WebGPU'
        ? 'WebGPU'
        : `WebGL2 (WebGPU indisponível: ${reason || 'backend recusado'})`;
    setStatus(`Cena 3D ativa em ${via}. ${describe(scene.view())}`);
    stage.dataset.azimuth = String(Math.round(scene.view().azimuth));
    stage.dataset.zoom = scene.view().zoom.toFixed(2);
    canvas.focus({ preventScroll: true });
  };

  loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());

  finishSet.addEventListener('change', (event) => {
    const input = event.target as HTMLInputElement;
    if (input.name === 'p3d-finish') void setFinish(input.value as FinishId);
  });
  spinBtn.addEventListener('click', () => setSpin(!spin));
  resetBtn.addEventListener('click', () => {
    setSpin(false);
    scene?.setView({ azimuth: -18, elevation: 16, zoom: 1, panX: 0 });
    announce();
  });

  // Mouse, toque e teclado no palco; religados se o canvas for trocado (queda para WebGL2).
  const bindCanvas = (el: HTMLCanvasElement): void => {
    el.addEventListener('keydown', (event) => {
      if (!scene) return;
      const view = scene.view();
      const finishKey = FINISH_KEYS[event.key];
      if (finishKey) void setFinish(finishKey);
      else if (event.key === 'ArrowLeft') nudge({ azimuth: view.azimuth - ROTATE_STEP });
      else if (event.key === 'ArrowRight') nudge({ azimuth: view.azimuth + ROTATE_STEP });
      else if (event.key === 'ArrowUp') nudge({ elevation: view.elevation + TILT_STEP });
      else if (event.key === 'ArrowDown') nudge({ elevation: view.elevation - TILT_STEP });
      else if (event.key === '+' || event.key === '=') nudge({ zoom: view.zoom * ZOOM_STEP });
      else if (event.key === '-' || event.key === '_') nudge({ zoom: view.zoom / ZOOM_STEP });
      else if (event.key === '0') resetBtn.click();
      else if (event.key === 'Escape') setSpin(false);
      else return;
      if (event.key.startsWith('Arrow')) setSpin(false);
      event.preventDefault();
    });

    // Mouse e toque: um ponteiro orbita, dois fazem pinça para o zoom.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (event) => {
      if (!scene) return;
      el.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.dataset.dragging = 'true';
      setSpin(false);
    });
    el.addEventListener('pointermove', (event) => {
      const prev = pointers.get(event.pointerId);
      if (!scene || !prev) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) nudge({ zoom: scene.view().zoom * (distance / pinch) });
        pinch = distance;
        return;
      }
      const view = scene.view();
      nudge({
        azimuth: view.azimuth - (event.clientX - prev.x) * 0.5,
        elevation: view.elevation + (event.clientY - prev.y) * 0.3,
      });
    });
    const release = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    // A roda só aproxima com o palco em foco, para não prender a rolagem da página.
    el.addEventListener(
      'wheel',
      (event) => {
        if (!scene || document.activeElement !== el) return;
        event.preventDefault();
        nudge({ zoom: scene.view().zoom * Math.exp(-event.deltaY * 0.0015) });
      },
      { passive: false },
    );
  };
  bindCanvas(canvas);

  new ResizeObserver(() => scene?.resize()).observe(stage);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry?.isIntersecting ?? true;
      sync();
    }).observe(stage);
  }
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => {
    if (reduced.matches) setSpin(false);
  });
}
