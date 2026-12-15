type ShaderId = 'fbm' | 'ribbed' | 'bayer' | 'bloom';

const VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const HEADER = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uSeed;
uniform float uFreq;
uniform float uIntensity;
uniform vec2 uPointer;
uniform sampler2D uTex;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
  return v;
}`;

const FRAG_BODIES: Record<ShaderId, { name: string; body: string }> = {
  fbm: {
    name: 'Liquid Amber FBM',
    body: `void main() {
  vec2 uv = (vUv - 0.5) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 q = vec2(fbm(uv * uFreq + uTime * 0.28), fbm(uv * uFreq + uPointer));
  float n = fbm(uv * uFreq + q * 2.1 + uTime * 0.18);
  vec3 c = mix(vec3(0.067, 0.071, 0.035), vec3(0.55, 0.27, 0.04), smoothstep(0.22, 0.68, n));
  c = mix(c, vec3(0.992, 0.855, 0.051), smoothstep(0.62, 0.96, n) * uIntensity);
  gl_FragColor = vec4(c, 1.0);
}`,
  },
  ribbed: {
    name: 'Ribbed Glass Refraction',
    body: `void main() {
  float flutes = max(6.0, uFreq * 5.0);
  float phase = sin(vUv.x * flutes * 6.283 + uTime * 1.4 + uPointer.x * 4.0);
  float disp = (0.006 * uIntensity) * phase;
  float r = texture2D(uTex, clamp(vec2(vUv.x + disp * 1.3, vUv.y + phase * 0.002), 0.0, 1.0)).r;
  float g = texture2D(uTex, clamp(vec2(vUv.x + disp, vUv.y), 0.0, 1.0)).g;
  float b = texture2D(uTex, clamp(vec2(vUv.x + disp * 0.7, vUv.y - phase * 0.002), 0.0, 1.0)).b;
  float ridge = pow(max(0.0, phase), 5.0) * 0.18 * uIntensity;
  gl_FragColor = vec4(clamp(vec3(r, g, b) + ridge * vec3(1.0, 0.9, 0.55), 0.0, 1.0), 1.0);
}`,
  },
  bayer: {
    name: 'Editorial Bayer 8x8',
    body: `float bayer2(vec2 p) {
  vec2 m = mod(floor(p), 2.0);
  return mod(2.0 * m.y + 3.0 * m.x, 4.0) * 0.25;
}
float bayer8(vec2 p) {
  return (bayer2(p) * 16.0 + bayer2(p * 0.5) * 4.0 + bayer2(p * 0.25)) / 64.0;
}
void main() {
  vec2 p = (vUv - uPointer * 0.5 - 0.5) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  float wave = 0.5 + 0.5 * sin(length(p) * uFreq * 3.0 - uTime * 2.0 + fbm(p * 3.0) * 3.2);
  float lum = clamp(wave * (1.15 - length(p) * 0.85) * uIntensity, 0.0, 1.0);
  float thr = bayer8(gl_FragCoord.xy / 2.0);
  vec3 col = lum > thr ? vec3(0.992, 0.855, 0.051) : vec3(0.067, 0.071, 0.035);
  gl_FragColor = vec4(col, 1.0);
}`,
  },
  bloom: {
    name: 'Bloom / Chromatic Lens',
    body: `float ringLum(vec2 p, float off) {
  float d = abs(length(p + vec2(off, 0.0)) - 0.28);
  return exp(-d * (8.0 + uFreq * 1.8)) * uIntensity;
}
void main() {
  vec2 p = (vUv - 0.5 - uPointer * 0.25) * vec2(uRes.x / max(uRes.y, 1.0), 1.0);
  vec2 dir = normalize(p + vec2(0.0001));
  float shift = 0.035 * uIntensity * (0.6 + 0.4 * sin(uTime * 1.7));
  float core = ringLum(p, 0.0);
  float warm = ringLum(p + dir * shift, 0.0);
  float cool = ringLum(p - dir * shift, 0.0);
  float glow = exp(-abs(length(p) - 0.28) * 3.5) * 0.1 * uIntensity;
  vec3 col = vec3(0.067, 0.071, 0.035);
  col += vec3(0.992, 0.855, 0.051) * (core * 0.8 + glow);
  col += vec3(0.95, 0.2, 0.05) * max(0.0, warm - core) * 1.4;
  col += vec3(0.2, 0.5, 1.0) * max(0.0, cool - core) * 1.4;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
};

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

function drawFallback2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  shader: ShaderId,
  t: number,
  freq: number,
  intensity: number,
) {
  ctx.fillStyle = '#111209';
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(
    w * (0.5 + Math.sin(t) * 0.12),
    h * 0.48,
    w * 0.04,
    w * 0.5,
    h * 0.5,
    w * 0.55,
  );
  g.addColorStop(0, `rgba(253, 218, 13, ${Math.min(0.95, 0.55 * intensity)})`);
  g.addColorStop(1, '#111209');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  if (shader === 'ribbed') {
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(w * 0.08)}px "Friends", Arial, sans-serif`;
    ctx.fillText('CAFEÍNA DEV', w * 0.08, h * 0.5);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 0; x < w; x += Math.max(8, w / (freq * 6))) ctx.fillRect(x, 0, 2, h);
  }
}

export function mountVfxBench(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#vfx-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#vfx-canvas');
  const fallbackImg = stage?.querySelector<HTMLElement>('.experiment__fallback');
  const presetBtns = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-vfx-shader]'));
  const seedIn = section.querySelector<HTMLInputElement>('#vfx-seed');
  const freqIn = section.querySelector<HTMLInputElement>('#vfx-freq');
  const speedIn = section.querySelector<HTMLInputElement>('#vfx-speed');
  const intIn = section.querySelector<HTMLInputElement>('#vfx-intensity');
  const playBtn = section.querySelector<HTMLButtonElement>('#vfx-play');
  const resetBtn = section.querySelector<HTMLButtonElement>('#vfx-reset');
  const exportBtn = section.querySelector<HTMLButtonElement>('#vfx-export-png');
  const codeOut = section.querySelector<HTMLElement>('#vfx-glsl-output');
  const copyBtn = section.querySelector<HTMLButtonElement>('#vfx-copy-glsl');
  const copyStatus = section.querySelector<HTMLElement>('#vfx-copy-status');
  const statusEl = section.querySelector<HTMLElement>('#vfx-status');
  if (!stage || !canvas) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl =
    (canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
    }) as WebGLRenderingContext | null) ??
    (canvas.getContext('webgl', { preserveDrawingBuffer: true }) as WebGLRenderingContext | null);
  const ctx2d = !gl ? canvas.getContext('2d') : null;

  if (fallbackImg && (gl || ctx2d)) {
    fallbackImg.hidden = true;
    canvas.hidden = false;
  }

  let activeShader: ShaderId = 'fbm';
  let programs: Partial<Record<ShaderId, WebGLProgram>> = {};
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
      if (!gl || !tex) return;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, buildTypeTextureCanvas());
      renderViewport();
    });

  const getSource = (id: ShaderId) => `${HEADER}\n${FRAG_BODIES[id].body}`;

  const renderAt = (w: number, h: number) => {
    const seed = Number(seedIn?.value ?? 42);
    const freq = Number(freqIn?.value ?? 4.5);
    const speed = Number(speedIn?.value ?? 0.8);
    const intensity = Number(intIn?.value ?? 1.0);
    if (seedIn) seedIn.setAttribute('aria-valuetext', String(seed));
    if (freqIn) freqIn.setAttribute('aria-valuetext', String(freq));
    if (speedIn) speedIn.setAttribute('aria-valuetext', `${speed}x`);
    if (intIn) intIn.setAttribute('aria-valuetext', `${Math.round(intensity * 100)}%`);

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    if (gl && quadBuf) {
      if (!programs[activeShader]) {
        const compiled = compileProgram(gl, getSource(activeShader));
        if (compiled) programs[activeShader] = compiled;
      }
      const prog = programs[activeShader];
      if (prog) {
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        const aPos = gl.getAttribLocation(prog, 'aPos');
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(gl.getUniformLocation(prog, 'uRes'), w, h);
        gl.uniform1f(gl.getUniformLocation(prog, 'uTime'), elapsed);
        gl.uniform1f(gl.getUniformLocation(prog, 'uSeed'), seed);
        gl.uniform1f(gl.getUniformLocation(prog, 'uFreq'), freq);
        gl.uniform1f(gl.getUniformLocation(prog, 'uIntensity'), intensity);
        gl.uniform2f(gl.getUniformLocation(prog, 'uPointer'), ptrX, ptrY);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return;
      }
      compileFailed = true;
    }

    if (ctx2d) drawFallback2D(ctx2d, w, h, activeShader, elapsed, freq, intensity);
  };

  const renderViewport = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round((stage.clientWidth || 640) * dpr));
    const h = Math.max(180, Math.round((stage.clientHeight || 360) * dpr));
    renderAt(w, h);
  };

  const updateStatus = (extra = '') => {
    if (compileFailed && statusEl) {
      statusEl.textContent = `${FRAG_BODIES[activeShader].name} não compilou nesta GPU. Escolha outro shader.`;
      return;
    }
    const api = gl ? (gl instanceof WebGL2RenderingContext ? 'WebGL2' : 'WebGL1') : 'Canvas 2D';
    if (statusEl) {
      statusEl.textContent = `${api} · ${FRAG_BODIES[activeShader].name} · Seed ${seedIn?.value ?? 42}${reduced.matches ? ' · Quadro estático (movimento reduzido)' : ''}${extra ? ` · ${extra}` : ''}`;
    }
  };

  const selectShader = (id: ShaderId) => {
    activeShader = id;
    compileFailed = false;
    presetBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vfxShader === id)));
    if (codeOut) codeOut.textContent = getSource(id);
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
      playBtn.disabled = reduced.matches;
      playBtn.setAttribute('aria-pressed', String(playing));
      playBtn.textContent = playing ? 'Pausar' : 'Reproduzir';
    }
    if (playing && inView && !rafId) {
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

  exportBtn?.addEventListener('click', () => {
    renderAt(1920, 1080);
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `cafeina-vfx-${activeShader}-seed-${seedIn?.value ?? 42}-1920x1080.png`;
    a.click();
    renderViewport();
    updateStatus('PNG 1920×1080 exportado');
  });

  copyBtn?.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard API indisponível');
      await navigator.clipboard.writeText(getSource(activeShader));
      if (copyStatus) copyStatus.textContent = `GLSL de ${FRAG_BODIES[activeShader].name} copiado.`;
    } catch {
      if (copyStatus) copyStatus.textContent = 'Selecione o código acima para copiar.';
    }
  });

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

  selectShader('fbm');
  syncPlay();
}
