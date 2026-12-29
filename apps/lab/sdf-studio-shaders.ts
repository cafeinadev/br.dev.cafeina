/**
 * Texto SDF e ray marching (#67): um shader, dois modos, escrito uma vez e publicado em WGSL
 * (WebGPU) e GLSL ES 3.0 (WebGL2) pelo shader-source.ts (#204).
 *
 * Modo 0, texto SDF: o campo de distância de "Cafeína Dev" (media/sdf-text.png, gerado por
 * scripts/sdf/text_sdf.py) é recortado com fwidth(), então a borda fica com um pixel de
 * antialias em qualquer zoom. A mesma distância dá contorno e brilho, e a fusão mistura o texto
 * com o hexágono do símbolo.
 *
 * Modo 1, ray marching: o hexágono da marca extrudado e vazado pelo raio, com três gotas de café
 * que se fundem a ele por smooth min, sobre um chão com sombra suave e oclusão ambiente. Os passos
 * de marcha vêm do uniform (qualidade adaptativa).
 */

import { SDF_SHAPES } from './sdf-shapes.ts';
import type { ShaderSource } from './shader-source.ts';

/** Textura do texto: tamanho e alcance da distância, iguais aos de scripts/sdf/text_sdf.py. */
export const SDF_TEXT = { width: 1024, height: 256, spread: 24 } as const;

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));

/** O registry:export lê id e name daqui. */
export const SDF_STUDIO_SHADER: ShaderSource = {
  id: 'sdf-studio',
  name: 'SDF Text & Ray Marching',
  // mode (0 texto, 1 ray marching), morph e energy (0–1), pointer (-1..1).
  uniforms: [
    ['res', 'vec2f'],
    ['time', 'f32'],
    ['mode', 'f32'],
    ['steps', 'f32'],
    ['zoom', 'f32'],
    ['morph', 'f32'],
    ['energy', 'f32'],
    ['yaw', 'f32'],
    ['pitch', 'f32'],
    ['pointer', 'vec2f'],
  ],
  texture: 'bottom',
  body: /* wgsl */ `const TEX: vec2f = vec2f(${f(SDF_TEXT.width)}, ${f(SDF_TEXT.height)});
const SPREAD: f32 = ${f(SDF_TEXT.spread)};
const YELLOW: vec3f = vec3f(0.992, 0.855, 0.051);
const CREAM: vec3f = vec3f(1.0, 0.957, 0.761);
const LIN_YELLOW: vec3f = vec3f(0.982, 0.708, 0.004);

${SDF_SHAPES}

// ── Modo texto ─────────────────────────────────────────────────────────────────────────────
// Ponto do campo do texto sob o pixel. Em zoom 1 a frase ocupa 90% da largura; o ponteiro escolhe o
// ponto ampliado.
fn textPoint(frag: vec2f) -> vec2f {
  let s: f32 = TEX.x / (0.9 * u.res.x) / u.zoom;
  let focus: vec2f = vec2f(u.pointer.x * 0.5 * TEX.x, -u.pointer.y * 0.5 * TEX.y) * (1.0 - 1.0 / u.zoom);
  return TEX * 0.5 + focus + (frag - u.res * 0.5) * s;
}

fn textColor(frag: vec2f) -> vec3f {
  let res: vec2f = u.res;
  let morph: f32 = u.morph;
  let energy: f32 = u.energy;
  let t: vec2f = textPoint(frag);
  let dText: f32 = (texel(t / TEX).r - 0.5) * 2.0 * SPREAD;
  let dHex: f32 = -sdHex(rot(t - TEX * 0.5, 0.5236), 104.0);
  let dRaio: f32 = sdRaio((t - TEX * 0.5) / vec2f(170.0, -170.0)) * 170.0;
  // Fusão: o texto escorre para o hexágono (smooth min nas distâncias com sinal trocado) e o
  // raio é entalhado por cima de tudo, como no símbolo.
  // O hexágono cresce do centro e o raio vai sendo entalhado conforme a fusão avança.
  let m: f32 = smoothstep(0.0, 1.0, morph);
  let merged: f32 = -smin(-dText, -(dHex - (1.0 - m) * 130.0), 40.0 * morph + 0.001);
  let d: f32 = min(merged, dRaio + (1.0 - m) * 40.0);
  let fw: f32 = max(fwidth(d), 0.0001);
  let fill: f32 = clamp(d / fw + 0.5, 0.0, 1.0);
  let line: f32 = clamp((2.5 - abs(d + 9.0)) / fw, 0.0, 1.0);
  let glow: f32 = exp(-max(-d, 0.0) / (7.0 + 9.0 * energy)) * (0.35 + 0.5 * energy);
  var col: vec3f = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.13, 0.12, 0.07), frag.y / res.y);
  col += YELLOW * glow * (1.0 - fill);
  col = mix(col, CREAM, line * (1.0 - fill));
  col = mix(col, YELLOW, fill);
  return col;
}

// ── Modo ray marching ──────────────────────────────────────────────────────────────────────
fn mapScene(p: vec3f) -> vec2f {
  let time: f32 = u.time;
  var q: vec3f = p - vec3f(0.0, 1.05, 0.0);
  let xz: vec2f = rot(q.xz, time * 0.35);
  q = vec3f(xz.x, q.y, xz.y);
  let hex2: f32 = sdHex(rot(q.xy, 0.5236), 0.78);
  let slab: vec2f = vec2f(hex2, abs(q.z) - 0.2);
  var mark: f32 = min(max(slab.x, slab.y), 0.0) + length(max(slab, vec2f(0.0))) - 0.03;
  let bolt: f32 = sdRaio(q.xy / 0.95) * 0.95;
  mark = max(mark, -(bolt - 0.02));
  var d: f32 = mark;
  var id: f32 = 1.0;
  for (var i: i32 = 0; i < 3; i++) {
    let a: f32 = f32(i) * 2.094 + time * 0.8;
    let c: vec3f = vec3f(cos(a) * 1.15, 1.05 + 0.35 * sin(time * 1.3 + f32(i) * 1.7), sin(a) * 1.15);
    let drop: f32 = length(p - c) - (0.2 + 0.05 * u.energy);
    let blended: f32 = smin(d, drop, 0.45);
    if (drop < d) { id = 2.0; }
    d = blended;
  }
  let ground: f32 = p.y;
  if (ground < d) { return vec2f(ground, 0.0); }
  return vec2f(d, id);
}

fn sceneNormal(p: vec3f) -> vec3f {
  let e: vec2f = vec2f(0.0015, -0.0015);
  return normalize(
    e.xyy * mapScene(p + e.xyy).x + e.yyx * mapScene(p + e.yyx).x +
    e.yxy * mapScene(p + e.yxy).x + e.xxx * mapScene(p + e.xxx).x);
}

fn softShadow(ro: vec3f, rd: vec3f, steps: i32) -> f32 {
  var res: f32 = 1.0;
  var t: f32 = 0.03;
  for (var i: i32 = 0; i < 64; i++) {
    if (i >= steps) { break; }
    let h: f32 = mapScene(ro + rd * t).x;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.01 || t > 6.0) { break; }
  }
  return clamp(res, 0.0, 1.0);
}

fn occlusion(p: vec3f, n: vec3f) -> f32 {
  var o: f32 = 0.0;
  var w: f32 = 1.0;
  for (var i: i32 = 1; i <= 4; i++) {
    let h: f32 = 0.06 * f32(i);
    o += (h - mapScene(p + n * h).x) * w;
    w *= 0.7;
  }
  return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}

fn marchColor(frag: vec2f) -> vec3f {
  let res: vec2f = u.res;
  let steps: i32 = i32(u.steps);
  let yaw: f32 = u.yaw;
  let pitch: f32 = u.pitch;
  let ro: vec3f = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * 4.4 + vec3f(0.0, 0.9, 0.0);
  let ta: vec3f = vec3f(0.0, 0.95, 0.0);
  let fw: vec3f = normalize(ta - ro);
  let rt: vec3f = normalize(cross(fw, vec3f(0.0, 1.0, 0.0)));
  let up: vec3f = cross(rt, fw);
  let uv: vec2f = (frag - res * 0.5) / res.y * vec2f(1.0, -1.0);
  let rd: vec3f = normalize(uv.x * rt + uv.y * up + 1.6 * fw);
  var t: f32 = 0.0;
  var hit: vec2f = vec2f(-1.0);
  for (var i: i32 = 0; i < 256; i++) {
    if (i >= steps) { break; }
    let h: vec2f = mapScene(ro + rd * t);
    if (h.x < 0.0008 * t) { hit = vec2f(t, h.y); break; }
    t += h.x;
    if (t > 18.0) { break; }
  }
  let sky: vec3f = mix(vec3f(0.014, 0.014, 0.01), vec3f(0.002, 0.002, 0.0015), clamp(rd.y * 2.0, 0.0, 1.0));
  if (hit.x < 0.0) { return pow(sky, vec3f(0.4545)); }
  let p: vec3f = ro + rd * hit.x;
  let n: vec3f = sceneNormal(p);
  let light: vec3f = normalize(vec3f(-0.55 + 0.5 * u.pointer.x, 0.85, 0.45 + 0.3 * u.pointer.y));
  var base: vec3f = vec3f(0.025, 0.025, 0.02);
  var spec: f32 = 0.15;
  if (hit.y > 1.5) { base = vec3f(0.05, 0.018, 0.006); spec = 0.9; }
  else if (hit.y > 0.5) { base = LIN_YELLOW * 0.85; spec = 0.4; }
  let dif: f32 = max(dot(n, light), 0.0) * softShadow(p + n * 0.002, light, max(steps / 4, 8));
  let ao: f32 = occlusion(p, n);
  let h: vec3f = normalize(light - rd);
  let sp: f32 = pow(max(dot(n, h), 0.0), 48.0) * spec;
  let fres: f32 = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
  var col: vec3f = base * (0.18 * ao + 1.15 * dif) + sp * dif + fres * 0.12 * ao;
  col += LIN_YELLOW * u.energy * 0.25 * f32(hit.y > 0.5);
  col = mix(col, sky, 1.0 - exp(-0.0025 * hit.x * hit.x));
  return pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(0.4545));
}

fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  // O texto e a cena usam pixels com a origem no topo, como a imagem do campo.
  let down: vec2f = vec2f(uv.x, 1.0 - uv.y) * u.res;
  var col: vec3f = vec3f(0.0);
  if (u.mode < 0.5) { col = textColor(down); } else { col = marchColor(down); }
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
};
