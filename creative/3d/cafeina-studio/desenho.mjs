// Convenções gráficas de CS03. Coordenadas do papel em unidades do viewBox.
// Os SVGs são autônomos para abrir fora do repositório.
import { readFileSync } from 'node:fs';
const tokens = readFileSync(new URL('../../../src/shared/tokens.css', import.meta.url), 'utf8');
const token = (name) => tokens.match(new RegExp('--cd-' + name + ': ([^;]+);'))[1];
const ink = token('color-neutral-white'),
  paper = token('color-background-deep'),
  energy = token('color-brand-energy'),
  muted = token('color-text-muted-on-dark'),
  panel = token('color-surface-elevated-dark');
const css = `
text {font: 20px ${token('font-family-brand')};fill:${ink}}
.title {font-size:42px;font-weight:800}
.h {font-size:25px;font-weight:600}
.kicker {font-weight:600;letter-spacing:2px;fill:${energy};font-size:17px}
.sub {fill:${muted};font-size:18px}
.label {font-weight:600;font-size:17px}
.pin {font-size:17px;font-weight:800;fill:${paper}}
.measure {font-size:17px;fill:${energy}}
.halo {paint-order:stroke;stroke:${paper};stroke-width:6;stroke-linejoin:round}
rect,path,line,circle,polygon{fill:none;stroke:${ink};stroke-width:2}
.paper{fill:${paper};stroke:none}
.solid{fill:${panel}}
.wall{stroke-width:5}
.thin{stroke:${muted};stroke-width:1}
.grid{stroke:${ink};stroke-width:1;stroke-opacity:.12}
.dash{stroke:${muted};stroke-width:1.5;stroke-dasharray:9 6}
.yellow{stroke:${energy}}
.filled{fill:${energy};stroke:none}
.dim{stroke:${energy};stroke-width:1.2}
.cut{stroke:${energy};stroke-dasharray:16 6 3 6;stroke-width:1.3}
.cone{fill:${energy};fill-opacity:.06;stroke:${energy};stroke-width:1.4}
.glass{fill:url(#vidro)}
.hatch{fill:url(#trama)}
`;
export const n = (x) => Math.round(x * 1000) / 1000;
export const fmt = (x) => x.toFixed(2).replace('.', ',');
export const esc = (s) =>
  String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
export const text = (x, y, t, cls = '', anchor = 'start') =>
  `<text x="${n(x)}" y="${n(y)}" class="${cls}" text-anchor="${anchor}">${esc(t)}</text>`;
export const mid = (x, y, t, cls = 'label') => text(x, y, t, cls, 'middle');
export const rect = (x, y, w, h, c = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" class="${c}"/>`;
export const line = (x, y, u, v, c = '') =>
  `<line x1="${n(x)}" y1="${n(y)}" x2="${n(u)}" y2="${n(v)}" class="${c}"/>`;
export const circle = (x, y, r, c = '') =>
  `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" class="${c}"/>`;
export const poly = (points, c) =>
  `<polygon class="${c}" points="${points.map((p) => p.map(n).join(',')).join(' ')}"/>`;
export const layer = (id, content) => `<g id="${esc(id)}">\n${content.flat().join('\n')}\n</g>`;
export const pin = (x, y, id) => circle(x, y, 15, 'filled') + mid(x, y + 6, id, 'pin');
export const repeat = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('');
export const note = (x, y, title, ...rows) =>
  text(x, y, title, 'kicker') + rows.map((s, i) => text(x, y + 39 + 30 * i, s, 'sub')).join('');

// Régua local com cortes de 45° nas duas extremidades.
export function dim(x, y, length, value, vertical = false) {
  const d = `translate(${n(x)} ${n(y)})${vertical ? ' rotate(-90)' : ''}`;
  return `<g transform="${d}">${line(0, 0, length, 0, 'dim')}${[0, length].map((p) => line(p - 5, 5, p + 5, -5, 'dim')).join('')}${mid(length / 2, -9, fmt(value), 'measure halo')}</g>`;
}
export function sheet(id, title, desc, scale, axes, content, revision = 'CS03     ·     0.2') {
  const bar = scale
    ? repeat(4, (i) => rect(72 + i * scale, 1142, scale, 9, i % 2 === 0 ? 'filled' : 'dim')) +
      text(72, 1177, '0', 'sub') +
      mid(72 + 4 * scale, 1177, '4 m', 'sub')
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200" viewBox="0 0 1600 1200" role="img" aria-labelledby="titulo descricao">
<title id="titulo">Cafeína Studio · ${esc(title)}</title>
<desc id="descricao">${esc(desc)}</desc>
<style>${css}</style>
<defs>
<pattern id="vidro" width="18" height="18" patternUnits="userSpaceOnUse"><path class="grid" d="M0 18L18 0"/></pattern>
<pattern id="trama" width="11" height="11" patternUnits="userSpaceOnUse"><path class="thin" d="M0 11L11 0"/></pattern>
</defs>
${rect(0, 0, 1600, 1200, 'paper')}
${text(70, 55, 'CAFEÍNA STUDIO    /    ' + revision, 'kicker')}
${text(70, 111, title, 'title')}
${text(1530, 56, 'CENOGRAFIA VIRTUAL', 'sub', 'end')}
${text(1530, 109, id + '    /    08', 'h', 'end')}
${line(70, 140, 1530, 140, 'thin')}
${content.join('\n')}
${line(70, 1116, 1530, 1116, 'thin')}
${bar}
${text(scale ? 405 : 70, 1162, axes, 'sub')}
${text(1530, 1162, scale ? `Cotas em metros    /    1 m = ${scale} un. SVG` : 'Projeção isométrica    /    Níveis separados', 'sub', 'end')}
</svg>\n`;
}
