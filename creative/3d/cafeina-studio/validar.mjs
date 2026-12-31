// Estudo de implantação CS02. As cotas representam cenografia virtual em metros.
// Sem argumentos, verifica as pranchas. --write regenera apenas as duas vistas de estudo.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
const tokens = readFileSync(new URL('../../../src/shared/tokens.css', import.meta.url), 'utf8');
const color = (name) => tokens.match(new RegExp('--cd-color-' + name + ': ([^;]+);'))[1];
const yellow = color('brand-energy'),
  white = color('neutral-white'),
  muted = color('text-muted-on-dark'),
  bg = color('background-deep'),
  surface = color('surface-elevated-dark');
const lower = [
  [2, 4, 3.6, 1, 'Café'],
  [4.5, 8, 3, 1.5, 'Robótica'],
  [3, 15.6, 5, 1, 'Desenvolvimento'],
  [9, 16, 3, 2, 'Jardim'],
  [8.2, 10, 1.8, 1.8, 'Lounge'],
  [10.6, 6.3, 1.2, 5.7, 'Escada'],
];
const upper = [
  [0, 14, 6, 4, 'Edição'],
  [6, 14, 4, 4, 'Áudio'],
  [10, 14, 2, 4, 'Livros'],
];
const cameras = [
  [3.8, 2, 'A'],
  [8, 2, 'B'],
  [3.6, 6.5, 'C'],
];
const routes = [
  [
    [6, 0.5],
    [6, 1],
    [1, 1],
    [1, 6],
    [2, 6],
    [2, 13.5],
    [8.6, 13.5],
    [8.6, 16.5],
  ],
  [
    [5.5, 13.5],
    [5.5, 15],
  ],
  [
    [6, 1],
    [9.6, 1],
    [9.6, 5.7],
    [11.2, 5.7],
    [11.2, 12],
  ],
];
const upstairs = [
  [
    [11.2, 12],
    [11.2, 13],
    [2, 13],
    [2, 16],
  ],
  [
    [7.6, 13],
    [7.6, 16],
  ],
  [
    [11.2, 13],
    [11.2, 16],
  ],
];
const base = [5.4, 8.75],
  radius = 1.35,
  person = 0.3;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b);
const distance = ([x, y, w, h], [a, b, u, v]) =>
  Math.hypot(Math.max(0, a - x - w, x - a - u), Math.max(0, b - y - h, y - b - v));
const zones = cameras.map(([x, y, id]) => [x - 0.5, y - 0.5, 1, 1, id]);
const obstacles = [...lower, ...zones];
for (const [i, r] of obstacles.entries()) {
  const [x, y, w, h] = r;
  assert(x >= 0 && y >= 0 && x + w <= 12 && y + h <= 18);
  for (const other of obstacles.slice(i + 1)) assert(distance(r, other) > 0);
  if (i !== 1) assert(distance([...base, 0, 0], r) > radius);
}
assert(Math.hypot(6.45 - base[0], 8.75 - base[1]) <= radius);
close(
  lower.reduce((sum, [, , w, h]) => sum + w * h, 0),
  29.18,
);
close(distance(zones[2], [...base, 0, 0]), Math.hypot(1.3, 1.75));
const human = [3.65, 5.5, 0, 0];
for (const r of obstacles) assert(distance(human, r) > person);
assert(distance(human, [...base, 0, 0]) > radius + person);
// Distância exata entre segmentos ortogonais e volumes, inclusive nas curvas.
function walk(paths, blocks, top) {
  let min = Infinity;
  for (const path of paths)
    for (let i = 1; i < path.length; i++) {
      const [x, y] = path[i - 1],
        [a, b] = path[i];
      assert(x === a || y === b);
      const seg = [Math.min(x, a), Math.min(y, b), Math.abs(x - a), Math.abs(y - b)];
      for (const [u, v] of [
        [x, y],
        [a, b],
      ]) {
        min = Math.min(min, u, 12 - u, 18 - v);
        if (!top) min = Math.min(min, v);
        else assert(v >= 12);
      }
      for (const r of blocks) min = Math.min(min, distance(seg, r));
      if (!top)
        min = Math.min(min, distance(seg, [...base, 0, 0]) - radius, distance(seg, human) - person);
    }
  assert(min >= person - 1e-8);
  close(min, top ? 0.6 : 0.4);
  console.log(
    top ? 'Mezanino' : 'Térreo',
    '· folga mínima além da figura',
    (min - person).toFixed(2),
    'm',
  );
}
walk(
  routes,
  [...obstacles.filter((r) => r[4] !== 'Escada'), [10.6, 6.3, 0, 5.7], [11.8, 6.3, 0, 5.7]],
  false,
);
walk(
  upstairs,
  [
    [0, 12, 10.6, 0],
    [11.8, 12, 0.2, 0],
    [6, 14, 1, 4],
    [8.2, 14, 1.8, 4],
  ],
  true,
);
close(20 * 0.18, 3.6);
close(19 * 0.3, lower[5][3]);
close(lower[5][1] + lower[5][3], 12);
close(upper.reduce((sum, [, , w, h]) => sum + w * h, 0) + 12 * 2, 72);
close(1.6 / 0.9, 16 / 9);
close(3 * 1.6 + 2 * 0.02, 4.84);
close(2 * 0.9 + 0.02, 1.82);
assert(2.25 + 1.82 / 2 < 3.6 - 0.25 && 7 - 3.6 > 1.75 && 2.2 > 1.75);

function draw(top) {
  const W = 1200,
    H = top ? 860 : 1200,
    S = 54,
    X = (x) => 96 + x * S,
    Y = (y) => 136 + (18 - y) * S;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-labelledby="title desc">
<title id="title">Cafeína Studio · ${top ? 'Mezanino e corte da escada' : 'Térreo e circulação'}</title>
<desc id="desc">Estudo cenográfico em metros. Trajeto tracejado para figura de 60 cm. Cotas e coordenadas no guia CS02.</desc>
<style>text{font-family:Friends,Arial,sans-serif} path,rect,circle{vector-effect:non-scaling-stroke}</style>
<rect width="100%" height="100%" fill="${bg}"/>
`;
  const put = (t) => {
    s += t + '\n';
  };
  const text = (x, y, t, size = 16, c = white, anchor = 'start', weight = 400) =>
    put(
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${c}">${t}</text>`,
    );
  const path = (d, c = white, width = 1, dash = 'none') =>
    put(
      `<path d="${d}" fill="none" stroke="${c}" stroke-width="${width}" stroke-dasharray="${dash}"/>`,
    );
  const line = (x, y, a, b, ...args) => path(`M${X(x)} ${Y(y)}L${X(a)} ${Y(b)}`, ...args);
  const box = ([x, y, w, h], fill = surface, stroke = white) =>
    put(
      `<rect x="${X(x)}" y="${Y(y + h)}" width="${w * S}" height="${h * S}" fill="${fill}" stroke="${stroke}"/>`,
    );
  const circle = (x, y, r, c = yellow, fill = 'none') =>
    put(
      `<circle cx="${X(x)}" cy="${Y(y)}" r="${r * S}" fill="${fill}" stroke="${c}" stroke-width="2"/>`,
    );
  const label = (x, y, t, c = white, size = 15) => text(X(x), Y(y) + 5, t, size, c, 'middle', 600);
  const note = (y, t, ...lines) => {
    text(794, y, t, 17, yellow, 'start', 600);
    lines.forEach((v, i) => text(794, y + 30 + i * 24, v, 16, muted));
  };
  text(48, 44, 'CAFEÍNA STUDIO     /     CS02     /     0.2', 16, yellow, 'start', 600);
  text(48, 90, top ? 'Mezanino   +3,60 m' : 'Térreo   ±0,00 m', 34, white, 'start', 800);
  text(1150, 86, 'Cenografia virtual    /    Cotas em metros', 17, muted, 'end');
  const start = top ? 12 : 0;
  for (let x = 0; x <= 12; x++) {
    line(x, start, x, 18, surface);
    text(X(x), 119, x, 14, muted, 'middle');
  }
  for (let y = start; y <= 18; y++) {
    line(0, y, 12, y, surface);
    text(72, Y(y) + 5, y, 14, muted, 'end');
  }
  path(`M96 ${Y(start)}V136H744V${Y(start)}`, white, 3);
  line(0, start, top ? 10.6 : 4, start, white, 3);
  line(top ? 11.8 : 8, start, 12, start, white, 3);
  for (const r of top ? upper : lower) box(r);
  if (top) {
    line(7, 14, 8.2, 14, surface, 4);
    for (const [x, y, w, h, t] of upper) {
      label(x + w / 2, 17.3, t);
      label(x + w / 2, 16.8, w * h + ' m²', muted);
    }
    label(4, 12.45, 'Circulação   ·   24 m²', muted);
    note(
      159,
      '01    /    Planta de 12 × 6',
      'Laje de 72 m² sobre o fundo.',
      'Faixa livre de 2,00 junto à borda.',
      'Guarda de 1,10 com vão de 1,20',
      'no encontro com a escada.',
    );
    note(
      322,
      '02    /    Acessos',
      'Edição e biblioteca abertas.',
      'Porta de áudio 1,20 × 2,20.',
      'Patamar de chegada 1,20 × 1,20.',
    );
  } else {
    line(0, 1, 0, 16, yellow, 4);
    line(0, 12, 10.6, 12, muted, 2, '8 6');
    label(4.2, 11.6, 'Projeção do mezanino', muted);
    for (const [x, y, w, h, t] of lower)
      if (!['Escada', 'Robótica'].includes(t)) label(x + w / 2, y + h / 2, t);
    for (let i = 0; i <= 19; i++) line(10.6, 6.3 + i * 0.3, 11.8, 6.3 + i * 0.3, muted);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 2; j++) box([3.08 + i * 1.62, 17 + j * 0.46, 1.6, 0.4], yellow, bg);

    circle(...base, radius);
    circle(...base, 0.16, yellow, yellow);
    circle(6.45, 8.75, 0.12, white);
    label(6, 10.65, 'Robótica   ·   R 1,35');
    circle(3.65, 5.5, person, white);
    label(5.15, 5.6, 'Figura', muted);
    for (const [x, y, id] of cameras) {
      box([x - 0.5, y - 0.5, 1, 1], surface, yellow);
      label(x, y, id, yellow);
    }
    label(6, -0.5, 'Entrada   ·   4,00');
    note(
      158,
      '01    /    Envoltória de 12 × 18',
      'Piso de 216 m². Pé-direito 7,00.',
      'Entrada 4,00 × 3,00.',
      'Janela para o rio 15,00 × 6,20.',
      'Peitoril a 0,40 do piso.',
    );
    note(
      327,
      '02    /    Fundo',
      'Jardim e cobogó 3,00 × 2,00.',
      'Mesa de trabalho 5,00 × 1,00.',
      'Painel 4,84 × 1,82 em elevação.',
      'Símbolo das telas fora de escala.',
    );
    note(
      496,
      '03    /    Oficina',
      'Mesa 3,00 × 1,50. Altura 0,90.',
      'Círculo de operação do braço.',
      'Base cheia e peça vazada.',
      'Lounge 1,80 × 1,80 à direita.',
    );
    note(
      665,
      '04    /    Frente',
      'Bancada 3,60 × 1,00. Altura 0,92.',
      'Figura de 1,75 com Ø 0,60.',
      'Reservas de câmera de 1,00 × 1,00.',
      'A  Bancada     B  Geral     C  Oficina',
    );
    note(
      834,
      '05    /    Escada',
      'Largura 1,20. Avanço 5,70.',
      'Subida em direção ao fundo.',
      'Patamares de 1,20 × 1,20.',
      'Ver corte na planta do mezanino.',
    );
    note(
      1003,
      '06    /    Circulação',
      'Tracejado amarelo indica o percurso.',
      'Evitar o intervalo de 0,60 entre',
      'a escada e o lounge.',
    );
  }
  for (const route of top ? upstairs : routes)
    path(
      route.map(([x, y], i) => (i ? 'L' : 'M') + X(x) + ' ' + Y(y)).join(' '),
      yellow,
      2.5,
      '8 5',
    );
  circle(...(top ? [7.6, 13] : [2, 8]), person, yellow, surface);
  if (top) {
    text(96, 535, 'Corte longitudinal   /   Escada', 23, white, 'start', 600);

    path('M96 800H708V562H96', white, 2);
    // Corte na mesma escala em ambos os eixos, 34 unidades por metro.
    path('M310.2 800' + 'v-6.12h10.2'.repeat(19) + 'v-6.12H708', yellow, 2);
    path('M504 677.6V686.1H708', white, 2);
    // Figura de 1,75 m junto ao patamar, com a cabeça a 59,5 unidades do chão.
    put(`<circle cx="270" cy="745.5" r="5" fill="${white}"/>`);
    path('M270 751V777M260 771L265 756H275L280 771M263 799L270 776L277 799', white, 3);
    text(172, 772, '1,75 m', 15, muted);
    path('M310.2 762.6L504 640.2', muted, 1.5);
    text(533, 627, 'Guarda 1,10', 15, muted);
    path('M504 640.2H560', muted, 1, '4 4');
    text(794, 568, 'Cobertura   +7,00', 16);
    text(794, 682, 'Piso superior   +3,60', 16);
    text(794, 710, 'Face inferior   +3,35', 16, muted);
    text(794, 804, 'Térreo   ±0,00', 16);
    text(96, 622, '20 espelhos de 0,18', 17);
    text(96, 650, '19 pisos de 0,30', 17);
  }
  return (s + '</svg>\n').replace(/\d+\.\d{5,}/g, (n) => String(+Number(n).toFixed(3)));
}
for (const top of [false, true]) {
  const file = new URL(top ? 'mezanino.svg' : 'terreo.svg', import.meta.url);
  const svg = draw(top);
  if (process.argv.includes('--write')) writeFileSync(file, svg);
  else assert(readFileSync(file, 'utf8') === svg, 'Prancha desatualizada: ' + file.pathname);
}
