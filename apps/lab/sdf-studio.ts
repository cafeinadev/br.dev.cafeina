/**
 * Texto SDF e ray marching (/lab/vfx/#sdf-studio, #67). Um canvas, dois modos, o mesmo shader em
 * WGSL (WebGPU, chunk sdf-studio-gpu baixado só com adaptador) e GLSL ES 3.0 (WebGL2). Sem GPU
 * ou sem JavaScript ficam os pôsteres, renderizados pelo próprio shader.
 *
 * Qualidade adaptativa: a cada 40 quadros mede o tempo e troca a resolução (50%, 75% ou 100%,
 * dpr até 1,5) e os passos de marcha (48, 80 ou 128) para segurar 60 fps. Pausa fora da tela, com
 * a aba oculta e no botão (WCAG 2.2.2); com prefers-reduced-motion desenha só quadros parados,
 * que ainda respondem aos controles.
 */
import textUrl from './media/sdf-text.png';
import {
  SDF_STUDIO_GLSL_FRAGMENT,
  SDF_STUDIO_GLSL_VERTEX,
  SDF_STUDIO_UNIFORM_FLOATS,
} from './sdf-studio-shaders';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import type { SdfStudioGpuRenderer } from './sdf-studio-gpu';

type Backend = 'WebGPU' | 'WebGL2';
type Mode = 'text' | 'march';

export const SDF_STUDIO_QUALITY = [
  { scale: 0.5, steps: 48 },
  { scale: 0.75, steps: 80 },
  { scale: 1, steps: 128 },
] as const;

const MAX_DPR = 1.5;
const WINDOW = 40;
const SLOW_MS = 20;
const FAST_MS = 13;
const STATIC_TIME = 0.2;
const DEG = Math.PI / 180;

interface Renderer {
  backend: Backend;
  lost?: Promise<string>;
  render(uniforms: Float32Array, width: number, height: number): void;
  dispose(): void;
}

function createGl(canvas: HTMLCanvasElement, text: HTMLImageElement): Renderer | string {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: true,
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
    gl.attachShader(program, compile(gl.VERTEX_SHADER, SDF_STUDIO_GLSL_VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, SDF_STUDIO_GLSL_FRAGMENT));
  } catch (error) {
    return error instanceof Error ? error.message : 'GLSL não compilou';
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    return gl.getProgramInfoLog(program) || 'GLSL não ligou';
  }
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, text);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program, 'u_text'), 0);
  const ua = gl.getUniformLocation(program, 'u_a');
  const ub = gl.getUniformLocation(program, 'u_b');
  const uc = gl.getUniformLocation(program, 'u_c');
  return {
    backend: 'WebGL2',
    render(u, width, height) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform4f(ua, u[0], u[1], u[2], u[3]);
      gl.uniform4f(ub, u[4], u[5], u[6], u[7]);
      gl.uniform4f(uc, u[8], u[9], u[10], u[11]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

async function createGpu(
  canvas: HTMLCanvasElement,
  text: HTMLImageElement,
): Promise<(Renderer & { snapshot: SdfStudioGpuRenderer['snapshot'] }) | string> {
  const [{ createSdfStudioGpu }, bitmap] = await Promise.all([
    import('./sdf-studio-gpu'),
    createImageBitmap(text),
  ]);
  const result = await createSdfStudioGpu(canvas, bitmap);
  if ('reason' in result) return result.reason;
  const gpu = result.renderer;
  const errors = await gpu.compilationErrors();
  if (errors.length) {
    gpu.dispose();
    return `o WGSL não compilou (${errors[0]})`;
  }
  return {
    backend: 'WebGPU',
    lost: gpu.lost,
    render: gpu.render,
    dispose: gpu.dispose,
    snapshot: gpu.snapshot,
  };
}

function swapCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  return fresh;
}

const loadText = () =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('falha ao carregar o campo do texto'));
    image.src = textUrl;
  });

export async function mountSdfStudio(section: HTMLElement): Promise<void> {
  const stage = section.querySelector<HTMLElement>('#sdfs-stage');
  let canvas = section.querySelector<HTMLCanvasElement>('#sdfs-canvas');
  const posters = section.querySelectorAll<HTMLImageElement>('[data-sdfs-poster]');
  const modeSelect = section.querySelector<HTMLSelectElement>('#sdfs-mode');
  const zoomIn = section.querySelector<HTMLInputElement>('#sdfs-zoom');
  const morphIn = section.querySelector<HTMLInputElement>('#sdfs-morph');
  const yawIn = section.querySelector<HTMLInputElement>('#sdfs-yaw');
  const pitchIn = section.querySelector<HTMLInputElement>('#sdfs-pitch');
  const toggle = section.querySelector<HTMLButtonElement>('#sdfs-toggle');
  const status = section.querySelector<HTMLElement>('#sdfs-status');
  const readout = section.querySelector<HTMLElement>('#sdfs-readout');
  if (!stage || !canvas || !modeSelect) return;

  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const mode = (): Mode => (modeSelect.value === 'march' ? 'march' : 'text');
  const showPoster = () =>
    posters.forEach((img) => (img.hidden = img.dataset.sdfsPoster !== mode()));
  // Sem shader ao vivo só o seletor de modo faz sentido (troca o pôster); com ele, os controles
  // de cada modo aparecem no modo dele.
  let live = false;
  const syncControls = () => {
    section.querySelectorAll<HTMLElement>('[data-sdfs-for]').forEach((el) => {
      el.hidden = !live || el.dataset.sdfsFor !== mode();
    });
  };
  const controls = section.querySelector<HTMLElement>('#sdfs-controls');
  if (controls) controls.hidden = false;
  syncControls();
  showPoster();
  modeSelect.addEventListener('change', () => {
    syncControls();
    showPoster();
  });

  let text: HTMLImageElement;
  try {
    text = await loadText();
  } catch {
    say('Pôster estático: o campo do texto não carregou.');
    return;
  }

  let renderer: Renderer | null = null;
  let fallbackReason = '';
  const noGpu = await webGpuUnavailableReason();
  if (!noGpu) {
    const gpu = await createGpu(canvas, text).catch((error: unknown) =>
      error instanceof Error ? error.message : 'falha ao iniciar o WebGPU',
    );
    if (typeof gpu === 'string') fallbackReason = gpu;
    else renderer = gpu;
  }
  if (!renderer) {
    if (fallbackReason) canvas = swapCanvas(canvas);
    const gl = createGl(canvas, text);
    if (typeof gl === 'string') {
      reportBackend('poster', fallbackReason || gl);
      say(`Pôster estático: ${fallbackReason || gl}.`);
      return;
    }
    renderer = gl;
  }
  reportBackend(renderer.backend, fallbackReason || noGpu || '');

  let active: Renderer = renderer;
  const uniforms = new Float32Array(SDF_STUDIO_UNIFORM_FLOATS);
  let quality = 1;
  let playing = true;
  let inView = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  let pulse = 0;
  let pointer: [number, number] = [0, 0];
  let frames = 0;
  let spent = 0;
  let fastWindows = 0;

  const num = (input: HTMLInputElement | null, fallback: number) =>
    input ? Number(input.value) : fallback;
  const describe = () =>
    `${active.backend} · ${Math.round(SDF_STUDIO_QUALITY[quality].scale * 100)}% da resolução · ${
      mode() === 'march' ? `${SDF_STUDIO_QUALITY[quality].steps} passos` : 'texto SDF'
    }`;

  const draw = () => {
    const still = reduced.matches;
    // Quadro parado custa um desenho só: vai na qualidade máxima.
    const level = SDF_STUDIO_QUALITY[still ? SDF_STUDIO_QUALITY.length - 1 : quality];
    const ratio = Math.min(devicePixelRatio || 1, MAX_DPR) * level.scale;
    const width = Math.max(1, Math.round(stage.clientWidth * ratio));
    const height = Math.max(1, Math.round(stage.clientHeight * ratio));
    uniforms.set([
      width,
      height,
      still ? STATIC_TIME : time,
      mode() === 'march' ? 1 : 0,
      level.steps,
      num(zoomIn, 1),
      num(morphIn, 0) / 100,
      still ? 0 : pulse,
      num(yawIn, 20) * DEG,
      num(pitchIn, 18) * DEG,
      pointer[0],
      pointer[1],
    ]);
    active.render(uniforms, width, height);
    stage.dataset.sdfsQuality = String(SDF_STUDIO_QUALITY.indexOf(level));
  };

  const running = () => playing && inView && !document.hidden && !reduced.matches;
  const adapt = (ms: number) => {
    frames++;
    spent += ms;
    if (frames < WINDOW) return;
    const avg = spent / frames;
    if (avg > SLOW_MS && quality > 0) {
      quality--;
      fastWindows = 0;
    } else if (avg < FAST_MS && quality < SDF_STUDIO_QUALITY.length - 1) {
      if (++fastWindows >= 3) {
        quality++;
        fastWindows = 0;
      }
    } else fastWindows = 0;
    if (readout) readout.textContent = `${Math.round(1000 / avg)} fps · ${describe()}`;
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
  /** Redesenha um quadro quando o laço está parado (pausa, movimento reduzido). */
  const refresh = () => {
    if (!running()) draw();
  };

  const announce = () =>
    say(
      reduced.matches
        ? `${active.backend} ativo · quadros parados (movimento reduzido); os controles redesenham a cena.`
        : playing
          ? `${active.backend} ativo · ${mode() === 'march' ? 'ray marching: setas giram a câmera, o ponteiro move a luz.' : 'texto SDF: + e − ampliam, o ponteiro escolhe o ponto ampliado.'}`
          : `${active.backend} ativo · animação pausada.`,
    );
  const syncToggle = () => {
    if (!toggle) return;
    toggle.hidden = false;
    toggle.disabled = reduced.matches;
    toggle.setAttribute('aria-pressed', String(playing && !reduced.matches));
    toggle.textContent = playing && !reduced.matches ? 'Pausar animação' : 'Animar';
  };

  const fallBackToGl = (reason: string) => {
    if (active.backend !== 'WebGPU') return;
    stop();
    active.dispose();
    const next = createGl((canvas = swapCanvas(canvas!)), text);
    if (typeof next === 'string') {
      canvas.hidden = true;
      live = false;
      syncControls();
      if (toggle) toggle.hidden = true;
      showPoster();
      reportBackend('poster', reason);
      say(`Pôster estático: ${reason}; ${next}.`);
      return;
    }
    active = next;
    reportBackend('WebGL2', reason);
    canvas.hidden = false;
    say(`WebGL2 ativo · o WebGPU caiu (${reason}).`);
    draw();
    schedule();
  };
  void active.lost?.then((reason) => fallBackToGl(`dispositivo perdido, ${reason}`));

  // Ponteiro: -1..1 no palco; clique dá um pulso de energia.
  stage.addEventListener(
    'pointermove',
    (event) => {
      const rect = stage.getBoundingClientRect();
      pointer = [
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      ];
      refresh();
    },
    { passive: true },
  );
  stage.addEventListener('pointerdown', () => {
    pulse = 1;
    refresh();
  });

  // Teclado no palco: setas giram a câmera (ray marching) ou movem o foco (texto); + e − ampliam.
  const nudge = (input: HTMLInputElement | null, delta: number) => {
    if (!input) return;
    const min = Number(input.min);
    const max = Number(input.max);
    input.value = String(Math.min(max, Math.max(min, Number(input.value) + delta)));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  stage.addEventListener('keydown', (event) => {
    const march = mode() === 'march';
    const step = event.shiftKey ? 4 : 1;
    let handled = true;
    if (event.key === 'ArrowLeft') {
      if (march) nudge(yawIn, -10 * step);
      else pointer[0] = Math.max(-1, pointer[0] - 0.1 * step);
    } else if (event.key === 'ArrowRight') {
      if (march) nudge(yawIn, 10 * step);
      else pointer[0] = Math.min(1, pointer[0] + 0.1 * step);
    } else if (event.key === 'ArrowUp') {
      if (march) nudge(pitchIn, 5 * step);
      else pointer[1] = Math.min(1, pointer[1] + 0.1 * step);
    } else if (event.key === 'ArrowDown') {
      if (march) nudge(pitchIn, -5 * step);
      else pointer[1] = Math.max(-1, pointer[1] - 0.1 * step);
    } else if (event.key === '+' || event.key === '=') nudge(zoomIn, step);
    else if (event.key === '-' || event.key === '_') nudge(zoomIn, -step);
    else if (event.key === 'Enter' || event.key === ' ') pulse = 1;
    else handled = false;
    if (!handled) return;
    event.preventDefault();
    refresh();
  });

  for (const input of [zoomIn, morphIn, yawIn, pitchIn]) {
    input?.addEventListener('input', () => {
      input.setAttribute(
        'aria-valuetext',
        `${input.value}${input === zoomIn ? '×' : input === morphIn ? '%' : '°'}`,
      );
      refresh();
    });
  }
  modeSelect.addEventListener('change', () => {
    if (!live) return;
    canvas!.hidden = false;
    posters.forEach((img) => (img.hidden = true));
    if (readout) readout.textContent = describe();
    announce();
    refresh();
  });
  toggle?.addEventListener('click', () => {
    playing = !playing;
    syncToggle();
    announce();
    if (playing) schedule();
    else stop();
  });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', () => {
    syncToggle();
    announce();
    stop();
    draw();
    schedule();
  });
  new ResizeObserver(refresh).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = Boolean(entry?.isIntersecting);
    if (inView) schedule();
    else stop();
  }).observe(stage);

  live = true;
  syncControls();
  posters.forEach((img) => (img.hidden = true));
  canvas.hidden = false;
  stage.dataset.sdfsBackend = active.backend;
  draw();
  syncToggle();
  if (fallbackReason) say(`WebGL2 ativo (GLSL) · WebGPU indisponível: ${fallbackReason}.`);
  else announce();
  if (readout) readout.textContent = describe();
}
