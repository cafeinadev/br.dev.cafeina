#!/usr/bin/env node
/**
 * Gera apps/lab/media/marca.riv: o símbolo da Cafeína Dev em Rive, com uma state machine
 * interativa (#66). O formato do arquivo e a leitura dos SVGs oficiais ficam em riv.mjs. Um .riv
 * feito no editor do Rive pode substituir este arquivo, desde que mantenha o artboard "Marca", a
 * state machine "Interacao" e as entradas "hover" e "pulse". As outras entradas são opcionais:
 * "idle" (flutuação), "press" (carga ao segurar), "burst" (descarga) e "pointerX"/"pointerY"
 * (olhar, espessura e luz, de -100 a 100).
 *
 * Regra da marca: o logo e o raio nunca aparecem juntos. Em repouso e no destaque só há o logo. Ao
 * segurar, ele se recolhe até sumir e o raio entra sozinho; ao soltar, o raio some e o logo volta.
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

// O Rive desenha primeiro o que vem por último na hierarquia: anéis, faíscas e
// halo entram por último para ficar atrás do logo e do raio.
// Cada nó recebe as chaves de uma só camada da state machine, então os movimentos se somam.
const stage = node('palco', artboard, { x: W / 2, y: H / 2 });
const gaze = node('olhar', stage);
const recoil = node('recuo', gaze);
const mark = node('simbolo', recoil);

// Face com a luz do ponteiro e as cópias que formam a espessura.
const solid = (name, parentId, verts, size, light = 0) => {
  const face = add(T.Shape, { name, parentId });
  outline(face, verts, size);
  const color = solidFill(face, AMARELO);
  const glow = glowFill(face, BRANCO, 0.75, 130, light);
  const sides = Array.from({ length: LAYERS }, () => {
    const side = add(T.Shape, { parentId });
    outline(side, verts, size);
    solidFill(side, LATERAL);
    return side;
  });
  return { color, light: glow, sides };
};

const boltCharge = node('raio-carga', mark);
const bolt = node('raio', boltCharge, { scaleX: 0, scaleY: 0, opacity: 0 });
const boltSolid = { ...solid('raio-forma', bolt, raio, SCALE * 1.2, 0.6), x: 0, y: 0 };
const boltGlow = add(T.Shape, { name: 'raio-brilho', parentId: bolt });
add(T.Ellipse, { parentId: boltGlow, pathWidth: 240, pathHeight: 240 });
glowFill(boltGlow, AMARELO, 0.35, 120);

const logo = node('logo', mark);
const pieces = symbol.map((verts, k) => {
  const c = center(verts);
  const x = (c[0] - symbolCenter[0]) * SCALE;
  const y = (c[1] - symbolCenter[1]) * SCALE;
  const open = node(`peca-${k + 1}`, logo, { x: x * SPREAD, y: y * SPREAD });
  return { open, x, y, ...solid(`face-${k + 1}`, open, verts, SCALE) };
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
const meter = hexagon('medidor', gaze, 330, 5, { opacity: 0 });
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

// Destaque: as peças abrem em sequência, passam do ponto e assentam.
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
  return anim(name, DELAY * 3 + length, 0, [
    ...order.flatMap((k, turn) => {
      const pc = pieces[k];
      return [
        [pc.open, 'x', span(turn, pc.x * spread(from), pc.x * spread(to)), interp],
        [pc.open, 'y', span(turn, pc.y * spread(from), pc.y * spread(to)), interp],
        [pc.light, 'gradientOpacity', span(turn, from, to), easeOut],
      ];
    }),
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
    ...[boltSolid, ...pieces].flatMap((pc) => {
      const light = sign * half * 0.75 - pc[axis] * SPREAD;
      return [
        ...pose(pc.light, { [start]: light, [end]: light + (axis === 'x' ? 130 : 0) }),
        ...pc.sides.flatMap((side, k) => pose(side, { [axis]: -sign * LAYER_STEP * (k + 1) })),
      ];
    }),
  ]);
};
const gazes = ['x', 'y'].map((axis) => [gazePose(axis, -1), gazePose(axis, 1)]);

// Carga (entrada press). Cada estado define a pose inteira do logo e do raio. As opacidades só
// valem 0 ou 1 e trocam num quadro, com a forma já recolhida no centro, e há sempre um intervalo
// sem nenhum dos dois. As misturas entre estados (até 60 ms) cabem nesse intervalo.
const GONE = 0.02; // escala em que a forma some ou aparece
const fixed = (object, prop, value) => [object, prop, [[0, value]]];
const hidden = (object) => [fixed(object, 'opacity', 0), ...scale(object, [[0, GONE]])];
/** Some no quadro `at`, depois de encolher. */
const leave = (at) => [
  [0, 1],
  [at - 1, 1],
  [at, 0],
];
/** Aparece no quadro `at`, ainda recolhido. */
const arrive = (at) => [
  [0, 0],
  [at - 1, 0],
  [at, 1],
];
const noMeter = [fixed(meterTrim, 'trimEnd', 0), fixed(meter.shape, 'opacity', 0)];
const calmBolt = pose(boltCharge, { x: 0, y: 0, scaleX: 1, scaleY: 1 });

const logoOnly = anim('logo', 1, 0, [
  ...pose(logo, { opacity: 1, scaleX: 1, scaleY: 1, rotation: 0 }),
  ...hidden(bolt),
  ...calmBolt,
  ...noMeter,
  fixed(chargeHalo, 'opacity', 0),
  fixed(boltSolid.color, 'color', AMARELO),
]);

// Os primeiros quadros só afundam o logo: um clique curto volta daqui, sem chamar o raio.
const SWAP = 24;
const swapping = anim('recolhendo', SWAP + 3, 0, [
  [logo, 'opacity', leave(SWAP)],
  ...scale(logo, [
    [0, 1, easeOut],
    [9, 0.94, easeIn],
    [SWAP, GONE],
  ]),
  [
    logo,
    'rotation',
    [
      [0, 0],
      [9, 0, easeIn],
      [SWAP, 1.2],
    ],
  ],
  ...hidden(bolt),
  ...calmBolt,
  ...noMeter,
  fixed(chargeHalo, 'opacity', 0),
  fixed(boltSolid.color, 'color', AMARELO),
]);

const CHARGE = 60;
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
const ramp = (from, to) => [
  [0, from],
  [CHARGE, to],
];
const boltShown = [fixed(bolt, 'opacity', 1), ...hidden(logo), fixed(logo, 'rotation', 0)];
const charging = anim('carregando', CHARGE, 0, [
  ...boltShown,
  ...scale(
    bolt,
    [
      [0, GONE],
      [18, 1],
    ],
    spring,
  ),
  [meterTrim, 'trimEnd', ramp(0, 1)],
  [
    meter.shape,
    'opacity',
    [
      [2, 0],
      [10, 1],
    ],
  ],
  ...scale(boltCharge, ramp(1, 1.15), easeIn),
  [chargeHalo, 'opacity', ramp(0, 0.8), easeIn],
  [boltSolid.color, 'color', ramp(AMARELO, CREME), easeIn],
  ...shake(CHARGE, (t) => 2.4 * t * t),
]);
const full = anim('carregado', 24, 1, [
  ...boltShown,
  ...scale(bolt, [[0, 1]]),
  fixed(meterTrim, 'trimEnd', 1),
  fixed(meter.shape, 'opacity', 1),
  ...pose(boltCharge, { scaleX: 1.15, scaleY: 1.15 }),
  fixed(boltSolid.color, 'color', CREME),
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

// Volta: o raio sai até o quadro `out`, e o logo nasce no centro no quadro `at`.
const returning = (name, { out, at, length, boltX, boltY, color, trim }) =>
  anim(name, at + length, 0, [
    [bolt, 'opacity', leave(out)],
    [bolt, 'scaleX', boltX],
    [bolt, 'scaleY', boltY],
    ...calmBolt,
    fixed(boltSolid.color, 'color', color),
    [logo, 'opacity', arrive(at)],
    ...scale(
      logo,
      [
        [at, GONE],
        [at + length, 1],
      ],
      spring,
    ),
    [
      logo,
      'rotation',
      [
        [at, -1.2],
        [at + length, 0],
      ],
      easeOut,
    ],
    fixed(meterTrim, 'trimEnd', trim),
    [
      meter.shape,
      'opacity',
      [
        [0, 0.6],
        [8, 0],
      ],
    ],
    [
      chargeHalo,
      'opacity',
      [
        [0, 0.6],
        [out, 0],
      ],
    ],
  ]);
const shrink = [
  [0, 1, easeIn],
  [10, GONE],
];
const back = returning('voltando', {
  out: 10,
  at: 14,
  length: 26,
  boltX: shrink,
  boltY: shrink,
  color: AMARELO,
  trim: 0, // o contorno incompleto recua
});
// Descarga: o raio encolhe, estica e some; o logo surge do clarão.
const strike = returning('estouro', {
  out: 15,
  at: 19,
  length: 32,
  boltX: [
    [0, 1.15, easeOut],
    [6, 1.35, easeIn],
    [15, GONE],
  ],
  boltY: [
    [0, 1.15, easeOut],
    [6, 0.8, easeIn],
    [15, 2],
  ],
  color: BRANCO,
  trim: 1,
});

// Pulso e descarga: anéis, faíscas e clarão. O estado calmo desfaz tudo o que os dois animam.
const calm = anim('calmo', 1, 0, [
  ...rings.flatMap(({ shape }) => pose(shape, { opacity: 0 })),
  ...sparks.flatMap((group) => pose(group, { opacity: 0 })),
  ...pose(flash, { opacity: 0 }),
  ...pose(recoil, { scaleX: 1, scaleY: 1 }),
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

  // O arquivo abre como o pôster (logo com as peças separadas) e se recolhe, sem salto na troca.
  layer('Destaque');
  state(close);
  when(4, 'hover', true, 140);
  state(open);
  when(3, 'hover', false, 140);

  ['pointerX', 'pointerY'].forEach((name, k) => gaze(name, gazes[k]));

  layer('Carga');
  state(logoOnly); // 3
  when(4, 'press', true, 0);
  state(swapping); // 4
  when(3, 'press', false, 160);
  finished(5);
  state(charging); // 5
  when(7, 'press', false, 60);
  finished(6);
  state(full); // 6
  when(8, 'press', false, 40);
  state(back); // 7
  finished(3);
  state(strike); // 8
  finished(3);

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
