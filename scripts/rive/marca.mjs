#!/usr/bin/env node
/**
 * Gera apps/lab/media/marca.riv: o símbolo da Cafeína Dev em Rive, com uma state machine
 * interativa (#66). O formato do arquivo e a leitura dos SVGs oficiais ficam em riv.mjs. Um .riv
 * feito no editor do Rive pode substituir este arquivo, desde que mantenha o artboard "Marca", a
 * state machine "Interacao" e as entradas "hover" e "pulse". As outras entradas são opcionais:
 * "idle" (flutuação), "press" (carga ao segurar), "burst" (descarga) e "pointerX"/"pointerY"
 * (olhar, espessura e luz, de -100 a 100).
 *
 * Uso: node scripts/rive/marca.mjs [--check | --poster]
 *   --check   falha se o .riv versionado não for o que o gerador escreve (build e doctor).
 *   --poster  renderiza no Chromium, com o runtime do Rive, o estado final do destaque e grava
 *             marca-poster.webp (pôster sem JavaScript e com movimento reduzido).
 */
import { T, alpha, center, createScene, pose, runCli, scale, svgPaths } from './riv.mjs';

// ── Cena ────────────────────────────────────────────────────────────────────────────────────
const W = 480;
const H = 320;
const AMARELO = 0xfffdda0d;
const LATERAL = 0xff8f7900; // espessura das peças: o amarelo da marca na sombra
const CREME = 0xfffff4c2;
const BRANCO = 0xffffffff;
const SCALE = 2.8;
const SPREAD = 1.24; // quanto as peças se afastam no destaque
const LAYERS = 6; // cópias empilhadas que formam a espessura
const LAYER_STEP = 1.6; // deslocamento de cada cópia com o ponteiro na borda
/** Ponteiro do pôster (movimento reduzido e sem JavaScript); o Lab parte da mesma pose. */
const POSE = [-45, -55];

const symbol = svgPaths('simbolo-amarelo.svg');
const raio = svgPaths('raio.svg')[0];
const symbolCenter = center(symbol.flat());

const scene = createScene('Marca', W, H);
const { artboard, add, node, outline, solidFill, glowFill, anim } = scene;
const ease = add(T.CubicEaseInterpolator, { x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
const easeOut = add(T.CubicEaseInterpolator, { x1: 0.16, y1: 1, x2: 0.3, y2: 1 });
const easeIn = add(T.CubicEaseInterpolator, { x1: 0.5, y1: 0, x2: 0.9, y2: 0.6 });
const spring = add(T.CubicEaseInterpolator, { x1: 0.34, y1: 1.7, x2: 0.5, y2: 1 }); // passa do ponto

// O Rive desenha primeiro o que vem por último na hierarquia: o raio entra antes das peças para
// ficar na frente delas, e anéis, faíscas e halo entram por último para ficar atrás de tudo.
// Cada nó recebe as chaves de uma só camada da state machine, então os movimentos se somam.
const stage = node('palco', artboard, { x: W / 2, y: H / 2 });
const gaze = node('olhar', stage);
const squeeze = node('pressao', gaze);
const recoil = node('recuo', squeeze);
const mark = node('simbolo', recoil);

const boltGaze = node('raio-olhar', mark);
const boltCharge = node('raio-carga', boltGaze);
const bolt = node('raio', boltCharge, { scaleX: 0.4, scaleY: 0.4, opacity: 0 });
const boltShape = add(T.Shape, { name: 'raio-forma', parentId: bolt });
outline(boltShape, raio, SCALE * 0.84);
const boltColor = solidFill(boltShape, CREME);
const boltGlow = add(T.Shape, { name: 'raio-brilho', parentId: bolt });
add(T.Ellipse, { parentId: boltGlow, pathWidth: 150, pathHeight: 150 });
glowFill(boltGlow, CREME, 0.5, 75);

const pieces = symbol.map((verts, k) => {
  const c = center(verts);
  const x = (c[0] - symbolCenter[0]) * SCALE;
  const y = (c[1] - symbolCenter[1]) * SCALE;
  const open = node(`peca-${k + 1}`, mark, { x: x * SPREAD, y: y * SPREAD });
  const burst = node(`voo-${k + 1}`, open);
  const face = add(T.Shape, { name: `face-${k + 1}`, parentId: burst });
  outline(face, verts, SCALE);
  solidFill(face, AMARELO);
  const light = glowFill(face, BRANCO, 0.75, 130);
  const sides = Array.from({ length: LAYERS }, () => {
    const side = add(T.Shape, { parentId: burst });
    outline(side, verts, SCALE);
    solidFill(side, LATERAL);
    return side;
  });
  return { open, burst, light, sides, x, y };
});

const hexagon = (name, parentId, size, thickness, props) => {
  const shape = add(T.Shape, { name, parentId, rotation: Math.PI / 6, ...props });
  add(T.Polygon, {
    parentId: shape,
    pathWidth: size,
    pathHeight: size,
    polygonPoints: 6,
    polygonRadius: size * 0.09,
  });
  const stroke = add(T.Stroke, { parentId: shape, thickness, strokeCap: 1 });
  add(T.SolidColor, { parentId: stroke, colorValue: AMARELO });
  return { shape, stroke };
};
const meter = hexagon('medidor', squeeze, 330, 5, { opacity: 0 });
const meterTrim = add(T.TrimPath, {
  parentId: meter.stroke,
  trimStart: 0,
  trimEnd: 0,
  trimMode: 1,
});
const rings = [0, 1, 2].map((k) => hexagon(`anel-${k + 1}`, stage, 250, 6 - k, { opacity: 0 }));

// Faíscas: dois grupos de seis traços, apontando para as pontas e para os lados do hexágono.
const sparks = [0, 1].map((group) => {
  const parent = node(`faiscas-${group + 1}`, stage, { opacity: 0 });
  for (let k = 0; k < 6; k++) {
    const angle = ((k + group / 2) * Math.PI) / 3;
    const shape = add(T.Shape, {
      parentId: parent,
      x: Math.cos(angle) * 120,
      y: Math.sin(angle) * 120,
      rotation: angle,
    });
    add(T.Rectangle, {
      parentId: shape,
      pathWidth: group ? 14 : 26,
      pathHeight: 5,
      cornerRadius: 2.5,
    });
    solidFill(shape, group ? CREME : AMARELO);
  }
  return parent;
});

const halo = (name, strength) => {
  const shape = add(T.Shape, { name, parentId: stage, opacity: 0 });
  add(T.Ellipse, { parentId: shape, pathWidth: 320, pathHeight: 320 });
  glowFill(shape, AMARELO, strength, 160);
  return shape;
};
const hoverHalo = halo('halo-destaque', 0.22);
const chargeHalo = halo('halo-carga', 0.5);
const flash = halo('clarao', 0.9);

// ── Animações ───────────────────────────────────────────────────────────────────────────────

// Flutuação (entrada idle): único movimento contínuo do arquivo.
const still = anim('parado', 1, 0, pose(mark, { y: 0, rotation: 0 }));
const floating = anim('repouso', 240, 1, [
  [
    mark,
    'y',
    [
      [0, 0],
      [60, -5],
      [180, 5],
      [240, 0],
    ],
    ease,
  ],
  [
    mark,
    'rotation',
    [
      [0, 0],
      [60, 0.025],
      [180, -0.025],
      [240, 0],
    ],
    ease,
  ],
]);

// Destaque: as peças abrem em sequência, passam do ponto e assentam; o raio acende no meio.
const DELAY = 4;
const opening = (name, from, to, length, interp) => {
  const span = (k, a, b) => [
    [k * DELAY, a],
    [k * DELAY + length, b],
  ];
  // Ordem de leitura em volta do símbolo, em vez da ordem das formas no SVG.
  const order = pieces
    .map((pc, k) => ({ k, angle: Math.atan2(pc.y, pc.x) }))
    .sort((a, b) => a.angle - b.angle)
    .map(({ k }) => k);
  const spread = (open) => 1 + (SPREAD - 1) * open;
  const boltAt = to ? 2 : 0;
  return anim(name, DELAY * 3 + length, 0, [
    ...order.flatMap((k, turn) => {
      const pc = pieces[k];
      return [
        [pc.open, 'x', span(turn, pc.x * spread(from), pc.x * spread(to)), interp],
        [pc.open, 'y', span(turn, pc.y * spread(from), pc.y * spread(to)), interp],
        [pc.light, 'gradientOpacity', span(turn, from, to), easeOut],
      ];
    }),
    [bolt, 'opacity', span(boltAt, from, to), easeOut],
    ...scale(bolt, span(boltAt, from ? 1 : 0.4, to ? 1 : 0.4), interp),
    [hoverHalo, 'opacity', span(0, from, to), easeOut],
  ]);
};
const open = opening('destaque', 0, 1, 26, spring);
const close = opening('recolher', 1, 0, 22, easeOut);

// Olhar: poses nas pontas de cada eixo, misturadas pela posição do ponteiro. A espessura cresce
// para o lado oposto e a luz da face fica sob o ponteiro.
const gazePose = (axis, sign) => {
  const half = axis === 'x' ? W / 2 : H / 2;
  const [start, end] = axis === 'x' ? ['startX', 'endX'] : ['startY', 'endY'];
  return anim(`olhar-${axis}${sign < 0 ? '-' : '+'}`, 1, 0, [
    ...pose(gaze, { [axis]: sign * 7, ...(axis === 'x' ? { rotation: sign * 0.03 } : {}) }),
    ...pose(boltGaze, { [axis]: sign * 7 }),
    ...pieces.flatMap((pc) => {
      const light = sign * half * 0.75 - pc[axis] * SPREAD;
      return [
        ...pose(pc.light, { [start]: light, [end]: light + (axis === 'x' ? 130 : 0) }),
        ...pc.sides.flatMap((side, k) => pose(side, { [axis]: -sign * LAYER_STEP * (k + 1) })),
      ];
    }),
  ]);
};
const gazes = ['x', 'y'].map((axis) => [gazePose(axis, -1), gazePose(axis, 1)]);

// Carga (entrada press): o contorno se completa em CHARGE quadros. apps/lab/rive-mark.ts usa a
// mesma duração (CHARGE_MS) para escolher entre pulso e descarga ao soltar.
const CHARGE = 66;
const shake = (length, amplitude) => {
  const frames = (phase) =>
    Array.from({ length: length / 3 + 1 }, (_, k) => [
      k * 3,
      k * 3 === length && amplitude(1) === amplitude(0)
        ? Math.sin(phase) * amplitude(0)
        : Math.sin(k * 2.4 + phase) * amplitude((k * 3) / length),
    ]);
  return [
    [boltCharge, 'x', frames(0)],
    [boltCharge, 'y', frames(1.7)],
  ];
};
const empty = anim('vazio', 1, 0, [
  ...pose(meterTrim, { trimEnd: 0 }),
  ...pose(meter.shape, { opacity: 0 }),
  ...pose(squeeze, { scaleX: 1, scaleY: 1 }),
  ...pose(boltCharge, { x: 0, y: 0, scaleX: 1, scaleY: 1 }),
  ...pose(chargeHalo, { opacity: 0 }),
]);
const ramp = (from, to) => [
  [0, from],
  [CHARGE, to],
];
const charging = anim('carregando', CHARGE, 0, [
  [meterTrim, 'trimEnd', ramp(0, 1)],
  [
    meter.shape,
    'opacity',
    [
      [6, 0],
      [16, 1],
    ],
  ],
  ...scale(squeeze, ramp(1, 0.88), easeOut),
  ...scale(boltCharge, ramp(1, 1.25), easeIn),
  [chargeHalo, 'opacity', ramp(0, 0.8), easeIn],
  ...shake(CHARGE, (t) => 2.4 * t * t),
]);
const full = anim('carregado', 24, 1, [
  ...pose(meterTrim, { trimEnd: 1 }),
  ...pose(meter.shape, { opacity: 1 }),
  ...pose(squeeze, { scaleX: 0.88, scaleY: 0.88 }),
  ...pose(boltCharge, { scaleX: 1.25, scaleY: 1.25 }),
  [
    chargeHalo,
    'opacity',
    [
      [0, 0.8],
      [12, 1],
      [24, 0.8],
    ],
    ease,
  ],
  ...shake(24, () => 2.4),
]);

// Pulso e descarga. O estado calmo desfaz tudo o que os dois animam.
const calm = anim('calmo', 1, 0, [
  ...rings.flatMap(({ shape }) => pose(shape, { opacity: 0 })),
  ...sparks.flatMap((group) => pose(group, { opacity: 0 })),
  ...pose(flash, { opacity: 0 }),
  ...pose(recoil, { scaleX: 1, scaleY: 1 }),
  ...pieces.flatMap((pc) => pose(pc.burst, { x: 0, y: 0, rotation: 0 })),
  ...pose(boltColor, { color: CREME }),
]);
const ringWave = ({ shape }, at, length, to) => [
  [
    shape,
    'opacity',
    [
      [Math.max(at - 1, 0), at ? 0 : 0.9],
      [at, 0.9],
      [at + length, 0],
    ].slice(at ? 0 : 1),
    easeOut,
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
const whiten = (length) => [
  boltColor,
  'color',
  [
    [0, BRANCO],
    [length, CREME],
  ],
  ease,
];
const pulse = anim('pulso', 48, 0, [
  ...ringWave(rings[0], 0, 46, 1.35),
  ...scale(
    recoil,
    [
      [0, 1, easeOut],
      [7, 0.92, spring],
      [40, 1],
    ],
    spring,
  ),
  [
    flash,
    'opacity',
    [
      [0, 0.35],
      [30, 0],
    ],
    easeOut,
  ],
  whiten(48),
]);
const burst = anim('descarga', 84, 0, [
  ...rings.flatMap((ring, k) => ringWave(ring, k * 9, 54, 1.8 - k * 0.2)),
  ...sparks.flatMap((group, k) => [
    [
      group,
      'opacity',
      [
        [0, 1],
        [18 + k * 6, 1, easeOut],
        [50 + k * 8, 0],
      ],
    ],
    ...scale(
      group,
      [
        [0, 0.5],
        [50 + k * 8, 1.75 - k * 0.25],
      ],
      easeOut,
    ),
  ]),
  [
    flash,
    'opacity',
    [
      [0, 1],
      [48, 0],
    ],
    easeOut,
  ],
  // As peças voam para fora e voltam ao encaixe.
  ...pieces.flatMap((pc, k) => {
    const flight = (value) => [
      [0, 0, easeOut],
      [14, value, ease],
      [26, value * 0.9, spring],
      [66 + k * 4, 0],
    ];
    const length = Math.hypot(pc.x, pc.y);
    return [
      [pc.burst, 'x', flight((pc.x / length) * 34)],
      [pc.burst, 'y', flight((pc.y / length) * 34)],
      [pc.burst, 'rotation', flight(k % 2 ? -0.16 : 0.16)],
    ];
  }),
  whiten(84),
]);

// ── Escrita ─────────────────────────────────────────────────────────────────────────────────
// State machine "Interacao": uma camada por movimento, somadas pela hierarquia de nós.
const data = scene.build('Interacao', ({ input, layer, state, when, fired, finished, gaze }) => {
  input(T.StateMachineBool, 'hover');
  input(T.StateMachineTrigger, 'pulse');
  input(T.StateMachineBool, 'idle');
  input(T.StateMachineBool, 'press');
  input(T.StateMachineTrigger, 'burst');
  input(T.StateMachineNumber, 'pointerX');
  input(T.StateMachineNumber, 'pointerY');

  layer('Flutuar');
  state(still);
  when(4, 'idle', true, 400);
  state(floating);
  when(3, 'idle', false, 400);

  // O arquivo abre como o pôster (peças separadas) e se recolhe, sem salto na troca.
  layer('Destaque');
  state(close);
  when(4, 'hover', true, 140);
  state(open);
  when(3, 'hover', false, 140);

  ['pointerX', 'pointerY'].forEach((name, k) => gaze(name, gazes[k]));

  layer('Carga');
  state(empty);
  when(4, 'press', true, 0);
  state(charging);
  when(3, 'press', false, 160);
  finished(5);
  state(full);
  when(3, 'press', false, 160);

  // Pulso em dois estados iguais (4 e 5), para um clique rápido recomeçar o anel.
  layer('Pulso', () => fired(6, 'burst', 40));
  state(calm);
  fired(4, 'pulse', 0);
  state(pulse);
  fired(5, 'pulse', 60);
  finished(3);
  state(pulse);
  fired(4, 'pulse', 60);
  finished(3);
  state(burst);
  fired(4, 'pulse', 60);
  finished(3);
});

await runCli({
  name: 'marca',
  data,
  scene,
  width: W,
  height: H,
  stateMachine: 'Interacao',
  inputs: { hover: true, idle: false, pointerX: POSE[0], pointerY: POSE[1] },
});
