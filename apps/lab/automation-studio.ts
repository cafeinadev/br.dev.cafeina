import { readToken } from '../../src/shared/token-values';
import type { VideoInfo } from './video-export';

export type FormatId = 'og' | 'square' | 'story' | 'thumb';
export type TemplateId = 'editorial' | 'spotlight' | 'kinetic';
export type ThemeId = 'dark' | 'deep' | 'energy';
export type PresetId = 'release' | 'lamp' | 'fde';

export interface FormatSpec {
  id: FormatId;
  label: string;
  channel: string;
  width: number;
  height: number;
}

export interface AutomationState {
  format: FormatId;
  template: TemplateId;
  theme: ThemeId;
  seed: number;
  kicker: string;
  headline: string;
  subline: string;
}

export interface Palette {
  energy: string;
  graphite: string;
  pageBg: string;
  deepBg: string;
  surfaceBg: string;
  white: string;
  black: string;
  muted: string;
}

interface ThemeColors {
  bg: string;
  surface: string;
  ink: string;
  subInk: string;
  accent: string;
  onAccent: string;
  hairline: string;
  badgeBg: string;
}

export const FORMAT_SPECS: Record<FormatId, FormatSpec> = {
  og: {
    id: 'og',
    label: 'Open Graph / LinkedIn',
    channel: '1200 × 630',
    width: 1200,
    height: 630,
  },
  square: {
    id: 'square',
    label: 'Instagram Feed (1:1)',
    channel: '1080 × 1080',
    width: 1080,
    height: 1080,
  },
  story: {
    id: 'story',
    label: 'Story / Reels (9:16)',
    channel: '1080 × 1920',
    width: 1080,
    height: 1920,
  },
  thumb: {
    id: 'thumb',
    label: 'YouTube / Case (16:9)',
    channel: '1280 × 720',
    width: 1280,
    height: 720,
  },
};

const FORMAT_ORDER: FormatId[] = ['og', 'square', 'story', 'thumb'];

const PRESETS: Record<PresetId, Omit<AutomationState, 'format'>> = {
  release: {
    template: 'editorial',
    theme: 'dark',
    seed: 25,
    kicker: 'Design System 3.2',
    headline: 'Automação criativa com tokens vivos',
    subline: 'Uma mesma fonte CSS gera peças multiformato, JSON DTCG e auditoria WCAG.',
  },
  lamp: {
    template: 'spotlight',
    theme: 'deep',
    seed: 42,
    kicker: 'Case · Luz de estúdio',
    headline: 'Direção visual, 3D e WebGL sob demanda',
    subline: 'Da fotografia generativa à shader interativa com contraste AAA.',
  },
  fde: {
    template: 'kinetic',
    theme: 'energy',
    seed: 78,
    kicker: 'Forward Deployed Engineering',
    headline: 'Software B2B que se nota na primeira dobra',
    subline: 'Arquitetura leve em TypeScript, HTML semântico e entrega contínua.',
  },
};

/** Token de cada cor da paleta, para o manifesto da peça; `muted` não tem token opaco. */
const PALETTE_TOKENS: Partial<Record<keyof Palette, string>> = {
  energy: '--cd-color-brand-energy',
  graphite: '--cd-color-brand-graphite',
  pageBg: '--cd-color-background-page',
  deepBg: '--cd-color-background-deep',
  surfaceBg: '--cd-color-surface-elevated-dark',
  white: '--cd-color-neutral-white',
  black: '--cd-color-neutral-black',
};

export function readPalette(): Palette {
  return {
    energy: readToken('--cd-color-brand-energy') || '#fdda0d',
    graphite: readToken('--cd-color-brand-graphite') || '#333530',
    pageBg: readToken('--cd-color-background-page') || '#191b16',
    deepBg: readToken('--cd-color-background-deep') || '#111209',
    surfaceBg: readToken('--cd-color-surface-elevated-dark') || '#1f211d',
    white: readToken('--cd-color-neutral-white') || '#ffffff',
    black: readToken('--cd-color-neutral-black') || '#000000',
    muted: '#d2d4cb',
  };
}

function getThemeColors(theme: ThemeId, palette: Palette): ThemeColors {
  if (theme === 'energy') {
    return {
      bg: palette.energy,
      surface: '#ebd000',
      ink: palette.black,
      subInk: '#25261f',
      accent: palette.black,
      onAccent: palette.energy,
      hairline: 'rgba(0, 0, 0, 0.16)',
      badgeBg: 'rgba(0, 0, 0, 0.1)',
    };
  }
  if (theme === 'deep') {
    return {
      bg: palette.deepBg,
      surface: palette.surfaceBg,
      ink: palette.white,
      subInk: palette.muted,
      accent: palette.energy,
      onAccent: palette.black,
      hairline: 'rgba(255, 255, 255, 0.14)',
      badgeBg: 'rgba(255, 255, 255, 0.08)',
    };
  }
  return {
    bg: palette.pageBg,
    surface: palette.surfaceBg,
    ink: palette.white,
    subInk: palette.muted,
    accent: palette.energy,
    onAccent: palette.black,
    hairline: 'rgba(255, 255, 255, 0.14)',
    badgeBg: 'rgba(255, 255, 255, 0.08)',
  };
}

function parseColorRgb(color: string): [number, number, number] {
  const trimmed = color.trim();
  const hex6 = trimmed.match(/^#([0-9a-f]{6})$/i);
  if (hex6) {
    const int = Number.parseInt(hex6[1], 16);
    return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
  }
  const hex3 = trimmed.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1].split('').map((ch) => Number.parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const rgb = trimmed.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)/i,
  );
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return [25, 27, 22];
}

function luminance(color: string): number {
  const [r, g, b] = parseColorRgb(color).map((c) => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = luminance(fgHex);
  const l2 = luminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
  if (words.length === 0) return ['Cafeína Dev'];

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }

    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, Math.max(1, maxChars - 1))}…`;
        return lines;
      }
      current = word;
    } else {
      lines.push(`${word.slice(0, Math.max(1, maxChars - 1))}…`);
      if (lines.length === maxLines) return lines;
      current = '';
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function renderArtworkLayer(
  spec: FormatSpec,
  template: TemplateId,
  colors: ThemeColors,
  seed: number,
  padX: number,
): string {
  const rand = mulberry32(seed * 97 + spec.width);
  const { width, height } = spec;

  if (template === 'spotlight') {
    const cx = Math.round(width * (0.64 + (rand() - 0.5) * 0.16));
    const cy = Math.round(height * (0.44 + (rand() - 0.5) * 0.16));
    const outerR = Math.round(Math.min(width, height) * 0.52);
    const ringCount = 3;
    const rings = Array.from({ length: ringCount }, (_, index) => {
      const r = Math.round(outerR * (0.44 + index * 0.24));
      const stroke = index === 1 ? colors.accent : colors.hairline;
      const opacity = index === 1 ? '0.45' : '0.85';
      const dash = index === 2 ? ' stroke-dasharray="10 14"' : '';
      return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="2" opacity="${opacity}"${dash}/>`;
    }).join('');

    return `
      <defs>
        <radialGradient id="spot-glow-${spec.id}" cx="${Math.round((cx / width) * 100)}%" cy="${Math.round((cy / height) * 100)}%" r="58%">
          <stop offset="0%" stop-color="${colors.accent}" stop-opacity="0.22"/>
          <stop offset="55%" stop-color="${colors.surface}" stop-opacity="0.35"/>
          <stop offset="100%" stop-color="${colors.bg}" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#spot-glow-${spec.id})"/>
      ${rings}
    `;
  }

  if (template === 'kinetic') {
    const barCount = 5;
    const startX = Math.round(width * 0.62);
    const maxW = width - startX - padX;
    const bandTop = Math.round(height * 0.18);
    const stepY = Math.round((height * 0.62) / barCount);

    const bars = Array.from({ length: barCount }, (_, i) => {
      const ratio = 0.42 + rand() * 0.58;
      const w = Math.max(80, Math.round(maxW * ratio));
      const y = bandTop + i * stepY;
      const h = Math.max(18, Math.round(stepY * 0.34));
      const isHighlight = i === Math.floor(rand() * barCount);
      return `<rect x="${width - padX - w}" y="${y}" width="${w}" height="${h}" rx="${Math.round(h / 2)}" fill="${isHighlight ? colors.accent : colors.surface}" opacity="${isHighlight ? '0.92' : '0.8'}"/>`;
    }).join('');

    const dots = Array.from({ length: 12 }, (_, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const dx = Math.round(width - padX - col * 36);
      const dy = Math.round(height * 0.14 + row * 34);
      return `<circle cx="${dx}" cy="${dy}" r="4" fill="${colors.accent}" opacity="0.38"/>`;
    }).join('');

    return `${dots}${bars}`;
  }

  // Editorial modular grid
  const cols = 4;
  const rows = spec.id === 'story' ? 6 : 3;
  const innerW = width - padX * 2;
  const innerH = height - Math.round(height * 0.24);
  const topY = Math.round(height * 0.12);
  const vLines = Array.from({ length: cols + 1 }, (_, i) => {
    const x = Math.round(padX + (innerW / cols) * i);
    return `<line x1="${x}" y1="${topY}" x2="${x}" y2="${topY + innerH}" stroke="${colors.hairline}" stroke-width="1"/>`;
  }).join('');
  const hLines = Array.from({ length: rows + 1 }, (_, i) => {
    const y = Math.round(topY + (innerH / rows) * i);
    return `<line x1="${padX}" y1="${y}" x2="${padX + innerW}" y2="${y}" stroke="${colors.hairline}" stroke-width="1"/>`;
  }).join('');
  const accentOffset = Math.round((rand() - 0.5) * 40);
  const accentBar = `<rect x="${padX}" y="${Math.round(height * 0.3 + accentOffset)}" width="8" height="${Math.round(height * 0.38)}" rx="4" fill="${colors.accent}"/>`;

  return `${vLines}${hLines}${accentBar}`;
}

export function buildBrandSvg(spec: FormatSpec, state: AutomationState, palette: Palette): string {
  const colors = getThemeColors(state.theme, palette);
  const { width, height } = spec;
  const padX = Math.round(width * 0.068);
  const fontFamily = "'Friends', system-ui, -apple-system, Arial, sans-serif";

  const headerY = Math.round(height * 0.095);
  const footerY = height - Math.round(height * 0.075);

  const headlineSize = Math.round(Math.min(width * 0.066, height * 0.105));
  const sublineSize = Math.round(Math.max(24, headlineSize * 0.42));
  const kickerSize = Math.round(Math.max(20, headlineSize * 0.31));

  const leftTextShift = state.template === 'editorial' ? 28 : 0;
  const textX = padX + leftTextShift;
  const availableTextW =
    state.template === 'kinetic'
      ? Math.round(width * 0.56) - leftTextShift
      : width - padX * 2 - leftTextShift;

  const maxHeadlineChars = Math.max(14, Math.floor(availableTextW / (headlineSize * 0.55)));
  const maxSublineChars = Math.max(24, Math.floor(availableTextW / (sublineSize * 0.51)));

  const headlineLines = wrapLines(state.headline, maxHeadlineChars, 3);
  const sublineLines = wrapLines(state.subline, maxSublineChars, 3);

  const blockStartY =
    spec.id === 'story'
      ? Math.round(height * 0.35)
      : spec.id === 'square'
        ? Math.round(height * 0.34)
        : Math.round(height * 0.36);

  const kickerY = blockStartY;
  const firstHeadlineY = kickerY + Math.round(headlineSize * 1.15);
  const headlineLineHeight = Math.round(headlineSize * 1.08);
  const sublineStartY =
    firstHeadlineY +
    (headlineLines.length - 1) * headlineLineHeight +
    Math.round(sublineSize * 1.9);
  const sublineLineHeight = Math.round(sublineSize * 1.4);

  const headlineMarkup = headlineLines
    .map(
      (line, index) =>
        `<tspan x="${textX}" y="${firstHeadlineY + index * headlineLineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const sublineMarkup = sublineLines
    .map(
      (line, index) =>
        `<tspan x="${textX}" y="${sublineStartY + index * sublineLineHeight}">${escapeXml(line)}</tspan>`,
    )
    .join('');

  const artwork = renderArtworkLayer(spec, state.template, colors, state.seed, padX);
  const kickerText = escapeXml(state.kicker.trim() || 'Cafeína Dev');
  const pillW = 196;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(spec.label)} — ${escapeXml(state.headline)}">
  <rect width="${width}" height="${height}" fill="${colors.bg}"/>
  <g data-motion="art">${artwork}</g>
  <g data-motion="head">
    <rect x="${padX}" y="${headerY - 26}" width="44" height="44" rx="11" fill="${colors.accent}"/>
    <polygon points="${padX + 24},${headerY - 19} ${padX + 12},${headerY - 2} ${padX + 21},${headerY - 2} ${padX + 18},${headerY + 11} ${padX + 32},${headerY - 6} ${padX + 23},${headerY - 6}" fill="${colors.onAccent}"/>
    <text x="${padX + 60}" y="${headerY + 5}" fill="${colors.ink}" font-family="${fontFamily}" font-size="24" font-weight="800" letter-spacing="1.2">CAFEÍNA DEV</text>
    <rect x="${width - padX - pillW}" y="${headerY - 22}" width="${pillW}" height="38" rx="19" fill="${colors.badgeBg}" stroke="${colors.hairline}" stroke-width="1"/>
    <text x="${width - padX - pillW / 2}" y="${headerY + 4}" text-anchor="middle" fill="${colors.subInk}" font-family="${fontFamily}" font-size="18" font-weight="600">${spec.channel}</text>
  </g>
  <text data-motion="kicker" x="${textX}" y="${kickerY}" fill="${colors.accent}" font-family="${fontFamily}" font-size="${kickerSize}" font-weight="600" letter-spacing="2.2">${kickerText.toUpperCase()}</text>
  <text data-motion="title" fill="${colors.ink}" font-family="${fontFamily}" font-size="${headlineSize}" font-weight="800" letter-spacing="-1.4">${headlineMarkup}</text>
  <text data-motion="sub" fill="${colors.subInk}" font-family="${fontFamily}" font-size="${sublineSize}" font-weight="400">${sublineMarkup}</text>
  <g data-motion="foot">
  <line x1="${padX}" y1="${footerY - 32}" x2="${width - padX}" y2="${footerY - 32}" stroke="${colors.hairline}" stroke-width="1"/>
  <text x="${padX}" y="${footerY}" fill="${colors.ink}" font-family="${fontFamily}" font-size="22" font-weight="600">cafeina.dev.br</text>
  <text x="${width - padX}" y="${footerY}" text-anchor="end" fill="${colors.subInk}" font-family="${fontFamily}" font-size="20" font-weight="400">DS 3.1 · Creative Automation</text>
  </g>
</svg>`;
}

function mountSvgSafely(container: HTMLElement, svgString: string) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') return;
  const imported = document.importNode(root, true);
  container.replaceChildren(imported);
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportSvgAsPng(
  svgString: string,
  spec: FormatSpec,
  filename: string,
): Promise<boolean> {
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const image = new Image();
    image.width = spec.width;
    image.height = spec.height;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Falha ao rasterizar SVG'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = spec.width;
    canvas.height = spec.height;
    const context = canvas.getContext('2d');
    if (!context) return false;
    context.drawImage(image, 0, 0, spec.width, spec.height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((result) => resolve(result), 'image/png'),
    );
    if (!pngBlob) return false;
    downloadBlob(pngBlob, filename);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function mountAutomationStudio(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('[data-auto-stage]');
  const formatSelect = section.querySelector<HTMLSelectElement>('#auto-format');
  const templateSelect = section.querySelector<HTMLSelectElement>('#auto-template');
  const themeSelect = section.querySelector<HTMLSelectElement>('#auto-theme');
  const seedInput = section.querySelector<HTMLInputElement>('#auto-seed');
  const seedValueEl = section.querySelector<HTMLElement>('#auto-seed-value');
  const kickerInput = section.querySelector<HTMLInputElement>('#auto-kicker');
  const headlineInput = section.querySelector<HTMLInputElement>('#auto-headline');
  const sublineInput = section.querySelector<HTMLTextAreaElement>('#auto-subline');
  const contrastBadge = section.querySelector<HTMLElement>('#auto-contrast-badge');
  const statusEl = section.querySelector<HTMLElement>('#auto-status');
  const downloadSvgBtn = section.querySelector<HTMLButtonElement>('#auto-download-svg');
  const downloadPngBtn = section.querySelector<HTMLButtonElement>('#auto-download-png');
  const downloadMp4Btn = section.querySelector<HTMLButtonElement>('#auto-download-mp4');
  const gridToggleBtn = section.querySelector<HTMLButtonElement>('#auto-grid-toggle');
  const copyManifestBtn = section.querySelector<HTMLButtonElement>('#auto-copy-manifest');
  const batchPanel = section.querySelector<HTMLElement>('#auto-batch');
  const batchGrid = section.querySelector<HTMLElement>('[data-auto-batch-grid]');
  const presetButtons = Array.from(
    section.querySelectorAll<HTMLButtonElement>('[data-auto-preset]'),
  );

  if (
    !stage ||
    !formatSelect ||
    !templateSelect ||
    !themeSelect ||
    !seedInput ||
    !kickerInput ||
    !headlineInput ||
    !sublineInput
  ) {
    return;
  }

  const palette = readPalette();

  const getState = (): AutomationState => ({
    format: (formatSelect.value in FORMAT_SPECS ? formatSelect.value : 'og') as FormatId,
    template: (templateSelect.value || 'editorial') as TemplateId,
    theme: (themeSelect.value || 'dark') as ThemeId,
    seed: Number(seedInput.value) || 25,
    kicker: kickerInput.value,
    headline: headlineInput.value,
    subline: sublineInput.value,
  });

  let batchOpen = false;
  let lastSvg = '';
  /** Último vídeo exportado e a peça dele: o manifesto só o cita enquanto a peça for a mesma. */
  let lastVideo: { svg: string; info: VideoInfo } | undefined;

  const renderBatch = (state: AutomationState) => {
    if (!batchPanel || !batchGrid) return;
    batchPanel.hidden = !batchOpen;
    if (!batchOpen) return;

    const fragment = document.createDocumentFragment();
    for (const formatId of FORMAT_ORDER) {
      const spec = FORMAT_SPECS[formatId];
      const card = document.createElement('article');
      card.className = 'automation-batch__card';

      const head = document.createElement('div');
      head.className = 'automation-batch__head';
      const title = document.createElement('strong');
      title.textContent = spec.label;
      const meta = document.createElement('span');
      meta.textContent = spec.channel;
      head.append(title, meta);

      const thumb = document.createElement('div');
      thumb.className = 'automation-batch__preview';
      const svgString = buildBrandSvg(spec, { ...state, format: formatId }, palette);
      mountSvgSafely(thumb, svgString);

      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'automation-btn--ghost';
      action.dataset.batchDownload = formatId;
      action.textContent = `Baixar SVG (${spec.id.toUpperCase()})`;
      action.addEventListener('click', () => {
        const currentSvg = buildBrandSvg(spec, { ...getState(), format: formatId }, palette);
        downloadBlob(
          new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' }),
          `cafeina-${formatId}-${getState().template}.svg`,
        );
        if (statusEl) {
          statusEl.textContent = `SVG ${spec.label} (${spec.channel}) exportado.`;
        }
      });

      card.append(head, thumb, action);
      fragment.appendChild(card);
    }

    batchGrid.replaceChildren(fragment);
  };

  const renderAll = (announce?: string) => {
    const state = getState();
    const spec = FORMAT_SPECS[state.format];
    const colors = getThemeColors(state.theme, palette);

    lastSvg = buildBrandSvg(spec, state, palette);
    mountSvgSafely(stage, lastSvg);

    if (seedValueEl) {
      seedValueEl.textContent = `#${state.seed}`;
    }

    const inkRatio = contrastRatio(colors.ink, colors.bg);
    const level = inkRatio >= 7 ? 'AAA' : inkRatio >= 4.5 ? 'AA' : 'Abaixo AA';

    if (contrastBadge) {
      contrastBadge.textContent = `Contraste ${inkRatio}:1 (${level})`;
    }

    if (statusEl) {
      statusEl.textContent =
        announce ??
        `${spec.label} (${spec.channel}) · Template ${state.template} · Seed #${state.seed} · Contraste ${inkRatio}:1 (${level}).`;
    }

    renderBatch(state);
  };

  const clearActivePreset = () => {
    for (const item of presetButtons) {
      item.setAttribute('aria-pressed', 'false');
    }
  };

  section.querySelector('form')?.addEventListener('submit', (event) => event.preventDefault());

  formatSelect.addEventListener('change', () => renderAll());
  for (const input of [templateSelect, themeSelect]) {
    input.addEventListener('change', () => {
      clearActivePreset();
      renderAll();
    });
  }
  for (const input of [seedInput, kickerInput, headlineInput, sublineInput]) {
    input.addEventListener('input', () => {
      clearActivePreset();
      renderAll();
    });
  }

  for (const button of presetButtons) {
    button.addEventListener('click', () => {
      const presetKey = button.dataset.autoPreset as PresetId | undefined;
      if (!presetKey || !(presetKey in PRESETS)) return;
      const preset = PRESETS[presetKey];
      templateSelect.value = preset.template;
      themeSelect.value = preset.theme;
      seedInput.value = String(preset.seed);
      kickerInput.value = preset.kicker;
      headlineInput.value = preset.headline;
      sublineInput.value = preset.subline;
      for (const item of presetButtons) {
        item.setAttribute('aria-pressed', item === button ? 'true' : 'false');
      }
      renderAll(`Preset "${button.textContent?.trim() ?? presetKey}" aplicado.`);
    });
  }

  downloadSvgBtn?.addEventListener('click', () => {
    const state = getState();
    const spec = FORMAT_SPECS[state.format];
    downloadBlob(
      new Blob([lastSvg], { type: 'image/svg+xml;charset=utf-8' }),
      `cafeina-${state.format}-${state.template}.svg`,
    );
    if (statusEl) {
      statusEl.textContent = `Arquivo SVG (${spec.channel}) gerado e baixado.`;
    }
  });

  downloadPngBtn?.addEventListener('click', async () => {
    const state = getState();
    const spec = FORMAT_SPECS[state.format];
    const ok = await exportSvgAsPng(lastSvg, spec, `cafeina-${state.format}-${state.template}.png`);
    if (statusEl) {
      statusEl.textContent = ok
        ? `Arquivo PNG (${spec.channel}) exportado direto no navegador.`
        : 'Não foi possível rasterizar PNG neste navegador; use Exportar SVG.';
    }
  });

  downloadMp4Btn?.addEventListener('click', async () => {
    const state = getState();
    const svg = lastSvg;
    try {
      const [{ createPieceClip }, { exportClip }] = await Promise.all([
        import('./automation-video'),
        import('./video-export'),
      ]);
      const info = await exportClip({
        button: downloadMp4Btn,
        status: statusEl,
        name: `cafeina-${state.format}-${state.template}`,
        createClip: () => createPieceClip(svg),
      });
      if (info) lastVideo = { svg, info };
    } catch {
      if (statusEl) {
        statusEl.textContent = 'Não foi possível carregar o exportador de vídeo. Tente de novo.';
      }
    }
  });

  gridToggleBtn?.addEventListener('click', () => {
    batchOpen = !batchOpen;
    gridToggleBtn.setAttribute('aria-pressed', batchOpen ? 'true' : 'false');
    renderAll(
      batchOpen
        ? 'Grade multiformato exibida com 4 dimensões geradas simultaneamente.'
        : 'Grade multiformato recolhida.',
    );
  });

  copyManifestBtn?.addEventListener('click', async () => {
    const state = getState();
    const spec = FORMAT_SPECS[state.format];
    const colors = getThemeColors(state.theme, palette);
    const used = new Set<string>(Object.values(colors));
    const ratios = {
      inkOnBackground: contrastRatio(colors.ink, colors.bg),
      sublineOnBackground: contrastRatio(colors.subInk, colors.bg),
      accentOnBackground: contrastRatio(colors.accent, colors.bg),
    };
    const manifest = {
      version: '3.2',
      format: spec,
      template: state.template,
      theme: state.theme,
      seed: state.seed,
      brief: {
        kicker: state.kicker,
        headline: state.headline,
        subline: state.subline,
      },
      tokens: {
        background: colors.bg,
        accent: colors.accent,
        ink: colors.ink,
      },
      tokensUsed: Object.fromEntries(
        Object.entries(PALETTE_TOKENS)
          .map(([key, token]) => [token, palette[key as keyof Palette]] as const)
          .filter(([, value]) => used.has(value)),
      ),
      contrast: { ...ratios, wcagAA: Math.min(...Object.values(ratios)) >= 4.5 },
      ...(lastVideo?.svg === lastSvg ? { video: lastVideo.info } : {}),
    };

    try {
      await navigator.clipboard.writeText(JSON.stringify(manifest, null, 2));
      if (statusEl) statusEl.textContent = 'Manifesto JSON copiado para a área de transferência.';
    } catch {
      if (statusEl) {
        statusEl.textContent = 'Área de transferência indisponível; confira /brand/tokens.json.';
      }
    }
  });

  renderAll();
}
