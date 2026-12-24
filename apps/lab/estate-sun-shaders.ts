/**
 * Estudo de insolação das varandas (#172): o prédio fictício do Residencial Maré Mansa descrito
 * por signed distance fields (bloco de 6 pavimentos, varandas de 2,7 m de vão e 1,6 m de
 * profundidade na fachada leste, guarda-corpo, coqueiros e um vizinho ao norte), com sombra
 * suave marchada a partir da direção do sol. O mesmo shader em WGSL (WebGPU) e GLSL ES 3.0
 * (WebGL2). Eixos: x leste, y para cima, z norte, em metros.
 *
 * Uniforms (8 floats): resolução, passos de marcha, reservado | direção do sol (xyz), reservado.
 */
export const ESTATE_SUN_SHADER = { id: 'estate-sun', name: 'Insolação das varandas' };
export const ESTATE_SUN_UNIFORM_FLOATS = 8;

export const ESTATE_SUN_GLSL_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const ESTATE_SUN_GLSL_FRAGMENT = `#version 300 es
precision highp float;
uniform vec4 uA;
uniform vec4 uSun;
out vec4 outColor;

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// Distância e material: 0 areia, 1 fachada, 2 piso da varanda, 3 caule, 4 copa, 5 vizinho.
vec2 map(vec3 p) {
  vec2 r = vec2(p.y, 0.0);
  float bld = sdBox(p - vec3(0.0, 9.0, 0.0), vec3(6.0, 9.0, 5.0));
  vec3 q = p;
  q.y -= 3.0 * clamp(floor(p.y / 3.0), 0.0, 5.0);
  q.z -= 3.3 * clamp(floor(p.z / 3.3 + 0.5), -1.0, 1.0);
  float recess = sdBox(q - vec3(5.6, 1.65, 0.0), vec3(1.15, 1.35, 1.35));
  bld = max(bld, -recess);
  float rail = sdBox(q - vec3(5.92, 1.05, 0.0), vec3(0.04, 0.03, 1.35));
  float b = min(bld, rail);
  if (b < r.x) r = vec2(b, 1.0);
  float nb = sdBox(p - vec3(-3.0, 6.0, 13.0), vec3(5.0, 6.0, 3.0));
  if (nb < r.x) r = vec2(nb, 5.0);
  for (int i = 0; i < 2; i++) {
    vec3 c = i == 0 ? vec3(9.0, 0.0, -12.0) : vec3(12.0, 0.0, 7.0);
    vec3 t = p - c;
    t.x -= 0.04 * t.y * t.y;
    float trunk = 0.6 * max(length(t.xz) - 0.22, abs(t.y - 3.6) - 3.6);
    if (trunk < r.x) r = vec2(trunk, 3.0);
    vec3 k = p - vec3(c.x + 2.0, 7.4, c.z);
    float crown = (length(k * vec3(1.0, 2.6, 1.0)) - 2.2) / 2.6;
    if (crown < r.x) r = vec2(crown, 4.0);
  }
  return r;
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.01, 0.0);
  return normalize(vec3(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x));
}

float shadow(vec3 ro, vec3 rd) {
  float s = 1.0;
  float t = 0.12;
  for (int i = 0; i < 48; i++) {
    float h = map(ro + rd * t).x;
    s = min(s, 10.0 * h / t);
    t += clamp(h, 0.03, 1.5);
    if (s < 0.001 || t > 60.0) break;
  }
  return clamp(s, 0.0, 1.0);
}

void main() {
  vec2 res = uA.xy;
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec3 sun = normalize(uSun.xyz);
  vec3 ro = vec3(40.0, 20.0, -20.0);
  vec3 ta = vec3(1.0, 8.0, 0.0);
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.7 * ww);

  float day = smoothstep(-0.05, 0.12, sun.y);
  vec3 skyTop = mix(vec3(0.05, 0.07, 0.12), vec3(0.32, 0.55, 0.78), day);
  vec3 skyLow = mix(vec3(0.16, 0.12, 0.16), vec3(0.98, 0.78, 0.55), day);
  skyLow = mix(skyLow, vec3(0.78, 0.88, 0.95), smoothstep(0.2, 0.7, sun.y));
  vec3 col = mix(skyLow, skyTop, clamp(rd.y * 1.6 + 0.2, 0.0, 1.0));
  col += vec3(1.0, 0.85, 0.5) * pow(max(dot(rd, sun), 0.0), 600.0) * step(0.0, sun.y) * 4.0;

  float t = 0.0;
  vec2 hit = vec2(-1.0);
  for (int i = 0; i < 160; i++) {
    if (float(i) >= uA.z) break;
    vec2 h = map(ro + rd * t);
    if (h.x < 0.0006 * t) { hit = vec2(t, h.y); break; }
    t += h.x;
    if (t > 120.0) break;
  }
  if (hit.x > 0.0) {
    vec3 p = ro + rd * hit.x;
    vec3 n = normalAt(p);
    float m = hit.y;
    // Piso da varanda: face para cima, dentro do recuo da fachada leste.
    if (m > 0.5 && m < 1.5 && n.y > 0.9 && p.x > 4.4 && p.x < 5.95 && p.y > 0.2 && p.y < 17.9) m = 2.0;
    vec3 alb = m < 0.5 ? vec3(0.86, 0.78, 0.62)
      : m < 1.5 ? vec3(0.93, 0.91, 0.86)
      : m < 2.5 ? vec3(0.80, 0.66, 0.50)
      : m < 3.5 ? vec3(0.45, 0.33, 0.22)
      : m < 4.5 ? vec3(0.28, 0.48, 0.24)
      : vec3(0.72, 0.70, 0.66);
    float lit = max(dot(n, sun), 0.0) * step(0.0, sun.y);
    float sh = lit > 0.0 ? shadow(p + n * 0.06, sun) : 0.0;
    vec3 sunCol = mix(vec3(1.0, 0.55, 0.25), vec3(1.0, 0.95, 0.85), smoothstep(0.05, 0.5, sun.y));
    vec3 amb = mix(vec3(0.10, 0.11, 0.16), vec3(0.30, 0.35, 0.44), day) * (0.6 + 0.4 * n.y);
    col = alb * (amb + sunCol * lit * sh * 1.6);
    // Sol direto no piso da varanda: o amarelo da marca marca o que o estudo mede.
    if (m > 1.5 && m < 2.5) col = mix(col, vec3(0.99, 0.85, 0.05), 0.75 * sh * step(0.01, lit));
    col = mix(col, skyLow, smoothstep(40.0, 110.0, hit.x));
  }
  col = pow(col, vec3(0.4545));
  outColor = vec4(col, 1.0);
}`;

export const ESTATE_SUN_WGSL = /* wgsl */ `
struct Uniforms { a: vec4f, sun: vec4f };
@group(0) @binding(0) var<uniform> u: Uniforms;

@vertex
fn vs_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn sdBox(p: vec3f, b: vec3f) -> f32 {
  let q = abs(p) - b;
  return length(max(q, vec3f(0.0))) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// Distância e material: 0 areia, 1 fachada, 2 piso da varanda, 3 caule, 4 copa, 5 vizinho.
fn map(p: vec3f) -> vec2f {
  var r = vec2f(p.y, 0.0);
  var bld = sdBox(p - vec3f(0.0, 9.0, 0.0), vec3f(6.0, 9.0, 5.0));
  var q = p;
  q.y -= 3.0 * clamp(floor(p.y / 3.0), 0.0, 5.0);
  q.z -= 3.3 * clamp(floor(p.z / 3.3 + 0.5), -1.0, 1.0);
  let recess = sdBox(q - vec3f(5.6, 1.65, 0.0), vec3f(1.15, 1.35, 1.35));
  bld = max(bld, -recess);
  let rail = sdBox(q - vec3f(5.92, 1.05, 0.0), vec3f(0.04, 0.03, 1.35));
  let b = min(bld, rail);
  if (b < r.x) { r = vec2f(b, 1.0); }
  let nb = sdBox(p - vec3f(-3.0, 6.0, 13.0), vec3f(5.0, 6.0, 3.0));
  if (nb < r.x) { r = vec2f(nb, 5.0); }
  for (var i = 0; i < 2; i++) {
    let c = select(vec3f(12.0, 0.0, 7.0), vec3f(9.0, 0.0, -12.0), i == 0);
    var t = p - c;
    t.x -= 0.04 * t.y * t.y;
    let trunk = 0.6 * max(length(t.xz) - 0.22, abs(t.y - 3.6) - 3.6);
    if (trunk < r.x) { r = vec2f(trunk, 3.0); }
    let k = p - vec3f(c.x + 2.0, 7.4, c.z);
    let crown = (length(k * vec3f(1.0, 2.6, 1.0)) - 2.2) / 2.6;
    if (crown < r.x) { r = vec2f(crown, 4.0); }
  }
  return r;
}

fn normalAt(p: vec3f) -> vec3f {
  let e = vec2f(0.01, 0.0);
  return normalize(vec3f(
    map(p + e.xyy).x - map(p - e.xyy).x,
    map(p + e.yxy).x - map(p - e.yxy).x,
    map(p + e.yyx).x - map(p - e.yyx).x));
}

fn shadow(ro: vec3f, rd: vec3f) -> f32 {
  var s = 1.0;
  var t = 0.12;
  for (var i = 0; i < 48; i++) {
    let h = map(ro + rd * t).x;
    s = min(s, 10.0 * h / t);
    t += clamp(h, 0.03, 1.5);
    if (s < 0.001 || t > 60.0) { break; }
  }
  return clamp(s, 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let res = u.a.xy;
  // A origem do WebGPU fica no alto: inverte y para bater com o GLSL.
  let uv = vec2f(pos.x - 0.5 * res.x, 0.5 * res.y - pos.y) / res.y;
  let sun = normalize(u.sun.xyz);
  let ro = vec3f(40.0, 20.0, -20.0);
  let ta = vec3f(1.0, 8.0, 0.0);
  let ww = normalize(ta - ro);
  let uu = normalize(cross(ww, vec3f(0.0, 1.0, 0.0)));
  let vv = cross(uu, ww);
  let rd = normalize(uv.x * uu + uv.y * vv + 1.7 * ww);

  let day = smoothstep(-0.05, 0.12, sun.y);
  let skyTop = mix(vec3f(0.05, 0.07, 0.12), vec3f(0.32, 0.55, 0.78), day);
  var skyLow = mix(vec3f(0.16, 0.12, 0.16), vec3f(0.98, 0.78, 0.55), day);
  skyLow = mix(skyLow, vec3f(0.78, 0.88, 0.95), smoothstep(0.2, 0.7, sun.y));
  var col = mix(skyLow, skyTop, clamp(rd.y * 1.6 + 0.2, 0.0, 1.0));
  col += vec3f(1.0, 0.85, 0.5) * pow(max(dot(rd, sun), 0.0), 600.0) * step(0.0, sun.y) * 4.0;

  var t = 0.0;
  var hit = vec2f(-1.0);
  for (var i = 0; i < 160; i++) {
    if (f32(i) >= u.a.z) { break; }
    let h = map(ro + rd * t);
    if (h.x < 0.0006 * t) { hit = vec2f(t, h.y); break; }
    t += h.x;
    if (t > 120.0) { break; }
  }
  if (hit.x > 0.0) {
    let p = ro + rd * hit.x;
    let n = normalAt(p);
    var m = hit.y;
    // Piso da varanda: face para cima, dentro do recuo da fachada leste.
    if (m > 0.5 && m < 1.5 && n.y > 0.9 && p.x > 4.4 && p.x < 5.95 && p.y > 0.2 && p.y < 17.9) { m = 2.0; }
    var alb = vec3f(0.72, 0.70, 0.66);
    if (m < 0.5) { alb = vec3f(0.86, 0.78, 0.62); }
    else if (m < 1.5) { alb = vec3f(0.93, 0.91, 0.86); }
    else if (m < 2.5) { alb = vec3f(0.80, 0.66, 0.50); }
    else if (m < 3.5) { alb = vec3f(0.45, 0.33, 0.22); }
    else if (m < 4.5) { alb = vec3f(0.28, 0.48, 0.24); }
    let lit = max(dot(n, sun), 0.0) * step(0.0, sun.y);
    var sh = 0.0;
    if (lit > 0.0) { sh = shadow(p + n * 0.06, sun); }
    let sunCol = mix(vec3f(1.0, 0.55, 0.25), vec3f(1.0, 0.95, 0.85), smoothstep(0.05, 0.5, sun.y));
    let amb = mix(vec3f(0.10, 0.11, 0.16), vec3f(0.30, 0.35, 0.44), day) * (0.6 + 0.4 * n.y);
    col = alb * (amb + sunCol * lit * sh * 1.6);
    // Sol direto no piso da varanda: o amarelo da marca marca o que o estudo mede.
    if (m > 1.5 && m < 2.5) { col = mix(col, vec3f(0.99, 0.85, 0.05), 0.75 * sh * step(0.01, lit)); }
    col = mix(col, skyLow, smoothstep(40.0, 110.0, hit.x));
  }
  col = pow(col, vec3f(0.4545));
  return vec4f(col, 1.0);
}`;
