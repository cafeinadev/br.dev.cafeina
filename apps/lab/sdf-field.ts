/**
 * Fundo SDF reativo (2.9 / #75): componente reutilizável para seções do Lab. Marque um
 * contêiner com `.sdf-bg` (o gradiente CSS equivalente vale sem JavaScript) e um
 * `<canvas class="sdf-bg__canvas" hidden>`; mountSdfField() liga o campo em WGSL (WebGPU) ou,
 * sem adaptador, em GLSL (WebGL2). Sem GPU fica o gradiente. Reage ao ponteiro, à rolagem e a
 * um pulso de energia (clique ou áudio, setEnergy), ajusta resolução e passos de marcha para
 * segurar 60 fps, pausa fora da tela e com a aba oculta, e mostra um quadro estático com
 * prefers-reduced-motion.
 */
import { SDF_GLSL_FRAGMENT, SDF_GLSL_VERTEX, SDF_UNIFORM_FLOATS } from './sdf-field-shaders';
import type { SdfGpuRenderer } from './sdf-field-gpu';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { mountAudioControl, PENTATONIC } from './spatial-audio';

export type SdfBackend = 'WebGPU' | 'WebGL2';

/** Degraus de qualidade: fração da resolução (dpr até 1,5) e passos da sombra marchada. */
export const SDF_QUALITY = [
  { scale: 0.5, steps: 12 },
  { scale: 0.75, steps: 24 },
  { scale: 1, steps: 40 },
] as const;

const MAX_DPR = 1.5;
const WINDOW = 40; // quadros por janela de medição
const SLOW_MS = 20;
const FAST_MS = 13;
const STATIC_TIME = 2;
const STATIC_SCROLL = 0.6;

interface Renderer {
  backend: SdfBackend;
  lost?: Promise<string>;
  render(uniforms: Float32Array, width: number, height: number): void;
  dispose(): void;
}

export interface SdfFieldOptions {
  /** Botão que pausa e retoma a animação (WCAG 2.2.2); recebe aria-pressed e texto. */
  toggle?: HTMLButtonElement | null;
  onStatus?(text: string): void;
  /** Leitura de desempenho (backend, fps, resolução e passos), para um readout visual. */
  onStats?(text: string): void;
  /** Nível externo lido a cada quadro (o som espacial do #76), 0–1. */
  energySource?(): number;
  /** Ponteiro no palco, x e y em -1..1 (esquerda/direita, baixo/cima). */
  onPointer?(x: number, y: number): void;
  /** Clique ou toque no palco, com a mesma posição normalizada. */
  onPulse?(x: number, y: number): void;
}

export interface SdfField {
  readonly backend: SdfBackend;
  readonly quality: number;
  setPlaying(playing: boolean): void;
  /** 0–1: engrossa a fusão e o brilho. Pensado para o nível de áudio do #76. */
  setEnergy(level: number): void;
  destroy(): void;
}

function createGl(canvas: HTMLCanvasElement): Renderer | string {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'low-power',
  });
  if (!gl) return 'WebGL2 indisponível';
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'GLSL não compilou');
    }
    return shader;
  };
  const program = gl.createProgram()!;
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, SDF_GLSL_VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, SDF_GLSL_FRAGMENT));
  } catch (error) {
    return error instanceof Error ? error.message : 'GLSL não compilou';
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    return gl.getProgramInfoLog(program) || 'GLSL não ligou';
  }
  gl.useProgram(program);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const ua = gl.getUniformLocation(program, 'u_a');
  const ub = gl.getUniformLocation(program, 'u_b');
  return {
    backend: 'WebGL2',
    render(uniforms, width, height) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform4f(ua, uniforms[0], uniforms[1], uniforms[2], uniforms[3]);
      gl.uniform4f(ub, uniforms[4], uniforms[5], uniforms[6], uniforms[7]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

async function createGpu(canvas: HTMLCanvasElement): Promise<Renderer | string> {
  const { createSdfGpu } = await import('./sdf-field-gpu');
  const result = await createSdfGpu(canvas);
  if ('reason' in result) return result.reason;
  const gpu: SdfGpuRenderer = result.renderer;
  const errors = await gpu.compilationErrors();
  if (errors.length) {
    gpu.dispose();
    return `o WGSL não compilou (${errors[0]})`;
  }
  return { backend: 'WebGPU', lost: gpu.lost, render: gpu.render, dispose: gpu.dispose };
}

export async function mountSdfField(
  host: HTMLElement,
  options: SdfFieldOptions = {},
): Promise<SdfField | null> {
  let canvas = host.querySelector<HTMLCanvasElement>('.sdf-bg__canvas');
  if (!canvas) return null;
  const { toggle, onStatus, onStats, energySource, onPointer, onPulse } = options;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const uniforms = new Float32Array(SDF_UNIFORM_FLOATS);

  let renderer: Renderer | null = null;
  let fallbackReason = '';
  const noGpu = await webGpuUnavailableReason();
  if (!noGpu) {
    const gpu = await createGpu(canvas).catch((error: unknown) =>
      error instanceof Error ? error.message : 'falha ao iniciar o WebGPU',
    );
    if (typeof gpu === 'string') fallbackReason = gpu;
    else renderer = gpu;
  }
  if (!renderer) {
    // Um canvas que já tentou o contexto webgpu não aceita webgl2: troca por um novo.
    if (fallbackReason) canvas = swapCanvas(canvas);
    const gl = createGl(canvas);
    if (typeof gl === 'string') {
      reportBackend('poster', gl);
      onStatus?.(`Gradiente CSS equivalente: ${gl}.`);
      return null;
    }
    renderer = gl;
  }
  reportBackend(renderer.backend, fallbackReason || noGpu || '');

  let active: Renderer = renderer;
  let quality = 1;
  let playing = !reduced.matches;
  let inView = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  let scroll = 0;
  let pulse = 0;
  let level = 0;
  let pointer: [number, number] | null = null;
  let frames = 0;
  let spent = 0;
  let fastWindows = 0;
  let destroyed = false;

  const size = () => {
    const ratio = Math.min(devicePixelRatio || 1, MAX_DPR) * SDF_QUALITY[quality].scale;
    return {
      width: Math.max(1, Math.round(host.clientWidth * ratio)),
      height: Math.max(1, Math.round(host.clientHeight * ratio)),
    };
  };
  const aspect = () => host.clientWidth / Math.max(host.clientHeight, 1);
  const describe = () =>
    `${active.backend} · ${Math.round(SDF_QUALITY[quality].scale * 100)}% da resolução · ${SDF_QUALITY[quality].steps} passos`;

  const draw = (still = false) => {
    const { width, height } = size();
    const [px, py] = pointer ?? [0.35 * aspect(), 0.55];
    uniforms.set([
      width,
      height,
      px,
      py,
      still ? STATIC_TIME : time,
      still ? STATIC_SCROLL : scroll,
      SDF_QUALITY[quality].steps,
      still ? 0 : Math.max(pulse, level, energySource?.() ?? 0),
    ]);
    active.render(uniforms, width, height);
    host.dataset.sdfQuality = String(quality);
  };

  const measureScroll = () => {
    const rect = host.getBoundingClientRect();
    const vh = innerHeight || 1;
    scroll = Math.min(1, Math.max(0, (vh - rect.top) / (vh + rect.height)));
  };

  const adapt = (ms: number) => {
    frames++;
    spent += ms;
    if (frames < WINDOW) return;
    const avg = spent / frames;
    const fps = Math.round(1000 / avg);
    if (avg > SLOW_MS && quality > 0) {
      quality--;
      fastWindows = 0;
    } else if (avg < FAST_MS && quality < SDF_QUALITY.length - 1) {
      if (++fastWindows >= 3) {
        quality++;
        fastWindows = 0;
      }
    } else {
      fastWindows = 0;
    }
    onStats?.(`${fps} fps · ${describe()}`);
    frames = 0;
    spent = 0;
  };

  const tick = (now: number) => {
    raf = 0;
    if (!running()) return;
    const ms = last ? now - last : 16.7;
    last = now;
    time += Math.min(ms, 50) / 1000;
    pulse *= 0.94;
    draw();
    adapt(ms);
    raf = requestAnimationFrame(tick);
  };

  const running = () => !destroyed && playing && inView && !document.hidden && !reduced.matches;
  const schedule = () => {
    if (raf || !running()) return;
    last = 0;
    frames = 0;
    spent = 0;
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };

  const syncToggle = () => {
    if (!toggle) return;
    toggle.hidden = false;
    toggle.disabled = reduced.matches;
    toggle.setAttribute('aria-pressed', String(playing && !reduced.matches));
    toggle.textContent = playing && !reduced.matches ? 'Pausar fundo' : 'Animar fundo';
  };

  const settle = () => {
    stop();
    draw(reduced.matches);
  };

  const announce = () =>
    onStatus?.(
      reduced.matches
        ? `${active.backend} ativo · quadro estático (movimento reduzido).`
        : playing
          ? `${active.backend} ativo · o campo reage ao ponteiro, à rolagem e ao clique.`
          : `${active.backend} ativo · fundo pausado.`,
    );

  const fallBackToGl = (reason: string) => {
    if (destroyed || active.backend !== 'WebGPU') return;
    stop();
    const next = createGl((canvas = swapCanvas(canvas!)));
    if (typeof next === 'string') {
      canvas.hidden = true;
      destroyed = true;
      reportBackend('poster', reason);
      onStatus?.(`Gradiente CSS equivalente: ${reason}; ${next}.`);
      return;
    }
    active = next;
    reportBackend('WebGL2', reason);
    onStatus?.(`WebGL2 ativo · o WebGPU caiu (${reason}).`);
    settle();
    schedule();
  };
  void active.lost?.then((reason) => fallBackToGl(`dispositivo perdido, ${reason}`));

  // Interações: ponteiro no espaço do shader (altura = 2), clique pulsa a energia.
  const normalized = (event: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: 1 - ((event.clientY - rect.top) / rect.height) * 2,
      aspect: rect.width / Math.max(rect.height, 1),
    };
  };
  const onPointerMove = (event: PointerEvent) => {
    const { x, y, aspect: a } = normalized(event);
    pointer = [x * a, y];
    onPointer?.(x, y);
  };
  const onPointerLeave = () => {
    pointer = null;
  };
  const onPointerDown = (event: PointerEvent) => {
    pulse = 1;
    const { x, y } = normalized(event);
    onPulse?.(x, y);
  };
  const onScroll = () => {
    if (inView) measureScroll();
  };
  const onToggle = () => {
    playing = !playing;
    syncToggle();
    announce();
    if (playing) schedule();
    else stop();
  };
  const onVisibility = () => schedule();
  const onReduced = () => {
    if (!reduced.matches) playing = true;
    syncToggle();
    announce();
    settle();
    schedule();
  };
  const resize = new ResizeObserver(() => {
    if (!running()) draw(reduced.matches);
  });
  const io = new IntersectionObserver(([entry]) => {
    inView = Boolean(entry?.isIntersecting);
    if (inView) {
      measureScroll();
      schedule();
    } else stop();
  });

  host.addEventListener('pointermove', onPointerMove, { passive: true });
  host.addEventListener('pointerleave', onPointerLeave);
  host.addEventListener('pointerdown', onPointerDown);
  addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onVisibility);
  reduced.addEventListener('change', onReduced);
  toggle?.addEventListener('click', onToggle);
  resize.observe(host);
  io.observe(host);

  canvas.hidden = false;
  host.classList.add('sdf-bg--live');
  host.dataset.sdfBackend = active.backend;
  measureScroll();
  settle();
  syncToggle();
  if (fallbackReason) onStatus?.(`WebGL2 ativo (GLSL) · WebGPU indisponível: ${fallbackReason}.`);
  else announce();
  onStats?.(describe());

  return {
    get backend() {
      return active.backend;
    },
    get quality() {
      return quality;
    },
    setPlaying(next) {
      if (next !== playing) onToggle();
    },
    setEnergy(value) {
      level = Math.min(1, Math.max(0, value));
      if (!running()) draw(reduced.matches);
    },
    destroy() {
      destroyed = true;
      stop();
      io.disconnect();
      resize.disconnect();
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
      host.removeEventListener('pointerdown', onPointerDown);
      removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibility);
      reduced.removeEventListener('change', onReduced);
      toggle?.removeEventListener('click', onToggle);
      active.dispose();
      if (canvas) canvas.hidden = true;
      host.classList.remove('sdf-bg--live');
    },
  };
}

function swapCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  return fresh;
}

/** Demonstração do /lab/vfx/: liga o fundo, o botão de pausa, o status e o readout. */
export function mountSdfDemo(section: HTMLElement): void {
  const host = section.querySelector<HTMLElement>('.sdf-bg');
  const status = section.querySelector<HTMLElement>('#sdf-status');
  const readout = section.querySelector<HTMLElement>('#sdf-readout');
  if (!host) return;
  const control = section.querySelector<HTMLElement>('.audio-control');
  const audio = control ? mountAudioControl(control) : null;
  void mountSdfField(host, {
    energySource: () => audio?.level() ?? 0,
    onPointer: (x, y) => audio?.setPadPosition(x, y),
    onPulse: (x, y) => {
      const note = PENTATONIC[Math.round(((y + 1) / 2) * (PENTATONIC.length - 1))] ?? 440;
      audio?.ping(x, y, note, 'Pulso');
    },
    toggle: section.querySelector<HTMLButtonElement>('#sdf-toggle'),
    onStatus: (text) => {
      if (status) status.textContent = text;
    },
    onStats: (text) => {
      if (readout) readout.textContent = text;
    },
  });
}
