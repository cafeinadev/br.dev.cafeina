/**
 * Fonte única dos shaders de tela cheia (#204). Cada shader é escrito uma vez, num subconjunto do
 * WGSL, e daqui saem o WGSL (WebGPU) e o GLSL (WebGL2 e WebGL1). Só muda o que é próprio de cada
 * API: declaração dos uniforms, textura e entrada do fragment shader.
 *
 * O subconjunto (conferido em scripts/shader-source.test.mjs):
 * - todo `let`, `var` e `const` declara o tipo, porque o GLSL não o deduz;
 * - tipos `f32`, `i32`, `bool`, `vec2f`, `vec3f` e `vec4f`; sem arrays, `select` nem `%`;
 * - swizzle só para leitura, e parâmetros nunca são alterados;
 * - `for` com limite constante e `break`, como o WebGL1 exige;
 * - `texel(uv)` lê a textura, e `u.<campo>` lê os uniforms.
 *
 * O corpo define `fn pixelColor(uv: vec2f, frag: vec2f) -> vec4f`. As duas coordenadas têm a
 * origem embaixo, nos dois backends: `uv` vai de 0 a 1 e `frag` vem em pixels.
 */
export interface ShaderSource {
  id: string;
  name: string;
  /** Campos na ordem do buffer. Um vec2f precisa começar em posição par, pela regra do WGSL. */
  uniforms: readonly (readonly [name: string, type: 'f32' | 'vec2f'])[];
  /** `top` quando a textura do WebGPU começa no topo e a do WebGL sobe com UNPACK_FLIP_Y. */
  texture?: 'top' | 'bottom';
  body: string;
}

const size = (type: string) => (type === 'vec2f' ? 2 : 1);

/** Tamanho do buffer de uniforms, em floats. */
export const uniformFloats = (source: ShaderSource) =>
  source.uniforms.reduce((total, [, type]) => total + size(type), 0);

export function toWgsl({ uniforms, texture, body }: ShaderSource): string {
  const uv = texture === 'top' ? 'vec2f(uv.x, 1.0 - uv.y)' : 'uv';
  const sampler = texture
    ? `@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var texSampler: sampler;
fn texel(uv: vec2f) -> vec4f { return textureSampleLevel(tex, texSampler, ${uv}, 0.0); }
`
    : '';
  return `struct Uniforms {
${uniforms.map(([name, type]) => `  ${name}: ${type},`).join('\n')}
};
@group(0) @binding(0) var<uniform> u: Uniforms;
${sampler}
struct VertexOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  let corner = vec2f(select(-1.0, 3.0, index == 1u), select(-1.0, 3.0, index == 2u));
  return VertexOut(vec4f(corner, 0.0, 1.0), corner * 0.5 + 0.5);
}

${body}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4f {
  return pixelColor(in.uv, vec2f(in.pos.x, u.res.y - in.pos.y));
}`;
}

/** Traduz só a sintaxe: tipos, declarações e assinaturas. As expressões passam intactas. */
const translate = (code: string) =>
  code
    .replace(
      /\bfn (\w+)\(([^)]*)\) -> (\w+)/g,
      (_, name: string, args: string, type: string) =>
        `${type} ${name}(${args.replace(/(\w+): (\w+)/g, '$2 $1')})`,
    )
    .replace(/\b(?:let|var) (\w+): (\w+)/g, '$2 $1')
    .replace(/\bconst (\w+): (\w+)/g, 'const $2 $1')
    .replace(/\bvec([234])f\b/g, 'vec$1')
    .replace(/\bf32\b/g, 'float')
    .replace(/\bi32\b/g, 'int');

/** Fragment shader em GLSL ES 3.00 (WebGL2) ou, com `es: 100`, no GLSL ES 1.00 do WebGL1. */
export function toGlsl({ uniforms, texture, body }: ShaderSource, es: 300 | 100 = 300): string {
  const modern = es === 300;
  const sampler = texture
    ? `uniform sampler2D tex;
vec4 texel(vec2 uv) { return ${modern ? 'texture' : 'texture2D'}(tex, uv); }
`
    : '';
  return `${
    modern
      ? '#version 300 es\nprecision highp float;\nin vec2 v_uv;\nout vec4 outColor;'
      : '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\nvarying vec2 v_uv;'
  }
struct Uniforms {
${uniforms.map(([name, type]) => `  ${translate(type)} ${name};`).join('\n')}
};
uniform Uniforms u;
${sampler}
${translate(body)}

void main() {
  ${modern ? 'outColor' : 'gl_FragColor'} = pixelColor(v_uv, gl_FragCoord.xy);
}`;
}

/** Vertex shader do WebGL2: o mesmo triângulo de tela cheia do WGSL, sem buffer de vértices. */
export const GLSL_VERTEX = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 c = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  v_uv = c * 0.5 + 0.5;
  gl_Position = vec4(c, 0.0, 1.0);
}`;

/** Envia ao WebGL os mesmos floats do buffer do WebGPU, campo a campo. */
export function glUniforms(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  program: WebGLProgram,
  { uniforms }: ShaderSource,
): (values: Float32Array) => void {
  let offset = 0;
  const fields = uniforms.map(([name, type]) => {
    const at = offset;
    offset += size(type);
    return { at, type, location: gl.getUniformLocation(program, `u.${name}`) };
  });
  return (values) => {
    for (const { at, type, location } of fields) {
      if (type === 'vec2f') gl.uniform2f(location, values[at]!, values[at + 1]!);
      else gl.uniform1f(location, values[at]!);
    }
  };
}
