#!/usr/bin/env node
/**
 * Gera apps/lab/media/marca-motion.riv: a abertura da marca Cafeína Dev em Rive
 * (/lab/branding/#rive-motion). O formato do arquivo e a leitura dos SVGs oficiais ficam em riv.mjs.
 *
 * A state machine "Abertura" tem um gatilho, "tocar", e uma sequência de quatro passos:
 *
 * 1. o raio aparece, desenhado pelo próprio contorno;
 * 2. pulsa três vezes, cada vez mais rápido, com arcos elétricos nas pontas;
 * 3. reage: encolhe, estica e some numa descarga;
 * 4. o símbolo oficial surge em volta do vazio que tem a forma do raio, vai para o lugar dele e o
 *    nome entra. O último quadro é o logotipo horizontal, sem nada por cima.
 *
 * Uso: node scripts/rive/marca-motion.mjs [--check | --poster]
 */
import { T, alpha, center, createScene, pose, runCli, scale, svgPaths, svgShapes } from './riv.mjs';

// ── Cena ────────────────────────────────────────────────────────────────────────────────────
const W = 480;
const H = 300;
const AMARELO = 0xfffdda0d;
const CREME = 0xfffff4c2;
const BRANCO = 0xffffffff;
const LOGO_WIDTH = 400;
const BIG = 3.2; // símbolo no centro, antes de ir para o lugar dele no logotipo

const shapes = svgShapes('horizontal-principal.svg');
const all = shapes.flatMap(({ contours }) => contours.flat());
const xs = all.map((v) => v.p[0]);
const logoCenter = center(all);
const SCALE = LOGO_WIDTH / (Math.max(...xs) - Math.min(...xs));
const symbol = shapes.slice(0, 4).map(({ contours }) => contours[0]);
const symbolCenter = center(symbol.flat());
const toStage = (point) => point.map((v, axis) => (v - logoCenter[axis]) * SCALE);

// O raio tem o tamanho do vazio do símbolo grande, com a folga que separa as peças.
const raio = svgPaths('raio.svg')[0];
const width = (verts) =>
  Math.max(...verts.map((v) => v.p[0])) - Math.min(...verts.map((v) => v.p[0]));
const BOLT_SCALE =
  SCALE * BIG * 0.84 * (width(symbol.flat()) / width(svgPaths('simbolo-amarelo.svg').flat()));

const scene = createScene('Marca', W, H);
const { artboard, add, node, outline, solidFill, glowFill, anim } = scene;
const cubic = (x1, y1, x2, y2) => add(T.CubicEaseInterpolator, { x1, y1, x2, y2 });
const ease = cubic(0.42, 0, 0.58, 1);
const easeOut = cubic(0.16, 1, 0.3, 1);
const easeIn = cubic(0.6, 0, 0.9, 0.5);
const travel = cubic(0.7, 0, 0.15, 1);
const spring = cubic(0.34, 1.5, 0.5, 1); // passa do ponto

// O Rive desenha primeiro o que vem por último: arcos na frente, depois raio, símbolo, letras,
// descarga e halos.
const stage = node('palco', artboard, { x: W / 2, y: H / 2 });
const line = (parent, points, thickness, color) => {
  const shape = add(T.Shape, { parentId: parent });
  const path = add(T.PointsPath, { parentId: shape, isClosed: false });
  for (const [vertexX, vertexY] of points) {
    add(T.StraightVertex, { parentId: path, vertexX, vertexY });
  }
  const stroke = (size, colorValue) =>
    add(T.SolidColor, {
      parentId: add(T.Stroke, { parentId: shape, thickness: size, strokeCap: 1 }),
      colorValue,
    });
  stroke(thickness * 3.5, alpha(AMARELO, 0.28));
  stroke(thickness, color);
};

// Sorteio com semente fixa: o arquivo sai igual em toda execução.
let seed = 7;
const random = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
const raioCenter = center(raio);
const boltPoints = raio.map((v) => v.p.map((p, axis) => (p - raioCenter[axis]) * BOLT_SCALE));
/** As quatro pontas do raio: cima, direita, baixo e esquerda. */
const tips = [
  [1, -1],
  [0, 1],
  [1, 1],
  [0, -1],
].map(([axis, sign]) =>
  boltPoints.reduce((best, p) => (p[axis] * sign > best[axis] * sign ? p : best)),
);
/** Faísca quebrada que sai de `from` no ângulo dado e afina até a ponta. */
const jagged = ([x, y], angle, length, steps = 6) =>
  Array.from({ length: steps + 1 }, (_, k) => {
    const along = (k / steps) * length;
    const side = k === 0 ? 0 : (random() - 0.5) * length * 0.36;
    return [
      x + Math.cos(angle) * along - Math.sin(angle) * side,
      y + Math.sin(angle) * along + Math.cos(angle) * side,
    ];
  });
const arcs = Array.from({ length: 6 }, (_, k) => {
  const group = node(`arcos-${k + 1}`, stage, { opacity: 0 });
  // Metade dos grupos usa as pontas de cima e de baixo, e a outra metade, as dos lados.
  for (const tip of tips.filter((_, t) => t % 2 === k % 2)) {
    const angle = Math.atan2(tip[1], tip[0]) + (random() - 0.5) * 1.1;
    const points = jagged(tip, angle, 34 + random() * 26);
    line(group, points, 1.8, CREME);
    line(group, jagged(points[3], angle + (random() < 0.5 ? -0.8 : 0.8), 18, 4), 1.2, CREME);
  }
  return group;
});
const tremble = node('tremor', stage);
const bolt = node('raio', tremble, { opacity: 0 });
const trace = add(T.Shape, { name: 'raio-traco', parentId: bolt });
outline(trace, raio, BOLT_SCALE);
const traceStroke = add(T.Stroke, { parentId: trace, thickness: 2.4, strokeCap: 1 });
add(T.SolidColor, { parentId: traceStroke, colorValue: BRANCO });
const traceTrim = add(T.TrimPath, {
  parentId: traceStroke,
  trimStart: 0,
  trimEnd: 0,
  trimMode: 1,
});
const boltFace = add(T.Shape, { name: 'raio-forma', parentId: bolt, opacity: 0 });
outline(boltFace, raio, BOLT_SCALE);
const boltColor = solidFill(boltFace, AMARELO);

const [homeX, homeY] = toStage(symbolCenter);
const mark = node('simbolo', stage, { x: homeX, y: homeY });
const pieces = symbol.map((verts, k) => {
  const c = center(verts);
  const x = (c[0] - symbolCenter[0]) * SCALE;
  const y = (c[1] - symbolCenter[1]) * SCALE;
  const piece = node(`peca-${k + 1}`, mark, { x, y });
  const energy = add(T.Shape, { name: `energia-${k + 1}`, parentId: piece, opacity: 0 });
  outline(energy, verts, SCALE);
  solidFill(energy, BRANCO);
  const face = add(T.Shape, { name: `face-${k + 1}`, parentId: piece });
  outline(face, verts, SCALE);
  solidFill(face, AMARELO);
  return { piece, energy, x, y };
});

// Letras: o acento do "í" e os pés dos "a" são formas à parte no SVG e andam com a letra vizinha.
const middle = (shape) => center(shape.contours.flat());
const [glyphs, details] = [shapes.slice(4, 14), shapes.slice(14)];
const letters = glyphs.map((glyph, k) => {
  const c = middle(glyph);
  const [x, y] = toStage(c);
  const letter = node(`letra-${k + 1}`, stage, { x, y });
  const near = details.filter(
    (detail) =>
      glyphs.reduce((best, other) => {
        const distance = (shape) => Math.abs(middle(shape)[0] - middle(detail)[0]);
        return distance(other) < distance(best) ? other : best;
      }) === glyph,
  );
  // Letras brancas sobre fundo escuro, como nas versões em SVG da mesma página; "dev" em amarelo.
  for (const { fill, contours } of [glyph, ...near]) {
    const shape = add(T.Shape, { parentId: letter });
    for (const contour of contours) outline(shape, contour, SCALE, c);
    solidFill(shape, fill === '#fdda0d' ? AMARELO : BRANCO);
  }
  return { letter, x };
});

const discharge = [0, 1].map((k) => {
  const group = node(`descarga-${k + 1}`, stage, { opacity: 0 });
  for (let ray = 0; ray < 7; ray++) {
    const angle = ((ray + k / 2) / 7) * Math.PI * 2 + (random() - 0.5) * 0.3;
    // A primeira leva sai do raio; a segunda, da borda do símbolo que acabou de surgir.
    const radius = k ? 84 : 16;
    const from = [Math.cos(angle) * radius, Math.sin(angle) * radius];
    line(group, jagged(from, angle, (k ? 40 : 90) + random() * 45, 8 - k * 3), 2, CREME);
  }
  return group;
});

const halo = (name, strength, size) => {
  const shape = add(T.Shape, { name, parentId: stage, opacity: 0 });
  add(T.Ellipse, { parentId: shape, pathWidth: size, pathHeight: size });
  glowFill(shape, AMARELO, strength, size / 2);
  return shape;
};
const glow = halo('halo', 0.42, 260);
const flash = halo('clarao', 0.85, 420);

// ── Sequência ───────────────────────────────────────────────────────────────────────────────
/** Logotipo pronto: é o repouso e também o último quadro da sequência. */
const REST = [
  ...[...arcs, ...discharge].map((group) => [group, { opacity: 0 }]),
  [tremble, { x: 0, y: 0 }],
  [bolt, { opacity: 0, scaleX: 1, scaleY: 1 }],
  [traceTrim, { trimStart: 0, trimEnd: 0 }],
  [boltFace, { opacity: 0 }],
  [boltColor, { color: AMARELO }],
  [glow, { opacity: 0, scaleX: 1, scaleY: 1 }],
  [flash, { opacity: 0, scaleX: 1, scaleY: 1 }],
  [mark, { x: homeX, y: homeY, scaleX: 1, scaleY: 1 }],
  ...pieces.flatMap(({ piece, energy, x, y }) => [
    [piece, { x, y, opacity: 1 }],
    [energy, { opacity: 0 }],
  ]),
  ...letters.map(({ letter, x }) => [letter, { x, opacity: 1 }]),
];
const ready = anim(
  'pronto',
  1,
  0,
  REST.flatMap(([object, values]) => pose(object, values)),
);

const DRAW = 12; // o contorno começa
const LIT = 34; // o raio acende
const BEATS = [58, 86, 108]; // pulsos, cada vez mais perto
const REACT = 124; // o raio encolhe
const BURST = 136; // estica e descarrega
const GONE = 143;
const HOME = 176; // o símbolo sai do centro
const NAME = 192; // a primeira letra
const END = 246;

/** Liga e desliga em corte seco: [quadro, valor] vira degrau. */
const steps = (frames) => frames.map(([frame, value]) => [frame, value, 'hold']);
/** Na repetição, o logotipo some parado no lugar: só depois as formas vão para o ponto de partida. */
const after = (home, frames) => [[0, home, 'hold'], [DRAW, frames[0][1], 'hold'], ...frames];
const flicker = arcs.map((group, k) => {
  const frames = [[0, 0]];
  BEATS.forEach((beat, b) => {
    // Cada pulso solta dois grupos, um depois do outro, com duas piscadas curtas.
    const turn = k - b * 2;
    if (turn !== 0 && turn !== 1) return;
    const at = beat + turn * 4;
    frames.push([at, 1], [at + 4, 0], [at + 6, 0.7], [at + 10, 0]);
  });
  return [group, 'opacity', steps(frames)];
});
const beatScale = (rest, peak) => [
  ...BEATS.flatMap((beat, k) => [
    [beat - 4, rest, easeOut],
    [beat, rest + (peak - rest) * (0.6 + k * 0.2), ease],
    [beat + 14, rest, ease],
  ]),
];
const shake = (from, to, amplitude, phase) =>
  Array.from({ length: (to - from) / 2 + 1 }, (_, k) => {
    const t = (k * 2) / (to - from);
    return [from + k * 2, t === 1 ? 0 : Math.sin(k * 2.4 + phase) * amplitude * t];
  });

const sequence = anim('sequencia', END, 0, [
  // 1. Aparece: a luz corre o contorno e o corpo acende.
  [
    bolt,
    'opacity',
    steps([
      [0, 0],
      [DRAW, 1],
      [GONE, 0],
    ]),
  ],
  [
    traceTrim,
    'trimEnd',
    [
      [DRAW, 0],
      [LIT, 1],
    ],
    ease,
  ],
  [
    traceTrim,
    'trimStart',
    [
      [LIT, 0],
      [LIT + 16, 1],
    ],
    ease,
  ],
  [
    boltFace,
    'opacity',
    [
      [LIT - 6, 0],
      [LIT, 1],
    ],
  ],
  // 2. Pulsa, com arcos nas pontas. 3. Encolhe, estica e some.
  [
    boltColor,
    'color',
    [
      [LIT, BRANCO],
      [LIT + 16, AMARELO],
      ...BEATS.flatMap((beat) => [
        [beat - 2, AMARELO],
        [beat, CREME],
        [beat + 14, AMARELO],
      ]),
      [REACT, AMARELO],
      [BURST, BRANCO],
    ],
  ],
  ...flicker,
  [
    bolt,
    'scaleX',
    [[0, 1], ...beatScale(1, 1.1), [REACT, 1, ease], [BURST - 3, 0.8, easeIn], [GONE, 0.02]],
  ],
  [
    bolt,
    'scaleY',
    [[0, 1], ...beatScale(1, 1.1), [REACT, 1, ease], [BURST - 3, 0.8, easeIn], [GONE, 1.9]],
  ],
  [tremble, 'x', shake(REACT - 4, BURST, 4, 0)],
  [tremble, 'y', shake(REACT - 4, BURST, 3, 1.7)],
  [
    glow,
    'opacity',
    [
      [LIT - 6, 0],
      [LIT + 4, 0.7, ease],
      ...BEATS.flatMap((beat) => [
        [beat - 4, 0.5, easeOut],
        [beat, 1, ease],
        [beat + 14, 0.5, ease],
      ]),
      [REACT, 0.5, ease],
      [BURST, 1, easeOut],
      [GONE + 24, 0],
    ],
  ],
  ...scale(glow, [[0, 1], ...beatScale(1, 1.25), [REACT, 1]]),
  [
    flash,
    'opacity',
    [
      [BURST, 0],
      [GONE - 2, 1, easeOut],
      [GONE + 34, 0],
    ],
  ],
  ...scale(
    flash,
    [
      [BURST, 0.4],
      [GONE + 10, 1],
    ],
    easeOut,
  ),
  ...discharge.map((group, k) => [
    group,
    'opacity',
    steps(
      k
        ? [
            [0, 0],
            [GONE + 4, 1],
            [GONE + 9, 0],
            [GONE + 12, 0.6],
            [GONE + 16, 0],
          ]
        : [
            [0, 0],
            [GONE - 3, 1],
            [GONE + 3, 0],
          ],
    ),
  ]),
  // 4. O símbolo surge da descarga, em volta do vazio do raio, e vai para o logotipo.
  ...pieces.flatMap((pc) => {
    const from = (value) =>
      after(value, [
        [GONE - 2, value * 0.45],
        [GONE + 22, value],
      ]);
    return [
      [pc.piece, 'x', from(pc.x), spring],
      [pc.piece, 'y', from(pc.y), spring],
      [
        pc.piece,
        'opacity',
        [
          [0, 0],
          [GONE - 2, 0],
          [GONE + 3, 1],
        ],
      ],
      [
        pc.energy,
        'opacity',
        [
          [GONE - 2, 1],
          [GONE + 3, 1, easeOut],
          [GONE + 30, 0],
        ],
      ],
    ];
  }),
  [
    mark,
    'x',
    after(homeX, [
      [HOME, 0],
      [HOME + 36, homeX],
    ]),
    travel,
  ],
  [
    mark,
    'y',
    after(homeY, [
      [HOME, 0],
      [HOME + 36, homeY],
    ]),
    travel,
  ],
  ...scale(
    mark,
    after(1, [
      [GONE - 2, BIG * 0.8, easeOut],
      [GONE + 22, BIG, travel],
      [HOME, BIG, travel],
      [HOME + 36, 1],
    ]),
    travel,
  ),
  ...letters.flatMap(({ letter, x }, k) => {
    const at = NAME + k * 3;
    return [
      [
        letter,
        'x',
        after(x, [
          [at, x - 26],
          [at + 26, x],
        ]),
        easeOut,
      ],
      [
        letter,
        'opacity',
        [
          [0, 0],
          [at, 0],
          [at + 12, 1],
        ],
      ],
    ];
  }),
]);

// ── State machine ───────────────────────────────────────────────────────────────────────────
const data = scene.build('Abertura', ({ input, layer, state, fired, finished }) => {
  input(T.StateMachineTrigger, 'tocar');
  // Dois estados iguais (4 e 5), para o gatilho recomeçar a sequência no meio dela.
  layer('Sequencia');
  state(ready);
  fired(4, 'tocar', 180);
  state(sequence);
  fired(5, 'tocar', 120);
  finished(3);
  state(sequence);
  fired(4, 'tocar', 120);
  finished(3);
});

await runCli({
  name: 'marca-motion',
  data,
  scene,
  width: W,
  height: H,
  stateMachine: 'Abertura',
  inputs: {},
});
