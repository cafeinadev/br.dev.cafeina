/**
 * Objeto real em Gaussian Splatting (/lab/spatial/#gaussian-splat, #210). Este módulo liga os
 * controles; a captura e o motor só são baixados depois do clique. Sem JavaScript, sem GPU, com
 * falha de rede ou antes do clique, fica o pôster, desenhado pelo próprio motor.
 */
import { reportBackend, isSoftwareGpu, webgl2Ready, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import { focalFor, viewMatrix, type SplatFrame, type SplatOrbit } from './splat-camera';
import type { SplatCloud } from './splat-format';

export interface SplatEngine {
  backend: 'WebGPU' | 'WebGL2';
  /** Resolve com o motivo quando o contexto se perde. */
  lost: Promise<string>;
  /** Desenha um quadro. O primeiro só resolve com as manchas em ordem. */
  draw(frame: SplatFrame): Promise<void>;
  destroy(): void;
}

/** Enquadramentos, na ordem dos botões e das teclas 1 a 4. O primeiro é o do pôster. */
export const SHOTS: readonly SplatOrbit[] = [
  { azimuth: 0, elevation: 8, distance: 1.8, target: [0, 0, 0] },
  { azimuth: 35, elevation: 12, distance: 0.95, target: [0, 0.24, 0] },
  { azimuth: -20, elevation: 38, distance: 0.9, target: [0, -0.12, 0] },
  { azimuth: 0, elevation: 80, distance: 1.4, target: [0, 0.05, 0] },
];
const HOME = SHOTS[0]!;
const NEAR = 0.6;
const FAR = 3.2;
const TILT = [-20, 85] as const;
const ROTATE_STEP = 15;
const TILT_STEP = 6;
const ZOOM_STEP = 1.15;
const SPIN_DEGREES_PER_SECOND = 14;
const MOVE_MS = 700;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const number = new Intl.NumberFormat('pt-BR');

export function mountSplat(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const stage = $<HTMLElement>('#gs-stage');
  const poster = $<HTMLImageElement>('#gs-poster');
  const loadBtn = $<HTMLButtonElement>('#gs-load');
  const shotsBox = $<HTMLFieldSetElement>('#gs-shots');
  const sizeIn = $<HTMLInputElement>('#gs-size');
  const spinBtn = $<HTMLButtonElement>('#gs-spin');
  const resetBtn = $<HTMLButtonElement>('#gs-reset');
  const readout = $<HTMLElement>('#gs-readout');
  const status = $<HTMLElement>('#gs-status');
  const shots = [...shotsBox.querySelectorAll('button')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const say = (text: string) => (status.textContent = text);

  let canvas = $<HTMLCanvasElement>('#gs-canvas');
  let engine: SplatEngine | null = null;
  let cloud: SplatCloud;
  let orbit: SplatOrbit = HOME;
  let move: { from: SplatOrbit; to: SplatOrbit; start: number } | null = null;
  let spinning = false;
  let inView = true;
  let ratio = 1;
  let queued = 0;
  let last = 0;
  let busy = false;
  let stale = false;

  const frame = (): SplatFrame => {
    const width = Math.max(1, Math.round(stage.clientWidth * ratio));
    const height = Math.max(1, Math.round(stage.clientHeight * ratio));
    return {
      view: viewMatrix(orbit),
      focal: focalFor(width, height),
      width,
      height,
      size: Number(sizeIn.value) / 100,
    };
  };

  /** Só há quadro novo quando a câmera, o tamanho ou o palco mudam. */
  const request = () => {
    if (engine && !queued) queued = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    queued = 0;
    if (!engine || !inView || document.hidden) {
      last = 0;
      return;
    }
    const seconds = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (move) {
      const t = clamp((now - move.start) / MOVE_MS, 0, 1);
      const ease = t * t * (3 - 2 * t);
      const mix = (a: number, b: number) => a + (b - a) * ease;
      const { from, to } = move;
      orbit = {
        azimuth: mix(from.azimuth, to.azimuth),
        elevation: mix(from.elevation, to.elevation),
        distance: mix(from.distance, to.distance),
        target: [0, 1, 2].map((i) => mix(from.target[i]!, to.target[i]!)) as [
          number,
          number,
          number,
        ],
      };
      if (t === 1) move = null;
    } else if (spinning) {
      orbit = { ...orbit, azimuth: orbit.azimuth + seconds * SPIN_DEGREES_PER_SECOND };
    }
    stage.dataset.azimuth = String(Math.round(orbit.azimuth));
    stage.dataset.distance = orbit.distance.toFixed(2);
    // Com o motor ocupado, o próximo quadro já sai com a câmera mais nova.
    if (busy) stale = true;
    else {
      busy = true;
      void engine
        .draw(frame())
        .catch(() => {})
        .finally(() => {
          busy = false;
          if (stale) request();
          stale = false;
        });
    }
    if (move || spinning) request();
    else last = 0;
  };

  const mark = (index: number) =>
    shots.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  const setSpin = (on: boolean) => {
    spinning = on && !reduced.matches;
    spinBtn.disabled = !engine || reduced.matches;
    spinBtn.setAttribute('aria-pressed', String(spinning));
    spinBtn.textContent = spinning ? 'Pausar giro' : 'Girar';
    request();
  };
  const choose = (index: number) => {
    if (!engine) return;
    const to = SHOTS[index]!;
    if (spinning) setSpin(false);
    mark(index);
    if (reduced.matches) {
      move = null;
      orbit = to;
    } else {
      // Pelo lado mais curto, mesmo depois de várias voltas.
      const turns = Math.round((orbit.azimuth - to.azimuth) / 360) * 360;
      const from = { ...orbit, azimuth: orbit.azimuth - turns };
      move = { from, to, start: performance.now() };
    }
    say(`Enquadramento: ${shots[index]!.textContent!.trim()}.`);
    request();
  };
  const turn = (azimuth: number, elevation: number, zoom = 1) => {
    if (!engine) return;
    move = null;
    mark(-1);
    orbit = {
      ...orbit,
      azimuth: orbit.azimuth + azimuth,
      elevation: clamp(orbit.elevation + elevation, ...TILT),
      distance: clamp(orbit.distance / zoom, NEAR, FAR),
    };
    request();
  };
  const reset = () => {
    sizeIn.value = '100';
    describeSize();
    choose(0);
  };
  const describeSize = () => sizeIn.setAttribute('aria-valuetext', `${sizeIn.value}%`);

  const bind = (el: HTMLCanvasElement) => {
    const touches = new Map<number, { x: number; y: number }>();
    el.addEventListener('pointerdown', (event) => {
      el.setPointerCapture(event.pointerId);
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.dataset.dragging = 'true';
      if (spinning) setSpin(false);
    });
    el.addEventListener('pointermove', (event) => {
      const from = touches.get(event.pointerId);
      if (!from) return;
      const dx = event.clientX - from.x;
      const dy = event.clientY - from.y;
      const other = [...touches].find(([id]) => id !== event.pointerId)?.[1];
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (!other) {
        turn(-dx * 0.4, dy * 0.3);
        return;
      }
      // Dois dedos: a pinça aproxima e o movimento junto gira e inclina, metade por dedo.
      const before = Math.hypot(from.x - other.x, from.y - other.y) || 1;
      const after = Math.hypot(event.clientX - other.x, event.clientY - other.y) || 1;
      turn(-dx * 0.2, dy * 0.15, after / before);
    });
    const release = (event: PointerEvent) => {
      touches.delete(event.pointerId);
      if (!touches.size) delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    // A roda só aproxima com o palco em foco, para não prender a rolagem da página.
    el.addEventListener(
      'wheel',
      (event) => {
        if (document.activeElement !== el) return;
        event.preventDefault();
        turn(0, 0, Math.exp(-event.deltaY * 0.0015));
      },
      { passive: false },
    );
    el.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const { key } = event;
      if (/^[1-4]$/.test(key)) choose(Number(key) - 1);
      else if (key === 'ArrowLeft') turn(-ROTATE_STEP, 0);
      else if (key === 'ArrowRight') turn(ROTATE_STEP, 0);
      else if (key === 'ArrowUp') turn(0, TILT_STEP);
      else if (key === 'ArrowDown') turn(0, -TILT_STEP);
      else if (key === '+' || key === '=') turn(0, 0, ZOOM_STEP);
      else if (key === '-' || key === '_') turn(0, 0, 1 / ZOOM_STEP);
      else if (key === '0') reset();
      else if (key === ' ' && !spinBtn.disabled) spinBtn.click();
      else return;
      event.preventDefault();
    });
  };

  /** Um canvas só aceita um tipo de contexto: cada tentativa recebe o seu. */
  const freshCanvas = () => {
    const next = canvas.cloneNode() as HTMLCanvasElement;
    canvas.replaceWith(next);
    canvas = next;
    canvas.hidden = false;
    overlay(canvas);
  };
  const start = async (backend: 'gpu' | 'gl') => {
    freshCanvas();
    const next =
      backend === 'gpu'
        ? await (await import('./splat-gpu')).createGpuEngine(canvas, cloud)
        : await (await import('./splat-gl')).createGlEngine(canvas, cloud);
    try {
      await Promise.race([
        next.draw(frame()),
        next.lost.then((why) => Promise.reject(new Error(why))),
      ]);
    } catch (error) {
      next.destroy();
      throw error;
    }
    return next;
  };
  const why = (error: unknown) => (error instanceof Error ? error.message : 'motivo desconhecido');

  const showPoster = (reason: string) => {
    engine = null;
    move = null;
    canvas.hidden = true;
    poster.hidden = false;
    shotsBox.disabled = sizeIn.disabled = resetBtn.disabled = true;
    setSpin(false);
    readout.textContent = '';
    stage.dataset.backend = 'poster';
    reportBackend('poster', reason);
    say(`Pôster estático: ${reason}.`);
  };

  const open = async (reason: string) => {
    let next: SplatEngine;
    try {
      if (reason) throw new Error(reason);
      next = await start('gpu');
    } catch (error) {
      reason = why(error);
      await webgl2Ready();
      next = await start('gl');
    }
    engine = next;
    bind(canvas);
    dissolve(poster, canvas, reduced.matches);
    stage.dataset.backend = next.backend;
    reportBackend(next.backend, reason);
    shotsBox.disabled = sizeIn.disabled = resetBtn.disabled = false;
    const shNote = cloud.shDegree > 0 ? ` · SH grau ${cloud.shDegree}` : '';
    const sgNote = 'subgroups' in next && next.subgroups ? ' (subgrupos)' : '';
    readout.textContent = `${number.format(cloud.count)} manchas · ordenação ${
      next.backend === 'WebGPU' ? `na GPU${sgNote}` : 'em um worker'
    }${shNote}`;
    void next.lost.then((lost) => {
      if (engine !== next) return;
      engine = null;
      // A GPU caiu com a cena aberta: a mesma captura reabre em WebGL2.
      if (next.backend === 'WebGPU') void open(lost).catch((error) => showPoster(why(error)));
      else showPoster(lost);
    });
    return reason;
  };

  const load = async () => {
    loadBtn.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    say('Baixando a captura…');
    try {
      const response = await fetch(stage.dataset.src!).catch(() => null);
      if (!response?.ok) throw new Error('a captura não pôde ser baixada');
      const { decodeSplats } = await import('./splat-format');
      cloud = await decodeSplats(await response.arrayBuffer());
      // Sem placa de vídeo, metade da resolução; com GPU, até duas vezes a densidade.
      ratio = isSoftwareGpu() ? 0.5 : Math.min(devicePixelRatio || 1, 2);
      const reason = await open((await webGpuUnavailableReason()) ?? '');
      loadBtn.hidden = true;
      mark(0);
      setSpin(true);
      say(
        `Cena 3D ativa em ${stage.dataset.backend}${reason && ` (WebGPU indisponível: ${reason})`}. ${
          reduced.matches ? 'Sem giro automático, por movimento reduzido.' : 'O vaso gira devagar.'
        }`,
      );
      canvas.focus({ preventScroll: true });
    } catch (error) {
      showPoster(why(error));
      // Falha de rede costuma passar: o botão continua ali para tentar de novo.
      loadBtn.disabled = false;
      loadBtn.focus({ preventScroll: true });
    } finally {
      stage.removeAttribute('aria-busy');
    }
  };

  loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());
  shots.forEach((button, index) => button.addEventListener('click', () => choose(index)));
  sizeIn.addEventListener('input', () => {
    describeSize();
    request();
  });
  spinBtn.addEventListener('click', () => {
    setSpin(!spinning);
    say(spinning ? 'Giro ligado.' : 'Giro pausado.');
  });
  resetBtn.addEventListener('click', reset);
  new ResizeObserver(request).observe(stage);
  new IntersectionObserver((entries) => {
    // Com a página ocupada, várias mudanças chegam juntas: só a última vale.
    inView = entries.at(-1)!.isIntersecting;
    request();
  }).observe(stage);
  document.addEventListener('visibilitychange', request);
  reduced.addEventListener('change', () => setSpin(spinning));
}
