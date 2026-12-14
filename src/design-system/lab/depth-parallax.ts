import luzUrl from './media/luz-de-estudio-poster.webp';
import editorialUrl from './media/portraits/editorial.webp';
import bravoUrl from './media/industrial/bravo-wide.webp';

type PhotoId = 'luz' | 'editorial' | 'bravo';

const PHOTOS: Record<PhotoId, { url: string; label: string; centerX: number; centerY: number }> = {
  luz: { url: luzUrl, label: 'Luz de estúdio', centerX: 0.5, centerY: 0.48 },
  editorial: { url: editorialUrl, label: 'Retrato Editorial', centerX: 0.5, centerY: 0.42 },
  bravo: { url: bravoUrl, label: 'Bravo Equipamentos', centerX: 0.5, centerY: 0.52 },
};

const VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTilt;
uniform vec2 uFocus;
uniform float uStrength;
uniform float uShowDepth;
uniform vec4 uCover;

float estimateDepth(vec2 uv) {
  vec4 c = texture2D(uTex, clamp(uv, 0.0, 1.0));
  float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
  float dist = length((uv - uFocus) * vec2(1.25, 1.0));
  return clamp((1.0 - smoothstep(0.08, 0.72, dist)) * 0.72 + lum * 0.28, 0.0, 1.0);
}

void main() {
  // Recorte em cover: preserva a proporção da foto com margem para o deslocamento.
  vec2 uv = uCover.xy + vUv * uCover.zw;
  float d = estimateDepth(uv);
  if (uShowDepth > 0.5) {
    vec3 heat = mix(vec3(0.1, 0.12, 0.18), vec3(0.992, 0.855, 0.051), d);
    gl_FragColor = vec4(heat, 1.0);
    return;
  }
  vec2 shifted = uv + uTilt * (d - 0.42) * uStrength;
  gl_FragColor = texture2D(uTex, clamp(shifted, 0.0, 1.0));
}`;

export function mountDepthParallax(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#dp-stage');
  const img = section.querySelector<HTMLImageElement>('#dp-fallback-img');
  const canvas = section.querySelector<HTMLCanvasElement>('#dp-canvas');
  const photoSelect = section.querySelector<HTMLSelectElement>('#dp-photo');
  const tiltXIn = section.querySelector<HTMLInputElement>('#dp-tilt-x');
  const tiltYIn = section.querySelector<HTMLInputElement>('#dp-tilt-y');
  const strengthIn = section.querySelector<HTMLInputElement>('#dp-strength');
  const depthCheck = section.querySelector<HTMLInputElement>('#dp-show-depth');
  const resetBtn = section.querySelector<HTMLButtonElement>('#dp-reset');
  const statusEl = section.querySelector<HTMLElement>('#dp-status');
  if (!stage || !img || !canvas) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const gl =
    (canvas.getContext('webgl2') as WebGLRenderingContext | null) ??
    (canvas.getContext('webgl') as WebGLRenderingContext | null);

  let prog: WebGLProgram | null = null;
  let buf: WebGLBuffer | null = null;
  let tex: WebGLTexture | null = null;
  let imageReady = false;
  let imageAspect = 16 / 9;
  let loadToken = 0;
  const OVERSCAN = 0.92;
  const MAX_SHIFT = 0.1;

  if (gl) {
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = mk(gl.VERTEX_SHADER, VS);
    const fs = mk(gl.FRAGMENT_SHADER, FS);
    if (vs && fs) {
      const p = gl.createProgram();
      if (p) {
        gl.attachShader(p, vs);
        gl.attachShader(p, fs);
        gl.linkProgram(p);
        if (gl.getProgramParameter(p, gl.LINK_STATUS)) prog = p;
      }
    }
    if (prog) {
      buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW,
      );
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
  }

  const updateStatus = () => {
    const tx = Number(tiltXIn?.value ?? 0);
    const ty = Number(tiltYIn?.value ?? 0);
    const photo = PHOTOS[(photoSelect?.value as PhotoId) || 'luz'] ?? PHOTOS.luz;
    if (!statusEl) return;
    if (gl && !prog) {
      statusEl.textContent = `Shader indisponível neste dispositivo: fotografia estática (${photo.label}).`;
      return;
    }
    statusEl.textContent = reduced.matches
      ? `Movimento reduzido: fotografia estática (${photo.label}).`
      : `${photo.label} · Parallax ${tx}% / ${ty}%${depthCheck?.checked ? ' · Inspetor de profundidade estimada' : ''}`;
  };

  const draw = () => {
    const tx = Number(tiltXIn?.value ?? 0);
    const ty = Number(tiltYIn?.value ?? 0);
    const str = Number(strengthIn?.value ?? 55);
    const showDepth = Boolean(depthCheck?.checked);
    const photo = PHOTOS[(photoSelect?.value as PhotoId) || 'luz'] ?? PHOTOS.luz;

    if (tiltXIn) tiltXIn.setAttribute('aria-valuetext', `${tx}%`);
    if (tiltYIn) tiltYIn.setAttribute('aria-valuetext', `${ty}%`);
    if (strengthIn) strengthIn.setAttribute('aria-valuetext', `${str}%`);

    const canGpu = Boolean(gl && prog && buf && tex && imageReady && !reduced.matches);
    img.hidden = canGpu;
    canvas.hidden = !canGpu;

    if (canGpu && gl && prog && buf && tex) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round((stage.clientWidth || 640) * dpr));
      const h = Math.max(200, Math.round((stage.clientHeight || 400) * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.useProgram(prog);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(gl.getUniformLocation(prog, 'uTex'), 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'uTilt'), tx / 100, ty / 100);
      gl.uniform2f(gl.getUniformLocation(prog, 'uFocus'), photo.centerX, 1 - photo.centerY);
      gl.uniform1f(gl.getUniformLocation(prog, 'uStrength'), (str / 100) * MAX_SHIFT);
      // Escala do recorte em UV: o eixo que sobra é cortado, nunca esticado.
      const stageAspect = w / h;
      let sx = OVERSCAN;
      let sy = OVERSCAN;
      if (imageAspect > stageAspect) sx *= stageAspect / imageAspect;
      else sy *= imageAspect / stageAspect;
      gl.uniform4f(
        gl.getUniformLocation(prog, 'uCover'),
        photo.centerX - sx * photo.centerX,
        1 - photo.centerY - sy * (1 - photo.centerY),
        sx,
        sy,
      );
      gl.uniform1f(gl.getUniformLocation(prog, 'uShowDepth'), showDepth ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  const loadPhoto = (id: PhotoId) => {
    const spec = PHOTOS[id] ?? PHOTOS.luz;
    imageReady = false;
    const token = ++loadToken;
    const loader = new Image();
    loader.onload = () => {
      // Ignora uma foto anterior que termine de carregar depois da escolha atual.
      if (token !== loadToken) return;
      imageAspect = loader.naturalWidth / Math.max(1, loader.naturalHeight);
      if (gl && tex) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, loader);
      }
      img.src = spec.url;
      img.alt = spec.label;
      imageReady = true;
      draw();
      updateStatus();
    };
    loader.src = spec.url;
  };

  photoSelect?.addEventListener('change', () => loadPhoto((photoSelect.value as PhotoId) || 'luz'));
  // O desenho acompanha cada ajuste; o status (aria-live) só muda quando o ajuste termina.
  [tiltXIn, tiltYIn, strengthIn, depthCheck].forEach((el) => {
    el?.addEventListener('input', draw);
    el?.addEventListener('change', updateStatus);
  });

  stage.addEventListener('pointermove', (e) => {
    if (reduced.matches || !tiltXIn || !tiltYIn) return;
    const r = stage.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 160;
    const ny = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * -160;
    tiltXIn.value = String(Math.round(Math.max(-100, Math.min(100, nx))));
    tiltYIn.value = String(Math.round(Math.max(-100, Math.min(100, ny))));
    draw();
  });

  stage.addEventListener('pointerleave', updateStatus);

  resetBtn?.addEventListener('click', () => {
    if (tiltXIn) tiltXIn.value = '0';
    if (tiltYIn) tiltYIn.value = '0';
    if (depthCheck) depthCheck.checked = false;
    draw();
    updateStatus();
  });

  if ('ResizeObserver' in window) new ResizeObserver(() => draw()).observe(stage);
  reduced.addEventListener('change', () => {
    draw();
    updateStatus();
  });
  loadPhoto((photoSelect?.value as PhotoId) || 'luz');
}
