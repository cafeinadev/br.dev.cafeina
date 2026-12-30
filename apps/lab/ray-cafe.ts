/**
 * Do grão ao raio (/lab/vfx/#ray-cafe): café líquido em ray marching, com as formas modeladas no
 * Blender. Este módulo leve só liga os controles; o Three.js (ray-cafe-scene), a redoma e o campo
 * de distância são baixados depois do clique. Sem JavaScript, com falha de GPU ou antes do clique,
 * fica o pôster renderizado no Blender.
 */
import type { FlowSound } from './flow-sound';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import type { CafeOrbit, CafeScene, RayView } from './ray-cafe-scene';

const MODEL_URL = new URL('./media/redoma.glb', import.meta.url).href;
const FIELD_URL = new URL('./media/cafe-formas.sdf', import.meta.url).href;
const FORMS = ['Grão', 'Cafeteira', 'Xícara', 'Raio'] as const;
const VIEW_LABEL: Record<RayView, string> = {
  cafe: 'Café',
  campo: 'Campo de distância',
  passos: 'Passos por pixel',
  normais: 'Normais',
};
/** Som de cada forma: grão e xícara são líquido, a cafeteira é metal e o raio é elétrico. */
const FORM_SOUND = [
  { fluid: 1, metal: 0, electric: 0 },
  { fluid: 0.35, metal: 1, electric: 0 },
  { fluid: 1, metal: 0.15, electric: 0 },
  { fluid: 0.15, metal: 0, electric: 1 },
] as const;
const ROTATE_STEP = 15;
const TILT_STEP = 6;
const ZOOM_STEP = 1.15;
/** Até aqui, em pixels, o toque ou clique é pulso; acima, é giro. */
const TAP_SLOP = 5;

function courseText(value: number): string {
  const from = Math.floor(value + 0.005) % FORMS.length;
  const part = Math.round((value - Math.floor(value + 0.005)) * 100);
  if (part <= 0) return FORMS[from]!;
  return `${part}% de ${FORMS[from]} para ${FORMS[(from + 1) % FORMS.length]}`;
}

/** Quanto as duas formas estão fundidas: 0 em cada forma pronta, 1 no meio da passagem. */
const fusionAt = (value: number) => Math.sin(Math.PI * (value % 1)) ** 2;

export async function mountRayCafe(section: HTMLElement): Promise<void> {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('#rc-stage');
  const poster = $<HTMLImageElement>('#rc-poster');
  const firstCanvas = $<HTMLCanvasElement>('#rc-canvas');
  const loadBtn = $<HTMLButtonElement>('#rc-load');
  const forms = $<HTMLFieldSetElement>('#rc-forms');
  const courseIn = $<HTMLInputElement>('#rc-course');
  const viewIn = $<HTMLSelectElement>('#rc-view');
  const tour = $<HTMLInputElement>('#rc-tour');
  const toggle = $<HTMLButtonElement>('#rc-toggle');
  const reset = $<HTMLButtonElement>('#rc-reset');
  const readout = $<HTMLElement>('#rc-readout');
  const status = $<HTMLElement>('#rc-status');
  if (!stage || !poster || !firstCanvas || !loadBtn || !forms || !courseIn) return;
  if (!viewIn || !tour || !toggle || !reset || !readout || !status) return;

  let canvas = firstCanvas;
  let scene: CafeScene | null = null;
  let playing = false;
  let inView = true;
  /** Forma escolhida enquanto o café ainda escorre até ela. */
  let target: number | null = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const radios = [...forms.querySelectorAll<HTMLInputElement>('input')];

  const say = (text: string) => {
    status.textContent = text;
  };

  let sound: FlowSound | null = null;
  let heard = -1;
  /** A passagem mistura o som das duas formas, e a fusão entre elas dá a energia (#206). */
  const playFusion = (value: number) => {
    if (!sound || Math.abs(value - heard) < 0.004) return;
    heard = value;
    const from = FORM_SOUND[Math.floor(value) % FORMS.length]!;
    const to = FORM_SOUND[(Math.floor(value) + 1) % FORMS.length]!;
    const part = value % 1;
    const blend = (key: keyof typeof from) => from[key] + (to[key] - from[key]) * part;
    const fusion = fusionAt(value);
    sound.mix({ fluid: blend('fluid'), metal: blend('metal'), electric: blend('electric') });
    sound.rest(0.18 + 0.62 * fusion, 0.15 + 0.5 * fusion);
  };

  /** Controles acompanham a cena; o leitor de tela só ouve o que a pessoa pediu. */
  const showCourse = (value: number) => {
    playFusion(value);
    if (target !== null && Math.abs(value - target) < 0.001) target = null;
    // A escolha fica marcada desde o clique, sem voltar para a forma de onde o café saiu.
    const nearest = target ?? Math.round(value) % FORMS.length;
    // Na volta do raio ao grão o controle fica no fim do trilho até a forma fechar.
    courseIn.value = String(Math.min(value, FORMS.length - 1));
    courseIn.setAttribute('aria-valuetext', courseText(value));
    radios.forEach((radio, i) => (radio.checked = i === nearest));
    stage.dataset.form = String(nearest);
    readout.textContent = scene ? `${courseText(value)} · ${scene.describe()}` : '';
  };

  const sync = () => {
    // Com o percurso desligado o café continua ondulando na forma escolhida.
    scene?.setPlaying(playing && tour.checked);
    scene?.setRunning(playing && inView && !document.hidden && !reduced.matches);
  };
  const setPlaying = (on: boolean) => {
    playing = on && !reduced.matches;
    toggle.disabled = tour.disabled = !scene || reduced.matches;
    toggle.setAttribute('aria-pressed', String(playing));
    toggle.textContent = playing ? 'Pausar animação' : 'Animar';
    sync();
  };

  const choose = (index: number) => {
    if (!scene) return;
    // Escolher uma forma para o percurso nela.
    tour.checked = false;
    sync();
    target = index;
    showCourse(scene.course());
    scene.goTo(index);
    say(`Forma: ${FORMS[index]}.`);
  };
  const turn = (next: Partial<CafeOrbit>) => {
    if (!scene) return;
    scene.setOrbit(next);
    const { azimuth, zoom } = scene.orbit();
    stage.dataset.azimuth = String(Math.round(azimuth));
    stage.dataset.zoom = zoom.toFixed(2);
  };

  const goHome = () => {
    if (!scene) return;
    turn({ azimuth: home.azimuth, elevation: home.elevation, zoom: home.zoom });
    viewIn.value = 'cafe';
    scene.setView('cafe');
    choose(0);
  };
  const pulse = () => {
    scene?.pulse();
    sound?.gesture(0.9, 0.7, 0.3);
  };
  let home: CafeOrbit = { azimuth: 0, elevation: 0, zoom: 1 };

  const bind = (el: HTMLCanvasElement) => {
    let grab: { id: number; x: number; y: number; moved: number } | null = null;
    const aim = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      scene?.setPointer([
        ((event.clientX - box.left) / box.width) * 2 - 1,
        1 - ((event.clientY - box.top) / box.height) * 2,
      ]);
    };
    el.addEventListener('pointerdown', (event) => {
      if (!scene || !event.isPrimary) return;
      el.setPointerCapture(event.pointerId);
      grab = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: 0 };
    });
    el.addEventListener(
      'pointermove',
      (event) => {
        if (!scene) return;
        if (!grab || grab.id !== event.pointerId) {
          if (event.pointerType === 'mouse') aim(event);
          return;
        }
        const dx = event.clientX - grab.x;
        const dy = event.clientY - grab.y;
        grab.moved += Math.abs(dx) + Math.abs(dy);
        grab.x = event.clientX;
        grab.y = event.clientY;
        if (grab.moved < TAP_SLOP) return;
        stage.dataset.dragging = '';
        scene.setPointer(null);
        const { azimuth, elevation } = scene.orbit();
        turn({ azimuth: azimuth - dx * 0.45, elevation: elevation + dy * 0.25 });
      },
      { passive: true },
    );
    const release = (event: PointerEvent) => {
      if (!grab || grab.id !== event.pointerId) return;
      if (event.type === 'pointerup' && grab.moved < TAP_SLOP) pulse();
      grab = null;
      delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', () => scene?.setPointer(null));
    // A roda só aproxima com o palco em foco, para não prender a rolagem da página.
    el.addEventListener(
      'wheel',
      (event) => {
        if (!scene || document.activeElement !== el) return;
        event.preventDefault();
        turn({ zoom: scene.orbit().zoom * Math.exp(-event.deltaY * 0.0015) });
      },
      { passive: false },
    );
    el.addEventListener('keydown', (event) => {
      if (!scene || event.ctrlKey || event.metaKey || event.altKey) return;
      const { azimuth, elevation, zoom } = scene.orbit();
      const { key } = event;
      if (/^[1-4]$/.test(key)) choose(Number(key) - 1);
      else if (key === 'ArrowLeft') turn({ azimuth: azimuth - ROTATE_STEP });
      else if (key === 'ArrowRight') turn({ azimuth: azimuth + ROTATE_STEP });
      else if (key === 'ArrowUp') turn({ elevation: elevation + TILT_STEP });
      else if (key === 'ArrowDown') turn({ elevation: elevation - TILT_STEP });
      else if (key === '+' || key === '=') turn({ zoom: zoom * ZOOM_STEP });
      else if (key === '-' || key === '_') turn({ zoom: zoom / ZOOM_STEP });
      else if (key === '0') goHome();
      else if (key === 'Enter' || key === ' ') pulse();
      else return;
      event.preventDefault();
    });
  };

  const load = async () => {
    loadBtn.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    say('Carregando o Three.js, a redoma e o campo de distância…');
    let reason = '';
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createCafeScene, HOME } = await import('./ray-cafe-scene');
      home = HOME;
      const open = (forceWebGL: boolean) =>
        createCafeScene(canvas, {
          modelUrl: MODEL_URL,
          fieldUrl: FIELD_URL,
          forceWebGL,
          still: () => reduced.matches,
          onCourse: showCourse,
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
      canvas.hidden = true;
      loadBtn.hidden = true;
      stage.dataset.backend = 'poster';
      const why = error instanceof Error ? error.message : 'a cena não abriu';
      reportBackend('poster', why);
      say(`Pôster estático: ${why}.`);
      return;
    } finally {
      stage.removeAttribute('aria-busy');
    }
    bind(canvas);
    dissolve(poster, canvas, reduced.matches);
    loadBtn.hidden = true;
    forms.disabled = courseIn.disabled = viewIn.disabled = reset.disabled = false;
    showCourse(0);
    turn({});
    setPlaying(true);
    stage.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    const via =
      scene.backend === 'WebGPU'
        ? 'WebGPU'
        : `WebGL2 (WebGPU indisponível: ${reason || 'recusado'})`;
    say(
      `Cena 3D ativa em ${via}. ${reduced.matches ? 'Café parado (movimento reduzido); escolha a forma.' : 'O café passa por grão, cafeteira, xícara e raio.'}`,
    );
    canvas.focus({ preventScroll: true });

    const audio = $<HTMLElement>('.audio-control');
    // Só com a cena aberta, e sem pesar no mapa de chunks do JS inicial. Se falhar, a cena segue muda.
    const flow = audio && (await import('./flow-sound').catch(() => null));
    if (audio && flow) {
      sound = flow.mountFlowSound(audio, {
        mix: FORM_SOUND[0],
        energy: 0.18,
        tension: 0.15,
        hint: 'Som contínuo ligado: ele muda enquanto o café passa de uma forma para outra.',
      });
      playFusion(scene.course());
    }
  };

  loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());
  forms.addEventListener('change', (event) => {
    choose(Number((event.target as HTMLInputElement).value));
  });
  courseIn.addEventListener('input', () => {
    const value = Number(courseIn.value);
    target = null;
    tour.checked = false;
    sync();
    scene?.setCourse(value);
    showCourse(value);
  });
  viewIn.addEventListener('change', () => {
    const view = viewIn.value as RayView;
    scene?.setView(view);
    say(`Ver: ${VIEW_LABEL[view]}.`);
  });
  tour.addEventListener('change', sync);
  toggle.addEventListener('click', () => {
    setPlaying(!playing);
    say(playing ? 'Animação ligada.' : 'Animação pausada.');
  });
  reset.addEventListener('click', goHome);

  new ResizeObserver(() => scene?.resize()).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true;
    sync();
  }).observe(stage);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => setPlaying(playing));
}
