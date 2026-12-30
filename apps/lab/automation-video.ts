// Peça animada do Creative Automation (#208). O vídeo parte do mesmo SVG da prévia: cada elemento é
// lido uma vez e desenhado no canvas com a fonte da página, e o grupo `data-motion` diz como ele
// entra. O último quadro é a peça parada.
import { readToken } from '../../src/shared/token-values';
import { createEasing, FPS, loadBrandFonts, type Clip } from './video-export';

const SECONDS = 4;
const FRAMES = SECONDS * FPS;

type Attributes = (name: string, fallback?: number) => number;

interface Shape {
  tag: string;
  motion: string;
  /** Posição entre os elementos do mesmo grupo e da mesma tag. */
  index: number;
  num: Attributes;
  attr: (name: string) => string;
  text: string;
}

const DRAWN = new Set(['rect', 'circle', 'line', 'polygon', 'text', 'tspan']);

/** Lê o SVG na ordem de pintura. Um texto com linhas vira um item por `tspan`. */
function readShapes(root: Element): Shape[] {
  const shapes: Shape[] = [];
  const counts = new Map<string, number>();
  for (const node of root.querySelectorAll('*')) {
    if (!DRAWN.has(node.tagName) || node.querySelector('tspan')) continue;
    const parent = node.tagName === 'tspan' ? node.parentElement : null;
    const motion = node.closest('[data-motion]')?.getAttribute('data-motion') ?? '';
    const key = `${motion}/${node.tagName}`;
    const index = counts.get(key) ?? 0;
    counts.set(key, index + 1);
    const attr = (name: string) => node.getAttribute(name) ?? parent?.getAttribute(name) ?? '';
    shapes.push({
      tag: node.tagName,
      motion,
      index,
      attr,
      num: (name, fallback = 0) => (attr(name) === '' ? fallback : Number(attr(name))),
      text: node.textContent ?? '',
    });
  }
  return shapes;
}

/** Preenchimento com o gradiente radial do SVG, em frações da caixa do retângulo. */
function fillGradient(context: CanvasRenderingContext2D, root: Element, shape: Shape) {
  const id = shape.attr('fill').slice(5, -1);
  const source = root.querySelector(`[id="${id}"]`);
  if (!source) return;
  const part = (name: string) => Number.parseFloat(source.getAttribute(name) ?? '0') / 100;
  const [cx, cy] = [part('cx'), part('cy')];
  const gradient = context.createRadialGradient(cx, cy, 0, cx, cy, part('r'));
  for (const stop of source.children) {
    // O canvas devolve a cor opaca em #rrggbb. Com `color-mix` ele interpolaria o alfa de outro jeito,
    // e o brilho sairia diferente do SVG.
    context.fillStyle = stop.getAttribute('stop-color') ?? '';
    const alpha = Math.round(Number(stop.getAttribute('stop-opacity') ?? 1) * 255);
    gradient.addColorStop(
      Number.parseFloat(stop.getAttribute('offset') ?? '0') / 100,
      `${context.fillStyle}${alpha.toString(16).padStart(2, '0')}`,
    );
  }
  context.scale(shape.num('width'), shape.num('height'));
  context.fillStyle = gradient;
  context.fillRect(0, 0, 1, 1);
}

export function createPieceClip(svg: string): Clip {
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  const width = Number(root.getAttribute('width'));
  const height = Number(root.getAttribute('height'));
  const shapes = readShapes(root);
  const ease = createEasing(readToken('--cd-motion-easing-entrance') || 'ease-out');

  const draw = (context: CanvasRenderingContext2D, frame: number) => {
    const time = frame / FPS;
    /** Progresso de uma entrada que começa em `at` e dura `length` segundos. */
    const enter = (at: number, length = 0.8) => ease((time - at) / length);
    // Vai e volta duas vezes e termina em zero, para a peça parar no desenho original.
    const breath = Math.sin((frame / (FRAMES - 1)) * Math.PI * 2) ** 2;

    for (const shape of shapes) {
      const { tag, motion, index, num, attr } = shape;
      context.save();
      let alpha = num('opacity', 1);
      const fill = attr('fill');
      context.fillStyle = fill.startsWith('url') ? 'transparent' : fill || 'transparent';
      context.strokeStyle = attr('stroke') || 'transparent';
      context.lineWidth = num('stroke-width', 1);

      if (motion === 'head') {
        const p = enter(0.1);
        alpha *= p;
        context.translate(0, (p - 1) * 28);
      }

      if (tag === 'rect') {
        let [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
        if (motion === 'art') {
          if (fill.startsWith('url')) {
            alpha *= enter(0, 1.4);
          } else if (w < h) {
            // Barra de destaque da grade: cresce de cima para baixo.
            h *= enter(0.35);
          } else {
            // Barras cinéticas: entram pela direita e respiram, cada uma num ritmo.
            const grown = w * enter(0.2 + index * 0.09) * (1 - breath * (0.08 + index * 0.05));
            x += w - grown;
            w = grown;
          }
        }
        context.globalAlpha = alpha;
        if (fill.startsWith('url')) {
          fillGradient(context, root, shape);
        } else if (w > 0 && h > 0) {
          context.beginPath();
          context.roundRect(x, y, w, h, Math.min(num('rx'), w / 2, h / 2));
          context.fill();
          if (attr('stroke')) context.stroke();
        }
      } else if (tag === 'circle') {
        const radius = num('r');
        const p = enter(0.1 + index * (attr('stroke') ? 0.15 : 0.04), 1);
        context.globalAlpha = alpha * p;
        const dash = attr('stroke-dasharray').split(' ').filter(Boolean).map(Number);
        context.setLineDash(dash);
        // Anda um número inteiro de traços até o último quadro.
        const period = dash.reduce((sum, value) => sum + value, 0);
        context.lineDashOffset = (1 - frame / (FRAMES - 1)) * period * 8;
        const swell = attr('stroke') ? 1 + breath * 0.03 * (index + 1) : 1;
        context.beginPath();
        context.arc(num('cx'), num('cy'), radius * (0.6 + 0.4 * p) * swell, 0, Math.PI * 2);
        if (fill !== 'none') context.fill();
        if (attr('stroke')) context.stroke();
      } else if (tag === 'line') {
        const p = enter(motion === 'foot' ? 0.9 : index * 0.06, 1);
        const [x1, y1] = [num('x1'), num('y1')];
        context.globalAlpha = alpha;
        if (p > 0) {
          context.beginPath();
          context.moveTo(x1, y1);
          context.lineTo(x1 + (num('x2') - x1) * p, y1 + (num('y2') - y1) * p);
          context.stroke();
        }
      } else if (tag === 'polygon') {
        context.globalAlpha = alpha;
        context.beginPath();
        for (const point of attr('points').split(' ')) {
          const [x = 0, y = 0] = point.split(',').map(Number);
          context.lineTo(x, y);
        }
        context.fill();
      } else {
        const [x, y, size] = [num('x'), num('y'), num('font-size')];
        let shift = [0, 0];
        if (motion === 'kicker') {
          const p = enter(0.35);
          alpha *= p;
          shift = [(p - 1) * 40, 0];
        } else if (motion === 'title') {
          // Cada linha sobe de trás de uma borda, como no Mask Reveal.
          const p = enter(0.45 + index * 0.13, 0.9);
          context.beginPath();
          context.rect(0, y - size * 0.98, width, size * 1.28);
          context.clip();
          shift = [0, (1 - p) * size * 1.3];
        } else if (motion === 'sub') {
          const p = enter(0.85 + index * 0.1);
          alpha *= p;
          shift = [0, (1 - p) * size];
        } else if (motion === 'foot') {
          alpha *= enter(1.1);
        }
        context.globalAlpha = alpha;
        context.font = `${attr('font-weight')} ${size}px ${attr('font-family')}`;
        context.letterSpacing = `${num('letter-spacing')}px`;
        const anchor = attr('text-anchor');
        context.textAlign = anchor === 'end' ? 'right' : anchor === 'middle' ? 'center' : 'left';
        context.fillText(shape.text, x + (shift[0] ?? 0), y + (shift[1] ?? 0));
      }
      context.restore();
    }
  };

  return { width, height, frames: FRAMES, draw };
}

/** A peça parada em PNG. Um SVG aberto como imagem perde a fonte da página; o canvas não. */
export async function renderPiecePng(svg: string): Promise<Blob | null> {
  const { width, height, frames, draw } = createPieceClip(svg);
  await loadBrandFonts();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return null;
  draw(context, frames - 1);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}
