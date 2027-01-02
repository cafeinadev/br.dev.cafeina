/**
 * Página do Cafeína Studio (CS14 / #295). As sete câmeras funcionam primeiro como imagens: trocam o
 * pôster do palco. "Abrir em 3D" baixa o Three.js e os ambientes da câmera escolhida, e a cena entra
 * por cima do mesmo enquadramento. Sem GPU, ou se algo falhar, as imagens continuam valendo.
 */
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import type { CafeinaStudio, EnvId, ViewId } from './cafeina-studio-scene';

const MODELS: Record<EnvId, string> = {
  casca: new URL('./media/cafeina-studio-casca.glb', import.meta.url).href,
  cidade: new URL('./media/cafeina-studio-cidade.glb', import.meta.url).href,
  cafe: new URL('./media/cafeina-studio-cafe.glb', import.meta.url).href,
  oficina: new URL('./media/cafeina-studio-oficina.glb', import.meta.url).href,
  desenvolvimento: new URL('./media/cafeina-studio-desenvolvimento.glb', import.meta.url).href,
  lounge: new URL('./media/cafeina-studio-lounge.glb', import.meta.url).href,
  mezanino: new URL('./media/cafeina-studio-mezanino.glb', import.meta.url).href,
};

export function mountCafeinaStudio(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const stage = $<HTMLElement>('#cst-stage');
  const poster = $<HTMLImageElement>('#cst-poster');
  const open = $<HTMLButtonElement>('#cst-open');
  const status = $<HTMLElement>('#cst-status');
  const center = $<HTMLButtonElement>('#cst-center');
  const cameras = Array.from(section.querySelectorAll<HTMLInputElement>('[name="cst-camera"]'));
  const pieces = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-piece]'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let canvas = $<HTMLCanvasElement>('#cst-canvas');
  let studio: CafeinaStudio | null = null;
  let busy = false;
  let wanted: ViewId | null = null;
  let failed = '';

  const say = (text: string) => {
    status.textContent = text;
  };
  const cameraOf = (id: string) => cameras.find((input) => input.value === id);
  const nameOf = (id: string) =>
    cameraOf(id)?.dataset.name ??
    section.querySelector(`[data-piece="${id}"]`)?.closest('li')?.querySelector('h4')
      ?.textContent ??
    id;
  const current = () => cameras.find((input) => input.checked)!.value;

  /** O quadro estático da câmera, lido da galeria da própria página. */
  const still = (id: string) => {
    const source = document.querySelector<HTMLImageElement>(`[data-still="${id}"] img`);
    if (!source) return;
    poster.src = source.src;
    poster.alt = source.alt;
    stage.dataset.view = id;
  };

  const mark = (id: ViewId) => {
    const input = cameraOf(id);
    for (const item of cameras) item.checked = item === input;
    for (const button of pieces) {
      if (button.dataset.piece === id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    stage.dataset.view = id;
  };

  const measure = () => {
    if (studio)
      stage.dataset.cost = JSON.stringify({ envs: studio.costs(), frame: studio.frame() });
  };

  const show = async (id: ViewId) => {
    if (!studio) return;
    say(`Indo para ${nameOf(id)}…`);
    stage.setAttribute('aria-busy', 'true');
    try {
      await studio.go(id);
      // A GPU pode ter caído no caminho: as imagens já voltaram com o motivo.
      if (!studio || stage.dataset.goal !== id) return;
      mark(id);
      const text = section.querySelector(`[data-piece="${id}"]`)?.closest('li')?.querySelector('p');
      say(text ? `${nameOf(id)}: ${text.textContent}.` : `Câmera ${nameOf(id)}.`);
      measure();
    } catch {
      if (stage.dataset.goal !== id || !studio) return;
      // Volta a marcar a vista que está na tela: um radio já marcado não avisaria o novo clique.
      const back = stage.dataset.view as ViewId;
      stage.dataset.goal = back;
      mark(back);
      say(`${nameOf(id)} não carregou. Verifique a conexão e tente de novo.`);
      await studio.go(back);
    } finally {
      // Um pedido mais novo ainda pode estar carregando.
      if (!studio || stage.dataset.goal === id || stage.dataset.goal === stage.dataset.view)
        stage.removeAttribute('aria-busy');
    }
  };

  const fail = (why: string) => {
    studio = null;
    failed = why;
    canvas.hidden = true;
    poster.hidden = false;
    open.hidden = true;
    center.hidden = true;
    for (const button of pieces) button.hidden = true;
    const id = cameras.some((input) => input.checked) ? current() : cameras[0]!.value;
    cameraOf(id)!.checked = true;
    still(id);
    stage.dataset.backend = 'poster';
    reportBackend('poster', why);
    say(`Imagens das câmeras no lugar do 3D: ${why}.`);
  };

  const load = async (id: ViewId) => {
    if (busy || studio) return;
    busy = true;
    wanted = id;
    open.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    say('Carregando o estúdio em 3D…');
    const opened = (cameraOf(id) ? id : current()) as ViewId;
    const options = {
      instant: reduced.matches,
      ahead: !(navigator as { connection?: { saveData?: boolean } }).connection?.saveData,
      onLost: fail,
    };
    let reason = '';
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createCafeinaStudio } = await import('./cafeina-studio-scene');
      canvas.hidden = false;
      overlay(canvas);
      try {
        studio = await createCafeinaStudio(canvas, MODELS, opened, reason !== '', options);
      } catch (error) {
        if (reason) throw error;
        reason = error instanceof Error ? error.message : 'backend recusado';
        // Um canvas que já abriu WebGPU não aceita WebGL2.
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        canvas = fresh;
        bind(canvas);
        studio = await createCafeinaStudio(canvas, MODELS, opened, true, options);
      }
    } catch (error) {
      fail(error instanceof Error ? error.message : 'a cena 3D não abriu');
      return;
    } finally {
      busy = false;
      stage.removeAttribute('aria-busy');
    }
    dissolve(poster, canvas, reduced.matches);
    open.hidden = true;
    center.hidden = false;
    stage.dataset.backend = studio.backend;
    reportBackend(studio.backend, reason);
    say(
      `3D ativo em ${studio.backend === 'WebGPU' ? 'WebGPU' : `WebGL2 (WebGPU indisponível: ${reason})`}. Arraste ou use as setas para olhar em volta.`,
    );
    stage.dataset.goal = opened;
    mark(opened);
    measure();
    if (document.activeElement === open || document.activeElement === document.body)
      canvas.focus({ preventScroll: true });
    if (wanted && wanted !== opened) choose(wanted);
  };

  const choose = (id: ViewId) => {
    stage.dataset.goal = id;
    if (studio) void show(id);
    else if (busy) wanted = id;
    else if (cameraOf(id)) {
      still(id);
      say(
        failed
          ? `Câmera ${nameOf(id)}, em imagem.`
          : `Câmera ${nameOf(id)}. Abra em 3D para olhar em volta.`,
      );
    } else void load(id);
  };

  function bind(el: HTMLCanvasElement) {
    let last: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (event) => {
      last = { x: event.clientX, y: event.clientY };
      el.setPointerCapture(event.pointerId);
    });
    el.addEventListener('pointermove', (event) => {
      if (!last || !studio) return;
      // A cena acompanha o dedo.
      const scale = 60 / el.clientHeight;
      studio.look((event.clientX - last.x) * scale, (event.clientY - last.y) * scale);
      last = { x: event.clientX, y: event.clientY };
    });
    for (const name of ['pointerup', 'pointercancel'] as const)
      el.addEventListener(name, () => {
        last = null;
      });
    el.addEventListener('keydown', (event) => {
      const turn: Record<string, [number, number]> = {
        ArrowLeft: [4, 0],
        ArrowRight: [-4, 0],
        ArrowUp: [0, 3],
        ArrowDown: [0, -3],
      };
      const step = turn[event.key];
      if (step) studio?.look(...step);
      else if (event.key === '0' || event.key === 'Home') studio?.center();
      else return;
      event.preventDefault();
    });
  }
  bind(canvas);

  for (const input of cameras) {
    input.addEventListener('change', () => choose(input.value as ViewId));
  }
  for (const button of pieces) {
    button.hidden = false;
    button.addEventListener('click', () => {
      // No celular o palco fica acima da lista: sem isto a pessoa não vê o que pediu.
      stage.scrollIntoView({
        block: 'nearest',
        behavior: reduced.matches ? 'instant' : 'smooth',
      });
      choose(button.dataset.piece as ViewId);
    });
  }
  center.addEventListener('click', () => studio?.center());
  open.addEventListener('click', () => void load(current() as ViewId));
  open.hidden = false;
  $<HTMLElement>('#cst-cameras').hidden = false;
  new ResizeObserver(() => studio?.resize()).observe(stage);
  addEventListener('pagehide', (event) => {
    if (!event.persisted) studio?.dispose();
  });
}
