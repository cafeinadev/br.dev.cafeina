// Vídeo 16:9 dos tratamentos com começo e fim da Kinetic Typography (#208, #239): Split Text, Blur
// Reveal, Mask Reveal e Text Scramble. O texto é composto de novo em 1920 × 1080, então o resultado
// não depende da largura da tela, e o movimento repete as medidas do palco com os mesmos parâmetros.
import { readToken } from '../../src/shared/token-values';
import type { KineticDirection, KineticIntensity, KineticUnit } from './kinetic-snippets';
import { createEasing, FPS, type Clip } from './video-export';

export interface KineticVideoOptions {
  effect: 'split' | 'blur-reveal' | 'mask-reveal' | 'scramble';
  text: string;
  unit: KineticUnit;
  duration: number;
  stagger: number;
  direction: KineticDirection;
  intensity: KineticIntensity;
  easingCss: string;
  distance: number;
  scale: number;
  scramblePool: string;
  segment: (text: string, unit: 'word' | 'grapheme') => { text: string; isToken: boolean }[];
}

const WIDTH = 1920;
const HEIGHT = 1080;
const MARGIN = 140;
const MAX_FONT = 176;
const LINE_HEIGHT = 1.12;
/** Corpo máximo do texto no palco (3,35rem): as distâncias em px crescem na mesma proporção. */
const STAGE_FONT = 53.6;
/** Tempo do texto parado no fim, para dar para ler. */
const HOLD_MS = 1400;

interface Token {
  text: string;
  x: number;
  line: number;
  width: number;
  accent: boolean;
}

/** Quebra por palavra na largura do quadro e devolve as unidades já posicionadas. */
function layout(context: CanvasRenderingContext2D, options: KineticVideoOptions, size: number) {
  const { effect, segment } = options;
  const unit = effect === 'scramble' ? 'grapheme' : options.unit;
  const measure = (text: string) => context.measureText(text).width;
  const paragraphs = options.text.trim().split(/\r?\n/);
  const tokens: Token[] = [];
  let line = 0;
  let widest = 0;

  for (const paragraph of paragraphs) {
    const start = tokens.length;
    let x = 0;
    let lineText = '';
    let lastWord = start;
    const closeLine = () => {
      widest = Math.max(widest, x);
      if (unit === 'line' && lineText.trim())
        tokens.push({ text: lineText.trimEnd(), x: 0, line, width: x, accent: false });
      line += 1;
      x = 0;
      lineText = '';
    };
    for (const part of segment(paragraph, 'word')) {
      if (!part.isToken) {
        // O espaço que cairia no começo da linha some, como no navegador.
        if (x > 0) {
          x += measure(part.text);
          lineText += part.text;
        }
        continue;
      }
      const pieces = unit === 'grapheme' ? segment(part.text, 'grapheme') : [part];
      const width = pieces.reduce((sum, piece) => sum + measure(piece.text), 0);
      if (x > 0 && x + width > WIDTH - MARGIN * 2) closeLine();
      lastWord = tokens.length;
      if (unit === 'line') {
        x += width;
        lineText += part.text;
        continue;
      }
      for (const piece of pieces) {
        const pieceWidth = measure(piece.text);
        tokens.push({ text: piece.text, x, line, width: pieceWidth, accent: false });
        x += pieceWidth;
      }
    }
    closeLine();
    // Destaque igual ao do palco: a última palavra, se houver outra antes dela.
    if (effect !== 'scramble' && unit !== 'line' && lastWord > start)
      if (unit === 'word' || paragraphs.length === 1)
        for (const token of tokens.slice(lastWord)) token.accent = true;
  }
  const last = tokens[tokens.length - 1];
  if (unit === 'line' && last && tokens.length > 1) last.accent = true;
  const fits = widest <= WIDTH - MARGIN * 2 + 1 && line * size * LINE_HEIGHT <= HEIGHT - MARGIN * 2;
  return { tokens, lines: line, fits };
}

export function createKineticClip(options: KineticVideoOptions): Clip {
  const { effect, duration, stagger, direction, intensity } = options;
  const family = readToken('--cd-font-family-brand') || "'Friends', Arial, sans-serif";
  const ink = readToken('--cd-color-text-primary') || '#ffffff';
  const energy = readToken('--cd-color-brand-energy') || '#fdda0d';
  const background = readToken('--cd-color-background-deep') || '#111209';
  const ease = createEasing(options.easingCss);

  const setType = (context: CanvasRenderingContext2D, size: number) => {
    context.font = `800 ${size}px ${family}`;
    context.letterSpacing = `${-0.03 * size}px`;
    context.textAlign = 'left';
  };

  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('Canvas 2D indisponível.');
  let size = MAX_FONT;
  setType(probe, size);
  let page = layout(probe, options, size);
  while (!page.fits && size > 12) {
    size -= 4;
    setType(probe, size);
    page = layout(probe, options, size);
  }
  const { tokens, lines } = page;
  const lineHeight = size * LINE_HEIGHT;
  const top = (HEIGHT - lines * lineHeight) / 2;
  const zoom = size / STAGE_FONT;

  const [vx, vy] = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[direction] as [
    number,
    number,
  ];
  const reverse = direction === 'down' || direction === 'left';
  const step = effect === 'scramble' ? Math.max(12, Math.round(stagger * 0.65)) : stagger;
  const single =
    effect === 'mask-reveal'
      ? duration * 1.18
      : effect === 'blur-reveal'
        ? Math.round(duration * 1.2)
        : duration;
  const motionMs = single + Math.max(0, tokens.length - 1) * step;
  const frames = Math.ceil(((motionMs + HOLD_MS) / 1000) * FPS);

  const tilt = { subtle: 4, standard: 8, expressive: 14 }[intensity];
  const blur = { subtle: 3, standard: 5, expressive: 8 }[intensity] * zoom;
  const travel = Math.round(options.distance * 1.35) * zoom;

  const draw = (context: CanvasRenderingContext2D, frame: number) => {
    const elapsed = (frame / FPS) * 1000;
    context.fillStyle = background;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const glow = context.createRadialGradient(384, 270, 0, 384, 270, 1050);
    glow.addColorStop(0, `color-mix(in srgb, ${energy} 8%, transparent)`);
    glow.addColorStop(1, `color-mix(in srgb, ${energy} 0%, transparent)`);
    context.fillStyle = glow;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    tokens.forEach((token, index) => {
      const x = MARGIN + token.x;
      const y = top + token.line * lineHeight;
      const baseline = y + lineHeight * 0.78;
      const local = elapsed - index * step;
      context.save();
      setType(context, size);
      context.fillStyle = token.accent ? energy : ink;

      if (effect === 'split') {
        const p = ease(local / duration);
        const scale = 1 + (options.scale * 0.9 - 1) * (1 - p);
        const [originX, originY] = [x + token.width / 2, y + lineHeight * 0.65];
        context.globalAlpha = Math.min(1, Math.max(0, p));
        if (p < 1 && 'filter' in context) context.filter = `blur(${(1 - p) * blur}px)`;
        context.translate(originX + vx * travel * (1 - p), originY + vy * travel * (1 - p));
        context.scale(scale, scale);
        context.rotate((((index % 2 === 0 ? -tilt : tilt) * Math.PI) / 180) * (1 - p));
        context.fillText(token.text, x - originX, baseline - originY);
      } else if (effect === 'blur-reveal') {
        const focusP = Math.min(1, Math.max(0, ease(local / (single * 0.78))));
        const driftP = Math.min(1, Math.max(0, ease(local / single)));
        const opticalBlur = { subtle: 4, standard: 7, expressive: 12 }[intensity] * zoom;
        const opticalDrift = { subtle: 10, standard: 14, expressive: 22 }[intensity] * zoom;
        const s = intensity === 'expressive' ? 1 + (0.985 - 1) * (1 - driftP) : 1;
        const [originX, originY] = [x + token.width / 2, y + lineHeight * 0.65];
        context.globalAlpha = focusP;
        if (focusP < 1 && 'filter' in context)
          context.filter = `blur(${(1 - focusP) * opticalBlur}px)`;
        context.translate(
          originX + vx * opticalDrift * (1 - driftP),
          originY + vy * opticalDrift * (1 - driftP),
        );
        if (s !== 1) context.scale(s, s);
        context.fillText(token.text, x - originX, baseline - originY);
      } else if (effect === 'mask-reveal') {
        context.beginPath();
        context.rect(x, y, token.width, lineHeight);
        context.clip();
        const offset = 1.12 * (1 - ease((local - duration * 0.18) / duration));
        context.fillText(
          token.text,
          x + vx * token.width * offset,
          baseline + vy * lineHeight * offset,
        );
        const bar = ease(local / (duration * 1.1));
        const position = bar < 0.42 ? 1.05 * (1 - bar / 0.42) : (-1.05 * (bar - 0.42)) / 0.58;
        context.fillStyle = energy;
        context.fillRect(
          x + vx * token.width * position,
          y + vy * lineHeight * position,
          token.width,
          lineHeight,
        );
      } else {
        const rank = reverse ? tokens.length - 1 - index : index;
        if (elapsed >= duration + rank * step) {
          context.fillText(token.text, x, baseline);
        } else {
          const { scramblePool: pool } = options;
          const char = pool[Math.floor(elapsed / 42 + index * 3) % pool.length] ?? '';
          context.fillStyle = energy;
          context.globalAlpha = 0.86;
          // Centralizado; um sinal mais largo que a letra começa junto dela, como no palco.
          const slack = Math.max(0, token.width - context.measureText(char).width);
          context.fillText(char, x + slack / 2, baseline);
        }
      }
      context.restore();
    });
  };

  return { width: WIDTH, height: HEIGHT, frames, draw };
}
