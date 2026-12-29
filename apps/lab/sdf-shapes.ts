/**
 * Formas da marca em SDF, na fonte única do shader-source.ts (#204): o hexágono do símbolo, o raio
 * e a fusão por smooth min. O Fundo SDF e o Texto SDF usam as mesmas funções.
 */

/** Vértices do raio oficial (public/brand/logos/raio.svg), centrados e normalizados. */
const RAIO = [
  [-0.33, -0.1],
  [-0.062, -0.108],
  [-0.03, -0.464],
  [0.342, 0.11],
  [0.1, 0.122],
  [0.1, 0.458],
] as const;

const point = ([x, y]: readonly [number, number]) => `vec2f(${x}, ${y})`;
// Um passo por lado, sem array: indexar com variável é lento ou proibido em parte dos navegadores.
const sides = RAIO.map(
  (vertex, i) => `  acc = raioSide(acc, p, ${point(vertex)}, ${point(RAIO.at(i - 1)!)});`,
).join('\n');

export const SDF_SHAPES = /* wgsl */ `fn rot(p: vec2f, a: f32) -> vec2f {
  let c: f32 = cos(a);
  let s: f32 = sin(a);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h: f32 = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

fn sdHex(q: vec2f, r: f32) -> f32 {
  let k: vec3f = vec3f(-0.866025404, 0.5, 0.577350269);
  var p: vec2f = abs(q);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2f(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}

// acc guarda a menor distância ao quadrado (x) e o sinal, trocado a cada lado cruzado (y).
fn raioSide(acc: vec2f, p: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let e: vec2f = b - a;
  let w: vec2f = p - a;
  let q: vec2f = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
  let above: bool = p.y >= a.y;
  let below: bool = p.y < b.y;
  let left: bool = e.x * w.y > e.y * w.x;
  var s: f32 = acc.y;
  if ((above && below && left) || (!above && !below && !left)) { s = -s; }
  return vec2f(min(acc.x, dot(q, q)), s);
}

fn sdRaio(p: vec2f) -> f32 {
  var acc: vec2f = vec2f(1e9, 1.0);
${sides}
  return acc.y * sqrt(acc.x);
}`;
