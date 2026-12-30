import { reportBackend } from './gpu-support';
import { glUniforms } from './shader-source';
import {
  glslSource,
  packUniforms,
  vfxShader,
  wgslSource,
  type ShaderId,
  type VfxUniforms,
} from './vfx-shaders';
import type { WebGpuRenderer } from './vfx-webgpu';

/** Backend escolhido no seletor: WebGPU (WGSL), WebGL2 (GLSL) ou os dois lado a lado. */
type Backend = 'webgpu' | 'webgl' | 'compare';

const VS = `
attribute vec2 aPos;
varying vec2 v_uv;
void main() {
  v_uv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

function buildTypeTextureCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  // 1920×1080: nítida no palco em dpr 2 e na exportação Full HD.
  c.width = 1920;
  c.height = 1080;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.scale(3, 3);
  ctx.fillStyle = '#111209';
  ctx.fillRect(0, 0, 640, 360);
  ctx.fillStyle = '#fdda0d';
  ctx.fillRect(48, 86, 120, 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 56px "Friends", Arial, sans-serif';
  ctx.fillText('CAFEÍNA DEV', 48, 168);
  ctx.fillStyle = '#fdda0d';
  ctx.font = '700 32px "Barlow Condensed", Arial, sans-serif';
  ctx.fillText('FORWARD DEPLOYED · GLSL LAB', 48, 224);
  return c;
}

function compileProgram(gl: WebGLRenderingContext, fsSource: string): WebGLProgram | null {
  const mk = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    gl.deleteShader(s);
    return null;
  };
  const vs = mk(gl.VERTEX_SHADER, VS);
  const fs = mk(gl.FRAGMENT_SHADER, fsSource);
  if (!vs || !fs) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

const BACKEND_LABEL: Record<Backend, string> = {
  webgpu: 'WebGPU · WGSL',
  webgl: 'WebGL2 · GLSL',
  compare: 'WebGPU × WebGL2 lado a lado',
};

export function mountVfxBench(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#vfx-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#vfx-canvas');
  const gpuCanvas = section.querySelector<HTMLCanvasElement>('#vfx-canvas-gpu');
  const fallbackImg = stage?.querySelector<HTMLElement>('.experiment__fallback');
  const tags = Array.from(stage?.querySelectorAll<HTMLElement>('[data-vfx-tag]') ?? []);
  const presetBtns = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-vfx-shader]'));
  const backendInputs = Array.from(
    section.querySelectorAll<HTMLInputElement>('input[name="vfx-backend"]'),
  );
  const reasonEl = section.querySelector<HTMLElement>('#vfx-backend-reason');
  const seedIn = section.querySelector<HTMLInputElement>('#vfx-seed');
  const freqIn = section.querySelector<HTMLInputElement>('#vfx-freq');
  const speedIn = section.querySelector<HTMLInputElement>('#vfx-speed');
  const intIn = section.querySelector<HTMLInputElement>('#vfx-intensity');
  const playBtn = section.querySelector<HTMLButtonElement>('#vfx-play');
  const resetBtn = section.querySelector<HTMLButtonElement>('#vfx-reset');
  const exportBtn = section.querySelector<HTMLButtonElement>('#vfx-export-png');
  const glslOut = section.querySelector<HTMLElement>('#vfx-glsl-output');
  const wgslOut = section.querySelector<HTMLElement>('#vfx-wgsl-output');
  const copyGlslBtn = section.querySelector<HTMLButtonElement>('#vfx-copy-glsl');
  const copyWgslBtn = section.querySelector<HTMLButtonElement>('#vfx-copy-wgsl');
  const copyStatus = section.querySelector<HTMLElement>('#vfx-copy-status');
  const statusEl = section.querySelector<HTMLElement>('#vfx-status');
  if (!stage || !canvas) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl =
    (canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
    }) as WebGLRenderingContext | null) ??
    (canvas.getContext('webgl', { preserveDrawingBuffer: true }) as WebGLRenderingContext | null);
  const glLabel = gl ? (gl instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL1') : '';

  let activeShader: ShaderId = 'fbm';
  let backend: Backend = 'webgl';
  let gpu: WebGpuRenderer | null = null;
  let gpuReason = 'detectando WebGPU…';
  const programs: Partial<Record<ShaderId, WebGLProgram>> = {};
  const gpuFailed = new Set<ShaderId>();
  let quadBuf: WebGLBuffer | null = null;
  let tex: WebGLTexture | null = null;
  let playing = !reduced.matches;
  let inView = true;
  let rafId = 0;
  let elapsed = 1.25;
  let lastMs = 0;
  let ptrX = 0.08;
  let ptrY = 0.04;
  let compileFailed = false;

  if (gl) {
    quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildTypeTextureCanvas());
  }

  // Redesenha a textura tipográfica quando as fontes da marca terminarem de carregar.
  const typeFonts = ['800 56px "Friends"', '700 32px "Barlow Condensed"'];
  void Promise.all(typeFonts.map((f) => document.fonts.load(f)))
    .catch(() => undefined)
    .then(() => {
      const fresh = buildTypeTextureCanvas();
      gpu?.setTexture(fresh);
      if (gl && tex) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fresh);
      }
      renderViewport();
    });

  const usesGpu = () => backend !== 'webgl' && gpu !== null && !gpuFailed.has(activeShader);
  const usesGl = () => backend !== 'webgpu' || !usesGpu();

  const readUniforms = (): VfxUniforms => ({
    time: elapsed,
    seed: Number(seedIn?.value ?? 42),
    freq: Number(freqIn?.value ?? 4.5),
    intensity: Number(intIn?.value ?? 1.0),
    pointerX: ptrX,
    pointerY: ptrY,
  });

  const renderGl = (w: number, h: number, un: VfxUniforms) => {
    if (!gl || !quadBuf) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (!programs[activeShader]) {
      const compiled = compileProgram(gl, glslSource(activeShader));
      if (compiled) programs[activeShader] = compiled;
    }
    const prog = programs[activeShader];
    if (!prog) {
      compileFailed = true;
      return;
    }
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    const aPos = gl.getAttribLocation(prog, 'aPos');
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    glUniforms(gl, prog, vfxShader(activeShader))(packUniforms(un, w, h));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(prog, 'tex'), 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const renderAt = (w: number, h: number) => {
    const un = readUniforms();
    if (seedIn) seedIn.setAttribute('aria-valuetext', String(un.seed));
    if (freqIn) freqIn.setAttribute('aria-valuetext', String(un.freq));
    if (speedIn) speedIn.setAttribute('aria-valuetext', `${Number(speedIn.value)}x`);
    if (intIn) intIn.setAttribute('aria-valuetext', `${Math.round(un.intensity * 100)}%`);
    if (usesGpu()) gpu?.render(activeShader, un, w, h);
    if (usesGl()) renderGl(w, h, un);
  };

  const renderViewport = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const box = (usesGpu() ? gpuCanvas : canvas) ?? stage;
    const w = Math.max(320, Math.round((box.clientWidth || stage.clientWidth || 640) * dpr));
    const h = Math.max(180, Math.round((box.clientHeight || stage.clientHeight || 360) * dpr));
    renderAt(w, h);
  };

  /** Mostra os canvases do backend ativo, ou a imagem estática quando não há GPU. */
  const syncStage = () => {
    const showGpu = usesGpu();
    const showGl = Boolean(gl) && usesGl();
    canvas.hidden = !showGl;
    if (gpuCanvas) gpuCanvas.hidden = !showGpu;
    if (fallbackImg) fallbackImg.hidden = showGpu || showGl;
    const compare = showGpu && showGl;
    stage.classList.toggle('vfx-stage--compare', compare);
    tags.forEach((tag) => (tag.hidden = !compare));
  };

  const describeBackends = () => {
    if (!reasonEl) return;
    const gpuText = gpu
      ? `WebGPU ativo (adaptador ${gpu.adapterLabel}).`
      : `WebGPU indisponível: ${gpuReason}.`;
    const glText = gl ? `${glLabel} disponível.` : 'WebGL indisponível.';
    const fallback =
      !gpu && !gl
        ? ' Quadro estático em exibição.'
        : !gpu
          ? ` Usando ${glLabel} (GLSL) como fallback.`
          : '';
    reasonEl.textContent = `${gpuText} ${glText}${fallback}`;
  };

  const updateStatus = (extra = '') => {
    if (!statusEl) return;
    if (compileFailed) {
      statusEl.textContent = `${vfxShader(activeShader).name} não compilou nesta GPU. Escolha outro shader.`;
      return;
    }
    const api = !gpu && !gl ? 'Quadro estático' : BACKEND_LABEL[backend];
    statusEl.textContent = `${api} · ${vfxShader(activeShader).name} · Seed ${seedIn?.value ?? 42}${reduced.matches ? ' · Quadro estático (movimento reduzido)' : ''}${extra ? ` · ${extra}` : ''}`;
  };

  const checkGpuShader = (id: ShaderId) => {
    if (!gpu) return;
    void gpu.compilationErrors(id).then((errors) => {
      if (!errors.length) return;
      gpuFailed.add(id);
      syncStage();
      renderViewport();
      updateStatus(`WGSL não compilou, exibindo ${glLabel || 'quadro estático'}`);
    });
  };

  const selectBackend = (next: Backend) => {
    backend = next;
    backendInputs.forEach((input) => (input.checked = input.value === next));
    syncStage();
    renderViewport();
    updateStatus();
  };

  const selectShader = (id: ShaderId) => {
    activeShader = id;
    compileFailed = false;
    presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vfxShader === id)));
    if (glslOut) glslOut.textContent = glslSource(id);
    if (wgslOut) wgslOut.textContent = wgslSource(id);
    checkGpuShader(id);
    syncStage();
    renderViewport();
    updateStatus();
  };

  const loop = (now: number) => {
    if (!playing || !inView || reduced.matches) {
      rafId = 0;
      // Se o evento change do movimento reduzido ainda não chegou, o próprio loop sincroniza.
      if (reduced.matches && playing) syncPlay();
      return;
    }
    if (lastMs === 0) lastMs = now;
    const dt = Math.min(0.05, (now - lastMs) / 1000);
    lastMs = now;
    elapsed += dt * Number(speedIn?.value ?? 0.8);
    renderViewport();
    rafId = requestAnimationFrame(loop);
  };

  const syncPlay = () => {
    if (reduced.matches) playing = false;
    if (playBtn) {
      playBtn.disabled = reduced.matches || (!gl && !gpu);
      playBtn.setAttribute('aria-pressed', String(playing));
      playBtn.textContent = playing ? 'Pausar' : 'Reproduzir';
    }
    if (playing && inView && !rafId && (gl || gpu)) {
      lastMs = 0;
      rafId = requestAnimationFrame(loop);
    } else if (!playing && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    updateStatus();
  };

  presetBtns.forEach((btn) =>
    btn.addEventListener('click', () => selectShader(btn.dataset.vfxShader as ShaderId)),
  );
  backendInputs.forEach((input) =>
    input.addEventListener('change', () => {
      if (input.checked) selectBackend(input.value as Backend);
    }),
  );
  // O quadro acompanha cada ajuste; o status (aria-live) só muda quando o ajuste termina.
  [seedIn, freqIn, speedIn, intIn].forEach((el) => {
    el?.addEventListener('input', () => renderViewport());
    el?.addEventListener('change', () => updateStatus());
  });

  stage.addEventListener('pointermove', (e) => {
    if (reduced.matches) return;
    const r = stage.getBoundingClientRect();
    ptrX = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 0.6;
    ptrY = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * -0.6;
    if (!playing) renderViewport();
  });

  playBtn?.addEventListener('click', () => {
    playing = !playing;
    syncPlay();
  });

  resetBtn?.addEventListener('click', () => {
    if (seedIn) seedIn.value = '42';
    if (freqIn) freqIn.value = '4.5';
    if (speedIn) speedIn.value = '0.8';
    if (intIn) intIn.value = '1';
    ptrX = 0.08;
    ptrY = 0.04;
    elapsed = 1.25;
    renderViewport();
    updateStatus('Parâmetros restaurados');
  });

  const download = (url: string, name: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  };

  exportBtn?.addEventListener('click', () => {
    if (!gl && !gpu) {
      updateStatus('Sem GPU para exportar');
      return;
    }
    const base = `cafeina-vfx-${activeShader}-seed-${seedIn?.value ?? 42}`;
    // Exporta o backend em destaque: WebGPU quando ativo (também no lado a lado), senão WebGL.
    if (usesGpu() && gpu) {
      // Render fora da tela + leitura de pixels: não depende da leitura do canvas WebGPU.
      void gpu
        .snapshot(activeShader, readUniforms(), 1920, 1080)
        .then((pixels) => {
          const out = document.createElement('canvas');
          out.width = 1920;
          out.height = 1080;
          out.getContext('2d')?.putImageData(pixels, 0, 0);
          download(out.toDataURL('image/png'), `${base}-webgpu-1920x1080.png`);
          updateStatus('PNG 1920×1080 exportado (WGSL)');
        })
        .catch((error: unknown) =>
          updateStatus(
            `Falha ao exportar pelo WebGPU${error instanceof Error ? `: ${error.message}` : ''}`,
          ),
        );
      return;
    }
    renderAt(1920, 1080);
    download(canvas.toDataURL('image/png'), `${base}-1920x1080.png`);
    renderViewport();
    updateStatus('PNG 1920×1080 exportado (GLSL)');
  });

  const copy = async (language: 'GLSL' | 'WGSL') => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard API indisponível');
      await navigator.clipboard.writeText(
        language === 'GLSL' ? glslSource(activeShader) : wgslSource(activeShader),
      );
      if (copyStatus)
        copyStatus.textContent = `${language} de ${vfxShader(activeShader).name} copiado.`;
    } catch {
      if (copyStatus) copyStatus.textContent = 'Selecione o código acima para copiar.';
    }
  };
  copyGlslBtn?.addEventListener('click', () => void copy('GLSL'));
  copyWgslBtn?.addEventListener('click', () => void copy('WGSL'));

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        inView = entries.some((e) => e.isIntersecting);
        syncPlay();
      },
      { threshold: 0.05 },
    ).observe(section);
  }

  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (!rafId) renderViewport();
    }).observe(stage);
  }

  reduced.addEventListener('change', () => {
    if (reduced.matches) elapsed = 1.25;
    renderViewport();
    syncPlay();
  });

  /** Cadeia de fallback: WebGPU → WebGL2/WebGL1 → imagem estática, com o motivo visível. */
  const setBackendAvailability = () => {
    backendInputs.forEach((input) => {
      input.disabled =
        (input.value === 'webgpu' && !gpu) ||
        (input.value === 'webgl' && !gl) ||
        (input.value === 'compare' && !(gpu && gl));
    });
    describeBackends();
  };

  setBackendAvailability();
  selectBackend('webgl');
  selectShader('fbm');
  syncPlay();

  const report = () =>
    reportBackend(gpu ? 'WebGPU' : gl ? 'WebGL2' : 'poster', gpu ? '' : gpuReason);

  const initGpu = async () => {
    if (!navigator.gpu || !gpuCanvas) {
      gpuReason = navigator.gpu ? 'canvas WebGPU ausente' : 'navigator.gpu ausente neste navegador';
      return;
    }
    const { createWebGpuRenderer } = await import('./vfx-webgpu');
    const result = await createWebGpuRenderer(gpuCanvas, buildTypeTextureCanvas());
    if ('reason' in result) {
      gpuReason = result.reason;
      return;
    }
    gpu = result.renderer;
    checkGpuShader(activeShader);
    // Dispositivo perdido: volta para o WebGL2 e explica o motivo.
    void gpu.lost.then((message) => {
      gpu = null;
      gpuReason = `dispositivo perdido (${message})`;
      report();
      setBackendAvailability();
      selectBackend('webgl');
      syncPlay();
    });
  };
  void initGpu()
    .catch((error: unknown) => {
      gpuReason = error instanceof Error ? error.message : 'falha ao iniciar o WebGPU';
    })
    .finally(() => {
      report();
      setBackendAvailability();
      selectBackend(gpu ? 'webgpu' : 'webgl');
      syncPlay();
    });
}
