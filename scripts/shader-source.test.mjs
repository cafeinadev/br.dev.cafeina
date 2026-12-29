// Fonte única dos shaders (#204): o subconjunto do WGSL que o tradutor aceita e o que sai dele.
// A compilação real (Tint e GLSL) e a comparação de pixels rodam no E2E, em tests/webgpu.spec.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SDF_SHADER } from '../apps/lab/sdf-field-shaders.ts';
import { SDF_STUDIO_SHADER } from '../apps/lab/sdf-studio-shaders.ts';
import { toGlsl, toWgsl, uniformFloats } from '../apps/lab/shader-source.ts';
import { UNIFORM_FLOATS, packUniforms, vfxShader } from '../apps/lab/vfx-shaders.ts';

const shaders = [
  SDF_SHADER,
  SDF_STUDIO_SHADER,
  ...['fbm', 'ribbed', 'bayer', 'bloom'].map((id) => vfxShader(id)),
];
const withoutComments = (code) => code.replace(/\/\/.*$/gm, '');
const functions = (code, pattern) => Array.from(code.matchAll(pattern), (m) => m[1]);

for (const shader of shaders) {
  const body = withoutComments(shader.body);

  test(`${shader.id}: a fonte fica no subconjunto que o tradutor aceita`, () => {
    assert.match(body, /fn pixelColor\(uv: vec2f, frag: vec2f\) -> vec4f \{/);
    assert.doesNotMatch(body, /\b(?:let|var|const) \w+\s*=/, 'declaração sem tipo');
    const types = Array.from(body.matchAll(/(?:: |-> )([\w<>]+)/g), (m) => m[1]);
    for (const type of types) assert.match(type, /^(f32|i32|bool|vec[234]f)$/);
    assert.doesNotMatch(body, /\barray\b|\bselect\(|%|\btextureSample|\bgl_/);
    assert.doesNotMatch(body, /\.[xyzw]{2,} [-+*/]?= /, 'atribuição em swizzle');
    for (const [, limit] of body.matchAll(/\bfor \([^;]+; \w+ <=? ([^;]+);/g)) {
      assert.match(limit, /^\d+$/, 'limite de laço variável');
    }
    if (!shader.texture) assert.doesNotMatch(body, /\btexel\(/);
  });

  test(`${shader.id}: vec2f do buffer alinhado, como o WGSL exige`, () => {
    let offset = 0;
    for (const [name, type] of shader.uniforms) {
      if (type === 'vec2f') assert.equal(offset % 2, 0, name);
      offset += type === 'vec2f' ? 2 : 1;
    }
    assert.equal(offset, uniformFloats(shader));
    assert.equal(offset % 4, 0);
    for (const [, field] of body.matchAll(/\bu\.(\w+)/g)) {
      assert.ok(
        shader.uniforms.some(([name]) => name === field),
        `u.${field} não declarado`,
      );
    }
  });

  test(`${shader.id}: WGSL e GLSL têm as mesmas funções e os mesmos números`, () => {
    const names = functions(body, /\bfn (\w+)\(/g);
    const numbers = (code) =>
      withoutComments(code)
        .match(/(?<![\w.])\d+\.\d+/g)
        .join(' ');
    assert.ok(toWgsl(shader).includes(shader.body));
    for (const es of [300, 100]) {
      const glsl = withoutComments(toGlsl(shader, es));
      assert.deepEqual(
        functions(glsl, /^(?:float|vec[234]) (\w+)\(/gm).filter((name) => name !== 'texel'),
        names,
      );
      assert.ok(numbers(glsl).includes(numbers(body)));
      assert.doesNotMatch(glsl, /\bfn |\b(?:let|var) |->|\b[fiu]32\b|\bvec[234]f\b|@/);
      assert.equal(glsl.startsWith('#version 300 es'), es === 300);
      assert.equal(/\btexture2D\(|\bgl_FragColor\b|\bvarying\b/.test(glsl), es === 100);
    }
  });
}

test('o VFX Bench empacota os uniforms na ordem declarada', () => {
  const values = { pointerX: 3, pointerY: 4, time: 5, seed: 6, freq: 7, intensity: 8 };
  const packed = packUniforms(values, 1, 2);
  assert.equal(packed.length, UNIFORM_FLOATS);
  assert.deepEqual([...packed], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(
    vfxShader('fbm').uniforms.map(([name]) => name),
    ['res', 'pointer', 'time', 'seed', 'freq', 'intensity'],
  );
});
