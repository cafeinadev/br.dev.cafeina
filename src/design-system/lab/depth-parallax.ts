/**
 * Depth Parallax 2.5D em camadas (/lab/vfx/). Cada foto vem preparada offline por
 * scripts/depth/depth_layers.py: profundidade do Depth Anything V2, primeiro plano recortado com
 * alfa e fundo atrás dele preenchido com LaMa. O shader desloca o fundo e o objeto pela
 * profundidade de cada um e compõe o objeto por cima: ao mover a câmera aparece o fundo
 * preenchido, e não pixels esticados. O deslocamento é limitado à margem do recorte.
 */
import luzUrl from './media/luz-de-estudio-poster.webp';
import bravoUrl from './media/industrial/bravo-wide.webp';
import luzBg from './media/depth/luz-bg.webp';
import luzFg from './media/depth/luz-fg.webp';
import luzDepth from './media/depth/luz-depth.webp';
import bravoBg from './media/depth/bravo-bg.webp';
import bravoFg from './media/depth/bravo-fg.webp';
import bravoDepth from './media/depth/bravo-depth.webp';
import retratoUrl from './media/portraits/environmental.webp';
import retratoBg from './media/depth/retrato-bg.webp';
import retratoFg from './media/depth/retrato-fg.webp';
import retratoDepth from './media/depth/retrato-depth.webp';

type PhotoId = 'luz' | 'bravo' | 'retrato';

interface Photo {
  url: string;
  label: string;
  bg: string;
  fg: string;
  depth: string;
  /** Profundidade (0 longe, 1 perto) que fica parada: o plano em que a câmera orbita. */
  focus: number;
  /** Centro vertical do recorte (0 topo, 1 base): numa foto em pé, segura o rosto no quadro. */
  centerY?: number;
}

const PHOTOS: Record<PhotoId, Photo> = {
  luz: {
    url: luzUrl,
    label: 'Luz de estúdio',
    bg: luzBg,
    fg: luzFg,
    depth: luzDepth,
    focus: 0.72,
  },
  bravo: {
    url: bravoUrl,
    label: 'Bravo Equipamentos',
    bg: bravoBg,
    fg: bravoFg,
    depth: bravoDepth,
    focus: 0.7,
  },
  retrato: {
    url: retratoUrl,
    label: 'Environmental Portrait',
    bg: retratoBg,
    fg: retratoFg,
    depth: retratoDepth,
    focus: 0.6,
    centerY: 0.3,
  },
};

/** Margem do recorte (cover) e deslocamento máximo, em UV: o fundo nunca mostra a borda. */
const OVERSCAN = 0.9;
const MAX_SHIFT = 0.045;

const VS = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FS = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uBg;
uniform sampler2D uFg;
uniform sampler2D uDepth;
uniform vec2 uShift;
uniform float uFocus;
uniform float uShowDepth;
uniform vec4 uCover;

void main() {
  vec2 uv = uCover.xy + vUv * uCover.zw;
  // Fundo: deslocamento contínuo pela profundidade do fundo preenchido (R).
  float dB = texture2D(uDepth, uv).r;
  vec2 uvB = uv + uShift * (dB - uFocus);
  dB = texture2D(uDepth, uvB).r;
  uvB = uv + uShift * (dB - uFocus);
  // Primeiro plano: a própria profundidade (G), com o alfa do recorte.
  float dF = texture2D(uDepth, uv).g;
  vec2 uvF = uv + uShift * (dF - uFocus);
  vec4 fg = texture2D(uFg, uvF);
  if (uShowDepth > 0.5) {
    float d = mix(texture2D(uDepth, uvB).r, texture2D(uDepth, uvF).g, fg.a);
    gl_FragColor = vec4(mix(vec3(0.1, 0.12, 0.18), vec3(0.992, 0.855, 0.051), d), 1.0);
    return;
  }
  vec3 bg = texture2D(uBg, uvB).rgb;
  gl_FragColor = vec4(mix(bg, fg.rgb, fg.a), 1.0);
}`;

const loadImage = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`falha ao carregar ${url}`));
    image.src = url;
  });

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
    (canvas.getContext('webgl2', { premultipliedAlpha: false }) as WebGLRenderingContext | null) ??
    canvas.getContext('webgl', { premultipliedAlpha: false });

  let prog: WebGLProgram | null = null;
  let buf: WebGLBuffer | null = null;
  const textures: WebGLTexture[] = [];
  let imageReady = false;
  let imageAspect = 16 / 9;
  let loadToken = 0;
  let photo: Photo = PHOTOS.luz;
  // Inclinação suavizada: o ponteiro define o alvo e a câmera chega lá em poucos quadros.
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  let raf = 0;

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
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      for (let i = 0; i < 3; i++) {
        const tex = gl.createTexture();
        if (!tex) break;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        textures.push(tex);
      }
    }
  }

  const updateStatus = () => {
    if (!statusEl) return;
    const tx = Number(tiltXIn?.value ?? 0);
    const ty = Number(tiltYIn?.value ?? 0);
    if (gl && !prog) {
      statusEl.textContent = `Shader indisponível neste dispositivo: fotografia estática (${photo.label}).`;
      return;
    }
    statusEl.textContent = reduced.matches
      ? `Movimento reduzido: fotografia estática (${photo.label}).`
      : `${photo.label} · Parallax ${tx}% / ${ty}%${depthCheck?.checked ? ' · Inspetor do mapa de profundidade' : ''}`;
  };

  const render = () => {
    const str = Number(strengthIn?.value ?? 55);
    const canGpu = Boolean(
      gl && prog && buf && textures.length === 3 && imageReady && !reduced.matches,
    );
    img.hidden = canGpu;
    canvas.hidden = !canGpu;
    if (!canGpu || !gl || !prog || !buf) return;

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
    ['uBg', 'uFg', 'uDepth'].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, textures[i]!);
      gl.uniform1i(gl.getUniformLocation(prog, name), i);
    });
    // Câmera à direita: o que está perto anda para a esquerda em relação ao fundo.
    const amount = (str / 100) * MAX_SHIFT * 2;
    gl.uniform2f(gl.getUniformLocation(prog, 'uShift'), tilt.x * amount, tilt.y * amount);
    gl.uniform1f(gl.getUniformLocation(prog, 'uFocus'), photo.focus);
    gl.uniform1f(gl.getUniformLocation(prog, 'uShowDepth'), depthCheck?.checked ? 1 : 0);
    // Recorte em cover com margem: o eixo que sobra é cortado, nunca esticado.
    const stageAspect = w / h;
    let sx = OVERSCAN;
    let sy = OVERSCAN;
    if (imageAspect > stageAspect) sx *= stageAspect / imageAspect;
    else sy *= imageAspect / stageAspect;
    // O centro vem da foto (de cima para baixo); a textura sobe invertida, então v = 1 - centerY.
    const cy = Math.min(1 - sy / 2, Math.max(sy / 2, 1 - (photo.centerY ?? 0.5)));
    gl.uniform4f(gl.getUniformLocation(prog, 'uCover'), 0.5 - sx / 2, cy - sy / 2, sx, sy);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const step = () => {
    raf = 0;
    tilt.x += (tilt.tx - tilt.x) * 0.18;
    tilt.y += (tilt.ty - tilt.y) * 0.18;
    render();
    if (Math.abs(tilt.tx - tilt.x) > 0.001 || Math.abs(tilt.ty - tilt.y) > 0.001) {
      raf = requestAnimationFrame(step);
    }
  };

  /** Lê os sliders como alvo; `instant` pula a suavização (teclado e movimento reduzido). */
  const draw = (instant = false) => {
    const tx = Number(tiltXIn?.value ?? 0);
    const ty = Number(tiltYIn?.value ?? 0);
    const str = Number(strengthIn?.value ?? 55);
    tiltXIn?.setAttribute('aria-valuetext', `${tx}%`);
    tiltYIn?.setAttribute('aria-valuetext', `${ty}%`);
    strengthIn?.setAttribute('aria-valuetext', `${str}%`);
    tilt.tx = tx / 100;
    tilt.ty = ty / 100;
    if (instant) {
      tilt.x = tilt.tx;
      tilt.y = tilt.ty;
      render();
    } else if (!raf) {
      raf = requestAnimationFrame(step);
    }
  };

  const upload = (index: number, image: HTMLImageElement) => {
    if (!gl || !textures[index]) return;
    gl.bindTexture(gl.TEXTURE_2D, textures[index]!);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  };

  const loadPhoto = (id: PhotoId) => {
    photo = PHOTOS[id] ?? PHOTOS.luz;
    img.src = photo.url;
    img.alt = photo.label;
    img.style.objectPosition = `50% ${Math.round((photo.centerY ?? 0.5) * 100)}%`;
    imageReady = false;
    const token = ++loadToken;
    if (!gl || !prog) {
      render();
      updateStatus();
      return;
    }
    Promise.all([photo.bg, photo.fg, photo.depth].map(loadImage))
      .then((images) => {
        // Ignora uma foto anterior que termine de carregar depois da escolha atual.
        if (token !== loadToken) return;
        images.forEach((image, i) => upload(i, image));
        imageAspect = images[0]!.naturalWidth / Math.max(1, images[0]!.naturalHeight);
        imageReady = true;
        draw(true);
        updateStatus();
      })
      .catch(() => {
        if (token !== loadToken) return;
        if (statusEl)
          statusEl.textContent = `Camadas indisponíveis: fotografia estática (${photo.label}).`;
      });
  };

  photoSelect?.addEventListener('change', () => loadPhoto((photoSelect.value as PhotoId) || 'luz'));
  // O desenho acompanha cada ajuste; o status (aria-live) só muda quando o ajuste termina.
  [tiltXIn, tiltYIn, strengthIn, depthCheck].forEach((el) => {
    el?.addEventListener('input', () => draw(true));
    el?.addEventListener('change', updateStatus);
  });

  stage.addEventListener('pointermove', (e) => {
    if (reduced.matches || !tiltXIn || !tiltYIn) return;
    const r = stage.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 200;
    const ny = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * -200;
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

  if ('ResizeObserver' in window) new ResizeObserver(() => render()).observe(stage);
  reduced.addEventListener('change', () => {
    render();
    updateStatus();
  });
  loadPhoto((photoSelect?.value as PhotoId) || 'luz');
}
