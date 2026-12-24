#!/usr/bin/env node
/**
 * Gera apps/lab/media/marca.riv: o símbolo da Cafeína Dev em Rive, com uma state
 * machine interativa (#66). O arquivo é escrito direto no formato binário do runtime do Rive
 * (cabeçalho "RIVE" 7.x, objetos com typeKey e propriedades), a partir dos SVGs oficiais em
 * public/brand/logos/. Os números de tipo e propriedade vêm dos *_base.hpp gerados do
 * rive-runtime (MIT). Um .riv feito no editor do Rive pode substituir este arquivo, desde que
 * mantenha o artboard "Marca", a state machine "Interacao" e as entradas "hover" e "pulse". As
 * outras entradas são opcionais: "idle" (flutuação), "press" (carga ao segurar), "burst"
 * (descarga) e "pointerX"/"pointerY" (olhar, espessura e luz, de -100 a 100).
 *
 * Uso: node scripts/rive/marca.mjs [--check | --poster]
 *   --check   falha se o .riv versionado não for o que o gerador escreve (build e doctor).
 *   --poster  renderiza no Chromium, com o runtime do Rive, o estado final do destaque e grava
 *             marca-poster.webp (pôster sem JavaScript e com movimento reduzido).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const OUT = resolve(ROOT, 'apps/lab/media/marca.riv');
const POSTER = resolve(ROOT, 'apps/lab/media/marca-poster.webp');

// ── Formato ─────────────────────────────────────────────────────────────────────────────────
const T = {
  Backboard: 23,
  Artboard: 1,
  Node: 2,
  Shape: 3,
  Ellipse: 4,
  PointsPath: 16,
  StraightVertex: 5,
  CubicDetachedVertex: 6,
  Rectangle: 7,
  Polygon: 51,
  TrimPath: 47,
  RadialGradient: 17,
  GradientStop: 19,
  Fill: 20,
  Stroke: 24,
  SolidColor: 18,
  CubicEaseInterpolator: 28,
  LinearAnimation: 31,
  KeyedObject: 25,
  KeyedProperty: 26,
  KeyFrameDouble: 30,
  KeyFrameColor: 37,
  StateMachine: 53,
  StateMachineNumber: 56,
  StateMachineBool: 59,
  StateMachineTrigger: 58,
  StateMachineLayer: 57,
  AnimationState: 61,
  BlendState1D: 76,
  BlendAnimation1D: 75,
  EntryState: 63,
  AnyState: 62,
  ExitState: 64,
  StateTransition: 65,
  TransitionBoolCondition: 71,
  TransitionTriggerCondition: 68,
};
// [chave, tipo]: u = varuint, f = float32, s = string, c = cor (uint32), b = bool (byte).
const P = {
  name: [4, 's'],
  parentId: [5, 'u'],
  width: [7, 'f'],
  height: [8, 'f'],
  originX: [11, 'f'],
  originY: [12, 'f'],
  x: [13, 'f'],
  y: [14, 'f'],
  rotation: [15, 'f'],
  scaleX: [16, 'f'],
  scaleY: [17, 'f'],
  opacity: [18, 'f'],
  pathWidth: [20, 'f'],
  pathHeight: [21, 'f'],
  cornerRadius: [31, 'f'],
  polygonPoints: [125, 'u'],
  polygonRadius: [126, 'f'],
  startX: [42, 'f'],
  startY: [33, 'f'],
  endX: [34, 'f'],
  endY: [35, 'f'],
  gradientOpacity: [46, 'f'],
  stopColor: [38, 'c'],
  stopPosition: [39, 'f'],
  trimStart: [114, 'f'],
  trimEnd: [115, 'f'],
  trimMode: [117, 'u'],
  vertexX: [24, 'f'],
  vertexY: [25, 'f'],
  isClosed: [32, 'b'],
  colorValue: [37, 'c'],
  thickness: [47, 'f'],
  strokeCap: [48, 'u'],
  objectId: [51, 'u'],
  propertyKey: [53, 'u'],
  animationName: [55, 's'],
  fps: [56, 'u'],
  duration: [57, 'u'],
  loopValue: [59, 'u'],
  x1: [63, 'f'],
  y1: [64, 'f'],
  x2: [65, 'f'],
  y2: [66, 'f'],
  frame: [67, 'u'],
  interpolationType: [68, 'u'],
  interpolatorId: [69, 'u'],
  keyValue: [70, 'f'],
  inRotation: [84, 'f'],
  inDistance: [85, 'f'],
  outRotation: [86, 'f'],
  outDistance: [87, 'f'],
  colorKeyValue: [88, 'c'],
  smName: [138, 's'],
  animationId: [149, 'u'],
  stateToId: [151, 'u'],
  transitionFlags: [152, 'u'],
  inputId: [155, 'u'],
  blendInputId: [167, 'u'],
  blendAnimationId: [165, 'u'],
  blendValue: [166, 'f'],
  opValue: [156, 'u'],
  transitionDuration: [158, 'u'],
  exitTime: [160, 'u'],
};
const KEY = {
  x: 13,
  y: 14,
  rotation: 15,
  scaleX: 16,
  scaleY: 17,
  opacity: 18,
  color: 37,
  startX: 42,
  startY: 33,
  endX: 34,
  endY: 35,
  gradientOpacity: 46,
  trimEnd: 115,
};

class Writer {
  bytes = [];
  varuint(n) {
    let v = n >>> 0;
    do {
      let b = v & 0x7f;
      v >>>= 7;
      if (v) b |= 0x80;
      this.bytes.push(b);
    } while (v);
  }
  f32(n) {
    const b = Buffer.alloc(4);
    b.writeFloatLE(n);
    this.bytes.push(...b);
  }
  u32(n) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0);
    this.bytes.push(...b);
  }
  string(s) {
    const b = Buffer.from(s, 'utf8');
    this.varuint(b.length);
    this.bytes.push(...b);
  }
  object(type, props = {}) {
    this.varuint(type);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined) continue;
      const [key, kind] = P[name];
      this.varuint(key);
      if (kind === 'u') this.varuint(value);
      else if (kind === 'f') this.f32(value);
      else if (kind === 's') this.string(value);
      else if (kind === 'c') this.u32(value);
      else if (kind === 'b') this.bytes.push(value ? 1 : 0);
    }
    this.varuint(0);
  }
}

// ── SVG → vértices cúbicos ──────────────────────────────────────────────────────────────────
function parsePath(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const segs = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastC2 = null;
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    switch (cmd.toUpperCase()) {
      case 'M': {
        cx = ox + num();
        cy = oy + num();
        sx = cx;
        sy = cy;
        cmd = rel ? 'l' : 'L';
        lastC2 = null;
        break;
      }
      case 'L':
      case 'H':
      case 'V': {
        const up = cmd.toUpperCase();
        const nx = up === 'V' ? cx : ox + num();
        const ny = up === 'H' ? cy : (up === 'V' ? oy : oy) + num();
        const p = up === 'H' ? [nx, cy] : up === 'V' ? [cx, ny] : [nx, ny];
        segs.push({ from: [cx, cy], c1: [cx, cy], c2: p, to: p });
        [cx, cy] = p;
        lastC2 = null;
        break;
      }
      case 'C':
      case 'S': {
        let c1;
        if (cmd.toUpperCase() === 'S') {
          c1 = lastC2 ? [2 * cx - lastC2[0], 2 * cy - lastC2[1]] : [cx, cy];
        } else {
          c1 = [ox + num(), oy + num()];
        }
        const c2 = [ox + num(), oy + num()];
        const to = [ox + num(), oy + num()];
        segs.push({ from: [cx, cy], c1, c2, to });
        [cx, cy] = to;
        lastC2 = c2;
        break;
      }
      case 'Z': {
        if (Math.hypot(cx - sx, cy - sy) > 1e-3) {
          segs.push({ from: [cx, cy], c1: [cx, cy], c2: [sx, sy], to: [sx, sy] });
        }
        cx = sx;
        cy = sy;
        lastC2 = null;
        break;
      }
      default:
        throw new Error(`comando SVG não suportado: ${cmd}`);
    }
  }
  return segs;
}

/** Vértices com tangentes de entrada e saída (coordenadas absolutas do SVG). */
function vertices(segs) {
  const n = segs.length;
  return segs.map((seg, k) => {
    const prev = segs[(k - 1 + n) % n];
    return { p: seg.from, in: prev.c2, out: seg.c1 };
  });
}

const svgPaths = (file) =>
  [
    ...readFileSync(resolve(ROOT, 'public/brand/logos', file), 'utf8').matchAll(/ d="([^"]+)"/g),
  ].map((m) => vertices(parsePath(m[1])));

// ── Cena ────────────────────────────────────────────────────────────────────────────────────
const W = 480;
const H = 320;
const AMARELO = 0xfffdda0d;
const LATERAL = 0xff8f7900; // espessura das peças: o amarelo da marca na sombra
const CREME = 0xfffff4c2;
const BRANCO = 0xffffffff;
const alpha = (color, a) => ((Math.round(a * 255) << 24) | (color & 0xffffff)) >>> 0;
const SCALE = 2.8;
const SPREAD = 1.24; // quanto as peças se afastam no destaque
const LAYERS = 6; // cópias empilhadas que formam a espessura
const LAYER_STEP = 1.6; // deslocamento de cada cópia com o ponteiro na borda
/** Ponteiro do pôster (movimento reduzido e sem JavaScript); o Lab parte da mesma pose. */
const POSE = [-45, -55];

const symbol = svgPaths('simbolo-amarelo.svg');
const raio = svgPaths('raio.svg')[0];
const center = (pts) => {
  const xs = pts.map((v) => v.p[0]);
  const ys = pts.map((v) => v.p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const symbolCenter = center(symbol.flat());

const objects = []; // objetos do artboard; índice 0 é o próprio artboard
const add = (type, props) => objects.push({ type, props }) - 1;
const node = (name, parentId, props = {}) => add(T.Node, { name, parentId, ...props });

const artboard = add(T.Artboard, { name: 'Marca', width: W, height: H, originX: 0, originY: 0 });
const ease = add(T.CubicEaseInterpolator, { x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
const easeOut = add(T.CubicEaseInterpolator, { x1: 0.16, y1: 1, x2: 0.3, y2: 1 });
const easeIn = add(T.CubicEaseInterpolator, { x1: 0.5, y1: 0, x2: 0.9, y2: 0.6 });
const spring = add(T.CubicEaseInterpolator, { x1: 0.34, y1: 1.7, x2: 0.5, y2: 1 }); // passa do ponto

/** Contorno do SVG centrado na origem da forma; cantos sem tangente viram vértices retos. */
const outline = (shape, verts, scale) => {
  const c = center(verts);
  const path = add(T.PointsPath, { parentId: shape, isClosed: true });
  for (const v of verts) {
    const vertexX = (v.p[0] - c[0]) * scale;
    const vertexY = (v.p[1] - c[1]) * scale;
    const polar = (q) => {
      const dx = (q[0] - c[0]) * scale - vertexX;
      const dy = (q[1] - c[1]) * scale - vertexY;
      return [Math.atan2(dy, dx), Math.hypot(dx, dy)];
    };
    const [inRotation, inDistance] = polar(v.in);
    const [outRotation, outDistance] = polar(v.out);
    const base = { parentId: path, vertexX, vertexY };
    if (inDistance < 1e-3 && outDistance < 1e-3) add(T.StraightVertex, base);
    else {
      add(T.CubicDetachedVertex, { ...base, inRotation, inDistance, outRotation, outDistance });
    }
  }
};
const solidFill = (shape, colorValue) =>
  add(T.SolidColor, { parentId: add(T.Fill, { parentId: shape }), colorValue });
/** Gradiente radial da cor até o transparente. */
const glowFill = (shape, color, strength, radius, opacity = 1) => {
  const gradient = add(T.RadialGradient, {
    parentId: add(T.Fill, { parentId: shape }),
    startX: 0,
    startY: 0,
    endX: radius,
    endY: 0,
    gradientOpacity: opacity,
  });
  for (const [stopPosition, a] of [
    [0, strength],
    [0.45, strength * 0.4],
    [1, 0],
  ]) {
    add(T.GradientStop, { parentId: gradient, stopColor: alpha(color, a), stopPosition });
  }
  return gradient;
};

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
const FPS = 60;
const animations = [];
const anim = (name, duration, loop, tracks) =>
  animations.push({ name, duration, loop, tracks }) - 1;
// track: [objeto, propriedade, [[frame, valor, interpolador?], ...], interpolador padrão?]
const pose = (object, values) =>
  Object.entries(values).map(([prop, value]) => [object, prop, [[0, value]]]);
const scale = (object, frames, interp) => [
  [object, 'scaleX', frames, interp],
  [object, 'scaleY', frames, interp],
];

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
function build() {
  const w = new Writer();
  w.bytes.push(...Buffer.from('RIVE'));
  w.varuint(7); // major
  w.varuint(0); // minor
  w.varuint(0x4ca4e1); // fileId
  w.varuint(0); // sem tabela de propriedades desconhecidas
  w.object(T.Backboard);
  for (const { type, props } of objects) w.object(type, props);
  for (const a of animations) {
    w.object(T.LinearAnimation, {
      animationName: a.name,
      fps: FPS,
      duration: a.duration,
      loopValue: a.loop,
    });
    const byObject = Map.groupBy(a.tracks, ([object]) => object);
    for (const [id, tracks] of byObject) {
      w.object(T.KeyedObject, { objectId: id });
      for (const [, prop, frames, interp] of tracks) {
        w.object(T.KeyedProperty, { propertyKey: KEY[prop] });
        for (const [frame, value, own = interp] of frames) {
          const timing = {
            frame,
            interpolationType: own === undefined ? 1 : 2,
            interpolatorId: own,
          };
          if (prop === 'color') w.object(T.KeyFrameColor, { ...timing, colorKeyValue: value });
          else w.object(T.KeyFrameDouble, { ...timing, keyValue: value });
        }
      }
    }
  }

  // State machine "Interacao": uma camada por movimento, somadas pela hierarquia de nós.
  w.object(T.StateMachine, { animationName: 'Interacao' });
  const inputs = {};
  const input = (type, smName) => {
    inputs[smName] = Object.keys(inputs).length;
    w.object(type, { smName });
  };
  input(T.StateMachineBool, 'hover');
  input(T.StateMachineTrigger, 'pulse');
  input(T.StateMachineBool, 'idle');
  input(T.StateMachineBool, 'press');
  input(T.StateMachineTrigger, 'burst');
  input(T.StateMachineNumber, 'pointerX');
  input(T.StateMachineNumber, 'pointerY');

  // Toda camada começa com entry (0), any (1) e exit (2); o primeiro estado próprio é o 3.
  const layer = (smName, anyTransitions = () => {}) => {
    w.object(T.StateMachineLayer, { smName });
    w.object(T.EntryState);
    w.object(T.StateTransition, { stateToId: 3 });
    w.object(T.AnyState);
    anyTransitions();
    w.object(T.ExitState);
  };
  const state = (animationId) => w.object(T.AnimationState, { animationId });
  const when = (stateToId, name, on, transitionDuration) => {
    w.object(T.StateTransition, { stateToId, transitionDuration });
    // opValue 0: verdadeiro; 1: falso.
    w.object(T.TransitionBoolCondition, { inputId: inputs[name], opValue: on ? 0 : 1 });
  };
  const fired = (stateToId, name, transitionDuration) => {
    w.object(T.StateTransition, { stateToId, transitionDuration });
    w.object(T.TransitionTriggerCondition, { inputId: inputs[name] });
  };
  const finished = (stateToId) =>
    w.object(T.StateTransition, { stateToId, transitionFlags: 4 | 8, exitTime: 100 });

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

  // O runtime mistura as duas poses em sequência sobre o valor atual. A camada de base repõe a
  // primeira pose a cada quadro, e assim a mistura é linear e o centro fica mesmo sem desvio.
  ['pointerX', 'pointerY'].forEach((name, k) => {
    layer(`Base ${name}`);
    state(gazes[k][0]);
    layer(`Olhar ${name}`);
    w.object(T.BlendState1D, { blendInputId: inputs[name] });
    w.object(T.BlendAnimation1D, { blendAnimationId: gazes[k][0], blendValue: -100 });
    w.object(T.BlendAnimation1D, { blendAnimationId: gazes[k][1], blendValue: 100 });
  });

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
  return Buffer.from(w.bytes);
}

async function renderPoster() {
  const files = {
    '/rive.js': [resolve(ROOT, 'node_modules/@rive-app/canvas-lite/rive.js'), 'text/javascript'],
    '/rive.wasm': [
      resolve(ROOT, 'node_modules/@rive-app/canvas-lite/rive.wasm'),
      'application/wasm',
    ],
    '/marca.riv': [OUT, 'application/octet-stream'],
  };
  const page = `<!doctype html><body style="margin:0;background:transparent">
<canvas id="c" width="${W * 2}" height="${H * 2}"></canvas><script src="/rive.js"></script><script>
rive.RuntimeLoader.setWasmUrl('/rive.wasm');
rive.RuntimeLoader.setWasmFallbackUrl(null);
const r = new rive.Rive({ src: '/marca.riv', canvas: document.getElementById('c'), stateMachine: 'Interacao',
  autoplay: true, onLoad: () => { const set = (name, value) => { r.stateMachineInputs('Interacao').find((i) => i.name === name).value = value; };
  set('hover', true); set('idle', false); set('pointerX', ${POSE[0]}); set('pointerY', ${POSE[1]}); window.ready = true; } });
</script>`;
  const server = createServer((req, res) => {
    const file = files[req.url];
    if (!file) {
      res.writeHead(200, { 'content-type': 'text/html' }).end(page);
      return;
    }
    res.writeHead(200, { 'content-type': file[1] }).end(readFileSync(file[0]));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { chromium } = await import('playwright');
  const browser = await chromium.launch(
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {},
  );
  try {
    const tab = await browser.newPage();
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    await tab.waitForFunction(() => window.ready);
    await tab.waitForTimeout(2000); // abertura e mistura terminadas
    // Fundo opaco com a cor do palco: o halo em alfa sem perdas passaria do teto por foto.
    const background = readFileSync(resolve(ROOT, 'src/shared/tokens.css'), 'utf8').match(
      /--cd-color-background-deep:\s*(#[0-9a-f]{6})/i,
    )[1];
    const url = await tab.evaluate((color) => {
      const source = document.getElementById('c');
      const flat = document.createElement('canvas');
      flat.width = source.width;
      flat.height = source.height;
      const context = flat.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, flat.width, flat.height);
      context.drawImage(source, 0, 0);
      return flat.toDataURL('image/webp', 0.9);
    }, background);
    writeFileSync(POSTER, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`marca-poster.webp: ${readFileSync(POSTER).length} bytes`);
  } finally {
    await browser.close();
    server.close();
  }
}

const data = build();
if (process.argv.includes('--check')) {
  const current = readFileSync(OUT);
  if (!current.equals(data)) {
    console.error('✗ marca.riv desatualizado: rode node scripts/rive/marca.mjs');
    process.exit(1);
  }
  console.log('✓ marca.riv sincronizado com o gerador.');
} else if (process.argv.includes('--poster')) {
  await renderPoster();
} else {
  writeFileSync(OUT, data);
  console.log(
    `marca.riv: ${data.length} bytes, ${objects.length} objetos, ${animations.length} animações`,
  );
}
