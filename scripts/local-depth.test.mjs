// Luz na sua foto (#211): tamanho da inferência, camadas tiradas da profundidade e modelo de teste.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { floatToHalf, halfToFloat, parseNet } from '../apps/lab/local-depth-engine.ts';
import { buildLayers, inferenceSize } from '../apps/lab/local-depth-layers.ts';

globalThis.ImageData ??= class {
  constructor(width, height) {
    Object.assign(this, { width, height, data: new Uint8ClampedArray(width * height * 4) });
  }
};

test('a foto vira uma grade de patches com a mesma área e a mesma proporção', () => {
  assert.deepEqual(inferenceSize(800, 800, 518, 14), { width: 518, height: 518 });
  for (const [w, h] of [
    [4000, 3000],
    [1080, 1920],
    [1600, 900],
    [6000, 1000],
    [40, 4000],
  ]) {
    const { width, height } = inferenceSize(w, h, 518, 14);
    assert.equal((width % 14) + (height % 14), 0);
    assert.ok(width * height <= 518 ** 2, `${w}×${h} cabe na memória prevista`);
    assert.ok(width >= 14 && height >= 14);
    if (Math.max(w / h, h / w) < 3)
      assert.ok(Math.abs(Math.log(width / height / (w / h))) < 0.06, `${w}×${h} sem esticar`);
  }
});

const W = 120;
const H = 90;
const photo = () => {
  const image = new ImageData(W, H);
  image.data.fill(128);
  return image;
};
const at = (image, x, y) => [...image.data.slice((y * W + x) * 4, (y * W + x) * 4 + 4)];

test('uma esfera perto da câmera ganha normais para fora, recorte de silhueta e fundo preenchido (#233)', () => {
  const colored = photo();
  const depth = Float32Array.from({ length: W * H }, (_, i) => {
    const r2 = ((i % W) - 60) ** 2 + (Math.floor(i / W) - 45) ** 2;
    const inside = r2 < 900;
    colored.data.set(inside ? [240, 24, 24, 255] : [20, 64, 220, 255], i * 4);
    return inside ? 5 + Math.sqrt(900 - r2) / 10 : 1;
  });
  const { bg, fg, depth: map, light, focus } = buildLayers(depth, colored);
  // R = profundidade do fundo (continua funda sob a esfera); G = profundidade do objeto na frente.
  assert.ok(at(map, 60, 45)[1] > 240 && at(map, 60, 45)[0] < 35 && at(map, 4, 4)[0] < 10);
  assert.ok(focus > 0.8, 'a câmera gira em volta do assunto');
  // Alfa separa objeto do fundo, e o fundo sob a esfera foi preenchido com o azul externo (sem vazar vermelho).
  assert.ok(at(fg, 60, 45)[3] > 245 && at(fg, 4, 4)[3] === 0);
  assert.ok(at(bg, 60, 45)[2] > 180 && at(bg, 60, 45)[0] < 60, 'fundo preenchido atrás do objeto');
  // Fora do recorte a cor vermelha do objeto foi estendida para não puxar halo azul na borda.
  assert.ok(at(fg, 28, 45)[0] > 180 && at(fg, 28, 45)[2] < 80, 'cor do objeto estendida na franja');
  assert.ok(at(light, 42, 45)[0] < 110 && at(light, 78, 45)[0] > 145, 'x aponta para os lados');
  assert.ok(at(light, 60, 27)[1] > 145 && at(light, 60, 63)[1] < 110, 'y sobe na imagem');
  assert.ok(Math.abs(at(light, 60, 45)[0] - 127) < 4, 'o centro olha para a câmera');
  assert.ok(Math.abs(at(light, 4, 4)[0] - 127) < 2, 'o fundo liso também');
  assert.ok(map.data.every((v, i) => i % 4 !== 3 || v === 255));
});

test('conversão float16 preserva valores da rede e satura em ±65504 (#232)', () => {
  for (const v of [0, 1, -1, 0.125, -14.75, 65504, -65504])
    assert.ok(Math.abs(halfToFloat(floatToHalf(v)) - v) <= Math.abs(v) * 1e-3 + 1e-7);
  assert.equal(halfToFloat(floatToHalf(1e9)), 65504);
  assert.equal(halfToFloat(floatToHalf(-1e9)), -65504);
});

test('uma parede lisa não gera números inválidos', () => {
  const { depth, light, focus } = buildLayers(new Float32Array(W * H).fill(2), photo());
  assert.equal(focus, 0.5);
  assert.deepEqual(at(depth, 10, 10).slice(0, 2), [128, 128]);
  assert.ok(Math.abs(at(light, 10, 10)[0] - 127) <= 1);
});

test('o modelo de teste abre e arquivo estranho é recusado', () => {
  const file = readFileSync('tests/fixtures/local-depth/tiny.bin');
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
  const net = parseNet(buffer);
  assert.equal(net.config.layers, 4);
  for (const { at: start } of Object.values(net.tensors)) assert.equal(start % 4, 0);
  assert.throws(() => parseNet(new ArrayBuffer(64)), /irreconhecível/);
});
