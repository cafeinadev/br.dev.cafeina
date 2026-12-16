#!/usr/bin/env node
/**
 * Gera src/design-system/lab/media/marca.riv: o símbolo da Cafeína Dev em Rive, com uma state
 * machine interativa (#66). O arquivo é escrito direto no formato binário do runtime do Rive
 * (cabeçalho "RIVE" 7.x, objetos com typeKey e propriedades), a partir dos SVGs oficiais em
 * public/brand/logos/. Os números de tipo e propriedade vêm dos *_base.hpp gerados do
 * rive-runtime (MIT). Um .riv feito no editor do Rive pode substituir este arquivo, desde que
 * mantenha o artboard "Marca", a state machine "Interacao" e as entradas "hover" e "pulse".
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
const OUT = resolve(ROOT, 'src/design-system/lab/media/marca.riv');
const POSTER = resolve(ROOT, 'src/design-system/lab/media/marca-poster.webp');

// ── Formato ─────────────────────────────────────────────────────────────────────────────────
const T = {
  Backboard: 23,
  Artboard: 1,
  Node: 2,
  Shape: 3,
  Ellipse: 4,
  PointsPath: 16,
  CubicDetachedVertex: 6,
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
  StateMachineBool: 59,
  StateMachineTrigger: 58,
  StateMachineLayer: 57,
  AnimationState: 61,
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
  ellipseWidth: [20, 'f'],
  ellipseHeight: [21, 'f'],
  vertexX: [24, 'f'],
  vertexY: [25, 'f'],
  isClosed: [32, 'b'],
  colorValue: [37, 'c'],
  thickness: [47, 'f'],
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
  opValue: [156, 'u'],
  transitionDuration: [158, 'u'],
  exitTime: [160, 'u'],
};
const KEY = { x: 13, y: 14, rotation: 15, scaleX: 16, scaleY: 17, opacity: 18, color: 37 };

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
const CREME = 0xfffff4c2;
const BRANCO = 0xffffffff;
const SCALE = 2.6;

const symbol = svgPaths('simbolo-amarelo.svg');
const raio = svgPaths('raio.svg')[0];
const center = (pts) => {
  const xs = pts.flatMap((v) => [v.p[0]]);
  const ys = pts.flatMap((v) => [v.p[1]]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const symbolCenter = center(symbol.flat());
const raioCenter = center(raio);

const objects = []; // objetos do artboard; índice 0 é o próprio artboard
const add = (type, props) => objects.push({ type, props }) - 1;

const artboard = add(T.Artboard, { name: 'Marca', width: W, height: H, originX: 0, originY: 0 });
const ease = add(T.CubicEaseInterpolator, { x1: 0.42, y1: 0, x2: 0.58, y2: 1 });
const easeOut = add(T.CubicEaseInterpolator, { x1: 0.16, y1: 1, x2: 0.3, y2: 1 });

const shapeFrom = (parent, name, verts, origin, scale, color) => {
  const c = center(verts);
  const shape = add(T.Shape, {
    name,
    parentId: parent,
    x: (c[0] - origin[0]) * scale,
    y: (c[1] - origin[1]) * scale,
  });
  const path = add(T.PointsPath, { parentId: shape, isClosed: true });
  for (const v of verts) {
    const px = (v.p[0] - c[0]) * scale;
    const py = (v.p[1] - c[1]) * scale;
    const polar = (q) => {
      const dx = (q[0] - c[0]) * scale - px;
      const dy = (q[1] - c[1]) * scale - py;
      return [Math.atan2(dy, dx), Math.hypot(dx, dy)];
    };
    const [inRotation, inDistance] = polar(v.in);
    const [outRotation, outDistance] = polar(v.out);
    add(T.CubicDetachedVertex, {
      parentId: path,
      vertexX: px,
      vertexY: py,
      inRotation,
      inDistance,
      outRotation,
      outDistance,
    });
  }
  const fill = add(T.Fill, { parentId: shape });
  const solid = add(T.SolidColor, { parentId: fill, colorValue: color });
  return { shape, solid, x: (c[0] - origin[0]) * scale, y: (c[1] - origin[1]) * scale };
};

// O Rive desenha primeiro o que vem por último na hierarquia: o raio entra antes das peças para
// ficar na frente delas, e o anel do pulso entra por último para ficar atrás de tudo.
const mark = add(T.Node, { name: 'simbolo', parentId: artboard, x: W / 2, y: H / 2 });
const bolt = add(T.Node, { name: 'raio', parentId: mark, scaleX: 0.55, scaleY: 0.55, opacity: 0 });
const boltShape = shapeFrom(bolt, 'raio-forma', raio, raioCenter, SCALE * 0.9, CREME);
const pieces = symbol.map((verts, k) =>
  shapeFrom(mark, `peca-${k + 1}`, verts, symbolCenter, SCALE, AMARELO),
);
const ring = add(T.Shape, { name: 'anel', parentId: artboard, x: W / 2, y: H / 2, opacity: 0 });
add(T.Ellipse, { parentId: ring, ellipseWidth: 230, ellipseHeight: 230 });
const ringStroke = add(T.Stroke, { parentId: ring, thickness: 4 });
add(T.SolidColor, { parentId: ringStroke, colorValue: AMARELO });

// ── Animações ───────────────────────────────────────────────────────────────────────────────
const FPS = 60;
const animations = [];
const anim = (name, duration, loop, tracks) =>
  animations.push({ name, duration, loop, tracks }) - 1;
// track: [objeto, propriedade, [[frame, valor], ...], interpolador?]
const idle = anim('repouso', 240, 1, [
  [
    mark,
    'y',
    [
      [0, H / 2],
      [120, H / 2 - 6],
      [240, H / 2],
    ],
    ease,
  ],
  [
    mark,
    'rotation',
    [
      [0, -0.03],
      [120, 0.03],
      [240, -0.03],
    ],
    ease,
  ],
]);
const spread = 1.3;
const hover = anim('destaque', 30, 0, [
  ...pieces.flatMap((pc) => [
    [
      pc.shape,
      'x',
      [
        [0, pc.x],
        [30, pc.x * spread],
      ],
      easeOut,
    ],
    [
      pc.shape,
      'y',
      [
        [0, pc.y],
        [30, pc.y * spread],
      ],
      easeOut,
    ],
  ]),
  [
    bolt,
    'opacity',
    [
      [0, 0],
      [18, 1],
    ],
    easeOut,
  ],
  [
    bolt,
    'scaleX',
    [
      [0, 0.55],
      [30, 0.9],
    ],
    easeOut,
  ],
  [
    bolt,
    'scaleY',
    [
      [0, 0.55],
      [30, 0.9],
    ],
    easeOut,
  ],
  [
    mark,
    'rotation',
    [
      [0, 0],
      [30, 0],
    ],
    easeOut,
  ],
  [
    mark,
    'y',
    [
      [0, H / 2],
      [30, H / 2],
    ],
    easeOut,
  ],
]);
const rest = anim('calmo', 1, 0, [[ring, 'opacity', [[0, 0]]]]);
const pulse = anim('pulso', 42, 0, [
  [
    ring,
    'opacity',
    [
      [0, 0.9],
      [42, 0],
    ],
    easeOut,
  ],
  [
    ring,
    'scaleX',
    [
      [0, 0.6],
      [42, 1.35],
    ],
    easeOut,
  ],
  [
    ring,
    'scaleY',
    [
      [0, 0.6],
      [42, 1.35],
    ],
    easeOut,
  ],
  [
    mark,
    'scaleX',
    [
      [0, 1],
      [8, 0.92],
      [42, 1],
    ],
    ease,
  ],
  [
    mark,
    'scaleY',
    [
      [0, 1],
      [8, 0.92],
      [42, 1],
    ],
    ease,
  ],
  [
    boltShape.solid,
    'color',
    [
      [0, BRANCO],
      [42, CREME],
    ],
    ease,
  ],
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
    const byObject = new Map();
    for (const tr of a.tracks) {
      if (!byObject.has(tr[0])) byObject.set(tr[0], []);
      byObject.get(tr[0]).push(tr);
    }
    for (const [id, tracks] of byObject) {
      w.object(T.KeyedObject, { objectId: id });
      for (const [, prop, frames, interp] of tracks) {
        w.object(T.KeyedProperty, { propertyKey: KEY[prop] });
        for (const [frame, value] of frames) {
          const timing = {
            frame,
            interpolationType: interp === undefined ? 1 : 2,
            interpolatorId: interp,
          };
          if (prop === 'color') w.object(T.KeyFrameColor, { ...timing, colorKeyValue: value });
          else w.object(T.KeyFrameDouble, { ...timing, keyValue: value });
        }
      }
    }
  }
  // State machine "Interacao": entradas hover (bool) e pulse (trigger), duas camadas.
  w.object(T.StateMachine, { animationName: 'Interacao' });
  w.object(T.StateMachineBool, { smName: 'hover' }); // input 0
  w.object(T.StateMachineTrigger, { smName: 'pulse' }); // input 1
  const MIX = 220; // ms
  // Camada 1: repouso ⇄ destaque. Estados: 0 entry, 1 any, 2 exit, 3 repouso, 4 destaque.
  w.object(T.StateMachineLayer, { smName: 'Destaque' });
  w.object(T.EntryState);
  w.object(T.StateTransition, { stateToId: 3 });
  w.object(T.AnyState);
  w.object(T.ExitState);
  w.object(T.AnimationState, { animationId: idle });
  w.object(T.StateTransition, { stateToId: 4, transitionDuration: MIX });
  w.object(T.TransitionBoolCondition, { inputId: 0, opValue: 0 }); // hover == true
  w.object(T.AnimationState, { animationId: hover });
  w.object(T.StateTransition, { stateToId: 3, transitionDuration: MIX });
  w.object(T.TransitionBoolCondition, { inputId: 0, opValue: 1 }); // hover == false
  // Camada 2: pulso disparado de qualquer estado; volta ao calmo quando termina.
  // Estados: 0 entry, 1 any, 2 exit, 3 calmo, 4 pulso.
  w.object(T.StateMachineLayer, { smName: 'Pulso' });
  w.object(T.EntryState);
  w.object(T.StateTransition, { stateToId: 3 });
  w.object(T.AnyState);
  w.object(T.StateTransition, { stateToId: 4 });
  w.object(T.TransitionTriggerCondition, { inputId: 1 });
  w.object(T.ExitState);
  w.object(T.AnimationState, { animationId: rest });
  w.object(T.AnimationState, { animationId: pulse });
  w.object(T.StateTransition, { stateToId: 3, transitionFlags: 4 | 8, exitTime: 100 });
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
  autoplay: true, onLoad: () => { r.stateMachineInputs('Interacao')[0].value = true; window.ready = true; } });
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
    await tab.waitForTimeout(1200); // destaque (30 quadros) e mistura terminados
    const url = await tab.evaluate(() => document.getElementById('c').toDataURL('image/webp', 0.9));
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
