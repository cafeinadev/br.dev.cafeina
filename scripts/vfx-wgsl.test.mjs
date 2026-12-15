// Verificação estática dos shaders WGSL do VFX Bench (#57), sem GPU e sem dependências.
// A compilação real (Tint, via getCompilationInfo) roda no E2E com WebGPU em software.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync('src/design-system/lab/vfx-wgsl.ts', 'utf8');
const literal = (start) => {
  const from = source.indexOf('`', start) + 1;
  return source.slice(from, source.indexOf('`', from));
};
const header = literal(source.indexOf('export const WGSL_HEADER'));
const bodiesBlock = source.slice(source.indexOf('export const WGSL_BODIES'));
const bodies = Object.fromEntries(
  Array.from(bodiesBlock.matchAll(/^ {2}(\w+): `/gm), (m) => [
    m[1],
    literal(bodiesBlock.indexOf(m[0]) + source.indexOf('export const WGSL_BODIES')),
  ]),
);
const glslIds = Array.from(
  readFileSync('src/design-system/lab/vfx-studio.ts', 'utf8').matchAll(/^ {2}(\w+): \{\s*name:/gm),
  (m) => m[1],
);

const balanced = (code, open, close) =>
  [...code].reduce((depth, ch) => {
    if (depth < 0) return depth;
    return ch === open ? depth + 1 : ch === close ? depth - 1 : depth;
  }, 0) === 0;

test('todo preset GLSL tem a versão WGSL', () => {
  assert.deepEqual(Object.keys(bodies).sort(), [...glslIds].sort());
});

test('cabeçalho WGSL declara uniforms, textura, sampler e o vertex shader', () => {
  assert.match(header, /@group\(0\) @binding\(0\) var<uniform> u: Uniforms;/);
  assert.match(header, /@group\(0\) @binding\(1\) var typeTex: texture_2d<f32>;/);
  assert.match(header, /@group\(0\) @binding\(2\) var typeSampler: sampler;/);
  assert.match(header, /@vertex\s+fn vs_main\(/);
  // A struct tem 8 floats, como UNIFORM_FLOATS e o buffer de 32 bytes do renderer.
  const fields = header.match(/struct Uniforms \{([\s\S]*?)\};/)[1];
  const floats = Array.from(fields.matchAll(/: (vec2f|f32)/g), (m) =>
    m[1] === 'vec2f' ? 2 : 1,
  ).reduce((a, b) => a + b, 0);
  assert.equal(floats, Number(source.match(/UNIFORM_FLOATS = (\d+)/)[1]));
});

for (const [id, body] of Object.entries(bodies)) {
  test(`${id}: entry point WGSL e sintaxe sem resíduos de GLSL`, () => {
    // Comentários podem citar o GLSL original (gl_FragCoord etc.); só o código é verificado.
    const code = `${header}\n${body}`.replace(/\/\/.*$/gm, '');
    assert.match(body, /@fragment\s+fn fs_main\(frag: VertexOut\) -> @location\(0\) vec4f/);
    for (const [open, close] of ['()', '{}', '[]']) {
      assert.ok(balanced(code, open, close), `${id}: ${open}${close} desbalanceados`);
    }
    for (const glsl of [
      /\bgl_\w+/,
      /\bvec[234]\(|\btexture2D\b/,
      /(^|[\s;{])(uniform|varying|precision|float) /m,
      /\bmod\(/,
    ]) {
      assert.doesNotMatch(code, glsl, `${id}: resíduo de GLSL (${glsl})`);
    }
  });
}
