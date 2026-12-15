/**
 * Shaders do VFX Bench em WGSL (2.9 / #57): mesmo resultado visual dos fragment shaders GLSL,
 * com quad de tela cheia em um triângulo, uniforms num único buffer e textura tipográfica.
 */
export type ShaderId = 'fbm' | 'ribbed' | 'bayer' | 'bloom';

/** Layout do buffer de uniforms: 8 floats (32 bytes), na ordem da struct Uniforms. */
export const UNIFORM_FLOATS = 8;

export const WGSL_HEADER = `struct Uniforms {
  res: vec2f,
  pointer: vec2f,
  time: f32,
  seed: f32,
  freq: f32,
  intensity: f32,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var typeTex: texture_2d<f32>;
@group(0) @binding(2) var typeSampler: sampler;

struct VertexOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  var corners = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var out: VertexOut;
  out.pos = vec4f(corners[index], 0.0, 1.0);
  out.uv = corners[index] * 0.5 + 0.5;
  return out;
}

fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7)) + u.seed) * 43758.5453); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), w.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(start: vec2f) -> f32 {
  var v = 0.0;
  var a = 0.5;
  var p = start;
  for (var i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
  return v;
}`;

export const WGSL_BODIES: Record<ShaderId, string> = {
  fbm: `@fragment
fn fs_main(frag: VertexOut) -> @location(0) vec4f {
  let uv = (frag.uv - 0.5) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let q = vec2f(fbm(uv * u.freq + u.time * 0.28), fbm(uv * u.freq + u.pointer));
  let n = fbm(uv * u.freq + q * 2.1 + u.time * 0.18);
  var c = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.55, 0.27, 0.04), smoothstep(0.22, 0.68, n));
  c = mix(c, vec3f(0.992, 0.855, 0.051), smoothstep(0.62, 0.96, n) * u.intensity);
  return vec4f(c, 1.0);
}`,
  ribbed: `fn sampleType(uv: vec2f) -> vec4f {
  // A textura começa no topo; o uv do quad começa embaixo, como no GLSL com UNPACK_FLIP_Y.
  return textureSampleLevel(typeTex, typeSampler, vec2f(uv.x, 1.0 - uv.y), 0.0);
}
@fragment
fn fs_main(frag: VertexOut) -> @location(0) vec4f {
  let flutes = max(6.0, u.freq * 5.0);
  let phase = sin(frag.uv.x * flutes * 6.283 + u.time * 1.4 + u.pointer.x * 4.0);
  let disp = (0.006 * u.intensity) * phase;
  let r = sampleType(clamp(vec2f(frag.uv.x + disp * 1.3, frag.uv.y + phase * 0.002), vec2f(0.0), vec2f(1.0))).r;
  let g = sampleType(clamp(vec2f(frag.uv.x + disp, frag.uv.y), vec2f(0.0), vec2f(1.0))).g;
  let b = sampleType(clamp(vec2f(frag.uv.x + disp * 0.7, frag.uv.y - phase * 0.002), vec2f(0.0), vec2f(1.0))).b;
  let ridge = pow(max(0.0, phase), 5.0) * 0.18 * u.intensity;
  return vec4f(clamp(vec3f(r, g, b) + ridge * vec3f(1.0, 0.9, 0.55), vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  bayer: `fn bayer2(p: vec2f) -> f32 {
  let m = floor(p) - 2.0 * floor(floor(p) / 2.0);
  let v = 2.0 * m.y + 3.0 * m.x;
  return (v - 4.0 * floor(v / 4.0)) * 0.25;
}
fn bayer8(p: vec2f) -> f32 {
  return (bayer2(p) * 16.0 + bayer2(p * 0.5) * 4.0 + bayer2(p * 0.25)) / 64.0;
}
@fragment
fn fs_main(frag: VertexOut) -> @location(0) vec4f {
  let p = (frag.uv - u.pointer * 0.5 - 0.5) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let wave = 0.5 + 0.5 * sin(length(p) * u.freq * 3.0 - u.time * 2.0 + fbm(p * 3.0) * 3.2);
  let lum = clamp(wave * (1.15 - length(p) * 0.85) * u.intensity, 0.0, 1.0);
  // gl_FragCoord tem origem embaixo; @builtin(position), no topo.
  let thr = bayer8(vec2f(frag.pos.x, u.res.y - frag.pos.y) / 2.0);
  let col = select(vec3f(0.067, 0.071, 0.035), vec3f(0.992, 0.855, 0.051), lum > thr);
  return vec4f(col, 1.0);
}`,
  bloom: `fn ringLum(p: vec2f, off: f32) -> f32 {
  let d = abs(length(p + vec2f(off, 0.0)) - 0.28);
  return exp(-d * (8.0 + u.freq * 1.8)) * u.intensity;
}
@fragment
fn fs_main(frag: VertexOut) -> @location(0) vec4f {
  let p = (frag.uv - 0.5 - u.pointer * 0.25) * vec2f(u.res.x / max(u.res.y, 1.0), 1.0);
  let dir = normalize(p + vec2f(0.0001));
  let shift = 0.035 * u.intensity * (0.6 + 0.4 * sin(u.time * 1.7));
  let core = ringLum(p, 0.0);
  let warm = ringLum(p + dir * shift, 0.0);
  let cool = ringLum(p - dir * shift, 0.0);
  let glow = exp(-abs(length(p) - 0.28) * 3.5) * 0.1 * u.intensity;
  var col = vec3f(0.067, 0.071, 0.035);
  col += vec3f(0.992, 0.855, 0.051) * (core * 0.8 + glow);
  col += vec3f(0.95, 0.2, 0.05) * max(0.0, warm - core) * 1.4;
  col += vec3f(0.2, 0.5, 1.0) * max(0.0, cool - core) * 1.4;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
};

export const wgslSource = (id: ShaderId) => `${WGSL_HEADER}\n\n${WGSL_BODIES[id]}`;
