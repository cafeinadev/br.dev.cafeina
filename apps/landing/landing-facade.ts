/**
 * Direção de arte local em Canvas 2D e captura de fachada/produto para a Landing 4.0.
 * Zero upload de rede, zero dependências externas, contraste WCAG 2.1 AA garantido.
 */
import type { FacadeCaptureResult, FacadeTreatment, ProtoController } from './landing-types.ts';

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ExtractedPalette {
  primaryHex: string;
  accentHex: string;
}

export interface AccessibleAccent {
  accentHex: string;
  ctaTextHex: '#000000' | '#ffffff';
  contrastRatio: number;
}

export interface CoverCropSize {
  outW: number;
  outH: number;
}

interface SampleMeta {
  url: string;
  label: string;
}

interface CachedFacadeSource {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  sourceLabel: string;
}

interface ColorBucket {
  rSum: number;
  gSum: number;
  bSum: number;
  count: number;
}

const MAX_DEFAULT_SIDE = 960;
const FALLBACK_PRIMARY = '#191b16';
const FALLBACK_ACCENT = '#fdda0d';
const BLACK_HEX = '#000000';
const WHITE_HEX = '#ffffff';
const WCAG_AA_RATIO = 4.5;

const SAMPLE_MAP: Record<string, SampleMeta> = {
  industrial: {
    url: '/brand/ingest/vitrine-bravo-depois-960.webp',
    label: 'Amostra industrial',
  },
  arquitetura: {
    url: '/brand/real-estate/sala-decorada-960.webp',
    label: 'Amostra arquitetura',
  },
  estudio: {
    url: '/brand/workspace-cafeina-realista-1344.webp',
    label: 'Amostra estúdio',
  },
};

function clampByte(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeTreatment(value: string | undefined): FacadeTreatment {
  if (value === 'editorial' || value === 'contraste') return value;
  return 'natural';
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) return { h: 0, s: 0, l };

  const s = delta / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) h = ((gn - bn) / delta) % 6;
  else if (max === gn) h = (bn - rn) / delta + 2;
  else h = (rn - gn) / delta + 4;

  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  const hh = ((h % 360) + 360) % 360;
  const ss = clampUnit(s);
  const ll = clampUnit(l);
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;

  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hh < 60) {
    rn = c;
    gn = x;
  } else if (hh < 120) {
    rn = x;
    gn = c;
  } else if (hh < 180) {
    gn = c;
    bn = x;
  } else if (hh < 240) {
    gn = x;
    bn = c;
  } else if (hh < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }

  return {
    r: clampByte((rn + m) * 255),
    g: clampByte((gn + m) * 255),
    b: clampByte((bn + m) * 255),
  };
}

function bucketKey(r: number, g: number, b: number): number {
  return ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
}

function addToBucket(map: Map<number, ColorBucket>, key: number, r: number, g: number, b: number): void {
  const existing = map.get(key);
  if (existing) {
    existing.rSum += r;
    existing.gSum += g;
    existing.bSum += b;
    existing.count += 1;
  } else {
    map.set(key, { rSum: r, gSum: g, bSum: b, count: 1 });
  }
}

function bucketAverage(bucket: ColorBucket): RgbColor {
  return {
    r: clampByte(bucket.rSum / bucket.count),
    g: clampByte(bucket.gSum / bucket.count),
    b: clampByte(bucket.bSum / bucket.count),
  };
}

function colorDistance(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** Faz parse de hex (#rgb, rgb, #rrggbb, rrggbb). Retorna null se inválido. */
export function parseHex(hex: string): RgbColor | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    return { r, g, b };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

/** Converte RGB (0–255) para hex minúsculo `#rrggbb`. */
export function rgbToHex(r: number, g: number, b: number): string {
  const toPair = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toPair(r)}${toPair(g)}${toPair(b)}`;
}

/** Luminância relativa WCAG 2.1 (sRGB linearizado). */
export function relativeLuminance(r: number, g: number, b: number): number {
  const linearize = (channel: number): number => {
    const c = clampByte(channel) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** Razão de contraste exata WCAG 2.1 entre duas cores hex (1.0 a 21.0). */
export function contrastRatioHex(hexA: string, hexB: string): number {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  if (!a || !b) return 1;
  const la = relativeLuminance(a.r, a.g, a.b);
  const lb = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Amostragem determinística de paleta a partir de RGBA.
 * Ignora transparência e extremos de preto/branco quando há pixels coloridos,
 * devolvendo a cor dominante (`primaryHex`) e o destaque mais vibrante (`accentHex`).
 */
export function extractPaletteFromRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): ExtractedPalette {
  const pixelCount = Math.min(Math.max(0, Math.floor(width * height)), Math.floor(data.length / 4));
  if (pixelCount <= 0) {
    return { primaryHex: FALLBACK_PRIMARY, accentHex: FALLBACK_ACCENT };
  }

  const stride = Math.max(1, Math.floor(pixelCount / 4096));
  const allBuckets = new Map<number, ColorBucket>();
  const bodyBuckets = new Map<number, ColorBucket>();
  const chromaBuckets = new Map<number, ColorBucket>();
  let chromaSamples = 0;

  for (let i = 0; i < pixelCount; i += stride) {
    const offset = i * 4;
    const a = data[offset + 3];
    if (a < 128) continue;

    const r = data[offset];
    const g = data[offset + 1];
    const b = data[offset + 2];
    const key = bucketKey(r, g, b);
    addToBucket(allBuckets, key, r, g, b);

    const lum = relativeLuminance(r, g, b);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const isExtremeBlack = lum < 0.02 || max <= 20;
    const isExtremeWhite = lum > 0.96 || min >= 242;
    if (isExtremeBlack || isExtremeWhite) continue;

    addToBucket(bodyBuckets, key, r, g, b);

    const { s } = rgbToHsl(r, g, b);
    if (s >= 0.18) {
      addToBucket(chromaBuckets, key, r, g, b);
      chromaSamples += 1;
    }
  }

  if (allBuckets.size === 0) {
    return { primaryHex: FALLBACK_PRIMARY, accentHex: FALLBACK_ACCENT };
  }

  const pickDominant = (map: Map<number, ColorBucket>): { key: number; rgb: RgbColor } | null => {
    let bestKey = -1;
    let bestBucket: ColorBucket | null = null;
    for (const [key, bucket] of map) {
      if (!bestBucket || bucket.count > bestBucket.count || (bucket.count === bestBucket.count && key < bestKey)) {
        bestKey = key;
        bestBucket = bucket;
      }
    }
    return bestBucket ? { key: bestKey, rgb: bucketAverage(bestBucket) } : null;
  };

  const dominant = pickDominant(bodyBuckets) ?? pickDominant(allBuckets);
  if (!dominant) {
    return { primaryHex: FALLBACK_PRIMARY, accentHex: FALLBACK_ACCENT };
  }

  const primaryHex = rgbToHex(dominant.rgb.r, dominant.rgb.g, dominant.rgb.b);
  let accentRgb: RgbColor | null = null;

  if (chromaBuckets.size > 0) {
    const minAccentCount = Math.max(1, Math.floor(chromaSamples * 0.005));

    const scoreAccent = (requireDistinct: boolean, enforceMinCount: boolean): RgbColor | null => {
      let bestScore = -1;
      let bestRgb: RgbColor | null = null;
      for (const [key, bucket] of chromaBuckets) {
        if (enforceMinCount && bucket.count < minAccentCount) continue;
        const rgb = bucketAverage(bucket);
        if (requireDistinct && key === dominant.key) continue;
        const dist = colorDistance(rgb, dominant.rgb);
        if (requireDistinct && dist < 40) continue;

        const { s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b);
        const lightnessWeight = 1 - Math.abs(2 * l - 1) * 0.65;
        const distinctBoost = 1 + Math.min(1, dist / 200) * 0.25;
        const score = s * lightnessWeight * distinctBoost;
        if (score > bestScore) {
          bestScore = score;
          bestRgb = rgb;
        }
      }
      return bestRgb;
    };

    accentRgb =
      scoreAccent(true, true) ??
      scoreAccent(false, true) ??
      scoreAccent(true, false) ??
      scoreAccent(false, false);
  }

  if (!accentRgb) {
    // Fallback monocromático: busca outro tom distinto no corpo ou gera deslocamento sutil.
    let bestMono: RgbColor | null = null;
    let bestDist = 0;
    const monoPool = bodyBuckets.size > 1 ? bodyBuckets : allBuckets;
    for (const [key, bucket] of monoPool) {
      if (key === dominant.key) continue;
      const rgb = bucketAverage(bucket);
      const dist = colorDistance(rgb, dominant.rgb);
      if (dist > bestDist) {
        bestDist = dist;
        bestMono = rgb;
      }
    }
    if (bestMono && bestDist >= 24) {
      accentRgb = bestMono;
    } else {
      const { h, s, l } = rgbToHsl(dominant.rgb.r, dominant.rgb.g, dominant.rgb.b);
      accentRgb = hslToRgb(h, s, l < 0.5 ? Math.min(0.85, l + 0.35) : Math.max(0.18, l - 0.35));
    }
  }

  return {
    primaryHex,
    accentHex: rgbToHex(accentRgb.r, accentRgb.g, accentRgb.b),
  };
}

function bestCtaContrast(hex: string): { ctaTextHex: '#000000' | '#ffffff'; ratio: number } {
  const blackRatio = contrastRatioHex(hex, BLACK_HEX);
  const whiteRatio = contrastRatioHex(hex, WHITE_HEX);
  if (blackRatio >= whiteRatio) {
    return { ctaTextHex: BLACK_HEX, ratio: blackRatio };
  }
  return { ctaTextHex: WHITE_HEX, ratio: whiteRatio };
}

/**
 * Garante contraste mínimo WCAG 2.1 AA (>= 4.5:1) escolhendo texto preto ou branco
 * e ajustando a luminância iterativamente se necessário.
 */
export function ensureWcagAaAccent(accentHex: string): AccessibleAccent {
  const parsed = parseHex(accentHex) ?? parseHex(FALLBACK_ACCENT)!;
  let currentHex = rgbToHex(parsed.r, parsed.g, parsed.b);
  let best = bestCtaContrast(currentHex);

  if (best.ratio < WCAG_AA_RATIO) {
    const { h, s, l } = rgbToHsl(parsed.r, parsed.g, parsed.b);
    const direction = best.ctaTextHex === BLACK_HEX ? 1 : -1;
    let nextL = l;

    for (let step = 0; step < 40 && best.ratio < WCAG_AA_RATIO; step++) {
      nextL = clampUnit(nextL + direction * 0.025);
      const nextRgb = hslToRgb(h, s, nextL);
      currentHex = rgbToHex(nextRgb.r, nextRgb.g, nextRgb.b);
      best = bestCtaContrast(currentHex);
      if (nextL === 0 || nextL === 1) break;
    }

    if (best.ratio < WCAG_AA_RATIO) {
      currentHex = best.ctaTextHex === BLACK_HEX ? WHITE_HEX : BLACK_HEX;
      best = bestCtaContrast(currentHex);
    }
  }

  return {
    accentHex: currentHex,
    ctaTextHex: best.ctaTextHex,
    contrastRatio: Math.round(best.ratio * 100) / 100,
  };
}

/** Redimensiona preservando proporção dentro dos limites máximos, sem nunca ampliar (no-upscale). */
export function computeCoverCrop(
  srcW: number,
  srcH: number,
  maxW = MAX_DEFAULT_SIDE,
  maxH = MAX_DEFAULT_SIDE,
): CoverCropSize {
  if (!Number.isFinite(srcW) || !Number.isFinite(srcH) || srcW <= 0 || srcH <= 0) {
    return { outW: 1, outH: 1 };
  }
  const safeMaxW = Number.isFinite(maxW) && maxW > 0 ? Math.floor(maxW) : MAX_DEFAULT_SIDE;
  const safeMaxH = Number.isFinite(maxH) && maxH > 0 ? Math.floor(maxH) : MAX_DEFAULT_SIDE;
  const scale = Math.min(1, safeMaxW / srcW, safeMaxH / srcH);
  const outW = Math.min(safeMaxW, Math.max(1, Math.round(srcW * scale)));
  const outH = Math.min(safeMaxH, Math.max(1, Math.round(srcH * scale)));
  return { outW, outH };
}

function drawSourceToCanvas(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
): CachedFacadeSource | null {
  const { outW, outH } = computeCoverCrop(srcW, srcH, MAX_DEFAULT_SIDE, MAX_DEFAULT_SIDE);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, outW, outH);
  return { canvas, width: outW, height: outH, sourceLabel: '' };
}

function gradeSource(cached: CachedFacadeSource, treatment: FacadeTreatment): FacadeCaptureResult | null {
  const { width, height } = cached;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  if (treatment === 'editorial') {
    if ('filter' in ctx) ctx.filter = 'contrast(1.08) saturate(1.08) brightness(0.98)';
    ctx.drawImage(cached.canvas, 0, 0);
    if ('filter' in ctx) ctx.filter = 'none';

    const warmRim = ctx.createRadialGradient(width * 0.85, height * 0.15, width * 0.05, width * 0.85, height * 0.15, width * 0.7);
    warmRim.addColorStop(0, 'rgba(253, 218, 13, 0.12)');
    warmRim.addColorStop(1, 'rgba(253, 218, 13, 0)');
    ctx.fillStyle = warmRim;
    ctx.fillRect(0, 0, width, height);

    const vignette = ctx.createRadialGradient(width * 0.5, height * 0.5, width * 0.25, width * 0.5, height * 0.5, width * 0.78);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(17, 18, 9, 0.34)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else if (treatment === 'contraste') {
    if ('filter' in ctx) ctx.filter = 'contrast(1.22) saturate(1.14) brightness(0.93)';
    ctx.drawImage(cached.canvas, 0, 0);
    if ('filter' in ctx) ctx.filter = 'none';

    const scrim = ctx.createLinearGradient(0, height * 0.35, 0, height);
    scrim.addColorStop(0, 'rgba(0, 0, 0, 0)');
    scrim.addColorStop(1, 'rgba(17, 18, 9, 0.5)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);

    const vignette = ctx.createRadialGradient(width * 0.5, height * 0.5, width * 0.22, width * 0.5, height * 0.5, width * 0.74);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.drawImage(cached.canvas, 0, 0);
  }

  let palette: ExtractedPalette = { primaryHex: FALLBACK_PRIMARY, accentHex: FALLBACK_ACCENT };
  try {
    const sampleSize = computeCoverCrop(width, height, 128, 128);
    const probe = document.createElement('canvas');
    probe.width = sampleSize.outW;
    probe.height = sampleSize.outH;
    const pCtx = probe.getContext('2d', { willReadFrequently: true });
    if (pCtx) {
      pCtx.drawImage(out, 0, 0, sampleSize.outW, sampleSize.outH);
      const imageData = pCtx.getImageData(0, 0, sampleSize.outW, sampleSize.outH);
      palette = extractPaletteFromRgba(imageData.data, imageData.width, imageData.height);
    }
  } catch {
    // Canvas tainted fallback mantém a paleta segura.
  }

  const accessible = ensureWcagAaAccent(palette.accentHex);
  const dataUrl = out.toDataURL('image/webp', 0.84);

  return {
    dataUrl,
    width,
    height,
    primaryHex: palette.primaryHex,
    accentHex: accessible.accentHex,
    ctaTextHex: accessible.ctaTextHex,
    contrastRatio: accessible.contrastRatio,
    treatment,
    sourceLabel: cached.sourceLabel,
  };
}

function readFileAsImage(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).then((bitmap) => ({
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    }));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () =>
        resolve({
          source: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
          close: () => {},
        });
      img.onerror = () => reject(new Error('Imagem inválida ou não suportada.'));
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      } else {
        reject(new Error('Falha ao decodificar arquivo.'));
      }
    };
    reader.readAsDataURL(file);
  });
}

function loadSameOriginSample(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar amostra: ${url}`));
    img.src = url;
  });
}

function renderSwatches(container: HTMLElement | null, result: FacadeCaptureResult | null): void {
  if (!container) return;
  if (!result) {
    container.replaceChildren();
    return;
  }

  const makeChip = (label: string, hex: string): HTMLSpanElement => {
    const chip = document.createElement('span');
    chip.className = 'proto-swatch';

    const dot = document.createElement('span');
    dot.className = 'proto-swatch-dot';
    dot.setAttribute('aria-hidden', 'true');
    dot.style.backgroundColor = hex;

    const text = document.createElement('span');
    text.textContent = `${label} ${hex.toUpperCase()}`;

    chip.append(dot, text);
    return chip;
  };

  const badge = document.createElement('span');
  badge.className = 'proto-wcag-badge';
  badge.style.backgroundColor = result.accentHex;
  badge.style.color = result.ctaTextHex;
  badge.textContent = `AA · ${result.contrastRatio.toFixed(1)}:1`;

  container.replaceChildren(
    makeChip('Primária', result.primaryHex),
    makeChip('Destaque', result.accentHex),
    badge,
  );
}

/**
 * Conecta captura de câmera, upload local, amostras e tratamento Canvas 2D
 * ao controlador `#prototipador`. Idempotente e 100% local (sem upload de rede).
 */
export function mountLandingFacade(controller: ProtoController): void {
  const { root } = controller;
  if (root.dataset.facadeMounted === 'true') return;
  root.dataset.facadeMounted = 'true';

  const fileInput = root.querySelector<HTMLInputElement>('#proto-facade-file');
  const camBtn = root.querySelector<HTMLButtonElement>('#proto-facade-cam-btn');
  const camWrap = root.querySelector<HTMLElement>('#proto-facade-camera-wrap');
  const video = root.querySelector<HTMLVideoElement>('#proto-facade-video');
  const snapBtn = root.querySelector<HTMLButtonElement>('#proto-facade-snap');
  const camCloseBtn = root.querySelector<HTMLButtonElement>('#proto-facade-cam-close');
  const samplesRoot = root.querySelector<HTMLElement>('#proto-facade-samples');
  const treatmentSelect = root.querySelector<HTMLSelectElement>('#proto-facade-treatment');
  const clearBtn = root.querySelector<HTMLButtonElement>('#proto-facade-clear');
  const swatches = root.querySelector<HTMLElement>('#proto-facade-swatches');

  let cachedSource: CachedFacadeSource | null = null;
  let activeStream: MediaStream | null = null;
  let revealTimer: number | null = null;

  const setActiveSampleButton = (activeKey: string | null): void => {
    if (!samplesRoot) return;
    const buttons = samplesRoot.querySelectorAll<HTMLButtonElement>('[data-sample]');
    for (const btn of buttons) {
      btn.setAttribute('aria-pressed', btn.dataset.sample === activeKey ? 'true' : 'false');
    }
  };

  const triggerShutterReveal = (): void => {
    const mockImg = root.querySelector<HTMLElement>('#proto-mock-facade-img');
    if (!mockImg) return;
    if (revealTimer !== null) {
      window.clearTimeout(revealTimer);
      revealTimer = null;
    }
    delete mockImg.dataset.facadeFresh;
    void mockImg.offsetWidth;
    mockImg.dataset.facadeFresh = 'true';
    revealTimer = window.setTimeout(() => {
      delete mockImg.dataset.facadeFresh;
      revealTimer = null;
    }, 750);
  };

  const stopCamera = (): void => {
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        track.stop();
      }
      activeStream = null;
    }
    if (video) {
      video.srcObject = null;
    }
    if (camWrap) {
      camWrap.hidden = true;
    }
  };

  const applyFromCache = (announcePrefix?: string): void => {
    if (!cachedSource) return;
    const treatment = normalizeTreatment(treatmentSelect?.value);
    const result = gradeSource(cachedSource, treatment);
    if (!result) {
      controller.announce('Não foi possível processar a imagem neste navegador.');
      return;
    }
    renderSwatches(swatches, result);
    if (clearBtn) clearBtn.hidden = false;
    controller.setFacade(result);
    triggerShutterReveal();
    const label = announcePrefix ?? `Fachada aplicada (${result.sourceLabel})`;
    controller.announce(
      `${label}. Paleta ${result.primaryHex} e ${result.accentHex} com contraste ${result.contrastRatio.toFixed(1)} para 1.`,
    );
  };

  const initialFacade = controller.getState().facade;
  renderSwatches(swatches, initialFacade);
  if (clearBtn) clearBtn.hidden = !initialFacade;

  if (fileInput) {
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      if (file.type && !file.type.startsWith('image/')) {
        controller.announce('Escolha um arquivo de imagem válido (JPG, PNG ou WebP).');
        return;
      }

      readFileAsImage(file)
        .then((decoded) => {
          try {
            const drawn = drawSourceToCanvas(decoded.source, decoded.width, decoded.height);
            if (!drawn) {
              controller.announce('Canvas 2D indisponível para tratar a imagem.');
              return;
            }
            drawn.sourceLabel = file.name.trim() ? `Foto: ${file.name.trim().slice(0, 32)}` : 'Foto local';
            cachedSource = drawn;
            setActiveSampleButton(null);
            applyFromCache('Foto carregada localmente');
          } finally {
            decoded.close();
          }
        })
        .catch(() => {
          controller.announce('Não foi possível abrir a imagem selecionada.');
        });
    });
  }

  if (camBtn) {
    camBtn.addEventListener('click', () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        controller.announce('Câmera ao vivo indisponível neste navegador. Use o envio de foto local.');
        return;
      }
      if (!camWrap || !video) {
        controller.announce('Visualizador de câmera não encontrado na página.');
        return;
      }

      stopCamera();
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'environment' } })
        .then((stream) => {
          activeStream = stream;
          video.srcObject = stream;
          camWrap.hidden = false;
          return video.play();
        })
        .then(() => {
          controller.announce('Câmera ativa. Aponte para a fachada e toque em capturar.');
        })
        .catch((err: unknown) => {
          stopCamera();
          const denied = err instanceof DOMException && err.name === 'NotAllowedError';
          controller.announce(
            denied
              ? 'Permissão de câmera negada. Você pode enviar uma foto local ou escolher uma amostra.'
              : 'Não foi possível iniciar a câmera neste dispositivo.',
          );
        });
    });
  }

  if (snapBtn) {
    snapBtn.addEventListener('click', () => {
      if (!video || video.videoWidth <= 0 || video.videoHeight <= 0) {
        controller.announce('Aguarde a imagem da câmera carregar antes de capturar.');
        return;
      }
      const drawn = drawSourceToCanvas(video, video.videoWidth, video.videoHeight);
      stopCamera();
      if (!drawn) {
        controller.announce('Não foi possível capturar o quadro da câmera.');
        return;
      }
      drawn.sourceLabel = 'Câmera ao vivo';
      cachedSource = drawn;
      setActiveSampleButton(null);
      applyFromCache('Foto capturada da câmera');
    });
  }

  if (camCloseBtn) {
    camCloseBtn.addEventListener('click', () => {
      stopCamera();
      controller.announce('Câmera fechada.');
    });
  }

  if (samplesRoot) {
    samplesRoot.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('[data-sample]') : null;
      if (!target) return;
      const key = target.dataset.sample;
      if (!key || !Object.prototype.hasOwnProperty.call(SAMPLE_MAP, key)) return;
      const sample = SAMPLE_MAP[key];

      loadSameOriginSample(sample.url)
        .then((img) => {
          const drawn = drawSourceToCanvas(img, img.naturalWidth, img.naturalHeight);
          if (!drawn) {
            controller.announce('Canvas 2D indisponível para aplicar a amostra.');
            return;
          }
          drawn.sourceLabel = sample.label;
          cachedSource = drawn;
          setActiveSampleButton(key);
          applyFromCache(`${sample.label} aplicada`);
        })
        .catch(() => {
          controller.announce(`Não foi possível carregar a ${sample.label.toLowerCase()}.`);
        });
    });
  }

  if (treatmentSelect) {
    treatmentSelect.addEventListener('change', () => {
      if (!cachedSource) return;
      const treatment = normalizeTreatment(treatmentSelect.value);
      applyFromCache(`Tratamento "${treatment}" aplicado`);
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      stopCamera();
      cachedSource = null;
      setActiveSampleButton(null);
      renderSwatches(swatches, null);
      clearBtn.hidden = true;
      controller.setFacade(null);
      controller.announce('Foto da fachada removida.');
    });
  }

  window.addEventListener('pagehide', stopCamera);
}
