/**
 * Depth Parallax 2.5D com luz (/lab/vfx/). Cada foto vem preparada offline por
 * scripts/depth/depth_layers.py: objeto recortado por SAM 2.1 + BiRefNet, fundo atrás dele
 * preenchido com LaMa, profundidade do Depth Anything V2 e, para a luz, normais do Marigold
 * Normals e sombreamento original do Marigold IID. O shader tira o sombreamento da foto e põe um
 * novo, com a luz seguindo o ponteiro; a câmera anda um pouco pela profundidade de cada camada.
 */
import luzUrl from './media/luz-de-estudio-poster.webp';
import bravoUrl from './media/industrial/bravo-wide.webp';
import retratoUrl from './media/portraits/environmental.webp';
import luzBg from './media/depth/luz-bg.webp';
import luzFg from './media/depth/luz-fg.webp';
import luzDepth from './media/depth/luz-depth.webp';
import luzBgLight from './media/depth/luz-bg-light.webp';
import luzFgLight from './media/depth/luz-fg-light.webp';
import bravoBg from './media/depth/bravo-bg.webp';
import bravoFg from './media/depth/bravo-fg.webp';
import bravoDepth from './media/depth/bravo-depth.webp';
import bravoBgLight from './media/depth/bravo-bg-light.webp';
import bravoFgLight from './media/depth/bravo-fg-light.webp';
import retratoBg from './media/depth/retrato-bg.webp';
import retratoFg from './media/depth/retrato-fg.webp';
import retratoDepth from './media/depth/retrato-depth.webp';
import retratoBgLight from './media/depth/retrato-bg-light.webp';
import retratoFgLight from './media/depth/retrato-fg-light.webp';

type PhotoId = 'luz' | 'bravo' | 'retrato';
/** Endereço de um WebP ou pixels já prontos, como os da foto do visitante (#211). */
type Layer = string | HTMLImageElement | HTMLCanvasElement | ImageData;

export interface Photo {
  url: string;
  label: string;
  /** Fundo, objeto, profundidade, luz do fundo e luz do objeto, nesta ordem. */
  layers: [Layer, Layer, Layer, Layer, Layer];
  /** Profundidade (0 longe, 1 perto) que fica parada: o plano em que a câmera orbita. */
  focus: number;
  /** Nível do sombreamento novo, para a foto não clarear nem escurecer no total. */
  exposure: number;
  /** Centro vertical do recorte (0 topo, 1 base): numa foto em pé, segura o rosto no quadro. */
  centerY?: number;
  /** Proporção de uma foto com medida própria: o palco se ajusta a ela, dentro de limites. */
  aspect?: number;
}

export interface DepthParallax {
  /** Acrescenta uma foto ao seletor (ou troca a que tem o mesmo id) e a mostra. */
  show(id: string, photo: Photo): void;
}

const PHOTOS: Record<PhotoId, Photo> = {
  luz: {
    url: luzUrl,
    label: 'Luz de estúdio',
    layers: [luzBg, luzFg, luzDepth, luzBgLight, luzFgLight],
    focus: 0.72,
    exposure: 0.55,
  },
  bravo: {
    url: bravoUrl,
    label: 'Bravo Equipamentos',
    layers: [bravoBg, bravoFg, bravoDepth, bravoBgLight, bravoFgLight],
    focus: 0.7,
    exposure: 0.55,
  },
  retrato: {
    url: retratoUrl,
    label: 'Environmental Portrait',
    layers: [retratoBg, retratoFg, retratoDepth, retratoBgLight, retratoFgLight],
    focus: 0.6,
    exposure: 0.55,
    centerY: 0.3,
  },
};

type View = 'photo' | 'depth' | 'normals' | 'shading';
const VIEWS: Record<View, { index: number; label: string }> = {
  photo: { index: 0, label: '' },
  depth: { index: 1, label: 'Inspetor: profundidade' },
  normals: { index: 2, label: 'Inspetor: normais' },
  shading: { index: 3, label: 'Inspetor: luz nova' },
};

/** Margem do recorte (cover) e deslocamento máximo, em UV: o fundo nunca mostra a borda. */
const OVERSCAN = 0.9;
const MAX_SHIFT = 0.03;
const TEXTURES = ['uBg', 'uFg', 'uDepth', 'uBgLight', 'uFgLight'];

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
uniform sampler2D uBgLight;
uniform sampler2D uFgLight;
uniform vec2 uShift;
uniform float uFocus;
uniform float uView;
uniform vec4 uCover;
uniform vec3 uLightDir;
uniform vec3 uLightRef;
uniform float uRelight;
uniform float uExposure;

// Sombreamento novo: ambiente + Lambert + um brilho curto (Blinn-Phong) para a pele e o metal.
float shade(vec3 n, vec3 l) {
  float lambert = max(dot(n, l), 0.0);
  vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
  return uExposure * (0.3 + 0.95 * lambert) + 0.08 * pow(max(dot(n, h), 0.0), 24.0);
}

// Textura de luz: RG = normal x/y (z sai do comprimento, sempre para a câmera), B = sombreamento
// original. Sem alfa, para o navegador não perder precisão ao pré-multiplicar.
vec3 normalOf(vec3 light) {
  vec2 xy = light.rg * 2.0 - 1.0;
  return normalize(vec3(xy, sqrt(max(1.0 - dot(xy, xy), 0.0))));
}

// A luz nova age em duas partes. A relativa compara a luz nova com uma luz de frente (a da foto,
// aproximada) e preserva o que a câmera captou. A absoluta usa o sombreamento original do Marigold
// IID para apagar parte da luz da foto, o que deixa a sombra mudar de lado.
vec3 relight(vec3 color, vec3 light, float amount) {
  vec3 n = normalOf(light);
  float s0 = max(light.b, 0.12);
  float s1 = shade(n, uLightDir);
  float relative = s1 / max(shade(n, uLightRef), 0.12);
  float absolute = s1 / s0;
  float ratio = clamp(mix(relative, absolute, 0.3), 0.45, 1.8);
  return color * mix(1.0, ratio, amount);
}

void main() {
  vec2 uv = uCover.xy + vUv * uCover.zw;
  float dB = texture2D(uDepth, uv).r;
  vec2 uvB = uv + uShift * (dB - uFocus);
  dB = texture2D(uDepth, uvB).r;
  uvB = uv + uShift * (dB - uFocus);
  float dF = texture2D(uDepth, uv).g;
  vec2 uvF = uv + uShift * (dF - uFocus);
  // Busca curta na camada frontal (#233): em relevos curvos da foto local, o ponto mais próximo ao
  // longo do raio oclui o mais fundo em vez de dobrar ou esticar; num plano rígido dá o mesmo uvF.
  for (int k = 1; k <= 3; k++) {
    vec2 probe = mix(uv, uvF, float(k) / 3.0);
    dF = max(dF, texture2D(uDepth, probe).g);
  }
  uvF = uv + uShift * (dF - uFocus);
  vec4 fg = texture2D(uFg, uvF);
  vec3 lightB = texture2D(uBgLight, uvB).rgb;
  vec3 lightF = texture2D(uFgLight, uvF).rgb;
  if (uView > 0.5) {
    vec3 c;
    if (uView < 1.5) {
      float d = mix(texture2D(uDepth, uvB).r, dF, fg.a);
      c = mix(vec3(0.1, 0.12, 0.18), vec3(0.992, 0.855, 0.051), d);
    } else if (uView < 2.5) {
      c = normalOf(mix(lightB, lightF, fg.a)) * 0.5 + 0.5;
    } else {
      c = vec3(shade(normalOf(mix(lightB, lightF, fg.a)), uLightDir));
    }
    gl_FragColor = vec4(c, 1.0);
    return;
  }
  // O fundo recebe metade da luz nova: o objeto é o que deve ganhar volume.
  vec3 bg = relight(texture2D(uBg, uvB).rgb, lightB, uRelight * 0.5);
  vec3 obj = relight(fg.rgb, lightF, uRelight);
  gl_FragColor = vec4(mix(bg, obj, fg.a), 1.0);
}`;

const loadLayer = (layer: Layer) =>
  new Promise<Exclude<Layer, string>>((resolve, reject) => {
    if (typeof layer !== 'string') return resolve(layer);
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`falha ao carregar ${layer}`));
    image.src = layer;
  });

export function mountDepthParallax(section: HTMLElement): DepthParallax | undefined {
  const stage = section.querySelector<HTMLElement>('#dp-stage');
  const img = section.querySelector<HTMLImageElement>('#dp-fallback-img');
  const canvas = section.querySelector<HTMLCanvasElement>('#dp-canvas');
  const photoSelect = section.querySelector<HTMLSelectElement>('#dp-photo');
  const tiltXIn = section.querySelector<HTMLInputElement>('#dp-tilt-x');
  const tiltYIn = section.querySelector<HTMLInputElement>('#dp-tilt-y');
  const strengthIn = section.querySelector<HTMLInputElement>('#dp-strength');
  const lightIn = section.querySelector<HTMLInputElement>('#dp-light');
  const viewSelect = section.querySelector<HTMLSelectElement>('#dp-view');
  const view = () => VIEWS[(viewSelect?.value as View) || 'photo'] ?? VIEWS.photo;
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
  const photos: Record<string, Photo> = { ...PHOTOS };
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
      for (let i = 0; i < TEXTURES.length; i++) {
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
      : `${photo.label} · Luz e câmera ${tx}% / ${ty}% · Luz nova ${lightIn?.value ?? 70}%${view().label ? ` · ${view().label}` : ''}`;
  };

  const render = () => {
    const str = Number(strengthIn?.value ?? 55);
    const canGpu = Boolean(
      gl && prog && buf && textures.length === TEXTURES.length && imageReady && !reduced.matches,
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
    TEXTURES.forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, textures[i]!);
      gl.uniform1i(gl.getUniformLocation(prog, name), i);
    });
    // Câmera à direita: o que está perto anda para a esquerda em relação ao fundo.
    const amount = (str / 100) * MAX_SHIFT * 2;
    gl.uniform2f(gl.getUniformLocation(prog, 'uShift'), tilt.x * amount, tilt.y * amount);
    gl.uniform1f(gl.getUniformLocation(prog, 'uFocus'), photo.focus);
    gl.uniform1f(gl.getUniformLocation(prog, 'uView'), view().index);
    gl.uniform1f(gl.getUniformLocation(prog, 'uRelight'), Number(lightIn?.value ?? 70) / 100);
    gl.uniform1f(gl.getUniformLocation(prog, 'uExposure'), photo.exposure);
    // A luz segue o ponteiro: vem do lado para onde ele aponta, sempre um pouco de frente.
    const lx = tilt.x * 0.95;
    const ly = tilt.y * 0.95 + 0.15;
    const lz = 0.55;
    const ll = Math.hypot(lx, ly, lz);
    gl.uniform3f(gl.getUniformLocation(prog, 'uLightDir'), lx / ll, ly / ll, lz / ll);
    const rl = Math.hypot(0.15, 0.55);
    gl.uniform3f(gl.getUniformLocation(prog, 'uLightRef'), 0, 0.15 / rl, 0.55 / rl);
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
    lightIn?.setAttribute('aria-valuetext', `${lightIn.value}%`);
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

  const upload = (index: number, image: Exclude<Layer, string>) => {
    if (!gl || !textures[index]) return;
    gl.bindTexture(gl.TEXTURE_2D, textures[index]!);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  };

  const loadPhoto = (id: string) => {
    photo = photos[id] ?? PHOTOS.luz;
    img.src = photo.url;
    img.alt = photo.label;
    img.style.objectPosition = `50% ${Math.round((photo.centerY ?? 0.5) * 100)}%`;
    stage.style.aspectRatio = photo.aspect ? String(Math.min(Math.max(photo.aspect, 0.8), 2)) : '';
    imageReady = false;
    const token = ++loadToken;
    if (!gl || !prog) {
      render();
      updateStatus();
      return;
    }
    Promise.all(photo.layers.map(loadLayer))
      .then((images) => {
        // Ignora uma foto anterior que termine de carregar depois da escolha atual.
        if (token !== loadToken) return;
        images.forEach((image, i) => upload(i, image));
        imageAspect = photo.aspect ?? images[0]!.width / Math.max(1, images[0]!.height);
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

  photoSelect?.addEventListener('change', () => loadPhoto(photoSelect.value));
  // O desenho acompanha cada ajuste; o status (aria-live) só muda quando o ajuste termina.
  [tiltXIn, tiltYIn, strengthIn, lightIn, viewSelect].forEach((el) => {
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
    if (viewSelect) viewSelect.value = 'photo';
    draw();
    updateStatus();
  });

  if ('ResizeObserver' in window) new ResizeObserver(() => render()).observe(stage);
  reduced.addEventListener('change', () => {
    render();
    updateStatus();
  });
  loadPhoto(photoSelect?.value ?? 'luz');

  return {
    show(id, own) {
      photos[id] = own;
      if (photoSelect) {
        if (!photoSelect.querySelector(`[value="${id}"]`))
          photoSelect.add(new Option(own.label, id));
        photoSelect.value = id;
      }
      loadPhoto(id);
    },
  };
}
