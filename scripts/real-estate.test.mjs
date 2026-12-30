import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dimensions, execute, recipes } from './real-estate.mjs';

const read = (name) => readFileSync('creative/real-estate/' + name);
const bytes = read('estar.png');
const files = { 1: bytes, 2: bytes, 3: bytes };
for (const [key, recipe] of Object.entries(recipes)) {
  test('ComfyUI — ' + key, async () => {
    const graph = JSON.parse(read('comfyui/' + recipe + '.json'));
    const { prompt } = JSON.parse(read('comfyui/' + recipe + '-api.json'));
    const byId = (id) => graph.nodes.find((n) => n.id === id);
    assert.equal(dimensions(read(key + '.png')), '1536×1024');
    assert.equal(byId(2).widgets_values[0], prompt[2].inputs.image);
    assert.equal(byId(3).widgets_values[0], prompt[2].inputs.image);
    assert.equal(prompt[4].class_type, 'ImageCompositeMasked');
    assert.deepEqual(prompt[4].inputs, {
      destination: ['1', 0],
      source: ['2', 0],
      mask: ['3', 0],
      x: 0,
      y: 0,
      resize_source: false,
    });
    assert.deepEqual(prompt[7].inputs.images, ['4', 0]);
    for (const [id, from, out, to, input, type] of graph.links) {
      const src = byId(from).outputs[out],
        dst = byId(to).inputs[input];
      assert.equal(src.type, type);
      assert.equal(dst.type, type);
      assert.ok(src.links.includes(id));
      assert.equal(dst.link, id);
    }
    await execute(prompt, files, { dry: true, request: () => assert.fail() });
  });
}
const { prompt } = JSON.parse(read('comfyui/sala-virtual-api.json'));
function mock(mode) {
  let prefix;
  return async (url, opts) => {
    switch (url.pathname) {
      case '/upload/image':
        return Response.json({ name: opts.body.get('image').name });
      case '/prompt':
        prefix = JSON.parse(opts.body).prompt[7].inputs.filename_prefix.split('/')[1];
        return Response.json({ prompt_id: 'abc' });
      case '/history/abc':
        return Response.json(
          mode === 'timeout'
            ? {}
            : {
                abc: {
                  status: { status_str: mode === 'error' ? 'error' : 'success' },
                  outputs: {
                    7: {
                      images:
                        mode === 'missing'
                          ? []
                          : [
                              {
                                filename: prefix + '_001.png',
                                subfolder: 'Cafeina',
                                type: 'output',
                              },
                            ],
                    },
                  },
                },
              },
        );
      case '/view':
        return new Response(bytes);
      default:
        assert.fail();
    }
  };
}
test('Composição local valida entradas, fila e saída', async () => {
  assert.deepEqual((await execute(prompt, files, { request: mock('ok') })).data, bytes);
  await assert.rejects(execute(prompt, files, { server: 'https://example.org' }), /local/);
  await assert.rejects(execute(prompt, { ...files, 3: Buffer.alloc(0) }, { dry: true }), /PNG/);
  for (const [mode, error] of [
    ['timeout', /abort|timeout/i],
    ['error', /Falha/],
    ['missing', /ausente/],
  ])
    await assert.rejects(
      execute(prompt, files, { request: mock(mode), timeout: mode === 'timeout' ? 40 : 5000 }),
      error,
    );
});

test('blueprint.json define ventos predominantes sazonais do Prédio Maré Mansa', () => {
  const blueprint = JSON.parse(readFileSync('creative/3d/blueprint.json', 'utf8'));
  const ventos = blueprint.predio?.ventos;
  assert.ok(ventos && typeof ventos === 'object', 'predio.ventos deve existir');
  for (const [key, expectedAz] of [
    ['outonoInverno', 135],
    ['primaveraVerao', 95],
  ]) {
    const season = ventos[key];
    assert.ok(season, `predio.ventos.${key} deve existir`);
    assert.equal(typeof season.estacao, 'string');
    assert.ok(season.estacao.length > 0);
    assert.equal(typeof season.direcao, 'string');
    assert.ok(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].includes(season.direcao));
    assert.equal(season.azimute, expectedAz);
    assert.ok(season.azimute >= 0 && season.azimute < 360);
    assert.ok(typeof season.velocidadeKmH === 'number' && season.velocidadeKmH > 0);
    assert.equal(typeof season.resumo, 'string');
    assert.ok(season.resumo.length > 10);
  }
});
