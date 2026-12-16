/**
 * Fundo SDF reativo (2.9 / #75): o mesmo campo de distâncias em WGSL (WebGPU) e GLSL ES 3.0
 * (WebGL2). Formas da marca (o hexágono do símbolo, o raio e gotas de café) se fundem com
 * smooth min; a rolagem encaixa o raio dentro do hexágono, o ponteiro arrasta uma gota e move a
 * luz, e a sombra suave é marchada sobre o próprio SDF com um número de passos adaptativo.
 */

/** Identificação do shader no manifesto (registry:export lê este objeto). */
export const SDF_SHADER = { id: 'sdf-field', name: 'Reactive SDF Field' } as const;

/**
 * Uniforms em 8 floats (32 bytes), na mesma ordem nos dois backends:
 * res.xy, pointer.xy, time, scroll (0–1), steps (passos de marcha), energy (0–1, pulso ou áudio).
 */
export const SDF_UNIFORM_FLOATS = 8;

/** Vértices do raio oficial (public/brand/logos/raio.svg), centrados e normalizados. */
const RAIO = [
  [-0.33, -0.1],
  [-0.062, -0.108],
  [-0.03, -0.464],
  [0.342, 0.11],
  [0.1, 0.122],
  [0.1, 0.458],
] as const;

const wgslPoints = RAIO.map(([x, y]) => `vec2f(${x}, ${y})`).join(', ');
const glslPoints = RAIO.map(([x, y]) => `vec2(${x}, ${y})`).join(', ');

export const SDF_WGSL = /* wgsl */ `struct Uniforms {
  res: vec2f,
  pointer: vec2f,
  time: f32,
  scroll: f32,
  steps: f32,
  energy: f32,
};
@group(0) @binding(0) var<uniform> u: Uniforms;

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
  var j = 5;
  for (var i = 0; i < 6; i++) {
    let e = v[j] - v[i];
    let w = p - v[i];
    let b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    let c0 = p.y >= v[i].y;
    let c1 = p.y < v[j].y;
    let c2 = e.x * w.y > e.y * w.x;
    if ((c0 && c1 && c2) || (!c0 && !c1 && !c2)) {
      s = -s;
    }
    j = i;
  }
  return s * sqrt(d);
}

fn scene(q: vec2f, pointer: vec2f) -> f32 {
  let t = u.time;
  let e = u.energy;
  let a = smoothstep(0.1, 0.55, u.scroll);
  let hc = mix(vec2f(-0.38, 0.06), vec2f(0.0, 0.0), a) + vec2f(0.0, 0.03 * sin(t * 0.5));
  let hex = abs(sdHex(rot(q - hc, t * 0.1 + (1.0 - a) * 1.0472), 0.34 + 0.03 * e)) - 0.045;
  let rc = mix(vec2f(0.62, 0.3), vec2f(0.0, 0.0), a) + vec2f(0.0, 0.03 * sin(t * 0.7));
  let ray = sdRaio((q - rc) / 0.55) * 0.55;
  let b1 = length(q - vec2f(0.62 * cos(t * 0.31), 0.46 * sin(t * 0.43))) - 0.1;
  let b2 = length(q - vec2f(0.7 + 0.18 * sin(t * 0.27), -0.4 + 0.14 * cos(t * 0.51))) - 0.07;
  let bp = length(q - pointer) - (0.07 + 0.05 * e);
  let k = mix(0.14, 0.07, a) + 0.1 * e;
  var d = smin(hex, ray, k);
  d = smin(d, b1, k);
  d = smin(d, b2, k);
  return smin(d, bp, k * 1.4);
}

fn frameOf(aspect: f32) -> vec3f {
  // As formas ficam à direita em telas largas (o texto vive à esquerda) e encolhem nas estreitas.
  return vec3f(0.42 * max(aspect - 1.0, 0.0), 0.0, clamp(aspect, 0.6, 1.0));
}

fn map(p: vec2f, frame: vec3f) -> f32 {
  let q = (p - frame.xy) / frame.z;
  let pointer = (u.pointer - frame.xy) / frame.z;
  return scene(q, pointer) * frame.z;
}

@fragment
fn fs_main(frag: VertexOut) -> @location(0) vec4f {
  let aspect = u.res.x / max(u.res.y, 1.0);
  let frame = frameOf(aspect);
  let p = vec2f((frag.uv.x * 2.0 - 1.0) * aspect, frag.uv.y * 2.0 - 1.0);
  let px = 2.0 / max(u.res.y, 1.0);
  let energy = vec3f(0.992, 0.855, 0.051);
  let d = map(p, frame);

  // Sombra suave: marcha do pixel até a luz sobre o próprio SDF, com passos adaptativos.
  let light = vec2f(u.pointer.x * 0.6, 1.05);
  let toLight = light - p;
  let distLight = length(toLight);
  let dir = toLight / max(distLight, 1e-4);
  let steps = i32(u.steps);
  var shade = 1.0;
  var t = 0.02;
  for (var i = 0; i < 64; i++) {
    if (i >= steps || t >= distLight) {
      break;
    }
    let h = map(p + dir * t, frame);
    shade = min(shade, 10.0 * h / t);
    if (shade < 0.001) {
      break;
    }
    t += clamp(h, 0.01, 0.25);
  }
  shade = clamp(shade, 0.0, 1.0);

  let base = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.098, 0.106, 0.086), frag.uv.y);
  var col = base + energy * (0.2 / (1.0 + 2.5 * distLight * distLight)) * shade;
  let outside = max(d, 0.0);
  let rings = 0.5 + 0.5 * cos(d * 70.0 - u.time * 1.2);
  col += energy * 0.035 * rings * exp(-6.0 * outside) * step(0.0, d);
  let inside = 1.0 - smoothstep(-px, px, d);
  let fill = mix(vec3f(0.2, 0.16, 0.03), vec3f(0.42, 0.31, 0.03), clamp(-d * 6.0, 0.0, 1.0));
  col = mix(col, fill * (0.65 + 0.35 * shade), inside);
  let rim = 1.0 - smoothstep(0.0, 1.5 * px, abs(d));
  col += energy * rim * (0.7 + 0.3 * u.energy);
  return vec4f(min(col, vec3f(1.0)), 1.0);
}`;

export const SDF_GLSL_VERTEX = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 c = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  v_uv = c * 0.5 + 0.5;
  gl_Position = vec4(c, 0.0, 1.0);
}`;

export const SDF_GLSL_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 u_a; // res.xy, pointer.xy
uniform vec4 u_b; // time, scroll, steps, energy
in vec2 v_uv;
out vec4 outColor;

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

float scene(vec2 q, vec2 pointer) {
  float t = u_b.x;
  float e = u_b.w;
  float a = smoothstep(0.1, 0.55, u_b.y);
  vec2 hc = mix(vec2(-0.38, 0.06), vec2(0.0), a) + vec2(0.0, 0.03 * sin(t * 0.5));
  float hex = abs(sdHex(rot(q - hc, t * 0.1 + (1.0 - a) * 1.0472), 0.34 + 0.03 * e)) - 0.045;
  vec2 rc = mix(vec2(0.62, 0.3), vec2(0.0), a) + vec2(0.0, 0.03 * sin(t * 0.7));
  float ray = sdRaio((q - rc) / 0.55) * 0.55;
  float b1 = length(q - vec2(0.62 * cos(t * 0.31), 0.46 * sin(t * 0.43))) - 0.1;
  float b2 = length(q - vec2(0.7 + 0.18 * sin(t * 0.27), -0.4 + 0.14 * cos(t * 0.51))) - 0.07;
  float bp = length(q - pointer) - (0.07 + 0.05 * e);
  float k = mix(0.14, 0.07, a) + 0.1 * e;
  float d = smin(hex, ray, k);
  d = smin(d, b1, k);
  d = smin(d, b2, k);
  return smin(d, bp, k * 1.4);
}

vec3 frameOf(float aspect) {
  return vec3(0.42 * max(aspect - 1.0, 0.0), 0.0, clamp(aspect, 0.6, 1.0));
}

float map(vec2 p, vec3 frame) {
  vec2 q = (p - frame.xy) / frame.z;
  vec2 pointer = (u_a.zw - frame.xy) / frame.z;
  return scene(q, pointer) * frame.z;
}

void main() {
  float aspect = u_a.x / max(u_a.y, 1.0);
  vec3 frame = frameOf(aspect);
  vec2 p = vec2((v_uv.x * 2.0 - 1.0) * aspect, v_uv.y * 2.0 - 1.0);
  float px = 2.0 / max(u_a.y, 1.0);
  vec3 energy = vec3(0.992, 0.855, 0.051);
  float d = map(p, frame);

  vec2 light = vec2(u_a.z * 0.6, 1.05);
  vec2 toLight = light - p;
  float distLight = length(toLight);
  vec2 dir = toLight / max(distLight, 1e-4);
  int steps = int(u_b.z);
  float shade = 1.0;
  float t = 0.02;
  for (int i = 0; i < 64; i++) {
    if (i >= steps || t >= distLight) break;
    float h = map(p + dir * t, frame);
    shade = min(shade, 10.0 * h / t);
    if (shade < 0.001) break;
    t += clamp(h, 0.01, 0.25);
  }
  shade = clamp(shade, 0.0, 1.0);

  vec3 base = mix(vec3(0.067, 0.071, 0.035), vec3(0.098, 0.106, 0.086), v_uv.y);
  vec3 col = base + energy * (0.2 / (1.0 + 2.5 * distLight * distLight)) * shade;
  float outside = max(d, 0.0);
  float rings = 0.5 + 0.5 * cos(d * 70.0 - u_b.x * 1.2);
  col += energy * 0.035 * rings * exp(-6.0 * outside) * step(0.0, d);
  float inside = 1.0 - smoothstep(-px, px, d);
  vec3 fill = mix(vec3(0.2, 0.16, 0.03), vec3(0.42, 0.31, 0.03), clamp(-d * 6.0, 0.0, 1.0));
  col = mix(col, fill * (0.65 + 0.35 * shade), inside);
  float rim = 1.0 - smoothstep(0.0, 1.5 * px, abs(d));
  col += energy * rim * (0.7 + 0.3 * u_b.w);
  outColor = vec4(min(col, vec3(1.0)), 1.0);
}`;
