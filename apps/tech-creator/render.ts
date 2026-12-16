import { type Card, validateCard } from './content-model';

export const number = (n: number) => String(n).padStart(2, '0');
const backgrounds = { energia: 'amarelo', grafite: 'grafite', papel: 'branco' };
export const description = (card: Card) =>
  [
    card.title.replace(/\s+/g, ' '),
    card.body,
    'Fundo ' + backgrounds[card.theme] + '.',
    card.alt,
  ].join(' ');

const logo = new Image();
logo.src = '/brand/logos/horizontal-preto.png';
const lightLogo = new Image();
lightLogo.src = '/brand/logos/horizontal-branco.png';

export async function loadArtwork() {
  const fonts = await Promise.all([
    document.fonts.load('800 160px Friends'),
    document.fonts.load('600 32px Friends'),
    document.fonts.load('400 48px Friends'),
    document.fonts.load('800 160px "Barlow Condensed"'),
  ]);
  if (fonts.some((faces) => !faces.length))
    throw new Error('Falha ao carregar as fontes da publicação.');
  await Promise.all([logo.decode(), lightLogo.decode()]);
}

type Brush = CanvasRenderingContext2D;
const styles = getComputedStyle(document.documentElement);
const token = (name: string) => styles.getPropertyValue('--cd-color-' + name).trim();
const colors = {
  energia: token('brand-energy'),
  grafite: token('background-deep'),
  papel: token('surface-muted'),
};
const black = token('neutral-black');

// Folhas sobrepostas seguem uma curva fixa. O desenho independe do relógio e da tela.
function drawSheets(ctx: Brush, card: Card, top: number, height: number) {
  const ink = card.theme === 'grafite' ? colors.energia : black;
  ctx.save();
  ctx.translate(540, top + height / 2);
  ctx.scale(1, height / 600);
  ctx.lineWidth = 2.5;
  const fan = card.layout === 'arte';
  for (let i = 0; i <= 112; i++) {
    const t = i / 112;
    ctx.save();
    ctx.translate(-626 + 1180 * t, (fan ? -1 : 1) * 107 * Math.cos(t * Math.PI * 1.65 + 0.2));
    ctx.rotate(-0.68 + t * (fan ? 2.6 : 1.9));
    ctx.beginPath();
    ctx.roundRect(-120, -180, 240, 360, 24);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.strokeStyle = colors[card.theme];
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function wrap(ctx: Brush, text: string) {
  const lines = [];
  for (const paragraph of text.trim().split('\n')) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > 936) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawText(ctx: Brush, card: Card, top: number, height: number) {
  const family = card.font === 'friends' ? 'Friends' : '"Barlow Condensed"';
  const tracking = card.font === 'friends' ? -0.038 : 0;
  const maxSize = card.layout === 'poster' ? 166 : 134;
  for (let size = maxSize; size >= 72; size -= 2) {
    const titleFont = `800 ${size}px ${family}`;
    ctx.font = titleFont;
    ctx.letterSpacing = size * tracking + 'px';
    const title = wrap(ctx, card.title);
    if (title.some((line) => ctx.measureText(line).width > 936)) continue;
    const bodyFont = `400 ${Math.max(39, Math.round(size * 0.315))}px Friends`;
    ctx.font = bodyFont;
    ctx.letterSpacing = '0px';
    const body = wrap(ctx, card.body);
    const leading = Math.max(39, Math.round(size * 0.315)) * 1.21;
    if (body.some((line) => ctx.measureText(line).width > 936)) continue;
    if (title.length * size + 35 + body.length * leading > height) continue;
    ctx.textBaseline = 'alphabetic';
    ctx.font = titleFont;
    ctx.letterSpacing = size * tracking + 'px';
    title.forEach((line, index) => ctx.fillText(line, 72, top + (index + 0.82) * size));
    ctx.font = bodyFont;
    ctx.letterSpacing = '0px';
    const bodyTop = top + title.length * size + 35;
    body.forEach((line, index) => ctx.fillText(line, 72, bodyTop + (index + 0.75) * leading));
    return;
  }
  throw new Error(
    'O texto ultrapassa a área do card. Encurte o título ou escolha a composição Texto.',
  );
}

export function draw(canvas: HTMLCanvasElement, card: Card, position: number, total: number) {
  validateCard(card);
  const ctx = canvas.getContext('2d')!;
  canvas.width = 1080;
  canvas.height = 1350;
  ctx.fillStyle = colors[card.theme];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const ink = card.theme === 'grafite' ? colors.papel : black;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  ctx.drawImage(card.theme === 'grafite' ? lightLogo : logo, 57, -17, 232, 232);
  ctx.font = '600 32px Friends';
  ctx.textAlign = 'right';
  ctx.fillText(`${number(position)}   /   ${number(total)}`, 1008, 109);
  ctx.textAlign = 'left';
  ctx.fillRect(72, 161, 936, 2);
  if (card.layout === 'arte') {
    drawSheets(ctx, card, 219, 417);
    drawText(ctx, card, 675, 510);
  } else {
    const textHeight = card.layout === 'texto' ? 663 : 485;
    drawText(ctx, card, 205, textHeight);
    drawSheets(ctx, card, 222 + textHeight, 952 - textHeight);
  }
  ctx.fillRect(72, 1214, 936, 2);
  ctx.font = '600 31px Friends';
  ctx.fillText('Tech Creator', 72, 1296);
  if (position < total) {
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(906, 1286);
    ctx.lineTo(1003, 1286);
    ctx.moveTo(979, 1262);
    ctx.lineTo(1003, 1286);
    ctx.lineTo(979, 1310);
    ctx.stroke();
  } else {
    ctx.textAlign = 'right';
    ctx.fillText('cafeina.dev.br', 1008, 1296);
  }
  canvas.setAttribute('aria-label', description(card));
  canvas.setAttribute('role', 'img');
}
