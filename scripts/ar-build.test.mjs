import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arModels, checkModels, readPlan } from './ar-build.mjs';
import { arLinks, qrSvg } from './ar-links.mjs';
import { loadModelsManifest } from './media-upload.mjs';

test('models.json está em dia com os geradores, as miniaturas e os links (#209)', () => {
  assert.deepEqual(checkModels(), []);
  const changed = structuredClone(loadModelsManifest());
  changed.models[0].inputs[0].sha256 = '0'.repeat(64);
  assert.match(checkModels(changed).join(), /mudou depois do último ar:build/);
  changed.models.pop();
  assert.match(checkModels(changed).join(), /ausente em models.json/);
});

test('os modelos têm tamanho de objeto real, em metros', () => {
  const sizes = new Map(loadModelsManifest().models.map((m) => [m.id, m.sizeMetres]));
  assert.ok(Math.abs(sizes.get('caneca')[1] - 0.0966) < 0.001);
  assert.ok(sizes.get('copo-termico')[1] > 0.3 && sizes.get('copo-termico')[1] < 0.4);
  for (const plan of ['1', '2', '3', '4']) {
    const rooms = readPlan(plan);
    const width = Math.max(...rooms.map((r) => r.x + r.w));
    const [real, , depth] = sizes.get(`planta-${plan}-real`);
    const [table] = sizes.get(`planta-${plan}-mesa`);
    // A parede externa avança meia espessura de cada lado, e o encaixe dos cômodos move até 2,5 cm.
    assert.ok(Math.abs(real - width - 0.12) < 0.03, `planta ${plan}: ${real} m`);
    assert.ok(depth > 7 && depth < 11);
    assert.ok(Math.abs(table * 50 - real) < 0.05);
    assert.equal(sizes.get(`planta-${plan}-real`)[1], 2.6);
  }
  assert.equal(arModels().length, sizes.size);
});

test('links e QR Code saem prontos no HTML', () => {
  const html = arLinks(
    '<a href="{{AR:caneca}}#x"></a><!-- @qr /spatial/#product-ar -->',
    'https://l',
  );
  assert.match(html, /https:\/\/media\.cafeina\.dev\.br\/models\/caneca\.[a-f0-9]{12}\.usdz#x/);
  assert.match(html, /aria-label="QR Code para https:\/\/l\/spatial\/#product-ar"/);
  assert.throws(() => arLinks('{{AR:nada}}', ''), /desconhecido/);
  assert.equal(arLinks('<p>sem marcador</p>', ''), '<p>sem marcador</p>');
  assert.match(qrSvg('https://lab.cafeina.dev.br/'), /^<svg viewBox="0 0 37 37"/);
});
