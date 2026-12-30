// Capturas em Gaussian Splatting (#210): o formato compacto abre no decodificador do navegador, a
// ordenação de reserva confere com uma ordenação comum e a procedência acompanha o gerador.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { depthOrder, viewMatrix } from '../apps/lab/splat-camera.ts';
import { COV_SCALE, decodeSplats, toHalf, WORDS } from '../apps/lab/splat-format.ts';
import { loadSplatsManifest, validateSplatsManifest } from './media-upload.mjs';
import { CAPTURES, checkSplats, encodeSplats } from './splat-build.mjs';

const bytes = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length);

/** Monta um .splat a partir de { pos, scale, rgba, rotation }. */
function source(splats) {
  const out = Buffer.alloc(splats.length * 32);
  splats.forEach(
    ({ pos, scale = [0.01, 0.01, 0.01], rgba, rotation = [255, 128, 128, 128] }, i) => {
      [...pos, ...scale].forEach((v, k) => out.writeFloatLE(v, i * 32 + k * 4));
      [...rgba, ...rotation].forEach((v, k) => (out[i * 32 + 24 + k] = v));
    },
  );
  return out;
}

function fromHalf(h) {
  const exponent = (h >> 10) & 31;
  const mantissa = h & 1023;
  const value = exponent
    ? 2 ** (exponent - 15) * (1 + mantissa / 1024)
    : (mantissa / 1024) * 2 ** -14;
  return h & 0x8000 ? -value : value;
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} ≠ ${expected}`);

test('meio-float vai e volta, com subnormais e saturação', () => {
  for (const v of [0, 1, -2.5, 0.1, 6e-6, 1e-9, 65504])
    near(fromHalf(toHalf(v)), v, Math.max(Math.abs(v) / 1024, 6e-8), String(v));
  assert.equal(fromHalf(toHalf(1e9)), 65504);
});

test('posição, cor e forma sobrevivem à compressão, com o eixo vertical virado', async () => {
  const s = Math.round(Math.SQRT1_2 * 127) + 128;
  const input = source([
    { pos: [0.5, 0.5, -0.25], rgba: [255, 0, 10, 200] },
    { pos: [-0.5, -0.5, 0.25], rgba: [0, 255, 20, 100] },
    { pos: [0, 0, 0], rgba: [9, 9, 9, 1] },
    // Alongada em X e girada 90 graus em Z: o eixo longo fica em Y.
    {
      pos: [0.1, 0, 0],
      scale: [0.1, 0.01, 0.01],
      rgba: [1, 2, 3, 255],
      rotation: [s, 128, 128, s],
    },
  ]);
  const raw = encodeSplats(input, { minAlpha: 3 });
  const cloud = await decodeSplats(bytes(gzipSync(raw)));
  assert.equal(cloud.count, 3, 'a mancha quase transparente sai');
  const floats = new Float32Array(cloud.data.buffer);
  const byRed = (red) => {
    for (let i = 0; i < cloud.count; i++)
      if ((cloud.data[i * WORDS + 3] & 255) === red) return i * WORDS;
    throw new Error(`cor ${red} ausente`);
  };
  const at = byRed(255);
  [0.5, -0.5, 0.25].forEach((v, k) => near(floats[at + k], v, 2e-5, `eixo ${k}`));
  assert.equal(cloud.data[at + 3] >>> 24, 200);
  const long = byRed(1);
  const xx = fromHalf(cloud.data[long + 4] & 0xffff) / COV_SCALE;
  const yy = fromHalf(cloud.data[long + 5] >>> 16) / COV_SCALE;
  near(yy, 0.01, 0.0005, 'variância no eixo longo');
  near(xx, 0.0001, 0.00002, 'variância no eixo curto');
  // O servidor pode já ter aberto o gzip; arquivo estranho ou cortado é recusado.
  assert.equal((await decodeSplats(bytes(raw))).count, 3);
  await assert.rejects(decodeSplats(new ArrayBuffer(80)), /inválida/);
  await assert.rejects(decodeSplats(bytes(raw.subarray(0, -1))), /truncada/);
});

test('a ordem de reserva põe cada mancha uma vez, da mais distante à mais próxima', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
  const positions = Float32Array.from({ length: 3 * 5000 }, random);
  const view = viewMatrix({ azimuth: 50, elevation: 20, distance: 3, target: [0, 0, 0] });
  const order = depthOrder(positions, view, 1.8);
  const depth = (i) =>
    -(
      view[2] * positions[i * 3] +
      view[6] * positions[i * 3 + 1] +
      view[10] * positions[i * 3 + 2]
    );
  assert.equal(new Set(order).size, 5000);
  for (let i = 1; i < order.length; i++)
    assert.ok(depth(order[i]) <= depth(order[i - 1]) + 1e-4, `posição ${i}`);
});

test('procedência em dia, licença comercial e crédito visível na página (#210)', () => {
  const manifest = loadSplatsManifest();
  const { publicOrigin } = JSON.parse(readFileSync('apps/lab/media/videos.json', 'utf8'));
  assert.deepEqual(checkSplats(manifest), []);
  // Hash, bytes e chave valem mesmo quando o arquivo já saiu do disco.
  const splats = manifest.splats.map((item) => ({
    ...item,
    hosted: 'r2',
    localPath: 'ausente.cspl',
  }));
  assert.deepEqual(validateSplatsManifest({ splats }, publicOrigin), []);
  const bad = (change) =>
    validateSplatsManifest({ splats: [{ ...splats[0], ...change }] }, publicOrigin).join(' ');
  assert.match(
    bad({ license: { ...splats[0].license, commercialUse: false } }),
    /licença comercial/,
  );
  assert.match(bad({ source: { ...splats[0].source, sha256: 'x' } }), /origem incompleta/);
  assert.match(bad({ bytes: 3 * 1024 * 1024 + 1 }), /acima do teto/);
  assert.ok(checkSplats({ ...manifest, generators: [] }).some((e) => /gerador mudou/.test(e)));
  const html = readFileSync('apps/lab/spatial/index.html', 'utf8');
  for (const {
    source: { author, page },
    license,
  } of CAPTURES) {
    assert.ok(html.includes(author) && html.includes(page) && html.includes(license.url));
  }
});
