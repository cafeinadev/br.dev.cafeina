// Verificação estática do Texto SDF e ray marching (#67): WGSL e GLSL descrevem o mesmo shader,
// com o mesmo layout de uniforms e o mesmo campo do texto. A compilação real roda no E2E (Tint no
// WebGPU em chromium-webgpu, GLSL no WebGL2 da suíte principal).
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

const source = readFileSync('src/design-system/lab/sdf-studio-shaders.ts', 'utf8');
const literal = (name) => {
  const start = source.indexOf(`export const ${name}`);
  const from = source.indexOf('`', start) + 1;
  return source.slice(from, source.indexOf('`;', from));
};
const wgsl = literal('SDF_STUDIO_WGSL');
const glsl = literal('SDF_STUDIO_GLSL_FRAGMENT');
const floats = Number(source.match(/SDF_STUDIO_UNIFORM_FLOATS = (\d+)/)[1]);

test('WGSL: três vec4f de uniforms, textura do texto e entry points', () => {
  const fields = wgsl.match(/struct Uniforms \{([\s\S]*?)\};/)[1];
  assert.equal((fields.match(/: vec4f/g) || []).length * 4, floats);
  assert.match(wgsl, /@group\(0\) @binding\(2\) var textTex: texture_2d<f32>;/);
  assert.match(wgsl, /@vertex\s+fn vs_main\(/);
  assert.match(wgsl, /@fragment\s+fn fs_main\(/);
});

test('GLSL: três vec4 de uniforms, sampler do texto e saída única', () => {
  assert.equal((glsl.match(/^uniform vec4 /gm) || []).length * 4, floats);
  assert.match(glsl, /^uniform sampler2D u_text;/m);
  assert.match(glsl, /^#version 300 es/);
  assert.match(glsl, /out vec4 outColor;/);
});

test('os dois backends têm as mesmas funções de distância e de luz', () => {
  for (const fn of [
    'rot',
    'smin',
    'sdHex',
    'sdRaio',
    'textColor',
    'mapScene',
    'sceneNormal',
    'softShadow',
    'occlusion',
    'marchColor',
  ]) {
    assert.match(wgsl, new RegExp(`fn ${fn}\\(`), `WGSL sem ${fn}`);
    assert.match(glsl, new RegExp(`\\b(float|vec2|vec3) ${fn}\\(`), `GLSL sem ${fn}`);
  }
  for (const constant of ['0.0008 * t', '40.0 * morph + 0.001', '(1.0 - m) * 130.0', '0.45)']) {
    assert.ok(wgsl.includes(constant) && glsl.includes(constant), constant);
  }
});

test('a textura é amostrada fora de desvios (controle de fluxo uniforme no WGSL)', () => {
  const main = wgsl.slice(wgsl.indexOf('fn fs_main('));
  assert.ok(main.indexOf('textureSample(') < main.indexOf('if ('));
  assert.doesNotMatch(wgsl.slice(0, wgsl.indexOf('fn fs_main(')), /textureSample\(/);
});

test('o campo do texto bate com as dimensões declaradas e é leve', () => {
  const png = readFileSync('src/design-system/lab/media/sdf-text.png');
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const declared = source.match(/SDF_TEXT = \{ width: (\d+), height: (\d+), spread: (\d+) \}/);
  assert.deepEqual([width, height], [Number(declared[1]), Number(declared[2])]);
  const script = readFileSync('scripts/sdf/text_sdf.py', 'utf8');
  assert.match(script, new RegExp(`SPREAD = ${declared[3]}\\b`));
  assert.ok(statSync('src/design-system/lab/media/sdf-text.png').size < 40 * 1024);
});

test('WGSL sem resíduos de GLSL', () => {
  const code = wgsl.replace(/\/\/.*$/gm, '');
  for (const glslToken of [/\bgl_\w+/, /\bvec[234]\(/, /(^|[\s;{])(uniform|float) /m]) {
    assert.doesNotMatch(code, glslToken);
  }
});
