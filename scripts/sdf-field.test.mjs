// Verificação estática do fundo SDF reativo (#75): WGSL e GLSL descrevem o mesmo campo, com o
// mesmo layout de uniforms. A compilação real roda no E2E (Tint no WebGPU, GLSL no WebGL2).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync('src/design-system/lab/sdf-field-shaders.ts', 'utf8');
const literal = (name) => {
  const start = source.indexOf(`export const ${name}`);
  const from = source.indexOf('`', start) + 1;
  return source.slice(from, source.indexOf('`;', from));
};
const wgsl = literal('SDF_WGSL');
const glsl = literal('SDF_GLSL_FRAGMENT');
const floats = Number(source.match(/SDF_UNIFORM_FLOATS = (\d+)/)[1]);

test('WGSL: struct de uniforms com SDF_UNIFORM_FLOATS floats e entry points', () => {
  const fields = wgsl.match(/struct Uniforms \{([\s\S]*?)\};/)[1];
  const count = Array.from(fields.matchAll(/: (vec2f|f32)/g), (m) => (m[1] === 'vec2f' ? 2 : 1));
  assert.equal(
    count.reduce((a, b) => a + b, 0),
    floats,
  );
  assert.match(wgsl, /@vertex\s+fn vs_main\(/);
  assert.match(wgsl, /@fragment\s+fn fs_main\(frag: VertexOut\) -> @location\(0\) vec4f/);
});

test('GLSL: dois vec4 de uniforms (8 floats) e saída única', () => {
  assert.equal((glsl.match(/^uniform vec4 /gm) || []).length * 4, floats);
  assert.match(glsl, /^#version 300 es/);
  assert.match(glsl, /out vec4 outColor;/);
});

test('os dois backends têm as mesmas funções de distância e a marcha limitada a 64 passos', () => {
  for (const fn of ['smin', 'sdHex', 'sdRaio', 'scene', 'map', 'frameOf', 'rot']) {
    assert.match(wgsl, new RegExp(`fn ${fn}\\(`), `WGSL sem ${fn}`);
    assert.match(glsl, new RegExp(`\\b(float|vec2|vec3) ${fn}\\(`), `GLSL sem ${fn}`);
  }
  assert.match(wgsl, /for \(var i = 0; i < 64; i\+\+\)/);
  assert.match(glsl, /for \(int i = 0; i < 64; i\+\+\)/);
  // Mesmas constantes de forma nos dois lados.
  for (const constant of ['0.34 + 0.03 * e', 'mix(0.14, 0.07, a)', '10.0 * h / t']) {
    assert.ok(wgsl.includes(constant) && glsl.includes(constant), constant);
  }
});

test('WGSL sem resíduos de GLSL', () => {
  const code = wgsl.replace(/\/\/.*$/gm, '');
  for (const glslToken of [/\bgl_\w+/, /\bvec[234]\(/, /(^|[\s;{])(uniform|float) /m]) {
    assert.doesNotMatch(code, glslToken);
  }
});
