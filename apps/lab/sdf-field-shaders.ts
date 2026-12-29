/**
 * Fundo SDF reativo (2.9 / #75), escrito uma vez e publicado em WGSL (WebGPU) e GLSL ES 3.0
 * (WebGL2) pelo shader-source.ts (#204). Formas da marca (o hexágono do símbolo, o raio e gotas de
 * café) se fundem com smooth min; a rolagem encaixa o raio dentro do hexágono, o ponteiro arrasta
 * uma gota e move a luz, e a sombra suave é marchada sobre o próprio SDF com um número de passos
 * adaptativo.
 */
import { SDF_SHAPES } from './sdf-shapes.ts';
import type { ShaderSource } from './shader-source.ts';

/** O registry:export lê id e name daqui. */
export const SDF_SHADER: ShaderSource = {
  id: 'sdf-field',
  name: 'Reactive SDF Field',
  // scroll (0–1), steps (passos de marcha) e energy (0–1, pulso ou áudio).
  uniforms: [
    ['res', 'vec2f'],
    ['pointer', 'vec2f'],
    ['time', 'f32'],
    ['scroll', 'f32'],
    ['steps', 'f32'],
    ['energy', 'f32'],
  ],
  body: /* wgsl */ `${SDF_SHAPES}

fn scene(q: vec2f, pointer: vec2f) -> f32 {
  let t: f32 = u.time;
  let e: f32 = u.energy;
  let a: f32 = smoothstep(0.1, 0.55, u.scroll);
  let hc: vec2f = mix(vec2f(-0.38, 0.06), vec2f(0.0, 0.0), a) + vec2f(0.0, 0.03 * sin(t * 0.5));
  let hex: f32 = abs(sdHex(rot(q - hc, t * 0.1 + (1.0 - a) * 1.0472), 0.34 + 0.03 * e)) - 0.045;
  let rc: vec2f = mix(vec2f(0.62, 0.3), vec2f(0.0, 0.0), a) + vec2f(0.0, 0.03 * sin(t * 0.7));
  let ray: f32 = sdRaio((q - rc) / 0.55) * 0.55;
  let b1: f32 = length(q - vec2f(0.62 * cos(t * 0.31), 0.46 * sin(t * 0.43))) - 0.1;
  let b2: f32 = length(q - vec2f(0.7 + 0.18 * sin(t * 0.27), -0.4 + 0.14 * cos(t * 0.51))) - 0.07;
  let bp: f32 = length(q - pointer) - (0.07 + 0.05 * e);
  let k: f32 = mix(0.14, 0.07, a) + 0.1 * e;
  var d: f32 = smin(hex, ray, k);
  d = smin(d, b1, k);
  d = smin(d, b2, k);
  return smin(d, bp, k * 1.4);
}

fn frameOf(aspect: f32) -> vec3f {
  // As formas ficam à direita em telas largas (o texto vive à esquerda) e encolhem nas estreitas.
  return vec3f(0.42 * max(aspect - 1.0, 0.0), 0.0, clamp(aspect, 0.6, 1.0));
}

fn map(p: vec2f, frame: vec3f) -> f32 {
  let q: vec2f = (p - frame.xy) / frame.z;
  let pointer: vec2f = (u.pointer - frame.xy) / frame.z;
  return scene(q, pointer) * frame.z;
}

fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f {
  let aspect: f32 = u.res.x / max(u.res.y, 1.0);
  let frame: vec3f = frameOf(aspect);
  let p: vec2f = vec2f((uv.x * 2.0 - 1.0) * aspect, uv.y * 2.0 - 1.0);
  let px: f32 = 2.0 / max(u.res.y, 1.0);
  let energy: vec3f = vec3f(0.992, 0.855, 0.051);
  let d: f32 = map(p, frame);

  // Sombra suave: marcha do pixel até a luz sobre o próprio SDF, com passos adaptativos.
  let light: vec2f = vec2f(u.pointer.x * 0.6, 1.05);
  let toLight: vec2f = light - p;
  let distLight: f32 = length(toLight);
  let dir: vec2f = toLight / max(distLight, 1e-4);
  let steps: i32 = i32(u.steps);
  var shade: f32 = 1.0;
  var t: f32 = 0.02;
  for (var i: i32 = 0; i < 64; i++) {
    if (i >= steps || t >= distLight) {
      break;
    }
    let h: f32 = map(p + dir * t, frame);
    shade = min(shade, 10.0 * h / t);
    if (shade < 0.001) {
      break;
    }
    t += clamp(h, 0.01, 0.25);
  }
  shade = clamp(shade, 0.0, 1.0);

  let base: vec3f = mix(vec3f(0.067, 0.071, 0.035), vec3f(0.098, 0.106, 0.086), uv.y);
  var col: vec3f = base + energy * (0.2 / (1.0 + 2.5 * distLight * distLight)) * shade;
  let outside: f32 = max(d, 0.0);
  let rings: f32 = 0.5 + 0.5 * cos(d * 70.0 - u.time * 1.2);
  col += energy * 0.035 * rings * exp(-6.0 * outside) * step(0.0, d);
  let inside: f32 = 1.0 - smoothstep(-px, px, d);
  let fill: vec3f = mix(vec3f(0.2, 0.16, 0.03), vec3f(0.42, 0.31, 0.03), clamp(-d * 6.0, 0.0, 1.0));
  col = mix(col, fill * (0.65 + 0.35 * shade), inside);
  let rim: f32 = 1.0 - smoothstep(0.0, 1.5 * px, abs(d));
  col += energy * rim * (0.7 + 0.3 * u.energy);
  return vec4f(min(col, vec3f(1.0)), 1.0);
}`,
};
