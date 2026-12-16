/**
 * Texto SDF e ray marching (#67): um shader, dois modos, em WGSL (WebGPU) e GLSL ES 3.0 (WebGL2).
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

/** Identificação do shader no manifesto (registry:export lê este objeto). */
export const SDF_STUDIO_SHADER = { id: 'sdf-studio', name: 'SDF Text & Ray Marching' } as const;

/**
 * Uniforms em 12 floats (48 bytes), na mesma ordem nos dois backends:
 * a = res.xy, time, mode (0 texto, 1 ray marching)
 * b = steps, zoom, morph (0–1), energy (0–1)
 * c = yaw, pitch, pointer.xy (-1..1)
 */
export const SDF_STUDIO_UNIFORM_FLOATS = 12;

/** Textura do texto: tamanho e alcance da distância, iguais aos de scripts/sdf/text_sdf.py. */
export const SDF_TEXT = { width: 1024, height: 256, spread: 24 } as const;

/** Vértices do raio oficial (public/brand/logos/raio.svg), centrados e normalizados. */
const RAIO = [
  [-0.33, -0.1],
  [-0.062, -0.108],
  [-0.03, -0.464],
  [0.342, 0.11],
  [0.1, 0.122],
  [0.1, 0.458],
] as const;

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));
const wgslPoints = RAIO.map(([x, y]) => `vec2f(${x}, ${y})`).join(', ');
const glslPoints = RAIO.map(([x, y]) => `vec2(${x}, ${y})`).join(', ');
const TEX = `${f(SDF_TEXT.width)}, ${f(SDF_TEXT.height)}`;
const SPREAD = f(SDF_TEXT.spread);

export const SDF_STUDIO_WGSL = /* wgsl */ `struct Uniforms {
  a: vec4f,
  b: vec4f,
  c: vec4f,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var textSampler: sampler;
@group(0) @binding(2) var textTex: texture_2d<f32>;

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

const TEX = vec2f(${TEX});
const SPREAD = ${SPREAD};
const YELLOW = vec3f(0.992, 0.855, 0.051);
const CREAM = vec3f(1.0, 0.957, 0.761);
const LIN_YELLOW = vec3f(0.982, 0.708, 0.004);

fn rot(p: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

fn sdHex(q: vec2f, r: f32) -> f32 {
  let k = vec3f(-0.866025404, 0.5, 0.577350269);
  var p = abs(q);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2f(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

fn sdRaio(p: vec2f) -> f32 {
  var v = array<vec2f, 6>(${wgslPoints});
  var d = dot(p - v[0], p - v[0]);
  var s = 1.0;
  var j = 5u;
  for (var i = 0u; i < 6u; i++) {
    let e = v[j] - v[i];
    let w = p - v[i];
    let b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    let c = vec3<bool>(p.y >= v[i].y, (p.y < v[j].y), (e.x * w.y > e.y * w.x));
    if (all(c) || all(!c)) { s = -s; }
    j = i;
  }
  return s * sqrt(d);
}

// ── Modo texto ─────────────────────────────────────────────────────────────────────────────
fn textColor(frag: vec2f, raw: f32) -> vec3f {
  let res = u.a.xy;
  let zoom = u.b.y;
  let morph = u.b.z;
  let energy = u.b.w;
  // Em zoom 1 a frase ocupa 90% da largura; o ponteiro escolhe o ponto ampliado.
  let s = TEX.x / (0.9 * res.x) / zoom;
  let focus = vec2f(u.c.z * 0.5 * TEX.x, -u.c.w * 0.5 * TEX.y) * (1.0 - 1.0 / zoom);
  let t = TEX * 0.5 + focus + (frag - res * 0.5) * s;
  let dText = (raw - 0.5) * 2.0 * SPREAD;
  let dHex = -sdHex(rot(t - TEX * 0.5, 0.5236), 104.0);
  let dRaio = sdRaio((t - TEX * 0.5) / vec2f(170.0, -170.0)) * 170.0;
  // Fusão: o texto escorre para o hexágono (smooth min nas distâncias com sinal trocado) e o
  // raio é entalhado por cima de tudo, como no símbolo.
  // O hexágono cresce do centro e o raio vai sendo entalhado conforme a fusão avança.
  let m = smoothstep(0.0, 1.0, morph);
  let merged = -smin(-dText, -(dHex - (1.0 - m) * 130.0), 40.0 * morph + 0.001);
  let d = min(merged, dRaio + (1.0 - m) * 40.0);
  let fw = max(fwidth(d), 0.0001);
  let fill = clamp(d / fw + 0.5, 0.0, 1.0);
  let line = clamp((2.5 - abs(d + 9.0)) / fw, 0.0, 1.0);
  let glow = exp(-max(-d, 0.0) / (7.0 + 9.0 * energy)) * (0.35 + 0.5 * energy);
  var col = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.13, 0.12, 0.07), frag.y / res.y);
  col += YELLOW * glow * (1.0 - fill);
  col = mix(col, CREAM, line * (1.0 - fill));
  col = mix(col, YELLOW, fill);
  return col;
}

// ── Modo ray marching ──────────────────────────────────────────────────────────────────────
fn mapScene(p: vec3f) -> vec2f {
  let time = u.a.z;
  var q = p - vec3f(0.0, 1.05, 0.0);
  let xz = rot(q.xz, time * 0.35);
  q = vec3f(xz.x, q.y, xz.y);
  let hex2 = sdHex(rot(q.xy, 0.5236), 0.78);
  let slab = vec2f(hex2, abs(q.z) - 0.2);
  var mark = min(max(slab.x, slab.y), 0.0) + length(max(slab, vec2f(0.0))) - 0.03;
  let bolt = sdRaio(q.xy / 0.95) * 0.95;
  mark = max(mark, -(bolt - 0.02));
  var d = mark;
  var id = 1.0;
  for (var i = 0; i < 3; i++) {
    let a = f32(i) * 2.094 + time * 0.8;
    let c = vec3f(cos(a) * 1.15, 1.05 + 0.35 * sin(time * 1.3 + f32(i) * 1.7), sin(a) * 1.15);
    let drop = length(p - c) - (0.2 + 0.05 * u.b.w);
    let blended = smin(d, drop, 0.45);
    if (drop < d) { id = 2.0; }
    d = blended;
  }
  let ground = p.y;
  if (ground < d) { return vec2f(ground, 0.0); }
  return vec2f(d, id);
}

fn sceneNormal(p: vec3f) -> vec3f {
  let e = vec2f(0.0015, -0.0015);
  return normalize(
    e.xyy * mapScene(p + e.xyy).x + e.yyx * mapScene(p + e.yyx).x +
    e.yxy * mapScene(p + e.yxy).x + e.xxx * mapScene(p + e.xxx).x);
}

fn softShadow(ro: vec3f, rd: vec3f, steps: i32) -> f32 {
  var res = 1.0;
  var t = 0.03;
  for (var i = 0; i < steps; i++) {
    let h = mapScene(ro + rd * t).x;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.01 || t > 6.0) { break; }
  }
  return clamp(res, 0.0, 1.0);
}

fn occlusion(p: vec3f, n: vec3f) -> f32 {
  var o = 0.0;
  var w = 1.0;
  for (var i = 1; i <= 4; i++) {
    let h = 0.06 * f32(i);
    o += (h - mapScene(p + n * h).x) * w;
    w *= 0.7;
  }
  return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}

fn marchColor(frag: vec2f) -> vec3f {
  let res = u.a.xy;
  let steps = i32(u.b.x);
  let yaw = u.c.x;
  let pitch = u.c.y;
  let ro = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * 4.4 + vec3f(0.0, 0.9, 0.0);
  let ta = vec3f(0.0, 0.95, 0.0);
  let fw = normalize(ta - ro);
  let rt = normalize(cross(fw, vec3f(0.0, 1.0, 0.0)));
  let up = cross(rt, fw);
  let uv = (frag - res * 0.5) / res.y * vec2f(1.0, -1.0);
  let rd = normalize(uv.x * rt + uv.y * up + 1.6 * fw);
  var t = 0.0;
  var hit = vec2f(-1.0);
  for (var i = 0; i < steps; i++) {
    let h = mapScene(ro + rd * t);
    if (h.x < 0.0008 * t) { hit = vec2f(t, h.y); break; }
    t += h.x;
    if (t > 18.0) { break; }
  }
  let sky = mix(vec3f(0.014, 0.014, 0.01), vec3f(0.002, 0.002, 0.0015), clamp(rd.y * 2.0, 0.0, 1.0));
  if (hit.x < 0.0) { return pow(sky, vec3f(0.4545)); }
  let p = ro + rd * hit.x;
  let n = sceneNormal(p);
  let light = normalize(vec3f(-0.55 + 0.5 * u.c.z, 0.85, 0.45 + 0.3 * u.c.w));
  var base = vec3f(0.025, 0.025, 0.02);
  var spec = 0.15;
  if (hit.y > 1.5) { base = vec3f(0.05, 0.018, 0.006); spec = 0.9; }
  else if (hit.y > 0.5) { base = LIN_YELLOW * 0.85; spec = 0.4; }
  let dif = max(dot(n, light), 0.0) * softShadow(p + n * 0.002, light, max(steps / 4, 8));
  let ao = occlusion(p, n);
  let h = normalize(light - rd);
  let sp = pow(max(dot(n, h), 0.0), 48.0) * spec;
  let fres = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
  var col = base * (0.18 * ao + 1.15 * dif) + sp * dif + fres * 0.12 * ao;
  col += LIN_YELLOW * u.b.w * 0.25 * f32(hit.y > 0.5);
  col = mix(col, sky, 1.0 - exp(-0.0025 * hit.x * hit.x));
  return pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(0.4545));
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let frag = vec2f(in.uv.x, 1.0 - in.uv.y) * u.a.xy;
  // A amostra fica fora do if: textureSample e fwidth pedem controle de fluxo uniforme.
  let zoom = u.b.y;
  let s = TEX.x / (0.9 * u.a.x) / zoom;
  let focus = vec2f(u.c.z * 0.5 * TEX.x, -u.c.w * 0.5 * TEX.y) * (1.0 - 1.0 / zoom);
  let t = TEX * 0.5 + focus + (frag - u.a.xy * 0.5) * s;
  let raw = textureSample(textTex, textSampler, t / TEX).r;
  var col: vec3f;
  if (u.a.w < 0.5) { col = textColor(frag, raw); } else { col = marchColor(frag); }
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)), 1.0);
}`;

export const SDF_STUDIO_GLSL_VERTEX = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 c = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  v_uv = c * 0.5 + 0.5;
  gl_Position = vec4(c, 0.0, 1.0);
}`;

export const SDF_STUDIO_GLSL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 u_a; // res.xy, time, mode
uniform vec4 u_b; // steps, zoom, morph, energy
uniform vec4 u_c; // yaw, pitch, pointer.xy
uniform sampler2D u_text;
in vec2 v_uv;
out vec4 outColor;

const vec2 TEX = vec2(${TEX});
const float SPREAD = ${SPREAD};
const vec3 YELLOW = vec3(0.992, 0.855, 0.051);
const vec3 CREAM = vec3(1.0, 0.957, 0.761);
const vec3 LIN_YELLOW = vec3(0.982, 0.708, 0.004);
const vec2 RAIO[6] = vec2[6](${glslPoints});

vec2 rot(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float sdHex(vec2 q, float r) {
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  vec2 p = abs(q);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

float sdRaio(vec2 p) {
  float d = dot(p - RAIO[0], p - RAIO[0]);
  float s = 1.0;
  for (int i = 0, j = 5; i < 6; j = i, i++) {
    vec2 e = RAIO[j] - RAIO[i];
    vec2 w = p - RAIO[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= RAIO[i].y, p.y < RAIO[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}

vec3 textColor(vec2 frag, float raw) {
  vec2 res = u_a.xy;
  float zoom = u_b.y;
  float morph = u_b.z;
  float energy = u_b.w;
  float s = TEX.x / (0.9 * res.x) / zoom;
  vec2 focus = vec2(u_c.z * 0.5 * TEX.x, -u_c.w * 0.5 * TEX.y) * (1.0 - 1.0 / zoom);
  vec2 t = TEX * 0.5 + focus + (frag - res * 0.5) * s;
  float dText = (raw - 0.5) * 2.0 * SPREAD;
  float dHex = -sdHex(rot(t - TEX * 0.5, 0.5236), 104.0);
  float dRaio = sdRaio((t - TEX * 0.5) / vec2(170.0, -170.0)) * 170.0;
  float m = smoothstep(0.0, 1.0, morph);
  float merged = -smin(-dText, -(dHex - (1.0 - m) * 130.0), 40.0 * morph + 0.001);
  float d = min(merged, dRaio + (1.0 - m) * 40.0);
  float fw = max(fwidth(d), 0.0001);
  float fill = clamp(d / fw + 0.5, 0.0, 1.0);
  float line = clamp((2.5 - abs(d + 9.0)) / fw, 0.0, 1.0);
  float glow = exp(-max(-d, 0.0) / (7.0 + 9.0 * energy)) * (0.35 + 0.5 * energy);
  vec3 col = mix(vec3(0.067, 0.071, 0.035), vec3(0.13, 0.12, 0.07), frag.y / res.y);
  col += YELLOW * glow * (1.0 - fill);
  col = mix(col, CREAM, line * (1.0 - fill));
  col = mix(col, YELLOW, fill);
  return col;
}

vec2 mapScene(vec3 p) {
  float time = u_a.z;
  vec3 q = p - vec3(0.0, 1.05, 0.0);
  q.xz = rot(q.xz, time * 0.35);
  float hex2 = sdHex(rot(q.xy, 0.5236), 0.78);
  vec2 slab = vec2(hex2, abs(q.z) - 0.2);
  float mark = min(max(slab.x, slab.y), 0.0) + length(max(slab, vec2(0.0))) - 0.03;
  float bolt = sdRaio(q.xy / 0.95) * 0.95;
  mark = max(mark, -(bolt - 0.02));
  float d = mark;
  float id = 1.0;
  for (int i = 0; i < 3; i++) {
    float a = float(i) * 2.094 + time * 0.8;
    vec3 c = vec3(cos(a) * 1.15, 1.05 + 0.35 * sin(time * 1.3 + float(i) * 1.7), sin(a) * 1.15);
    float drop = length(p - c) - (0.2 + 0.05 * u_b.w);
    float blended = smin(d, drop, 0.45);
    if (drop < d) id = 2.0;
    d = blended;
  }
  float ground = p.y;
  if (ground < d) return vec2(ground, 0.0);
  return vec2(d, id);
}

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.0015, -0.0015);
  return normalize(
    e.xyy * mapScene(p + e.xyy).x + e.yyx * mapScene(p + e.yyx).x +
    e.yxy * mapScene(p + e.yxy).x + e.xxx * mapScene(p + e.xxx).x);
}

float softShadow(vec3 ro, vec3 rd, int steps) {
  float res = 1.0;
  float t = 0.03;
  for (int i = 0; i < 64; i++) {
    if (i >= steps) break;
    float h = mapScene(ro + rd * t).x;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.01 || t > 6.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 4; i++) {
    float h = 0.06 * float(i);
    o += (h - mapScene(p + n * h).x) * w;
    w *= 0.7;
  }
  return clamp(1.0 - 2.2 * o, 0.0, 1.0);
}

vec3 marchColor(vec2 frag) {
  vec2 res = u_a.xy;
  int steps = int(u_b.x);
  float yaw = u_c.x;
  float pitch = u_c.y;
  vec3 ro = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * 4.4 + vec3(0.0, 0.9, 0.0);
  vec3 ta = vec3(0.0, 0.95, 0.0);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec2 uv = (frag - res * 0.5) / res.y * vec2(1.0, -1.0);
  vec3 rd = normalize(uv.x * rt + uv.y * up + 1.6 * fw);
  float t = 0.0;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < 256; i++) {
    if (i >= steps) break;
    vec2 h = mapScene(ro + rd * t);
    if (h.x < 0.0008 * t) { hit = vec2(t, h.y); break; }
    t += h.x;
    if (t > 18.0) break;
  }
  vec3 sky = mix(vec3(0.014, 0.014, 0.01), vec3(0.002, 0.002, 0.0015), clamp(rd.y * 2.0, 0.0, 1.0));
  if (hit.x < 0.0) return pow(sky, vec3(0.4545));
  vec3 p = ro + rd * hit.x;
  vec3 n = sceneNormal(p);
  vec3 light = normalize(vec3(-0.55 + 0.5 * u_c.z, 0.85, 0.45 + 0.3 * u_c.w));
  vec3 base = vec3(0.025, 0.025, 0.02);
  float spec = 0.15;
  if (hit.y > 1.5) { base = vec3(0.05, 0.018, 0.006); spec = 0.9; }
  else if (hit.y > 0.5) { base = LIN_YELLOW * 0.85; spec = 0.4; }
  float dif = max(dot(n, light), 0.0) * softShadow(p + n * 0.002, light, max(steps / 4, 8));
  float ao = occlusion(p, n);
  vec3 h = normalize(light - rd);
  float sp = pow(max(dot(n, h), 0.0), 48.0) * spec;
  float fres = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
  vec3 col = base * (0.18 * ao + 1.15 * dif) + sp * dif + fres * 0.12 * ao;
  col += LIN_YELLOW * u_b.w * 0.25 * float(hit.y > 0.5);
  col = mix(col, sky, 1.0 - exp(-0.0025 * hit.x * hit.x));
  return pow(clamp(col, 0.0, 1.0), vec3(0.4545));
}

void main() {
  vec2 frag = vec2(v_uv.x, 1.0 - v_uv.y) * u_a.xy;
  float zoom = u_b.y;
  float s = TEX.x / (0.9 * u_a.x) / zoom;
  vec2 focus = vec2(u_c.z * 0.5 * TEX.x, -u_c.w * 0.5 * TEX.y) * (1.0 - 1.0 / zoom);
  vec2 t = TEX * 0.5 + focus + (frag - u_a.xy * 0.5) * s;
  float raw = texture(u_text, t / TEX).r;
  vec3 col = u_a.w < 0.5 ? textColor(frag, raw) : marchColor(frag);
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
