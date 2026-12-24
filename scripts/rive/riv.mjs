/**
 * Base dos geradores de .riv (marca.mjs e marca-motion.mjs): formato binário do runtime do Rive
 * (cabeçalho "RIVE" 7.x, objetos com typeKey e propriedades), leitura dos SVGs oficiais em
 * public/brand/logos/, cena, animações, state machine e linha de comando. Os números de tipo e
 * propriedade vêm dos *_base.hpp gerados do rive-runtime (MIT).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const MEDIA = resolve(ROOT, 'apps/lab/media');

// ── Formato ─────────────────────────────────────────────────────────────────────────────────
export const T = {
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
  trimStart: 114,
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
/** Contornos de um `d`: uma lista de segmentos por subcaminho. */
function parsePath(d) {
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g);
  const contours = [];
  let segs = [];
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
        if (segs.length) contours.push(segs);
        segs = [];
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
  contours.push(segs);
  return contours;
}

/** Vértices com tangentes de entrada e saída (coordenadas absolutas do SVG). */
function vertices(segs) {
  const n = segs.length;
  return segs.map((seg, k) => {
    const prev = segs[(k - 1 + n) % n];
    return { p: seg.from, in: prev.c2, out: seg.c1 };
  });
}

export const svgPaths = (file) =>
  [
    ...readFileSync(resolve(ROOT, 'public/brand/logos', file), 'utf8').matchAll(/ d="([^"]+)"/g),
  ].map((m) => vertices(parsePath(m[1])[0]));

/** Todas as formas do SVG, na ordem do arquivo: cor e contornos (letras vazadas têm mais de um). */
export const svgShapes = (file) =>
  [
    ...readFileSync(resolve(ROOT, 'public/brand/logos', file), 'utf8').matchAll(
      /<(path|polygon|rect)\s([^>]*)>/g,
    ),
  ].map(([, tag, text]) => {
    const get = (name) => text.match(new RegExp(`(?:^|\\s)${name}="([^"]+)"`))[1];
    const [x, y, w, h] = tag === 'rect' ? ['x', 'y', 'width', 'height'].map(get).map(Number) : [];
    const d = {
      path: () => get('d'),
      polygon: () => `M${get('points')}Z`,
      rect: () => `M${x} ${y}H${x + w}V${y + h}H${x}Z`,
    }[tag]();
    return { fill: get('fill'), contours: parsePath(d).map(vertices) };
  });

export const alpha = (color, a) => ((Math.round(a * 255) << 24) | (color & 0xffffff)) >>> 0;
/** Centro da caixa que envolve os vértices. */
export const center = (pts) => {
  const xs = pts.map((v) => v.p[0]);
  const ys = pts.map((v) => v.p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

// ── Cena e animações ────────────────────────────────────────────────────────────────────────
export const pose = (object, values) =>
  Object.entries(values).map(([prop, value]) => [object, prop, [[0, value]]]);
export const scale = (object, frames, interp) => [
  [object, 'scaleX', frames, interp],
  [object, 'scaleY', frames, interp],
];

/** Cena com um artboard. Os índices devolvidos por add() são os ids usados no arquivo. */
export function createScene(name, width, height) {
  const objects = []; // objetos do artboard; índice 0 é o próprio artboard
  const add = (type, props) => objects.push({ type, props }) - 1;
  const node = (name, parentId, props = {}) => add(T.Node, { name, parentId, ...props });
  const artboard = add(T.Artboard, { name, width, height, originX: 0, originY: 0 });

  /** Contorno do SVG com `c` na origem da forma; cantos sem tangente viram vértices retos. */
  const outline = (shape, verts, scale, c = center(verts)) => {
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

  const animations = [];
  // track: [objeto, propriedade, [[frame, valor, interpolador?], ...], interpolador padrão?]
  const anim = (name, duration, loop, tracks) =>
    animations.push({ name, duration, loop, tracks }) - 1;

  /** Escreve cabeçalho, objetos, animações e a state machine descrita por `machine`. */
  const build = (machineName, machine) => {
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
        fps: 60,
        duration: a.duration,
        loopValue: a.loop,
      });
      const byObject = Map.groupBy(a.tracks, ([object]) => object);
      for (const [id, tracks] of byObject) {
        w.object(T.KeyedObject, { objectId: id });
        for (const [, prop, frames, interp] of tracks) {
          w.object(T.KeyedProperty, { propertyKey: KEY[prop] });
          for (const [frame, value, own = interp] of frames) {
            // 0 segura o valor até a próxima chave, 1 é linear e 2 usa um interpolador.
            const timing =
              own === 'hold'
                ? { frame, interpolationType: 0 }
                : {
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

    w.object(T.StateMachine, { animationName: machineName });
    machine(createMachine(w));
    return Buffer.from(w.bytes);
  };
  return { objects, animations, artboard, add, node, outline, solidFill, glowFill, anim, build };
}

function createMachine(w) {
  const inputs = {};
  const input = (type, smName) => {
    inputs[smName] = Object.keys(inputs).length;
    w.object(type, { smName });
  };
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
  /** Mistura duas poses pela posição de uma entrada numérica, de -100 a 100. */
  const blend = (name, [low, high]) => {
    w.object(T.BlendState1D, { blendInputId: inputs[name] });
    w.object(T.BlendAnimation1D, { blendAnimationId: low, blendValue: -100 });
    w.object(T.BlendAnimation1D, { blendAnimationId: high, blendValue: 100 });
  };
  /**
   * O runtime mistura as duas poses em sequência sobre o valor atual. A camada de base repõe a
   * primeira pose a cada quadro, e assim a mistura é linear e o centro fica mesmo sem desvio.
   */
  const gaze = (name, poses) => {
    layer(`Base ${name}`);
    state(poses[0]);
    layer(`Olhar ${name}`);
    blend(name, poses);
  };
  return { input, layer, state, when, fired, finished, gaze };
}

// ── Pôster e linha de comando ───────────────────────────────────────────────────────────────
async function renderPoster({ riv, poster, width, height, stateMachine, inputs }) {
  const files = {
    '/rive.js': [resolve(ROOT, 'node_modules/@rive-app/canvas-lite/rive.js'), 'text/javascript'],
    '/rive.wasm': [
      resolve(ROOT, 'node_modules/@rive-app/canvas-lite/rive.wasm'),
      'application/wasm',
    ],
    '/arquivo.riv': [riv, 'application/octet-stream'],
  };
  const page = `<!doctype html><body style="margin:0;background:transparent">
<canvas id="c" width="${width * 2}" height="${height * 2}"></canvas><script src="/rive.js"></script><script>
rive.RuntimeLoader.setWasmUrl('/rive.wasm');
rive.RuntimeLoader.setWasmFallbackUrl(null);
const r = new rive.Rive({ src: '/arquivo.riv', canvas: document.getElementById('c'), stateMachine: '${stateMachine}',
  autoplay: true, onLoad: () => { const set = (name, value) => { r.stateMachineInputs('${stateMachine}').find((i) => i.name === name).value = value; };
  for (const [name, value] of Object.entries(${JSON.stringify(inputs)})) set(name, value); window.ready = true; } });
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
    await tab.waitForTimeout(3000); // aberturas e misturas terminadas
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
    writeFileSync(poster, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${basename(poster)}: ${readFileSync(poster).length} bytes`);
  } finally {
    await browser.close();
    server.close();
  }
}

/** Trata --check, --poster e a escrita do arquivo. `name` é o do .riv, sem extensão. */
export async function runCli({ name, data, scene, ...poster }) {
  const riv = resolve(MEDIA, `${name}.riv`);
  if (process.argv.includes('--check')) {
    if (!readFileSync(riv).equals(data)) {
      console.error(`✗ ${name}.riv desatualizado: rode npm run rive:build`);
      process.exit(1);
    }
    console.log(`✓ ${name}.riv sincronizado com o gerador.`);
  } else if (process.argv.includes('--poster')) {
    await renderPoster({ riv, poster: resolve(MEDIA, `${name}-poster.webp`), ...poster });
  } else {
    writeFileSync(riv, data);
    console.log(
      `${name}.riv: ${data.length} bytes, ${scene.objects.length} objetos, ${scene.animations.length} animações`,
    );
  }
}
