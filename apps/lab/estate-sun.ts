/**
 * Estudo de insolação das varandas de /lab/real-estate/ (#172), carregado quando a seção se
 * aproxima. Liga o shader SDF em WGSL (WebGPU, chunk estate-sun-gpu só com adaptador) ou em
 * GLSL (WebGL2) e redesenha só quando a hora, a data ou o tamanho mudam: não há laço de
 * animação, então o movimento reduzido não muda nada. Sem GPU ou sem JavaScript ficam o pôster
 * e a tabela, calculados com a mesma latitude e as mesmas medidas.
 */
import {
  ESTATE_SUN_GLSL_FRAGMENT,
  ESTATE_SUN_GLSL_VERTEX,
  ESTATE_SUN_UNIFORM_FLOATS,
} from './estate-sun-shaders';

const LATITUDE = -8.42;
const DECLINATION: Record<string, number> = { jun: 23.44, equinocio: 0, dez: -23.44 };
const MAX_DPR = 1.5;
const STEPS = 120;
const rad = Math.PI / 180;

interface Renderer {
  backend: 'WebGPU' | 'WebGL2';
  render(uniforms: Float32Array, width: number, height: number): void;
  dispose(): void;
}

/** Direção do sol (x leste, y para cima, z norte) na hora solar h. */
export function sunDirection(hour: number, declination: number): [number, number, number] {
  const H = (hour - 12) * 15 * rad;
  const d = declination * rad;
  const f = LATITUDE * rad;
  return [
    -Math.cos(d) * Math.sin(H),
    Math.sin(d) * Math.sin(f) + Math.cos(d) * Math.cos(f) * Math.cos(H),
    Math.sin(d) * Math.cos(f) - Math.cos(d) * Math.sin(f) * Math.cos(H),
  ];
}

const POINTS = ['norte', 'nordeste', 'leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste'];

export function formatHour(hour: number): string {
  const minutes = Math.round(hour * 60);
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

/** Frase do readout: altura, rumo e se a fachada leste (das varandas) recebe sol direto. */
export function describeSun(hour: number, declination: number): string {
  const [x, y, z] = sunDirection(hour, declination);
  const time = formatHour(hour);
  if (y <= 0) return `${time}: o sol está abaixo do horizonte.`;
  const altitude = Math.round(Math.asin(y) / rad);
  const azimuth = (Math.atan2(x, z) / rad + 360) % 360;
  const point = POINTS[Math.round(azimuth / 45) % 8];
  const balcony =
    x > 0 ? 'As varandas do leste recebem sol direto.' : 'As varandas do leste estão na sombra.';
  return `${time}: sol a ${altitude}° de altura, a ${point}. ${balcony}`;
}

function createGl(canvas: HTMLCanvasElement): Renderer | string {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return 'WebGL2 indisponível';
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, ESTATE_SUN_GLSL_VERTEX],
    [gl.FRAGMENT_SHADER, ESTATE_SUN_GLSL_FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      return gl.getShaderInfoLog(shader) || 'o GLSL não compilou';
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    return gl.getProgramInfoLog(program) || 'o GLSL não ligou';
  }
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const ua = gl.getUniformLocation(program, 'uA');
  const us = gl.getUniformLocation(program, 'uSun');
  return {
    backend: 'WebGL2',
    render(u, width, height) {
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform4f(ua, u[0], u[1], u[2], u[3]);
      gl.uniform4f(us, u[4], u[5], u[6], u[7]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

async function createGpu(canvas: HTMLCanvasElement): Promise<Renderer | string> {
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter().catch(() => null))) {
    return 'sem adaptador WebGPU';
  }
  const { createEstateSunGpu } = await import('./estate-sun-gpu');
  const result = await createEstateSunGpu(canvas);
  if ('reason' in result) return result.reason;
  const gpu = result.renderer;
  const errors = await gpu.compilationErrors();
  if (errors.length) {
    gpu.dispose();
    return `o WGSL não compilou (${errors[0]})`;
  }
  return { backend: 'WebGPU', render: gpu.render, dispose: gpu.dispose };
}

export async function mountSunStudy(section: HTMLElement): Promise<void> {
  const stage = section.querySelector<HTMLElement>('[data-sun-stage]');
  let canvas = section.querySelector<HTMLCanvasElement>('[data-sun-canvas]');
  const controls = section.querySelector<HTMLElement>('[data-sun-controls]');
  const hourInput = section.querySelector<HTMLInputElement>('[data-sun-hour]');
  const readout = section.querySelector<HTMLOutputElement>('[data-sun-readout]');
  const status = section.querySelector<HTMLElement>('[data-sun-status]');
  if (!stage || !canvas || !controls || !hourInput || !readout || !status) return;

  const uniforms = new Float32Array(ESTATE_SUN_UNIFORM_FLOATS);
  const date = () =>
    section.querySelector<HTMLInputElement>('input[name="sun-date"]:checked')?.value ?? 'jun';
  const update = () => {
    const hour = Number(hourInput.value);
    const text = describeSun(hour, DECLINATION[date()]);
    hourInput.setAttribute('aria-valuetext', formatHour(hour));
    readout.value = text;
    return hour;
  };

  // Controles valem mesmo sem GPU: a frase do readout sai do mesmo cálculo da tabela.
  controls.hidden = false;
  update();

  let renderer: Renderer | null = null;
  let reason = '';
  const gpu = await createGpu(canvas);
  if (typeof gpu === 'string') {
    reason = gpu;
    if (gpu !== 'sem adaptador WebGPU') {
      // Um contexto webgpu recusado prende o canvas: o WebGL2 abre num canvas novo.
      const fresh = canvas.cloneNode() as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      canvas = fresh;
    }
    const gl = createGl(canvas);
    if (typeof gl === 'string') reason = `${reason}; ${gl}`;
    else renderer = gl;
  } else {
    renderer = gpu;
  }
  if (!renderer) {
    status.textContent = `O estudo ficou no quadro estático (${reason}).`;
    return;
  }

  const target = canvas;
  let frame = 0;
  const draw = () => {
    frame = 0;
    const hour = update();
    const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    const width = Math.max(1, Math.round(target.clientWidth * dpr));
    const height = Math.max(1, Math.round(target.clientHeight * dpr));
    const [x, y, z] = sunDirection(hour, DECLINATION[date()]);
    uniforms.set([width, height, STEPS, 0, x, y, z, 0]);
    renderer.render(uniforms, width, height);
  };
  const request = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  target.hidden = false;
  stage.dataset.backend = renderer.backend;
  draw();
  status.textContent = `Estudo de luz aberto em ${renderer.backend}.`;
  section.addEventListener('input', request);
  new ResizeObserver(request).observe(target);
}
