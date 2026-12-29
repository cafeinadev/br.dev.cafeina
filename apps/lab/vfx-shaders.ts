/**
 * Shaders do VFX Bench (2.9 / #57), escritos uma vez e publicados em WGSL (WebGPU) e GLSL (WebGL2
 * ou WebGL1) pelo shader-source.ts (#204).
 */
import { toGlsl, toWgsl, uniformFloats, type ShaderSource } from './shader-source.ts';

export type ShaderId = 'fbm' | 'ribbed' | 'bayer' | 'bloom';

const NOISE = /* wgsl */ `fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7)) + u.seed) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i: vec2f = floor(p);
  let f: vec2f = fract(p);
  let w: vec2f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), w.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(start: vec2f) -> f32 {
  var v: f32 = 0.0;
  var a: f32 = 0.5;
  var p: vec2f = start;
  for (var i: i32 = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
  return v;
}`;

/** O registry:export lê id e name daqui. */
const SHADERS: Record<ShaderId, { name: string; body: string }> = {
  fbm: {
    name: 'Liquid Amber FBM',
    body: /* wgsl */ `fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  let p: vec2f = (uv - 0.5) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let q: vec2f = vec2f(fbm(p * u.freq + u.time * 0.28), fbm(p * u.freq + u.pointer));
  let n: f32 = fbm(p * u.freq + q * 2.1 + u.time * 0.18);
  var c: vec3f = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.55, 0.27, 0.04), smoothstep(0.22, 0.68, n));
  c = mix(c, vec3f(0.992, 0.855, 0.051), smoothstep(0.62, 0.96, n) * u.intensity);
  return vec4f(c, 1.0);
}`,
  },
  ribbed: {
    name: 'Ribbed Glass Refraction',
    body: /* wgsl */ `fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  let flutes: f32 = max(6.0, u.freq * 5.0);
  let phase: f32 = sin(uv.x * flutes * 6.283 + u.time * 1.4 + u.pointer.x * 4.0);
  let disp: f32 = (0.006 * u.intensity) * phase;
  let r: f32 = texel(clamp(vec2f(uv.x + disp * 1.3, uv.y + phase * 0.002), vec2f(0.0), vec2f(1.0))).r;
  let g: f32 = texel(clamp(vec2f(uv.x + disp, uv.y), vec2f(0.0), vec2f(1.0))).g;
  let b: f32 = texel(clamp(vec2f(uv.x + disp * 0.7, uv.y - phase * 0.002), vec2f(0.0), vec2f(1.0))).b;
  let ridge: f32 = pow(max(0.0, phase), 5.0) * 0.18 * u.intensity;
  return vec4f(clamp(vec3f(r, g, b) + ridge * vec3f(1.0, 0.9, 0.55), vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  },
  bayer: {
    name: 'Editorial Bayer 8x8',
    body: /* wgsl */ `fn bayer2(p: vec2f) -> f32 {
  let m: vec2f = floor(p) - 2.0 * floor(floor(p) / 2.0);
  let v: f32 = 2.0 * m.y + 3.0 * m.x;
  return (v - 4.0 * floor(v / 4.0)) * 0.25;
}
fn bayer8(p: vec2f) -> f32 {
  return (bayer2(p) * 16.0 + bayer2(p * 0.5) * 4.0 + bayer2(p * 0.25)) / 64.0;
}
fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  let p: vec2f = (uv - u.pointer * 0.5 - 0.5) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let wave: f32 = 0.5 + 0.5 * sin(length(p) * u.freq * 3.0 - u.time * 2.0 + fbm(p * 3.0) * 3.2);
  let lum: f32 = clamp(wave * (1.15 - length(p) * 0.85) * u.intensity, 0.0, 1.0);
  let thr: f32 = bayer8(frag / 2.0);
  var col: vec3f = vec3f(0.067, 0.071, 0.035);
  if (lum > thr) { col = vec3f(0.992, 0.855, 0.051); }
  return vec4f(col, 1.0);
}`,
  },
  bloom: {
    name: 'Bloom / Chromatic Lens',
    body: /* wgsl */ `fn ringLum(p: vec2f, off: f32) -> f32 {
  let d: f32 = abs(length(p + vec2f(off, 0.0)) - 0.28);
  return exp(-d * (8.0 + u.freq * 1.8)) * u.intensity;
}
fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  let p: vec2f = (uv - 0.5 - u.pointer * 0.25) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let dir: vec2f = normalize(p + vec2f(0.0001));
  let shift: f32 = 0.035 * u.intensity * (0.6 + 0.4 * sin(u.time * 1.7));
  let core: f32 = ringLum(p, 0.0);
  let warm: f32 = ringLum(p + dir * shift, 0.0);
  let cool: f32 = ringLum(p - dir * shift, 0.0);
  let glow: f32 = exp(-abs(length(p) - 0.28) * 3.5) * 0.1 * u.intensity;
  var col: vec3f = vec3f(0.067, 0.071, 0.035);
  col += vec3f(0.992, 0.855, 0.051) * (core * 0.8 + glow);
  col += vec3f(0.95, 0.2, 0.05) * max(0.0, warm - core) * 1.4;
  col += vec3f(0.2, 0.5, 1.0) * max(0.0, cool - core) * 1.4;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  },
};

export const vfxShader = (id: ShaderId): ShaderSource => ({
  id,
  name: SHADERS[id].name,
  uniforms: [
    ['res', 'vec2f'],
    ['pointer', 'vec2f'],
    ['time', 'f32'],
    ['seed', 'f32'],
    ['freq', 'f32'],
    ['intensity', 'f32'],
  ],
  texture: 'top',
  body: `${NOISE}\n${SHADERS[id].body}`,
});

export const UNIFORM_FLOATS = uniformFloats(vfxShader('fbm'));

export interface VfxUniforms {
  time: number;
  seed: number;
  freq: number;
  intensity: number;
  pointerX: number;
  pointerY: number;
}

/** Os floats do buffer, na ordem de `uniforms`, para os dois backends. */
export const packUniforms = (u: VfxUniforms, width: number, height: number) =>
  new Float32Array([width, height, u.pointerX, u.pointerY, u.time, u.seed, u.freq, u.intensity]);

export const wgslSource = (id: ShaderId) => toWgsl(vfxShader(id));
/** GLSL ES 1.00: o mesmo texto compila no WebGL2 e no WebGL1. */
export const glslSource = (id: ShaderId) => toGlsl(vfxShader(id), 100);
