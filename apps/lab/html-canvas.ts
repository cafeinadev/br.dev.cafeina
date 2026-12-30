/**
 * HTML vivo (/lab/html-vivo/): liga o formulário à cena 3D. Com HTML-in-Canvas (Chrome e Edge 157+)
 * o próprio formulário vai para dentro do canvas e aparece na tela do computador; nos outros
 * navegadores ele fica ao lado da cena. O Three.js e os modelos só chegam depois do clique.
 */
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import type { Effect, Finish, HtmlScene, Shot } from './html-canvas-scene';
import { dissolve, overlay } from './poster-dissolve';

const COMPUTER_URL = new URL('./media/computador.glb', import.meta.url).href;
/** O que as ferramentas de agente (agent-tools.ts) leem e mudam: os mesmos controles da página. */
export interface MugState {
  nome: string;
  cor: Finish;
  luz: boolean;
  cena: 'fechada' | 'aberta';
  vista: Shot;
}
export interface MugStage {
  state(): MugState;
  customize(next: Partial<Pick<MugState, 'nome' | 'cor' | 'luz'>>): void;
  /** Abre a cena, se for preciso, e enquadra. Devolve o motivo quando ela não abre. */
  show(shot?: Shot, yaw?: number): Promise<string>;
}

const MUG_URL = new URL('./media/caneca.glb', import.meta.url).href;

export function mountHtmlCanvas(section: HTMLElement): MugStage {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const layout = $<HTMLElement>('#hv-layout');
  const stage = $<HTMLElement>('#hv-stage');
  const poster = $<HTMLImageElement>('#hv-poster');
  let canvas = $<HTMLCanvasElement>('#hv-canvas');
  const page = $<HTMLFormElement>('#hv-page');
  const label = $<HTMLOutputElement>('#hv-label');
  const name = $<HTMLInputElement>('#hv-name');
  const light = $<HTMLInputElement>('#hv-light');
  const loadBtn = $<HTMLButtonElement>('#hv-load');
  const shotBtn = $<HTMLButtonElement>('#hv-shot');
  const effects = $<HTMLFieldSetElement>('#hv-effects');
  const status = $<HTMLElement>('#hv-status');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: HtmlScene | null = null;
  let inView = true;
  let failure = '';
  let opening: Promise<void> | null = null;

  const say = (text: string) => (status.textContent = text);
  const finish = () => new FormData(page).get('cor') as Finish;

  const apply = () => {
    label.textContent = name.value.trim();
    page.dataset.finish = label.dataset.finish = finish();
    scene?.setFinish(finish());
    scene?.setStudioLight(light.checked);
    scene?.setPage(name.value.trim(), getComputedStyle(page).backgroundColor);
  };
  const sync = () => scene?.setRunning(inView && !document.hidden);
  const setShot = (shot: Shot) => {
    scene?.setShot(shot);
    stage.dataset.shot = shot;
    shotBtn.textContent = shot === 'tela' ? 'Voltar à mesa' : 'Aproximar da tela';
  };

  page.addEventListener('input', apply);
  page.addEventListener('submit', (event) => {
    event.preventDefault();
    const button = page.querySelector<HTMLElement>('.hv-send')!;
    const x = (button.offsetLeft + button.offsetWidth / 2) / page.offsetWidth;
    const y = (button.offsetTop - page.scrollTop + button.offsetHeight / 2) / page.offsetHeight;
    scene?.pulse(x, y);
  });
  // Quem chega pela tecla Tab precisa ler o que está em foco. Com o ponteiro a cena só se aproxima
  // quando a página está pequena demais; senão a caneca continua à vista enquanto se digita.
  let pointed = false;
  page.addEventListener('pointerdown', () => (pointed = true));
  document.addEventListener('keydown', () => (pointed = false), true);
  page.addEventListener('click', () => {
    if (scene?.live && page.getBoundingClientRect().width < 240) setShot('tela');
  });
  page.addEventListener('focusin', () => {
    if (scene?.live && !pointed) setShot('tela');
  });
  page.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && scene?.shot() === 'tela') setShot('mesa');
  });

  const bind = (el: HTMLCanvasElement) => {
    let grab: { id: number; x: number; y: number } | null = null;
    // Só o que está fora da página gira a cena; dentro dela o gesto é da própria página.
    el.addEventListener('pointerdown', (event) => {
      if (event.target !== el || !event.isPrimary || scene?.shot() === 'tela') return;
      el.setPointerCapture(event.pointerId);
      grab = { id: event.pointerId, x: event.clientX, y: event.clientY };
      stage.dataset.dragging = '';
    });
    el.addEventListener('pointermove', (event) => {
      if (!scene || grab?.id !== event.pointerId) return;
      turn(scene.yaw() - (event.clientX - grab.x) * 0.22, event.clientY - grab.y);
      grab.x = event.clientX;
      grab.y = event.clientY;
    });
    const release = () => {
      grab = null;
      delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('keydown', (event) => {
      if (event.target !== el || !scene || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowLeft') turn(scene.yaw() - 8);
      else if (event.key === 'ArrowRight') turn(scene.yaw() + 8);
      else if (event.key === 'ArrowUp') turn(scene.yaw(), 16);
      else if (event.key === 'ArrowDown') turn(scene.yaw(), -16);
      else if (event.key === 'Enter') setShot('tela');
      else if (event.key === 'Escape') setShot('mesa');
      else return;
      event.preventDefault();
    });
  };
  let pitch = 13;
  const turn = (yaw: number, dy = 0) => {
    pitch = Math.min(38, Math.max(3, pitch + dy * 0.16));
    scene?.orbit(yaw, pitch);
    stage.dataset.yaw = String(Math.round(scene?.yaw() ?? 0));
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
      const { createHtmlScene } = await import('./html-canvas-scene');
      await document.fonts.ready;
      const open = (forceWebGL: boolean) =>
        createHtmlScene(canvas, {
          computerUrl: COMPUTER_URL,
          mugUrl: MUG_URL,
          page,
          label,
          forceWebGL,
          still: () => reduced.matches,
        });
      canvas.hidden = false;
      label.hidden = false;
      overlay(canvas);
      try {
        scene = await open(reason !== '');
      } catch (error) {
        if (reason) throw error;
        reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        layout.append(page, label);
        canvas.replaceWith(fresh);
        canvas = fresh;
        scene = await open(true);
      }
    } catch (error) {
      scene = null;
      layout.append(page, label);
      label.hidden = canvas.hidden = loadBtn.hidden = true;
      const why = error instanceof Error ? error.message : 'a cena não abriu';
      reportBackend('poster', why);
      failure = why;
      say(`Imagem estática: ${why}.`);
      return;
    } finally {
      stage.removeAttribute('aria-busy');
    }
    layout.dataset.live = String(scene.live);
    stage.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    if (!scene.live) label.hidden = true;
    scene.resize();
    bind(canvas);
    apply();
    sync();
    // O formulário saiu de baixo do palco: a página encolheu, e a cena podia ficar acima da tela.
    stage.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    dissolve(poster, canvas, reduced.matches);
    loadBtn.hidden = true;
    shotBtn.hidden = effects.hidden = false;
    setShot('mesa');
    if (byKeyboard && document.activeElement === document.body)
      canvas.focus({ preventScroll: true });
    say(
      scene.live
        ? `A página está na tela, em ${scene.backend}. Clique nela, digite e selecione.`
        : `Este navegador ainda não tem HTML-in-Canvas. A página fica ao lado e controla a cena, em ${scene.backend}.`,
    );
  };

  loadBtn.hidden = false;
  const open = () => (opening ??= load());
  loadBtn.addEventListener('click', () => void open());
  shotBtn.addEventListener('click', () => setShot(scene?.shot() === 'tela' ? 'mesa' : 'tela'));
  effects.addEventListener('change', (event) =>
    scene?.setEffect((event.target as HTMLInputElement).value as Effect),
  );
  new ResizeObserver(() => scene?.resize()).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true;
    sync();
  }).observe(stage);
  document.addEventListener('visibilitychange', sync);
  apply();

  return {
    state: () => ({
      nome: name.value.trim(),
      cor: finish(),
      luz: light.checked,
      cena: scene ? 'aberta' : 'fechada',
      vista: scene?.shot() ?? 'mesa',
    }),
    customize({ nome, cor, luz }) {
      if (nome !== undefined) name.value = nome;
      if (cor) page.querySelector<HTMLInputElement>(`[name="cor"][value="${cor}"]`)!.checked = true;
      if (luz !== undefined) light.checked = luz;
      apply();
    },
    async show(shot, yaw) {
      await open();
      if (!scene) return failure;
      if (shot) setShot(shot);
      if (yaw !== undefined) turn(yaw);
      return '';
    },
  };
}
