/**
 * Laje em camadas (/lab/laje/): liga as medidas à lista de materiais e à cena 3D. A lista funciona
 * sozinha; o Three.js e o modelo só chegam depois do clique.
 */
import { laje as SPEC } from '../../creative/3d/blueprint.json';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { type Filling, heightHint, materialList, planSlab, type SlabPlan } from './laje-math';
import type { Layer, SlabScene } from './laje-scene';
import { dissolve, overlay } from './poster-dissolve';

const MODEL_URL = new URL('./media/laje.glb', import.meta.url).href;
const STAGES = ['Escoras', 'Vigotas', 'Enchimento', 'Tela de aço', 'Concreto'];
const TURN = 8;
const ZOOM = 1.15;

const meters = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1 });

export function mountSlab(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const stage = $<HTMLElement>('#lj-stage');
  const poster = $<HTMLImageElement>('#lj-poster');
  let canvas = $<HTMLCanvasElement>('#lj-canvas');
  const form = $<HTMLFormElement>('#lj-form');
  const span = $<HTMLInputElement>('#lj-span');
  const width = $<HTMLInputElement>('#lj-width');
  const list = $<HTMLElement>('#lj-list');
  const hint = $<HTMLElement>('#lj-hint');
  const status = $<HTMLElement>('#lj-status');
  const loadBtn = $<HTMLButtonElement>('#lj-load');
  const tools = $<HTMLElement>('#lj-tools');
  const buildBtn = $<HTMLButtonElement>('#lj-build');
  const cutBtn = $<HTMLButtonElement>('#lj-cut');
  const shotBtn = $<HTMLButtonElement>('#lj-shot');
  const steps = $<HTMLFieldSetElement>('#lj-steps');
  const copyBtn = $<HTMLButtonElement>('#lj-copy');
  const tags = [...section.querySelectorAll<HTMLElement>('[data-layer]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: SlabScene | null = null;
  let inView = true;
  let timer = 0;

  const say = (text: string, delay = 0) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => (status.textContent = text), delay);
  };

  // --- Medidas e lista -------------------------------------------------------------------------
  const read = (): SlabPlan => {
    const data = new FormData(form);
    return planSlab(SPEC, {
      span: Number(span.value),
      width: Number(width.value),
      height: Number(data.get('altura')),
      filling: data.get('enchimento') as Filling,
    });
  };
  let plan!: SlabPlan;
  const update = () => {
    plan = read();
    for (const input of [span, width]) {
      const text = meters(Number(input.value));
      input.setAttribute('aria-valuetext', `${text} metros`);
      form.querySelector(`output[for="${input.id}"]`)!.textContent = `${text} m`;
    }
    const rows = materialList(SPEC, plan);
    for (const [id, ...texts] of rows)
      list
        .querySelectorAll(`[data-item="${id}"] > *`)
        .forEach((cell, i) => (cell.textContent = texts[i]!));
    const next = heightHint(plan);
    hint.textContent = next
      ? `Para ${meters(plan.span)} m de vão, o usual é uma laje de ${next} cm ou mais.`
      : '';
    $('[data-layer="enchimento"]').textContent = plan.filling === 'eps' ? 'EPS' : 'Lajota';
    scene?.setPlan(plan);
    return rows;
  };
  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', () => {
    const rows = update();
    const short = rows
      .filter(([id]) => id !== 'malha' && id !== 'escoras')
      .map(([, item, amount]) => `${item}: ${amount}`);
    say(`${short.join('. ')}.`, 500);
  });

  copyBtn.addEventListener('click', async () => {
    const lines = materialList(SPEC, plan).map(
      ([, item, amount, detail]) => `- ${item}: ${amount} (${detail})`,
    );
    const text = [
      `Laje pré-moldada de ${meters(plan.span)} × ${meters(plan.width)} m, ${plan.height} cm de altura`,
      ...lines,
      'Estimativa de material. A altura, a armadura e o escoramento dependem do projeto de um engenheiro.',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      say('Lista copiada.');
    } catch {
      say('O navegador não deixou copiar. Selecione a lista e copie.');
    }
  });

  // --- Cena ------------------------------------------------------------------------------------
  const sync = () => scene?.setRunning(inView && !document.hidden);
  const place = () => {
    for (const tag of tags) {
      const point = scene?.anchor(tag.dataset.layer as Layer);
      tag.hidden = !point;
      if (!point) continue;
      tag.style.translate = `${point.x.toFixed(1)}px ${point.y.toFixed(1)}px`;
      // Perto da borda direita o nome vai para o outro lado do traço.
      tag.toggleAttribute('data-flip', point.x > stage.clientWidth - 112);
    }
  };
  const current = () => Number(new FormData(steps.form!).get('etapa'));
  const settled = () => {
    stage.dataset.settled = String(current());
    say(`Etapa ${current()} de 5: ${STAGES[current() - 1]}.`);
  };
  const setStage = (next: number, restart = false) => {
    delete stage.dataset.settled;
    steps.querySelector<HTMLInputElement>(`[value="${next}"]`)!.checked = true;
    scene?.setStage(next, restart);
  };
  const setShot = (close: boolean) => {
    scene?.setShot(close ? 'perto' : 'inteira');
    shotBtn.setAttribute('aria-pressed', String(close));
  };
  const setCut = (on: boolean) => {
    delete stage.dataset.settled;
    cutBtn.setAttribute('aria-pressed', String(on));
    scene?.setCut(on);
  };
  const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';

  steps.addEventListener('change', () => setStage(current()));
  buildBtn.addEventListener('click', () => {
    setStage(5, true);
    if (!reduced.matches) say('Montando a laje…');
  });
  cutBtn.addEventListener('click', () => setCut(!pressed(cutBtn)));
  shotBtn.addEventListener('click', () => setShot(!pressed(shotBtn)));

  const bind = (el: HTMLCanvasElement) => {
    el.addEventListener('keydown', (event) => {
      if (!scene || event.ctrlKey || event.metaKey || event.altKey) return;
      const { yaw, pitch, zoom } = scene.view();
      const step = Number(event.key);
      if (event.key === 'ArrowLeft') scene.setView({ yaw: yaw - TURN });
      else if (event.key === 'ArrowRight') scene.setView({ yaw: yaw + TURN });
      else if (event.key === 'ArrowUp') scene.setView({ pitch: pitch + TURN });
      else if (event.key === 'ArrowDown') scene.setView({ pitch: pitch - TURN });
      else if (event.key === '+' || event.key === '=') scene.setView({ zoom: zoom * ZOOM });
      else if (event.key === '-' || event.key === '_') scene.setView({ zoom: zoom / ZOOM });
      else if (event.key === '0') setShot(false);
      else if (step >= 1 && step <= 5) setStage(step);
      else return;
      event.preventDefault();
    });

    // Um ponteiro gira; dois fazem pinça.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (event) => {
      el.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.dataset.dragging = '';
    });
    el.addEventListener('pointermove', (event) => {
      const last = pointers.get(event.pointerId);
      if (!scene || !last) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const { yaw, pitch, zoom } = scene.view();
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [typeof last, typeof last];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) scene.setView({ zoom: (zoom * distance) / pinch });
        pinch = distance;
      } else
        scene.setView({
          yaw: yaw - (event.clientX - last.x) * 0.4,
          pitch: pitch + (event.clientY - last.y) * 0.3,
        });
    });
    const release = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      pinch = 0;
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
        scene.setView({ zoom: scene.view().zoom * Math.exp(-event.deltaY * 0.0015) });
      },
      { passive: false },
    );
  };

  const load = async () => {
    // O botão some no fim: quem abriu pelo teclado continua na cena, não no topo da página.
    const byKeyboard = loadBtn.matches(':focus-visible');
    loadBtn.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    say('Carregando a cena…');
    let reason = '';
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createSlabScene } = await import('./laje-scene');
      const open = (forceWebGL: boolean) =>
        createSlabScene(canvas, MODEL_URL, forceWebGL, {
          plan,
          still: () => reduced.matches,
          onFrame: place,
          onSettle: settled,
        });
      canvas.hidden = false;
      overlay(canvas);
      try {
        scene = await open(reason !== '');
      } catch (error) {
        if (reason) throw error;
        // O canvas já tem contexto webgpu: um canvas novo recebe o WebGL2.
        reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        canvas = fresh;
        scene = await open(true);
      }
    } catch (error) {
      scene = null;
      canvas.hidden = loadBtn.hidden = true;
      const why = error instanceof Error ? error.message : 'a cena não abriu';
      reportBackend('poster', why);
      stage.dataset.backend = 'poster';
      say(`Imagem estática: ${why}. As medidas e a lista continuam funcionando.`);
      return;
    } finally {
      stage.removeAttribute('aria-busy');
    }
    stage.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    bind(canvas);
    scene.resize();
    // As medidas podem ter mudado enquanto o modelo chegava.
    scene.setPlan(plan);
    sync();
    place();
    dissolve(poster, canvas, reduced.matches);
    loadBtn.hidden = true;
    tools.hidden = steps.hidden = false;
    if (byKeyboard && document.activeElement === document.body)
      canvas.focus({ preventScroll: true });
    say(`Cena aberta em ${scene.backend}. Arraste para girar ou veja a montagem.`);
  };

  // Antes da primeira conta: o FormData ignora campos desativados.
  $<HTMLFieldSetElement>('#lj-measures').disabled = false;
  update();
  copyBtn.hidden = loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());
  new ResizeObserver(() => scene?.resize()).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true;
    sync();
  }).observe(stage);
  document.addEventListener('visibilitychange', sync);
}
