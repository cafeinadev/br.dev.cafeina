#!/usr/bin/env node
/**
 * Gera apps/lab/media/menu-wide.riv e menu-tall.riv: a colmeia do menu do Lab
 * (apps/lab/lab-menu.ts), um hexágono por estúdio. Os nomes ficam em HTML, por cima.
 *
 * State machine "Menu":
 * - aberto: os hexágonos nascem em onda, do centro para fora, e os ícones acendem;
 * - pronto: mostra a colmeia montada, sem a entrada (usada quando o runtime chega atrasado);
 * - e0…eN: destaque de cada estúdio. O hexágono fica amarelo e o ícone faz o gesto dele;
 * - pointerX/pointerY: a luz atrás da colmeia e os ícones seguem o ponteiro.
 *
 * Os mesmos ícones saem em SVG no menu da home (apps/lab/partials/lab-specialty-nav.html).
 *
 * Uso: node scripts/rive/menu.mjs [--check | --poster]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { BLEED, GROUPS, LAYOUTS, STUDIOS } from '../../apps/lab/lab-menu-data.ts';
import { T, alpha, createScene, pose, runCli, scale } from './riv.mjs';

const AMARELO = 0xfffdda0d;
const CREME = 0xfffff4c2;
const GRAFITE = 0xff111209; // --cd-color-background-deep
const FUNDO = 0xff1f211d; // --cd-color-surface-elevated-dark
const FACE = alpha(FUNDO, 0.9); // a luz de trás vaza um pouco
const BORDA = alpha(0xffffffff, 0.16);

// ── Ícones ──────────────────────────────────────────────────────────────────────────────────
// Traços numa grade de 24 × 24 com a origem no centro. `at` é o pivô da parte e `move` é o gesto
// do destaque: { propriedade: [[quadro, valor, curva?], ...] }, com x e y somados ao pivô.
const line = (points, more) => ({ points, ...more });
const shape = (points, more) => ({ points, closed: true, ...more });
const circle = (radius, more) => ({ radius, ...more });
const ngon = (sides, radius, turn = -90) =>
  Array.from({ length: sides }, (_, k) => {
    const angle = ((turn + (k * 360) / sides) * Math.PI) / 180;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
const spin = (turns, frames = 44) => ({
  rotation: [
    [0, 0],
    [frames, Math.PI * 2 * turns, 'out'],
  ],
});
const pop = (from, to = 1, start = 0) => ({
  scaleX: [
    [0, from],
    [start, from],
    [start + 20, to, 'spring'],
  ],
  scaleY: [
    [0, from],
    [start, from],
    [start + 20, to, 'spring'],
  ],
});
const slide = (axis, distance, start = 0, frames = 22) => ({
  [axis]: [
    [0, 0],
    [start, 0],
    [start + frames, distance, 'spring'],
  ],
});
/** Vai e volta: termina onde começou. */
const nudge = (axis, distance, start = 0) => ({
  [axis]: [
    [0, 0],
    [start, 0],
    [start + 8, distance, 'out'],
    [start + 26, 0, 'spring'],
  ],
});

const spark = (r) =>
  ngon(8, 1).map(([x, y], k) => (k % 2 ? [x * r * 0.32, y * r * 0.32] : [x * r, y * r]));
const wave = (y) =>
  Array.from({ length: 25 }, (_, k) => [-11 + (k * 22) / 24, y + Math.sin((k * Math.PI) / 6) * 2]);
const cube = ngon(6, 11);
const FRAME = [
  [-7, -6],
  [7, -6],
  [7, 6],
  [-7, 6],
];

const ICONS = {
  // O prédio sobe e as janelas acendem.
  'real-estate': [
    shape(
      [
        [-6, 0],
        [6, 0],
        [6, -20],
        [-6, -20],
      ],
      { at: [-3, 10], move: { scaleY: pop(0.45).scaleY } },
    ),
    line(
      [
        [0, 0],
        [6, 0],
        [6, 10],
        [0, 10],
      ],
      { at: [3, 0], move: slide('x', 0) },
    ),
    ...[-5, 0, 5].map((y, k) =>
      line(
        [
          [-2.5, 0],
          [2.5, 0],
        ],
        { at: [-3, y], move: pop(0.01, 1, 10 + k * 5) },
      ),
    ),
  ],
  // A sacola pula e a alça levanta.
  commerce: [
    shape(
      [
        [-9, -4],
        [9, -4],
        [8, 11],
        [-8, 11],
      ],
      { move: nudge('y', 2) },
    ),
    line(
      [
        [-4.5, 5],
        [-4.5, -2],
        [-2.5, -5],
        [2.5, -5],
        [4.5, -2],
        [4.5, 5],
      ],
      { at: [0, -5], move: { scaleY: pop(0.5, 1.15).scaleY } },
    ),
  ],
  // Os quadros se abrem em leque.
  showcase: [
    shape(ngon(3, 3.4, 0), {
      at: [-2, 3],
      move: { ...slide('x', -1.5), ...slide('y', 1.5), ...pop(0.4, 1.15, 4) },
    }),
    shape(FRAME, { at: [-2, 3], cover: true, move: { ...slide('x', -1.5), ...slide('y', 1.5) } }),
    shape(FRAME, { at: [2, -3], move: { ...slide('x', 2), ...slide('y', -2.5) } }),
  ],
  // As engrenagens giram em sentidos opostos.
  automation: [
    ...[
      [-3.5, 2.5, 5, 8, 0.5],
      [7, -7, 3, 6, -0.75],
    ].flatMap(([x, y, r, teeth, turns]) => [
      circle(r, { at: [x, y] }),
      ...ngon(teeth, 1).map(([dx, dy]) =>
        line(
          [
            [dx * r, dy * r],
            [dx * (r + 2.6), dy * (r + 2.6)],
          ],
          { at: [x, y], move: spin(turns, 60) },
        ),
      ),
    ]),
  ],
  // O diafragma da câmera fecha.
  imaging: [
    circle(11),
    ...ngon(6, 10.8).map((from, k) =>
      line([from, ngon(6, 5)[(k + 2) % 6]], { move: { ...spin(1 / 6, 30) } }),
    ),
  ],
  // As faíscas piscam uma depois da outra.
  'ai-studio': [
    shape(spark(9.5), { at: [-2, 2], move: { ...pop(0.4), ...spin(0.25, 30) } }),
    shape(spark(4.6), { at: [8, -7], move: { ...pop(0.1, 1, 8) } }),
  ],
  // A claquete bate.
  film: [
    shape([
      [-10, -2],
      [10, -2],
      [10, 10],
      [-10, 10],
    ]),
    ...[
      shape([
        [0, 0],
        [20, 0],
        [20, -5],
        [0, -5],
      ]),
      line([
        [5, 0],
        [8, -5],
      ]),
      line([
        [12, 0],
        [15, -5],
      ]),
    ].map((part) => ({
      ...part,
      at: [-10, -3.5],
      move: {
        rotation: [
          [0, 0],
          [12, -0.5, 'out'],
          [20, 0, 'in'],
          [24, -0.07, 'out'],
          [28, 0],
        ],
      },
    })),
  ],
  // O rolo de filme gira.
  cinema: [
    circle(11),
    circle(1),
    ...ngon(5, 6.4).map(([x, y]) => ({ radius: 2.2, center: [x, y], move: spin(0.6, 56) })),
  ],
  // O cubo vira do avesso: o Y de dentro gira meia volta.
  spatial: [shape(cube), ...[1, 3, 5].map((k) => line([[0, 0], cube[k]], { move: spin(0.5, 34) }))],
  // As ondas correm.
  vfx: [-7, 0, 7].map((y, k) =>
    line(wave(y), {
      move: {
        ...nudge('x', k % 2 ? -3 : 3, k * 4),
        scaleY: [
          [0, 1],
          [10 + k * 4, k % 2 ? -1.2 : 1.8, 'out'],
          [36 + k * 4, 1, 'spring'],
        ],
      },
      at: [0, 0],
    }),
  ),
  // As chaves se afastam e abrem espaço.
  native: [
    ...[-1, 1].map((side) =>
      line(
        [
          [side * 3, -10],
          [side * 5.5, -9],
          [side * 5.5, -2.5],
          [side * 9, 0],
          [side * 5.5, 2.5],
          [side * 5.5, 9],
          [side * 3, 10],
        ],
        { move: slide('x', side * 2) },
      ),
    ),
    circle(1.4, { move: pop(0.2, 1.7, 6) }),
  ],
  // O frasco balança e as bolhas sobem.
  css: [
    shape(
      [
        [-3, -9],
        [-3, -2],
        [-9.5, 9],
        [-8, 11],
        [8, 11],
        [9.5, 9],
        [3, -2],
        [3, -9],
      ],
      { move: { rotation: nudge('r', 0.12).r } },
    ),
    line(
      [
        [-5, -9.5],
        [5, -9.5],
      ],
      { move: { rotation: nudge('r', 0.12).r } },
    ),
    circle(1.6, { at: [-2.5, 7], move: slide('y', -4, 4, 26) }),
    circle(1.1, { at: [2.5, 5], move: slide('y', -7, 8, 30) }),
  ],
  // A curva de Bézier se desenha entre as alças.
  branding: [
    line(
      [
        [-9, 8],
        [9, 8],
      ],
      { curve: [-9, -9, 9, -9], draw: true },
    ),
    ...[-1, 1].flatMap((side) => [
      line(
        [
          [0, 0],
          [side * -7, 0],
        ],
        { at: [side * 11, -7], move: pop(0.3) },
      ),
      circle(1.7, { at: [side * 11, -7], move: pop(0.3, 1.2) }),
      circle(1.7, { at: [side * 9, 9.5], move: pop(0.3, 1.2, 6) }),
    ]),
  ],
  // O A cresce a partir da linha de base.
  typography: [
    ...[
      line([
        [-7.5, 0],
        [0, -18],
        [7.5, 0],
      ]),
      line([
        [-5, -6],
        [5, -6],
      ]),
    ].map((part) => ({ ...part, at: [0, 7], move: { scaleY: pop(0.35).scaleY } })),
    line(
      [
        [-10, 0],
        [10, 0],
      ],
      { at: [0, 11], move: { scaleX: pop(0.2).scaleX } },
    ),
  ],
  // O cursor clica e o toque se espalha.
  interaction: [
    shape(
      [
        [0, 0],
        [4.6, 13],
        [7, 7.4],
        [12.6, 5],
      ],
      { at: [-2, -2], move: { ...pop(0.8), ...nudge('x', -1.5) } },
    ),
    ...[180, 225, 270].map((turn) =>
      line(
        [
          [Math.cos((turn * Math.PI) / 180) * 3.5, Math.sin((turn * Math.PI) / 180) * 3.5],
          [Math.cos((turn * Math.PI) / 180) * 7.5, Math.sin((turn * Math.PI) / 180) * 7.5],
        ],
        { at: [-2, -2], move: pop(0.2, 1.1, 8) },
      ),
    ),
  ],
  // A linha de texto se escreve na tela do computador.
  'html-vivo': [
    shape([
      [-10, -10],
      [10, -10],
      [10, 6],
      [-10, 6],
    ]),
    line([
      [-5, 11],
      [5, 11],
    ]),
    line(
      [
        [0, 0],
        [9, 0],
      ],
      { at: [-5.5, -4.5], move: { scaleX: pop(0.2).scaleX } },
    ),
    line(
      [
        [0, 0],
        [5, 0],
      ],
      { at: [-5.5, 0.5], move: { scaleX: pop(0.2, 1, 8).scaleX } },
    ),
    line(
      [
        [0, -2],
        [0, 2],
      ],
      { at: [4, 0.5], move: nudge('x', 2, 8) },
    ),
  ],
  // As camadas da laje pousam uma sobre a outra.
  laje: [7, 0, -7].map((y, k) =>
    shape(
      [
        [-11, 0],
        [0, -5],
        [11, 0],
        [0, 5],
      ],
      {
        at: [0, y],
        move: {
          y: [
            [0, 0],
            [k * 5, -5],
            [k * 5 + 16, 0, 'spring'],
          ],
        },
      },
    ),
  ),
  // Painel fotovoltaico com raios do sol.
  solar: [
    shape(
      [
        [-10, 1],
        [10, 1],
        [7, 10],
        [-7, 10],
      ],
      { move: { scaleY: pop(0.92, 1.05, 4).scaleY } },
    ),
    circle(3.8, {
      at: [0, -6.5],
      move: { scaleX: pop(0.85, 1.2, 0).scaleX, scaleY: pop(0.85, 1.2, 0).scaleY },
    }),
  ],
};

// ── Cena ────────────────────────────────────────────────────────────────────────────────────
const HOT = 60; // duração do gesto de destaque
const REPOUSO = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };

function buildMenu({ width: W, height: H, radius, cells }) {
  const scene = createScene('Menu', W + BLEED * 2, H + BLEED * 2);
  const { add, node, solidFill, glowFill, anim } = scene;
  const comb = node('colmeia', scene.artboard, { x: BLEED, y: BLEED });
  const cubic = (x1, y1, x2, y2) => add(T.CubicEaseInterpolator, { x1, y1, x2, y2 });
  const curves = {
    ease: cubic(0.42, 0, 0.58, 1),
    out: cubic(0.16, 1, 0.3, 1),
    in: cubic(0.6, 0, 0.9, 0.5),
    spring: cubic(0.34, 1.5, 0.5, 1),
  };
  const timed = (frames) =>
    frames.map(([frame, value, curve]) =>
      curve ? [frame, value, curves[curve] ?? curve] : [frame, value],
    );
  const ICON = radius * 0.034; // escala da grade de 24
  const ICON_Y = -radius * 0.27;
  const stroke = (parent, color, thickness) => {
    const paint = add(T.Stroke, { parentId: parent, thickness, strokeCap: 1 });
    return { paint, color: add(T.SolidColor, { parentId: paint, colorValue: color }) };
  };
  const hexagon = (parentId, r, props) => {
    const id = add(T.Shape, { parentId, ...props });
    const path = add(T.PointsPath, { parentId: id, isClosed: true });
    for (const [vertexX, vertexY] of ngon(6, r)) {
      add(T.StraightVertex, { parentId: path, vertexX, vertexY });
    }
    return id;
  };

  const studios = STUDIOS.map(({ slug }, k) => {
    const [x, y] = cells[k];
    const born = node(`estudio-${k}`, comb, { x, y }); // nasce na abertura
    const cell = node(`celula-${k}`, born); // cresce no destaque
    const lit = node(`icone-${k}`, cell, { y: ICON_Y }); // acende na abertura
    const icon = node(`gesto-${k}`, lit); // segue o ponteiro
    const parts = (ICONS[slug] ?? [shape(ngon(6, 9))]).map((part) => {
      const [px, py] = (part.at ?? [0, 0]).map((v) => v * ICON);
      const id = add(T.Shape, { parentId: icon, x: px, y: py });
      if (part.radius) {
        const [cx, cy] = (part.center ?? [0, 0]).map((v) => v * ICON);
        const size = part.radius * 2 * ICON;
        add(T.Ellipse, { parentId: id, x: cx, y: cy, pathWidth: size, pathHeight: size });
      } else {
        const path = add(T.PointsPath, { parentId: id, isClosed: Boolean(part.closed) });
        part.points.forEach(([vx, vy], i) => {
          const base = { parentId: path, vertexX: vx * ICON, vertexY: vy * ICON };
          if (!part.curve) {
            add(T.StraightVertex, base);
            return;
          }
          // Só há uma curva: dois pontos, cada um com a sua alça.
          const dx = part.curve[i * 2] - vx;
          const dy = part.curve[i * 2 + 1] - vy;
          const handle = [Math.atan2(dy, dx), Math.hypot(dx, dy) * ICON];
          add(T.CubicDetachedVertex, {
            ...base,
            inRotation: handle[0],
            inDistance: i ? handle[1] : 0,
            outRotation: handle[0],
            outDistance: i ? 0 : handle[1],
          });
        });
      }
      const cover = part.cover && solidFill(id, FUNDO);
      const ink = stroke(id, AMARELO, Math.max(1.7, ICON * 0.72));
      const trim =
        part.draw &&
        add(T.TrimPath, { parentId: ink.paint, trimStart: 0, trimEnd: 1, trimMode: 1 });
      return { id, px, py, ink: ink.color, trim, cover, move: part.move ?? {} };
    });
    // Aro da entrada, por cima da face; aro do destaque, que se espalha pelos vizinhos.
    const flash = hexagon(cell, radius - 1, { opacity: 0 });
    stroke(flash, CREME, 2);
    const face = hexagon(cell, radius);
    const edge = stroke(face, BORDA, 1);
    const fill = solidFill(face, FACE);
    return { x, y, born, cell, lit, icon, parts, flash, edge: edge.color, fill };
  });
  // Os aros vêm depois das faces na lista, então ficam atrás e só aparecem nas frestas.
  studios.forEach((studio) => {
    studio.ring = hexagon(comb, radius, { x: studio.x, y: studio.y, opacity: 0 });
    stroke(studio.ring, AMARELO, 3);
  });
  const follow = node('luz', comb, { x: W / 2, y: H / 2 });
  const lamp = add(T.Shape, { parentId: follow });
  const size = radius * 5.4;
  add(T.Ellipse, { parentId: lamp, pathWidth: size, pathHeight: size });
  glowFill(lamp, AMARELO, 0.5, size / 2);

  // ── Animações ─────────────────────────────────────────────────────────────────────────────
  const rest = studios.map((studio, k) =>
    anim(`repouso-${k}`, 1, 0, [
      ...pose(studio.cell, { scaleX: 1, scaleY: 1 }),
      ...pose(studio.fill, { color: FACE }),
      ...pose(studio.edge, { color: BORDA }),
      ...pose(studio.ring, { opacity: 0, scaleX: 1, scaleY: 1 }),
      ...studio.parts.flatMap(({ id, px, py, ink, trim, cover }) => [
        ...pose(id, { ...REPOUSO, x: px, y: py }),
        ...pose(ink, { color: AMARELO }),
        ...(trim ? pose(trim, { trimEnd: 1 }) : []),
        ...(cover ? pose(cover, { color: FUNDO }) : []),
      ]),
    ]),
  );
  const hot = studios.map((studio, k) =>
    anim(`destaque-${k}`, HOT, 0, [
      ...scale(
        studio.cell,
        leading([
          [0, 1],
          [16, 1.06, 'spring'],
        ]),
      ),
      ...pose(studio.fill, { color: AMARELO }),
      ...pose(studio.edge, { color: AMARELO }),
      [
        studio.ring,
        'opacity',
        leading([
          [0, 0.9],
          [40, 0, 'out'],
        ]),
      ],
      ...scale(
        studio.ring,
        leading([
          [0, 1],
          [40, 2.1, 'out'],
        ]),
      ),
      ...studio.parts.flatMap(({ id, px, py, ink, trim, cover, move }) => [
        ...Object.entries({ ...REPOUSO, ...move }).map(([prop, value]) => {
          const pixels = prop === 'x' || prop === 'y';
          const origin = { x: px, y: py }[prop] ?? 0;
          const frames = Array.isArray(value) ? value : [[0, value]];
          // A curva da lista leva até a chave; no arquivo, ela fica na chave de onde sai.
          return [
            id,
            prop,
            leading(frames.map(([f, v, c]) => [f, pixels ? origin + v * ICON : v, c])),
          ];
        }),
        ...pose(ink, { color: GRAFITE }),
        ...(cover ? pose(cover, { color: AMARELO }) : []),
        ...(trim
          ? [
              [
                trim,
                'trimEnd',
                leading([
                  [0, 0],
                  [34, 1, 'ease'],
                ]),
              ],
            ]
          : []),
      ]),
    ]),
  );
  /** Passa a curva para a chave de saída e tira quadros repetidos. */
  function leading(frames) {
    const unique = frames.filter(([frame], i) => i === 0 || frame !== frames[i - 1][0]);
    return timed(unique.map(([frame, value], i) => [frame, value, unique[i + 1]?.[2]]));
  }

  const far = Math.max(...cells.map(([x, y]) => Math.hypot(x - W / 2, y - H / 2)));
  const still = (born, lit) =>
    studios.flatMap((studio) => [
      ...pose(studio.born, { scaleX: born, scaleY: born }),
      ...pose(studio.lit, { opacity: lit, scaleX: 1, scaleY: 1 }),
      ...pose(studio.flash, { opacity: 0 }),
    ]);
  const closed = anim('fechado', 1, 0, [...still(0, 0), ...pose(lamp, { opacity: 0 })]);
  const ready = anim('montado', 1, 0, [...still(1, 1), ...pose(lamp, { opacity: 1 })]);
  const opening = anim('abertura', 64, 0, [
    [
      lamp,
      'opacity',
      leading([
        [0, 0],
        [40, 1, 'out'],
      ]),
    ],
    ...studios.flatMap((studio) => {
      const wait = Math.round((Math.hypot(studio.x - W / 2, studio.y - H / 2) / far) * 24);
      return [
        ...scale(
          studio.born,
          leading([
            [0, 0],
            [wait, 0],
            [wait + 26, 1, 'spring'],
          ]),
        ),
        [
          studio.lit,
          'opacity',
          leading([
            [0, 0],
            [wait + 12, 0],
            [wait + 24, 1, 'ease'],
          ]),
        ],
        ...scale(
          studio.lit,
          leading([
            [0, 0.4],
            [wait + 12, 0.4],
            [wait + 34, 1, 'spring'],
          ]),
        ),
        [
          studio.flash,
          'opacity',
          leading([
            [0, 0],
            [wait + 6, 0],
            [wait + 12, 0.9, 'out'],
            [wait + 38, 0, 'ease'],
          ]),
        ],
      ];
    }),
  ]);
  const drift = radius * 0.035;
  const gazes = [
    ['x', W, 0],
    ['y', H, ICON_Y],
  ].map(([prop, length]) =>
    [-1, 1].map((side) =>
      anim(`luz-${prop}${side}`, 1, 0, [
        ...pose(follow, { [prop]: length * (0.5 + side * 0.38) }),
        ...studios.flatMap(({ icon }) => pose(icon, { [prop]: side * drift })),
      ]),
    ),
  );

  const data = scene.build('Menu', ({ input, layer, state, when, finished, gaze }) => {
    input(T.StateMachineBool, 'aberto');
    input(T.StateMachineBool, 'pronto');
    input(T.StateMachineNumber, 'pointerX');
    input(T.StateMachineNumber, 'pointerY');
    studios.forEach((_, k) => input(T.StateMachineBool, `e${k}`));

    layer('Abertura');
    state(closed); // 3
    when(5, 'pronto', true, 0);
    when(4, 'aberto', true, 0);
    state(opening); // 4
    when(3, 'aberto', false, 0);
    finished(5);
    state(ready); // 5
    when(3, 'aberto', false, 0);

    ['pointerX', 'pointerY'].forEach((name, k) => gaze(name, gazes[k]));

    studios.forEach((_, k) => {
      layer(`Estudio ${k}`);
      state(rest[k]); // 3
      when(4, `e${k}`, true, 90);
      state(hot[k]); // 4
      when(3, `e${k}`, false, 260);
    });
  });
  return { data, scene };
}

for (const [name, layout] of Object.entries(LAYOUTS)) {
  await runCli({
    name: `menu-${name}`,
    ...buildMenu(layout),
    width: layout.width + BLEED * 2,
    height: layout.height + BLEED * 2,
    stateMachine: 'Menu',
    inputs: { aberto: true, pronto: true },
  });
}

// ── Menu da home ────────────────────────────────────────────────────────────────────────────
const PARTIAL = resolve(import.meta.dirname, '../../apps/lab/partials/lab-specialty-nav.html');
const n = (value) => String(Math.round(value * 10) / 10);

/** O ícone em repouso, num caminho só, para o contorno se desenhar de uma vez no destaque. */
function iconPath(parts) {
  return parts
    .map(({ at: [x, y] = [0, 0], points, closed, curve, radius, center: [cx, cy] = [0, 0] }) => {
      if (radius) {
        const r = n(radius);
        const d = n(radius * 2);
        return `M${n(x + cx - radius)} ${n(y + cy)}a${r} ${r} 0 1 0 ${d} 0a${r} ${r} 0 1 0-${d} 0`;
      }
      const [first, ...rest] = points.map(([px, py]) => `${n(x + px)} ${n(y + py)}`);
      if (curve) return `M${first}C${curve.map(n).join(' ')} ${rest[0]}`;
      return `M${first}L${rest.join(' ')}${closed ? 'z' : ''}`;
    })
    .join('');
}

const partial = await format(
  `<!-- Gerado por scripts/rive/menu.mjs a partir de lab-menu-data.ts (npm run rive:build). -->
<nav class="experience-index hub-index" aria-label="Estúdios do Lab">${GROUPS.map(
    ({ name, studios }, g) => `
<div class="experience-index__group" role="group" aria-labelledby="hub-nav-${g}">
<p class="experience-index__label" id="hub-nav-${g}">${name}</p>
<div class="experience-index__links">${studios
      .map(
        ({ slug, name: label, lang }) =>
          `<a href="/lab/${slug}/"${lang ? ` lang="${lang}"` : ''}><svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="${iconPath(ICONS[slug] ?? [shape(ngon(6, 9))])}" pathLength="1" /></svg>${label}</a>`,
      )
      .join('\n')}</div>
</div>`,
  ).join('')}
</nav>
`,
  { ...(await resolveConfig(PARTIAL)), parser: 'html' },
);
if (process.argv.includes('--check')) {
  if (readFileSync(PARTIAL, 'utf8') !== partial) {
    console.error('✗ lab-specialty-nav.html desatualizado: rode npm run rive:build');
    process.exit(1);
  }
} else if (!process.argv.includes('--poster')) {
  writeFileSync(PARTIAL, partial);
}
