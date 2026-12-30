/**
 * Teste no seu ambiente (/lab/ai-studio/#teste-no-ambiente, #256):
 * composição local de objeto 3D sombreado com oclusão por profundidade (zero upload).
 * Fotos de exemplo reutilizam as camadas de profundidade já presentes na rota; fotos do
 * visitante recebem um mapa analítico instantâneo (perspectiva + bordas + contraste) com
 * opção de refino local via Depth Anything V2 / DINOv2 (WebGPU) pelo mesmo worker de #local-depth.
 */
import { webGpuUnavailableReason } from './gpu-support';
import { MODEL_CACHE } from './local-depth-cache';
import type { LocalDepthReport, LocalDepthRequest } from './local-depth-worker';
import catalog from './media/ai-models.json';

type SceneId = 'luz' | 'bravo' | 'custom';
type ObjectId = 'lamp' | 'mug' | 'block';

interface ScenePreset {
  label: string;
  x: number;
  y: number;
  z: number;
  scale: number;
  rot: number;
  feather: number;
}

const PRESETS: Record<Exclude<SceneId, 'custom'>, ScenePreset> = {
  luz: { label: 'Estúdio âmbar', x: 38, y: 60, z: 58, scale: 100, rot: -20, feather: 6 },
  bravo: { label: 'Bravo industrial', x: 11, y: 63, z: 62, scale: 105, rot: 25, feather: 6 },
};

const OBJECT_LABELS: Record<ObjectId, string> = {
  lamp: 'Luminária âmbar',
  mug: 'Caneca Cafeína',
  block: 'Bloco arquitetônico',
};

const MODEL = catalog.models[0]!;
const MAX_W = 640;
const MAX_H = 420;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / Math.max(e1 - e0, 1e-6));
  return t * t * (3 - 2 * t);
};
const formatBytes = (b: number) =>
  `${(b / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`falha ao carregar ${src}`));
    img.src = src;
  });
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a: Float32Array = src;
  const inv = 1 / (2 * r + 1);
  for (let pass = 0; pass < 2; pass++) {
    const tmp = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += a[row + Math.min(Math.max(i, 0), w - 1)]!;
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum * inv;
        sum += a[row + Math.min(x + r + 1, w - 1)]! - a[row + Math.max(x - r, 0)]!;
      }
    }
    const out = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += tmp[Math.min(Math.max(i, 0), h - 1) * w + x]!;
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum * inv;
        sum += tmp[Math.min(y + r + 1, h - 1) * w + x]! - tmp[Math.max(y - r, 0) * w + x]!;
      }
    }
    a = out;
  }
  return a;
}

/** Estimador analítico instantâneo (0 = longe, 1 = perto) para fotos locais sem WebGPU. */
function estimateDepth(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const n = w * h;
  const luma = new Float32Array(n);
  const sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = rgba[o]! / 255;
    const g = rgba[o + 1]! / 255;
    const b = rgba[o + 2]! / 255;
    luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const hi = Math.max(r, g, b);
    sat[i] = hi > 1e-4 ? (hi - Math.min(r, g, b)) / hi : 0;
  }
  const edge = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = luma[i + 1]! - luma[i - 1]!;
      const gy = luma[i + w]! - luma[i - w]!;
      edge[i] = Math.min(1, Math.hypot(gx, gy) * 3.2);
    }
  }
  const softEdge = boxBlur(edge, w, h, Math.max(3, Math.round(Math.min(w, h) * 0.025)));
  const softLuma = boxBlur(luma, w, h, Math.max(4, Math.round(Math.min(w, h) * 0.04)));
  const raw = new Float32Array(n);
  const hm1 = Math.max(1, h - 1);
  for (let y = 0; y < h; y++) {
    const vPrior = (y / hm1) ** 1.15;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = row + x;
      const contrast = Math.min(1, Math.abs(luma[i]! - softLuma[i]!) * 2.4);
      raw[i] = 0.56 * vPrior + 0.22 * softEdge[i]! + 0.14 * contrast + 0.08 * sat[i]!;
    }
  }
  const smooth = boxBlur(raw, w, h, Math.max(3, Math.round(Math.min(w, h) * 0.02)));
  const sample: number[] = [];
  const step = Math.max(1, Math.floor(n / 4096));
  for (let i = 0; i < n; i += step) sample.push(smooth[i]!);
  sample.sort((a, b) => a - b);
  const lo = sample[Math.floor(sample.length * 0.02)] ?? 0;
  const span = Math.max((sample[Math.floor(sample.length * 0.98)] ?? 1) - lo, 1e-4);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = clamp01((smooth[i]! - lo) / span);
  return out;
}

/** Constrói depth (0 longe, 1 perto) a partir de fg.a + depth(R=fundo, G=objeto). */
function mixDepthMap(
  depthData: Uint8ClampedArray,
  fgData: Uint8ClampedArray,
  n: number,
): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const a = fgData[o + 3]! / 255;
    const dBg = depthData[o]! / 255;
    const dFg = depthData[o + 1]! / 255;
    out[i] = clamp01(dBg * (1 - a) + dFg * a);
  }
  return out;
}

// ---------- SDF 3D procedural compacta para os 3 objetos ----------
const sdBox = (px: number, py: number, pz: number, bx: number, by: number, bz: number) => {
  const qx = Math.abs(px) - bx;
  const qy = Math.abs(py) - by;
  const qz = Math.abs(pz) - bz;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
    Math.min(Math.max(qx, qy, qz), 0)
  );
};
const sdCyl = (px: number, py: number, pz: number, r: number, hh: number) => {
  const d1 = Math.hypot(px, pz) - r;
  const d2 = Math.abs(py) - hh;
  return Math.min(Math.max(d1, d2), 0) + Math.hypot(Math.max(d1, 0), Math.max(d2, 0));
};
const sdTorusXY = (px: number, py: number, pz: number, major: number, minor: number) =>
  Math.hypot(Math.hypot(px, py) - major, pz) - minor;

interface Hit {
  d: number;
  mat: number; // 1=metal/grafite, 2=vidro âmbar, 3=energia/amarelo, 4=núcleo luz, 5=café, 6=concreto
}

function sceneSdf(kind: ObjectId, x: number, y: number, z: number): Hit {
  if (kind === 'lamp') {
    const base = sdCyl(x, y + 0.44, z, 0.34, 0.24) - 0.025;
    const dome = sdBox(x, y - 0.14, z, 0.19, 0.16, 0.19) - 0.24;
    const arch = y > 0.34 ? sdTorusXY(x, y - 0.44, z, 0.24, 0.032) : 9;
    if (arch < dome && arch < base) return { d: arch, mat: 1 };
    if (base < dome) return { d: base, mat: 1 };
    return { d: dome, mat: 2 };
  }
  if (kind === 'mug') {
    const outer = sdCyl(x, y, z, 0.42, 0.5) - 0.03;
    const cavity = sdCyl(x, y - 0.22, z, 0.34, 0.42);
    const body = Math.max(outer, -cavity);
    const coffee = sdCyl(x, y - 0.24, z, 0.345, 0.06);
    const handle = x > 0.22 ? sdTorusXY(x - 0.38, y + 0.02, z, 0.28, 0.075) : 9;
    if (handle < body && handle < coffee) return { d: handle, mat: 1 };
    if (coffee < body) return { d: coffee, mat: 5 };
    const band = Math.abs(y + 0.04) < 0.09 && z > 0.12 && Math.abs(x) < 0.26;
    return { d: body, mat: band ? 3 : 1 };
  }
  // Bloco arquitetônico brutalista com recorte e friso Energy Yellow
  const main = sdBox(x, y, z, 0.54, 0.48, 0.42) - 0.03;
  const plinth = sdBox(x, y + 0.44, z, 0.62, 0.12, 0.5) - 0.02;
  const recess = sdBox(x - 0.06, y - 0.05, z - 0.34, 0.24, 0.24, 0.2);
  const block = Math.min(Math.max(main, -recess), plinth);
  const stripe = Math.abs(y - 0.3) < 0.042 && z > 0.32;
  return { d: block, mat: stripe ? 3 : 6 };
}

const MAT_COLORS: Record<number, [number, number, number, number, number]> = {
  // [r, g, b, spec, emissive]
  1: [58, 61, 54, 0.55, 0.0],
  2: [218, 126, 26, 0.72, 0.22],
  3: [253, 218, 13, 0.35, 0.14],
  4: [255, 224, 140, 0.2, 0.85],
  5: [42, 24, 14, 0.85, 0.0],
  6: [152, 148, 138, 0.2, 0.0],
};

function renderDepthOverlay(
  out: Uint8ClampedArray,
  depth: Float32Array,
  w: number,
  h: number,
  zPlane: number,
  feather: number,
) {
  const band = Math.max(0.01, feather * 0.6);
  for (let i = 0; i < w * h; i++) {
    const d = depth[i]!;
    const o = i * 4;
    // Rampa indigo-slate → oliva → Energy Yellow (#fdda0d), alinhada a depth-parallax.ts
    let r = 20 + d * 233;
    let g = 25 + d * 193;
    let b = 38 + d * (13 - 38);
    // Linha de contorno do plano de corte Z
    const edge = 1 - smoothstep(0, band, Math.abs(d - zPlane));
    if (edge > 0.05) {
      r = r * (1 - edge) + 255 * edge;
      g = g * (1 - edge) + 255 * edge;
      b = b * (1 - edge) + 255 * edge;
    }
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = 255;
  }
}

export async function mountDepthCompose(section: HTMLElement): Promise<void> {
  const find = <T extends HTMLElement>(id: string) => section.querySelector<T>(`#${id}`);
  const controls = find('dc-controls');
  const stage = find('dc-stage');
  const fallback = find<HTMLImageElement>('dc-fallback');
  const canvas = find<HTMLCanvasElement>('dc-canvas');
  const caption = find('dc-caption');
  const status = find('dc-status');
  const fileInput = find<HTMLInputElement>('dc-file');
  const depthToggle = find<HTMLButtonElement>('dc-depth-toggle');
  const refineBtn = find<HTMLButtonElement>('dc-refine');
  const resetBtn = find<HTMLButtonElement>('dc-reset');
  const downloadBtn = find<HTMLButtonElement>('dc-download');
  const progress = find<HTMLProgressElement>('dc-progress');
  const xIn = find<HTMLInputElement>('dc-x');
  const yIn = find<HTMLInputElement>('dc-y');
  const zIn = find<HTMLInputElement>('dc-z');
  const scaleIn = find<HTMLInputElement>('dc-scale');
  const rotIn = find<HTMLInputElement>('dc-rot');
  const featherIn = find<HTMLInputElement>('dc-feather');
  const mediaTpl = section.querySelector<HTMLTemplateElement>('#dc-media');
  if (!canvas || !stage || !controls || !fallback) return;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const mediaUrl = (key: string) =>
    mediaTpl?.content.querySelector<HTMLImageElement>(`[data-dc-media="${key}"]`)?.src ?? '';

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state = {
    scene: 'luz' as SceneId,
    object: 'lamp' as ObjectId,
    depthView: false,
    depthSource: 'pré-computado (Depth Anything V2)',
    customLabel: '',
    lastOccPct: 0,
  };

  let bufW = 640;
  let bufH = 360;
  let bgPixels: Uint8ClampedArray = new Uint8ClampedArray(bufW * bufH * 4);
  let depthMap: Float32Array = new Float32Array(bufW * bufH);
  let customUrl = '';
  let customCanvas: HTMLCanvasElement | undefined;
  let worker: Worker | undefined;
  let loadSeq = 0;

  const stopWorker = () => {
    worker?.terminate();
    worker = undefined;
    if (refineBtn) refineBtn.disabled = false;
    if (progress) progress.hidden = true;
  };

  const outEl = (id: string) => find<HTMLOutputElement>(id);
  const setStatus = (text: string) => {
    if (status) status.textContent = text;
  };
  const setOutputs = () => {
    const pairs: Array<[HTMLInputElement | null, string, string]> = [
      [xIn, 'dc-out-x', '%'],
      [yIn, 'dc-out-y', '%'],
      [zIn, 'dc-out-z', '%'],
      [scaleIn, 'dc-out-scale', '%'],
      [rotIn, 'dc-out-rot', '°'],
      [featherIn, 'dc-out-feather', '%'],
    ];
    for (const [inp, id, unit] of pairs) {
      const el = outEl(id);
      if (inp && el) el.textContent = `${inp.value}${unit}`;
    }
  };

  const announce = () => {
    const objName = OBJECT_LABELS[state.object];
    const zVal = zIn?.value ?? '58';
    const mode = state.depthView ? ' · Mapa de profundidade' : '';
    const sceneName =
      state.scene === 'custom'
        ? state.customLabel || 'Sua foto'
        : PRESETS[state.scene].label;
    const occ = state.lastOccPct > 0 ? ` · ${state.lastOccPct}% ocluído` : ' · 100% visível';
    if (caption) {
      caption.textContent = `${sceneName} · ${state.depthSource}${mode}`;
    }
    setStatus(`${objName} em Z ${zVal}%${occ} · ${state.depthSource}${mode}.`);
  };

  const sizeFor = (iw: number, ih: number): [number, number] => {
    const ratio = Math.min(1, MAX_W / Math.max(1, iw), MAX_H / Math.max(1, ih));
    return [Math.max(160, Math.round(iw * ratio)), Math.max(120, Math.round(ih * ratio))];
  };

  const applyBufferSize = (w: number, h: number) => {
    bufW = w;
    bufH = h;
    canvas.width = w;
    canvas.height = h;
    stage.style.aspectRatio = `${w} / ${h}`;
    fallback.hidden = true;
    canvas.hidden = false;
  };

  const render = () => {
    setOutputs();
    const w = bufW;
    const h = bufH;
    const frame = ctx.createImageData(w, h);
    const out = frame.data;

    const zCenter = Number(zIn?.value ?? 58) / 100;
    const feather = (Number(featherIn?.value ?? 6) / 100) * 0.45 + 0.008;

    if (state.depthView) {
      renderDepthOverlay(out, depthMap, w, h, zCenter, feather);
    } else {
      out.set(bgPixels);
    }

    const cx = (Number(xIn?.value ?? 38) / 100) * w;
    const cy = (Number(yIn?.value ?? 60) / 100) * h;
    const scale = Number(scaleIn?.value ?? 100) / 100;
    const rad = (Number(rotIn?.value ?? -20) * Math.PI) / 180;
    const cosY = Math.cos(rad);
    const sinY = Math.sin(rad);
    const objPx = Math.min(w, h) * 0.34 * scale;
    const half = Math.ceil(objPx * 0.92);

    // Sombra de contato abaixo do objeto (respeitando oclusão pela profundidade do ambiente).
    if (!state.depthView) {
      const sy0 = cy + objPx * 0.56;
      const rx = objPx * 0.62;
      const ry = objPx * 0.14;
      const x0 = Math.max(0, Math.floor(cx - rx * 1.4));
      const x1 = Math.min(w - 1, Math.ceil(cx + rx * 1.4));
      const y0 = Math.max(0, Math.floor(sy0 - ry * 1.5));
      const y1 = Math.min(h - 1, Math.ceil(sy0 + ry * 1.5));
      for (let py = y0; py <= y1; py++) {
        const dy = (py - sy0) / ry;
        for (let px = x0; px <= x1; px++) {
          const dx = (px - cx) / rx;
          const r2 = dx * dx + dy * dy;
          if (r2 >= 1.8) continue;
          const i = py * w + px;
          const envZ = depthMap[i]!;
          const vis = smoothstep(envZ - feather, envZ + feather, zCenter + 0.05);
          const sh = Math.exp(-r2 * 2.2) * 0.52 * vis;
          if (sh <= 0.005) continue;
          const o = i * 4;
          out[o] = out[o]! * (1 - sh);
          out[o + 1] = out[o + 1]! * (1 - sh * 1.02);
          out[o + 2] = out[o + 2]! * (1 - sh * 1.08);
        }
      }
    }

    // Ray-march compacto do objeto 3D + teste de profundidade por pixel com smoothstep.
    const x0 = Math.max(0, Math.floor(cx - half));
    const x1 = Math.min(w - 1, Math.ceil(cx + half));
    const y0 = Math.max(0, Math.floor(cy - half));
    const y1 = Math.min(h - 1, Math.ceil(cy + half));
    const lx = -0.52;
    const ly = 0.62;
    const lz = 0.59;
    const lLen = Math.hypot(lx, ly, lz);
    const lnx = lx / lLen;
    const lny = ly / lLen;
    const lnz = lz / lLen;
    const hx = lnx * 0.5;
    const hy = lny * 0.5;
    const hz = (lnz + 1) * 0.5;
    const hLen = Math.hypot(hx, hy, hz);
    const hnx = hx / hLen;
    const hny = hy / hLen;
    const hnz = hz / hLen;
    const tiltCos = 0.966; // leve pitch ~15° para mostrar topo/boca da caneca
    const tiltSin = 0.258;
    const eps = 0.012;
    const kind = state.object;

    let totalHits = 0;
    let occludedSum = 0;

    for (let py = y0; py <= y1; py++) {
      const sy = -(py - cy) / objPx;
      const row = py * w;
      for (let px = x0; px <= x1; px++) {
        const sx = (px - cx) / objPx;
        if (sx * sx + sy * sy > 0.92) continue;

        let t = 0;
        let hit: Hit | null = null;
        let wx = 0;
        let wy = 0;
        let wz = 0;
        for (let step = 0; step < 26; step++) {
          const rz = 1.45 - t;
          // pitch leve em X, depois rotação em Y
          const ty = sy * tiltCos - rz * tiltSin;
          const tz = sy * tiltSin + rz * tiltCos;
          wx = sx * cosY + tz * sinY;
          wy = ty;
          wz = -sx * sinY + tz * cosY;
          const s = sceneSdf(kind, wx, wy, wz);
          if (s.d < 0.008) {
            hit = s;
            break;
          }
          t += Math.max(0.025, s.d);
          if (t > 2.9) break;
        }
        if (!hit) continue;

        totalHits += 1;
        const i = row + px;
        const envZ = depthMap[i]!;
        // Profundidade normalizada do fragmento (perto = valor maior).
        const fragZ = zCenter + (1.45 - t) * 0.14;
        const vis = smoothstep(envZ - feather, envZ + feather, fragZ);
        occludedSum += 1 - vis;
        if (vis <= 0.004) continue;

        const o = i * 4;
        if (state.depthView) {
          // Contorno sutil do objeto no modo de inspeção de profundidade.
          const edgeAlpha = vis * 0.65;
          out[o] = out[o]! * (1 - edgeAlpha) + 253 * edgeAlpha;
          out[o + 1] = out[o + 1]! * (1 - edgeAlpha) + 218 * edgeAlpha;
          out[o + 2] = out[o + 2]! * (1 - edgeAlpha) + 13 * edgeAlpha;
          continue;
        }

        // Normal por diferenças finitas em espaço do objeto → rotação de volta para câmera.
        const nx0 = sceneSdf(kind, wx + eps, wy, wz).d - sceneSdf(kind, wx - eps, wy, wz).d;
        const ny0 = sceneSdf(kind, wx, wy + eps, wz).d - sceneSdf(kind, wx, wy - eps, wz).d;
        const nz0 = sceneSdf(kind, wx, wy, wz + eps).d - sceneSdf(kind, wx, wy, wz - eps).d;
        const rnx = nx0 * cosY - nz0 * sinY;
        const rnz1 = nx0 * sinY + nz0 * cosY;
        const cny = ny0 * tiltCos + rnz1 * tiltSin;
        const cnz = -ny0 * tiltSin + rnz1 * tiltCos;
        const nLen = Math.hypot(rnx, cny, cnz) || 1;
        const nx = rnx / nLen;
        const ny = cny / nLen;
        const nz = cnz / nLen;

        const diff = Math.max(0, nx * lnx + ny * lny + nz * lnz);
        const spec = Math.pow(Math.max(0, nx * hnx + ny * hny + nz * hnz), 28);
        const fres = Math.pow(1 - Math.max(0, nz), 2.8);
        const rim = fres * 0.45;
        const [br, bg, bb, specK, emitK] = MAT_COLORS[hit.mat]!;

        let sr = br * (0.28 + 0.78 * diff) + 255 * spec * specK + 253 * rim * 0.42;
        let sg = bg * (0.28 + 0.78 * diff) + 244 * spec * specK + 218 * rim * 0.34;
        let sb = bb * (0.28 + 0.78 * diff) + 215 * spec * specK + 13 * rim * 0.08;

        // Núcleo incandescente interno da luminária âmbar.
        if (hit.mat === 2) {
          const core = Math.exp(-(wx * wx * 9 + wz * wz * 9 + (wy - 0.14) ** 2 * 5.5));
          sr += 255 * (emitK + core * 0.75);
          sg += 206 * (emitK + core * 0.62);
          sb += 95 * (emitK + core * 0.4);
        } else if (emitK > 0) {
          sr += br * emitK;
          sg += bg * emitK;
          sb += bb * emitK;
        }

        // Vinheta atmosférica sutil quando o objeto está atrás (profundidade baixa).
        const alpha = hit.mat === 2 ? vis * 0.86 : vis;
        const inv = 1 - alpha;
        out[o] = Math.min(255, sr) * alpha + out[o]! * inv;
        out[o + 1] = Math.min(255, sg) * alpha + out[o + 1]! * inv;
        out[o + 2] = Math.min(255, sb) * alpha + out[o + 2]! * inv;
      }
    }

    ctx.putImageData(frame, 0, 0);
    state.lastOccPct = totalHits ? Math.round((occludedSum / totalHits) * 100) : 0;
  };

  const applyPreset = (id: Exclude<SceneId, 'custom'>) => {
    const p = PRESETS[id];
    if (xIn) xIn.value = String(p.x);
    if (yIn) yIn.value = String(p.y);
    if (zIn) zIn.value = String(p.z);
    if (scaleIn) scaleIn.value = String(p.scale);
    if (rotIn) rotIn.value = String(p.rot);
    if (featherIn) featherIn.value = String(p.feather);
  };

  const setPressedScene = (id: SceneId) => {
    section.querySelectorAll<HTMLButtonElement>('[data-dc-scene]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.dcScene === id));
    });
  };

  const loadBuiltin = async (id: Exclude<SceneId, 'custom'>) => {
    const seq = ++loadSeq;
    stopWorker();
    state.scene = id;
    setPressedScene(id);
    if (refineBtn) refineBtn.hidden = true;
    try {
      const [bgImg, fgImg, dImg] = await Promise.all([
        loadImg(mediaUrl(`${id}-img`)),
        loadImg(mediaUrl(`${id}-fg`)),
        loadImg(mediaUrl(`${id}-depth`)),
      ]);
      if (seq !== loadSeq) return;
      const [w, h] = sizeFor(bgImg.naturalWidth, bgImg.naturalHeight);
      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const octx = off.getContext('2d', { willReadFrequently: true })!;
      octx.drawImage(bgImg, 0, 0, w, h);
      bgPixels = new Uint8ClampedArray(octx.getImageData(0, 0, w, h).data);

      octx.clearRect(0, 0, w, h);
      octx.drawImage(fgImg, 0, 0, w, h);
      const fgData = octx.getImageData(0, 0, w, h).data;

      octx.clearRect(0, 0, w, h);
      octx.drawImage(dImg, 0, 0, w, h);
      const dData = octx.getImageData(0, 0, w, h).data;

      depthMap = mixDepthMap(dData, fgData, w * h);
      state.depthSource = 'pré-computado (Depth Anything V2)';
      applyBufferSize(w, h);
      applyPreset(id);
      render();
      announce();
    } catch {
      if (seq !== loadSeq) return;
      setStatus('Não foi possível carregar as camadas da cena de exemplo.');
    }
  };

  const maybeShowRefine = async () => {
    if (!refineBtn) return;
    if (state.scene !== 'custom' || reduced.matches) {
      refineBtn.hidden = true;
      return;
    }
    const missing = await webGpuUnavailableReason();
    if (missing) {
      refineBtn.hidden = true;
      return;
    }
    const cached = Boolean(
      await caches.match(MODEL.url, { cacheName: MODEL_CACHE }).catch(() => undefined),
    );
    refineBtn.textContent = cached
      ? 'Refinar profundidade com DINOv2 (WebGPU)'
      : `Refinar com DINOv2 (${formatBytes(MODEL.bytes)})`;
    refineBtn.hidden = false;
  };

  const loadLocalFile = async (chosen: File) => {
    const seq = ++loadSeq;
    stopWorker();
    const bmp = await createImageBitmap(chosen).catch(() => null);
    if (!bmp) {
      setStatus('Este arquivo não abriu como imagem. Use JPEG, PNG ou WebP.');
      return;
    }
    if (seq !== loadSeq) {
      bmp.close();
      return;
    }
    URL.revokeObjectURL(customUrl);
    customUrl = URL.createObjectURL(chosen);
    const [w, h] = sizeFor(bmp.width, bmp.height);
    customCanvas = document.createElement('canvas');
    customCanvas.width = w;
    customCanvas.height = h;
    const octx = customCanvas.getContext('2d', { willReadFrequently: true })!;
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(bmp, 0, 0, w, h);
    bmp.close();

    bgPixels = new Uint8ClampedArray(octx.getImageData(0, 0, w, h).data);
    depthMap = estimateDepth(bgPixels, w, h);
    state.scene = 'custom';
    state.customLabel = 'Sua foto (local)';
    state.depthSource = 'profundidade analítica local';
    setPressedScene('custom');
    applyBufferSize(w, h);
    render();
    announce();
    await maybeShowRefine();
  };

  const refineWithWebGpu = async () => {
    if (!customCanvas || !refineBtn) return;
    stopWorker();
    const seq = loadSeq;
    refineBtn.disabled = true;
    if (progress) {
      progress.hidden = false;
      progress.value = 0;
    }
    const sendPhoto = async () => {
      if (!worker || !customCanvas || seq !== loadSeq) return;
      const bitmap = await createImageBitmap(customCanvas);
      setStatus('Calculando profundidade com DINOv2 (WebGPU) neste aparelho...');
      worker.postMessage({ photo: bitmap } satisfies LocalDepthRequest, [bitmap]);
    };
    worker = new Worker(new URL('./local-depth-worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = (ev) => {
      ev.preventDefault();
      if (seq !== loadSeq) return;
      stopWorker();
      setStatus('Não foi possível abrir o worker WebGPU; profundidade analítica mantida.');
    };
    worker.onmessage = ({ data }: MessageEvent<LocalDepthReport>) => {
      if (seq !== loadSeq) return;
      if (data.stage === 'download' && progress) {
        progress.value = data.bytes / MODEL.bytes;
      } else if (data.stage === 'verify') {
        progress?.removeAttribute('value');
        setStatus('Conferindo integridade SHA-256 do modelo local...');
      } else if (data.stage === 'ready') {
        void sendPhoto();
      } else if (data.stage === 'infer' && progress) {
        progress.value = data.done;
      } else if (data.stage === 'layers') {
        const { depth, fg } = data.layers;
        const off = document.createElement('canvas');
        off.width = bufW;
        off.height = bufH;
        const octx = off.getContext('2d', { willReadFrequently: true })!;
        const dC = document.createElement('canvas');
        dC.width = depth.width;
        dC.height = depth.height;
        dC.getContext('2d')!.putImageData(depth, 0, 0);
        const fC = document.createElement('canvas');
        fC.width = fg.width;
        fC.height = fg.height;
        fC.getContext('2d')!.putImageData(fg, 0, 0);
        octx.drawImage(dC, 0, 0, bufW, bufH);
        const dRes = octx.getImageData(0, 0, bufW, bufH).data;
        octx.clearRect(0, 0, bufW, bufH);
        octx.drawImage(fC, 0, 0, bufW, bufH);
        const fRes = octx.getImageData(0, 0, bufW, bufH).data;
        depthMap = mixDepthMap(dRes, fRes, bufW * bufH);
        state.depthSource = 'DINOv2 / Depth Anything V2 (WebGPU)';
        stopWorker();
        render();
        announce();
      } else if (data.stage === 'error') {
        stopWorker();
        setStatus(`Refino DINOv2 indisponível: ${data.error}. Profundidade analítica mantida.`);
      }
    };
    setStatus('Preparando modelo local DINOv2 (WebGPU)...');
    worker.postMessage({
      model: { url: MODEL.url, bytes: MODEL.bytes, sha256: MODEL.sha256 },
    } satisfies LocalDepthRequest);
  };

  // Ligações de eventos
  section.querySelectorAll<HTMLButtonElement>('[data-dc-scene]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.dcScene;
      if (id === 'luz' || id === 'bravo') void loadBuiltin(id);
    });
  });

  section.querySelectorAll<HTMLInputElement>('input[name="dc-object"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return;
      state.object = radio.value as ObjectId;
      render();
      announce();
    });
  });

  [xIn, yIn, zIn, scaleIn, rotIn, featherIn].forEach((inp) => {
    inp?.addEventListener('input', render);
    inp?.addEventListener('change', announce);
  });

  fileInput?.addEventListener('change', () => {
    const f = fileInput.files?.[0];
    if (f) void loadLocalFile(f);
  });

  depthToggle?.addEventListener('click', () => {
    state.depthView = !state.depthView;
    depthToggle.setAttribute('aria-pressed', String(state.depthView));
    render();
    announce();
  });

  refineBtn?.addEventListener('click', () => void refineWithWebGpu());

  resetBtn?.addEventListener('click', () => {
    applyPreset(state.scene === 'custom' ? 'luz' : state.scene);
    render();
    announce();
  });

  downloadBtn?.addEventListener('click', () => {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'simulacao-ambiente-cafeina.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('PNG salvo como simulacao-ambiente-cafeina.png.');
    }, 'image/png');
  });

  controls.hidden = false;
  await loadBuiltin('luz');
}
