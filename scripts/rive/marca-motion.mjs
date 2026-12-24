#!/usr/bin/env node
/**
 * Gera apps/lab/media/marca-motion.riv: o brand motion da Cafeína Dev em Rive, com quatro momentos
 * do símbolo ligados por uma state machine (/lab/branding/#rive-motion). O formato do arquivo e a
 * leitura dos SVGs oficiais ficam em riv.mjs.
 *
 * - abertura (gatilho "abrir"): as peças entram girando como uma íris, encaixam e o raio acende;
 * - espera (booleano "espera"): a energia passa de peça em peça, em loop, com o raio em brasa;
 * - reação ("hover", "pointerX"/"pointerY" e o gatilho "toque"): luz no ponteiro e onda no toque;
 * - conclusão (gatilho "concluir"): descarga com meia-volta, que termina no estado "pronto".
 *
 * O raio ocupa o espaço negativo entre as peças, que já tem a forma dele.
 *
 * Uso: node scripts/rive/marca-motion.mjs [--check | --poster]
 */
import { T, center, createScene, pose, runCli, scale, svgPaths } from './riv.mjs';

// ── Cena ────────────────────────────────────────────────────────────────────────────────────
const W = 480;
const H = 300;
const AMARELO = 0xfffdda0d;
const CREME = 0xfffff4c2;
const BRANCO = 0xffffffff;
const BRASA_FRIA = 0xff4d4206; // raio em espera: o amarelo da marca quase apagado
const BRASA_QUENTE = 0xff9c8508;
const SCALE = 2.6;
const BOLT_SCALE = SCALE * 0.84; // folga igual à que separa as peças

const symbol = svgPaths('simbolo-amarelo.svg');
const raio = svgPaths('raio.svg')[0];
const symbolCenter = center(symbol.flat());

const scene = createScene('Marca', W, H);
const { artboard, add, node, outline, solidFill, glowFill, anim } = scene;
const cubic = (x1, y1, x2, y2) => add(T.CubicEaseInterpolator, { x1, y1, x2, y2 });
const ease = cubic(0.42, 0, 0.58, 1);
const easeOut = cubic(0.16, 1, 0.3, 1);
const spring = cubic(0.34, 1.6, 0.5, 1); // passa do ponto
const turnEase = cubic(0.3, 1.15, 0.5, 1); // meia-volta com um leve excesso

// O Rive desenha primeiro o que vem por último: raio na frente, peças, depois ondas e halos.
// Cada nó recebe as chaves de uma só camada da state machine, então os movimentos se somam.
const stage = node('palco', artboard, { x: W / 2, y: H / 2 });
const gaze = node('olhar', stage);
const lift = node('aproximar', gaze);
const squeeze = node('apertar', lift);
const turn = node('giro', squeeze);

const boltGaze = node('raio-olhar', turn);
const bolt = node('raio', boltGaze);
const boltShape = add(T.Shape, { name: 'raio-forma', parentId: bolt });
outline(boltShape, raio, BOLT_SCALE);
const boltColor = solidFill(boltShape, CREME);

const pieces = symbol.map((verts, k) => {
  const c = center(verts);
  const x = (c[0] - symbolCenter[0]) * SCALE;
  const y = (c[1] - symbolCenter[1]) * SCALE;
  const iris = node(`iris-${k + 1}`, turn); // gira em volta do centro do símbolo
  const piece = node(`peca-${k + 1}`, iris, { x, y });
  const layer = (name) => {
    const shape = add(T.Shape, { name: `${name}-${k + 1}`, parentId: piece });
    outline(shape, verts, SCALE);
    return shape;
  };
  const energy = layer('energia');
  solidFill(energy, CREME);
  const gloss = layer('luz');
  const light = glowFill(gloss, BRANCO, 0.7, 120, 0);
  solidFill(layer('face'), AMARELO);
  return { iris, piece, energy, gloss, light, x, y };
});
// Ordem de leitura em volta do símbolo, em vez da ordem das formas no SVG.
const turnOf = new Map(
  [...pieces]
    .sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))
    .map((piece, order) => [piece, order]),
);

const ring = (name, thickness) => {
  const shape = add(T.Shape, { name, parentId: stage, rotation: Math.PI / 6, opacity: 0 });
  const size = 230;
  add(T.Polygon, {
    parentId: shape,
    pathWidth: size,
    pathHeight: size,
    polygonPoints: 6,
    polygonRadius: size * 0.09,
  });
  const stroke = add(T.Stroke, { parentId: shape, thickness, strokeCap: 1 });
  add(T.SolidColor, { parentId: stroke, colorValue: AMARELO });
  return shape;
};
const rings = [5, 4, 3].map((thickness, k) => ring(`anel-${k + 1}`, thickness));
const touchRing = ring('onda-toque', 4);

const sparks = node('faiscas', stage, { opacity: 0 });
for (let k = 0; k < 12; k++) {
  const angle = (k * Math.PI) / 6;
  const long = k % 2 === 0;
  const shape = add(T.Shape, {
    parentId: sparks,
    x: Math.cos(angle) * 116,
    y: Math.sin(angle) * 116,
    rotation: angle,
  });
  add(T.Rectangle, {
    parentId: shape,
    pathWidth: long ? 24 : 12,
    pathHeight: 4,
    cornerRadius: 2,
  });
  solidFill(shape, long ? AMARELO : CREME);
}

const halo = (name, strength) => {
  const shape = add(T.Shape, { name, parentId: stage, opacity: 0 });
  add(T.Ellipse, { parentId: shape, pathWidth: 300, pathHeight: 300 });
  glowFill(shape, AMARELO, strength, 150);
  return shape;
};
const glow = halo('halo', 0.3);
const hoverGlow = halo('halo-ponteiro', 0.25);
const flash = halo('clarao', 0.9);

// ── Momentos ────────────────────────────────────────────────────────────────────────────────
/** Símbolo pronto. Todo momento começa e termina aqui, e por isso qualquer troca encaixa. */
const REST = [
  [turn, { rotation: 0 }],
  [bolt, { opacity: 1, scaleX: 1, scaleY: 1 }],
  [boltColor, { color: CREME }],
  [glow, { opacity: 0.6 }],
  [flash, { opacity: 0 }],
  [sparks, { opacity: 0, scaleX: 0.5, scaleY: 0.5 }],
  ...rings.map((shape) => [shape, { opacity: 0, scaleX: 0.6, scaleY: 0.6 }]),
  ...pieces.flatMap(({ iris, piece, energy, gloss, x, y }) => [
    [iris, { rotation: 0 }],
    [piece, { x, y, scaleX: 1, scaleY: 1, opacity: 1 }],
    [energy, { opacity: 0 }],
    [gloss, { opacity: 1 }],
  ]),
];
/** Animação de um momento: o que ela não move fica com o valor de repouso, sem sobra da anterior. */
const moment = (name, duration, loop, tracks) => {
  const moved = new Set(tracks.map(([object, prop]) => `${object}.${prop}`));
  const rest = REST.flatMap(([object, values]) => pose(object, values)).filter(
    ([object, prop]) => !moved.has(`${object}.${prop}`),
  );
  return anim(name, duration, loop, [...tracks, ...rest]);
};
const ringWave = (shape, at, length, to) => [
  [
    shape,
    'opacity',
    [
      [0, 0],
      [at, 0],
      [at + 1, 0.9, easeOut],
      [at + length, 0],
    ].slice(at ? 0 : 1),
  ],
  ...scale(
    shape,
    [
      [at, 0.6],
      [at + length, to],
    ],
    easeOut,
  ),
];

const ready = moment('pronto', 1, 0, []);

// Abertura: a íris fecha peça a peça e o encaixe da última acende o raio.
const LIT = 50;
const opening = moment('abertura', 100, 0, [
  ...pieces.flatMap((pc) => {
    const at = 6 + turnOf.get(pc) * 6;
    const enter = (from, to) => [
      [at, from],
      [at + 34, to],
    ];
    return [
      [pc.iris, 'rotation', enter(-2.1, 0), easeOut],
      [pc.piece, 'x', enter(pc.x * 2.3, pc.x), easeOut],
      [pc.piece, 'y', enter(pc.y * 2.3, pc.y), easeOut],
      ...scale(pc.piece, enter(0.5, 1), easeOut),
      [
        pc.piece,
        'opacity',
        [
          [at, 0],
          [at + 10, 1],
        ],
      ],
      [
        pc.energy,
        'opacity',
        [
          [LIT - 2, 0],
          [LIT + 2, 0.75, easeOut],
          [LIT + 34, 0],
        ],
      ],
    ];
  }),
  [
    bolt,
    'opacity',
    [
      [LIT - 4, 0],
      [LIT, 1],
    ],
  ],
  ...scale(
    bolt,
    [
      [LIT - 4, 0.3],
      [LIT + 18, 1],
    ],
    spring,
  ),
  [
    boltColor,
    'color',
    [
      [LIT, BRANCO],
      [LIT + 40, CREME],
    ],
    ease,
  ],
  [
    glow,
    'opacity',
    [
      [LIT - 4, 0],
      [LIT + 10, 0.6],
    ],
  ],
  [
    flash,
    'opacity',
    [
      [LIT - 4, 0],
      [LIT + 1, 0.9, easeOut],
      [LIT + 42, 0],
    ],
  ],
  ...ringWave(rings[0], LIT, 46, 1.4),
]);

// Espera: um passo por peça. As chaves dão a volta no loop, então não há pausa na emenda.
const STEP = 24;
const LOOP = STEP * pieces.length;
const periodic = (offset, value) =>
  Array.from({ length: LOOP / 6 + 1 }, (_, k) => {
    const phase = (((k * 6 - offset) % LOOP) + LOOP) % LOOP;
    return [k * 6, value(phase)];
  });
const swell = (phase) => (phase < STEP * 2 ? Math.sin((phase / (STEP * 2)) * Math.PI) ** 2 : 0);
const breathe = (low, high) =>
  periodic(0, (phase) => low + (high - low) * (0.5 - 0.5 * Math.cos((phase / STEP) * Math.PI)));
const waiting = moment('espera', LOOP, 1, [
  ...pieces.flatMap((pc) => {
    const at = turnOf.get(pc) * STEP;
    const reach = 5 / Math.hypot(pc.x, pc.y);
    return [
      [pc.energy, 'opacity', periodic(at, (phase) => swell(phase) * 0.8)],
      [pc.piece, 'x', periodic(at, (phase) => pc.x * (1 + reach * swell(phase)))],
      [pc.piece, 'y', periodic(at, (phase) => pc.y * (1 + reach * swell(phase)))],
    ];
  }),
  [
    boltColor,
    'color',
    [
      [0, BRASA_FRIA],
      [STEP, BRASA_QUENTE],
      [STEP * 2, BRASA_FRIA],
      [STEP * 3, BRASA_QUENTE],
      [LOOP, BRASA_FRIA],
    ],
    ease,
  ],
  ...scale(bolt, [[0, 0.92]]),
  [glow, 'opacity', breathe(0.25, 0.45)],
]);

// Conclusão: recolhe, descarrega e dá meia-volta. O fim é o começo do estado pronto.
const FIRE = 12;
const closing = moment('conclusao', 96, 0, [
  [
    turn,
    'rotation',
    [
      // O símbolo tem simetria de 180°: o corte de meia-volta some no clarão, e o giro termina
      // no ângulo de repouso.
      [0, 0, ease],
      [FIRE - 1, -0.14, 'hold'],
      [FIRE, -0.14 - Math.PI, turnEase],
      [FIRE + 52, 0],
    ],
  ],
  ...pieces.flatMap((pc) => {
    const travel = (value) => [
      [0, value, ease],
      [FIRE, value * 0.95, easeOut],
      [FIRE + 14, value * 1.38, ease],
      [FIRE + 24, value * 1.32, spring],
      [FIRE + 58, value],
    ];
    return [
      [pc.piece, 'x', travel(pc.x)],
      [pc.piece, 'y', travel(pc.y)],
      [
        pc.energy,
        'opacity',
        [
          [FIRE - 5, 0],
          [FIRE - 1, 1],
          [FIRE + 4, 1, easeOut],
          [FIRE + 46, 0],
        ],
      ],
      // A luz do ponteiro some durante a meia-volta: ela giraria junto com as peças.
      [
        pc.gloss,
        'opacity',
        [
          [0, 1],
          [FIRE, 0],
          [FIRE + 34, 0],
          [FIRE + 60, 1],
        ],
      ],
    ];
  }),
  ...scale(bolt, [
    [0, 1, ease],
    [FIRE, 0.78, easeOut],
    [FIRE + 10, 1.35, spring],
    [FIRE + 44, 1],
  ]),
  [
    boltColor,
    'color',
    [
      [0, CREME],
      [FIRE, BRANCO],
      [FIRE + 30, BRANCO],
      [96, CREME],
    ],
  ],
  [
    flash,
    'opacity',
    [
      [FIRE - 2, 0],
      [FIRE + 1, 1, easeOut],
      [FIRE + 50, 0],
    ],
  ],
  [
    sparks,
    'opacity',
    [
      [FIRE, 0],
      [FIRE + 1, 1],
      [FIRE + 20, 1, easeOut],
      [FIRE + 52, 0],
    ],
  ],
  ...scale(
    sparks,
    [
      [FIRE, 0.5],
      [FIRE + 52, 1.7],
    ],
    easeOut,
  ),
  ...rings.flatMap((shape, k) => ringWave(shape, FIRE + k * 8, 54, 1.8 - k * 0.2)),
]);

// ── Reação ──────────────────────────────────────────────────────────────────────────────────
const near = (name, from, to) => {
  const span = (a, b) => [
    [0, a + (b - a) * from],
    [18, a + (b - a) * to],
  ];
  return anim(name, 18, 0, [
    ...scale(lift, span(1, 1.06), easeOut),
    [hoverGlow, 'opacity', span(0, 1), easeOut],
    ...pieces.map((pc) => [pc.light, 'gradientOpacity', span(0, 1), easeOut]),
  ]);
};
const leave = near('afastar', 1, 0);
const approach = near('aproximar', 0, 1);

const gazePose = (axis, sign) => {
  const half = axis === 'x' ? W / 2 : H / 2;
  const [start, end] = axis === 'x' ? ['startX', 'endX'] : ['startY', 'endY'];
  return anim(`olhar-${axis}${sign < 0 ? '-' : '+'}`, 1, 0, [
    ...pose(gaze, { [axis]: sign * 9 }),
    ...pose(boltGaze, { [axis]: sign * 3 }),
    ...pieces.flatMap((pc) => {
      const light = sign * half * 0.75 - pc[axis];
      return pose(pc.light, { [start]: light, [end]: light + (axis === 'x' ? 120 : 0) });
    }),
  ]);
};
const gazes = ['x', 'y'].map((axis) => [gazePose(axis, -1), gazePose(axis, 1)]);

const calm = anim('calmo', 1, 0, [
  ...pose(squeeze, { scaleX: 1, scaleY: 1 }),
  ...pose(touchRing, { opacity: 0 }),
]);
const touch = anim('toque', 44, 0, [
  ...scale(squeeze, [
    [0, 1, easeOut],
    [7, 0.9, spring],
    [40, 1],
  ]),
  ...ringWave(touchRing, 0, 42, 1.35),
]);

// ── State machine ───────────────────────────────────────────────────────────────────────────
const data = scene.build('Momentos', ({ input, layer, state, when, fired, finished, gaze }) => {
  input(T.StateMachineTrigger, 'abrir');
  input(T.StateMachineBool, 'espera');
  input(T.StateMachineTrigger, 'concluir');
  input(T.StateMachineTrigger, 'toque');
  input(T.StateMachineBool, 'hover');
  input(T.StateMachineNumber, 'pointerX');
  input(T.StateMachineNumber, 'pointerY');

  // 3 pronto, 4 abertura, 5 espera, 6 conclusão. Abrir e concluir valem a partir de qualquer um.
  layer('Momento', () => {
    fired(6, 'concluir', 120);
    fired(4, 'abrir', 180);
  });
  state(ready);
  when(5, 'espera', true, 300);
  state(opening);
  finished(3);
  state(waiting);
  when(3, 'espera', false, 300);
  state(closing);
  finished(3);

  layer('Ponteiro');
  state(leave);
  when(4, 'hover', true, 120);
  state(approach);
  when(3, 'hover', false, 120);

  ['pointerX', 'pointerY'].forEach((name, k) => gaze(name, gazes[k]));

  // Dois estados iguais (4 e 5), para um toque rápido recomeçar a onda.
  layer('Toque');
  state(calm);
  fired(4, 'toque', 0);
  state(touch);
  fired(5, 'toque', 60);
  finished(3);
  state(touch);
  fired(4, 'toque', 60);
  finished(3);
});

await runCli({
  name: 'marca-motion',
  data,
  scene,
  width: W,
  height: H,
  stateMachine: 'Momentos',
  inputs: { pointerX: 0, pointerY: 0 },
});
