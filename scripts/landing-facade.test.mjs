// Testes unitários dos helpers puros de direção de arte e contraste WCAG 2.1 (Landing 4.0).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeCoverCrop,
  contrastRatioHex,
  ensureWcagAaAccent,
  extractPaletteFromRgba,
  parseHex,
  relativeLuminance,
  rgbToHex,
} from '../apps/landing/landing-facade.ts';

function fillRgba(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = a;
    }
  }
  return data;
}

test('parseHex e rgbToHex lidam com formatos curtos, longos e clamp seguro', () => {
  assert.deepEqual(parseHex('#fff'), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseHex('000'), { r: 0, g: 0, b: 0 });
  assert.deepEqual(parseHex('#FDDA0D'), { r: 253, g: 218, b: 13 });
  assert.deepEqual(parseHex('191b16'), { r: 25, g: 27, b: 22 });
  assert.equal(parseHex('#12345'), null);
  assert.equal(parseHex('xyz'), null);

  assert.equal(rgbToHex(253, 218, 13), '#fdda0d');
  assert.equal(rgbToHex(-10, 127.6, 300), '#0080ff');
});

test('relativeLuminance e contrastRatioHex seguem a fórmula WCAG 2.1 exata', () => {
  assert.equal(relativeLuminance(0, 0, 0), 0);
  assert.equal(relativeLuminance(255, 255, 255), 1);

  assert.equal(contrastRatioHex('#000000', '#ffffff'), 21);
  assert.equal(contrastRatioHex('#ffffff', '#000000'), 21);
  assert.equal(contrastRatioHex('#fdda0d', '#fdda0d'), 1);

  // Cinza médio #767676 é o limite clássico de ~4.54:1 contra branco.
  const grayWhite = contrastRatioHex('#767676', '#ffffff');
  assert.ok(grayWhite >= 4.5 && grayWhite < 4.6, `esperado ~4.54, obteve ${grayWhite}`);

  // Cinza #808080 contra branco fica abaixo de 4.5:1 (~3.95:1) e acima contra preto (~5.32:1).
  const midWhite = contrastRatioHex('#808080', '#ffffff');
  const midBlack = contrastRatioHex('#808080', '#000000');
  assert.ok(midWhite > 3.9 && midWhite < 4.0, `esperado ~3.95, obteve ${midWhite}`);
  assert.ok(midBlack > 5.3 && midBlack < 5.4, `esperado ~5.32, obteve ${midBlack}`);

  // Hex inválido cai para razão segura 1.
  assert.equal(contrastRatioHex('invalido', '#ffffff'), 1);
});

test('extractPaletteFromRgba identifica cor dominante e destaque vibrante ignorando extremos', () => {
  const width = 20;
  const height = 20;
  // Topo transparente, borda branca pura, fundo preto puro, maioria azul petróleo e faixa laranja vibrante.
  const data = fillRgba(width, height, (x, y) => {
    if (y < 2) return [255, 0, 0, 0]; // transparente (ignorado)
    if (y === 2) return [255, 255, 255, 255]; // branco extremo (ignorado)
    if (y === 3) return [5, 5, 5, 255]; // preto extremo (ignorado)
    if (y >= 16 && x < 10) return [245, 166, 10, 255]; // destaque laranja vibrante
    return [30, 58, 95, 255]; // dominante azul petróleo
  });

  const palette = extractPaletteFromRgba(data, width, height);
  assert.equal(palette.primaryHex, '#1e3a5f');
  assert.equal(palette.accentHex, '#f5a60a');
});

test('extractPaletteFromRgba possui fallback determinístico para imagem monocromática ou vazia', () => {
  const mono = fillRgba(10, 10, (_x, y) => (y < 7 ? [90, 90, 90, 255] : [180, 180, 180, 255]));
  const monoPalette = extractPaletteFromRgba(mono, 10, 10);
  assert.match(monoPalette.primaryHex, /^#[0-9a-f]{6}$/);
  assert.match(monoPalette.accentHex, /^#[0-9a-f]{6}$/);
  assert.equal(monoPalette.primaryHex, '#5a5a5a');
  assert.equal(monoPalette.accentHex, '#b4b4b4');

  // Apenas uma cor cinza: ainda devolve hex válidos e determinísticos.
  const flatGray = fillRgba(6, 6, () => [128, 128, 128, 255]);
  const flatPalette = extractPaletteFromRgba(flatGray, 6, 6);
  assert.equal(flatPalette.primaryHex, '#808080');
  assert.match(flatPalette.accentHex, /^#[0-9a-f]{6}$/);
  assert.notEqual(flatPalette.accentHex, flatPalette.primaryHex);

  // Imagem vazia/transparente cai no fallback da marca.
  const empty = fillRgba(4, 4, () => [0, 0, 0, 0]);
  assert.deepEqual(extractPaletteFromRgba(empty, 4, 4), {
    primaryHex: '#191b16',
    accentHex: '#fdda0d',
  });
});

test('ensureWcagAaAccent garante contraste >= 4.5:1 em qualquer tom intermediário', () => {
  const samples = [
    '#767676',
    '#777777',
    '#757575',
    '#808080',
    '#ff6b00',
    '#d9480f',
    '#2b8a3e',
    '#1c7ed6',
    '#7048e8',
    '#c2255c',
    '#fdda0d',
    '#111209',
    '#ffffff',
    '#000000',
    '#9a7b4f',
    '#887766',
    '#5c9ead',
    '#c96f53',
  ];

  for (const hex of samples) {
    const result = ensureWcagAaAccent(hex);
    assert.match(result.accentHex, /^#[0-9a-f]{6}$/);
    assert.ok(result.ctaTextHex === '#000000' || result.ctaTextHex === '#ffffff');
    assert.ok(
      result.contrastRatio >= 4.5,
      `${hex} -> ${result.accentHex} com ${result.ctaTextHex} deu ${result.contrastRatio}`,
    );
    const recomputed = contrastRatioHex(result.accentHex, result.ctaTextHex);
    assert.ok(recomputed >= 4.5, `recomputado ${recomputed} < 4.5 para ${result.accentHex}`);
  }

  // Varredura em tons de cinza de 0 a 255.
  for (let v = 0; v <= 255; v++) {
    const hex = rgbToHex(v, v, v);
    const result = ensureWcagAaAccent(hex);
    assert.ok(result.contrastRatio >= 4.5, `cinza ${hex} deu ${result.contrastRatio}`);
  }
});

test('computeCoverCrop preserva proporção, respeita limites e nunca amplia', () => {
  // Nunca amplia imagens menores.
  assert.deepEqual(computeCoverCrop(400, 300), { outW: 400, outH: 300 });
  assert.deepEqual(computeCoverCrop(960, 540), { outW: 960, outH: 540 });

  // Limita paisagem grande para 960 px de largura mantendo razão 16:9.
  const land = computeCoverCrop(1920, 1080);
  assert.deepEqual(land, { outW: 960, outH: 540 });

  // Limita retrato grande para 960 px de altura mantendo razão 3:4.
  const port = computeCoverCrop(1500, 2000);
  assert.deepEqual(port, { outW: 720, outH: 960 });

  // Limites customizados.
  const custom = computeCoverCrop(1600, 800, 640, 360);
  assert.deepEqual(custom, { outW: 640, outH: 320 });

  // Entradas inválidas não quebram.
  assert.deepEqual(computeCoverCrop(0, 0), { outW: 1, outH: 1 });
  assert.deepEqual(computeCoverCrop(-100, 200), { outW: 1, outH: 1 });
});
