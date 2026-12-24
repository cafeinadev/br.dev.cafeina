import assert from 'node:assert/strict';
import { test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';
import { createServer } from 'vite';

test('o contrato Figma preserva a ordem e mapeia cada card a camadas editáveis', async () => {
  const { execFileSync } = await import('node:child_process');
  const output = execFileSync('node', ['figma-manifest.mjs', '--json'], {
    cwd: new URL('.', import.meta.url),
    encoding: 'utf8',
  });
  const manifest = JSON.parse(output);
  assert.equal(manifest.fileKey, 'IB4ermWf5FmJswTGZ3PMI2');
  assert.deepEqual(manifest.order, ['capa', 'estrutura', 'titulo', 'composicao', 'tipografia', 'revisao']);
  for (const id of manifest.order) {
    assert.match(manifest.cards[id].frameId, /^\d+:\d+$/);
    assert.match(manifest.cards[id].titleNodeId, /^\d+:\d+$/);
    assert.match(manifest.cards[id].bodyNodeId, /^\d+:\d+$/);
  }
});

test('editar e restaurar um card preserva os demais e a prévia corresponde à seleção', async (t) => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  await server.listen();
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const url = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.goto(url);
  const cards = page.locator('#cards button');
  await cards.first().waitFor();
  const pixels = () =>
    page.locator('#cards canvas').evaluateAll((images) => images.map((image) => image.toDataURL()));
  const original = await pixels();
  const selected = Math.min(2, original.length - 1);
  const title = page.locator('[name="title"]');
  await cards.nth(selected).click();
  await title.fill('Um título diferente');
  const edited = await pixels();
  assert.deepEqual(
    edited.map((item, i) => item !== original[i]),
    original.map((_, i) => i === selected),
  );
  await title.fill('');
  await cards.first().click();
  await cards.nth(selected).click();
  assert.match(await page.locator('#preview').getAttribute('aria-label'), /indisponível/);
  await page.click('#history');
  assert.equal(await page.locator('#after canvas').count(), 0);
  await page.click('#restore');
  assert.deepEqual(await pixels(), original);

  await page.setViewportSize({ width: 320, height: 680 });
  for (const tab of ['producao', 'pesquisa', 'distribuicao']) {
    await page.click('nav a[href="#' + tab + '"]');
    await page.locator('nav a[aria-current][href="#' + tab + '"]').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
    const { violations } = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      violations.map(({ id }) => id),
      [],
    );
  }
});

test('o site estático inclui apenas as edições liberadas e permite baixar JSON', async (t) => {
  const { readFileSync } = await import('node:fs');
  const { preview } = await import('vite');
  const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('response', (res) => {
    if (res.status() >= 400) failures.push(res.url());
  });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/#producao');
  await page.locator('#cards canvas').first().waitFor();
  const editions = JSON.parse(await page.locator('#editions').textContent());
  assert.deepEqual(
    editions.map((item) => item.slug),
    JSON.parse(readFileSync('published.json', 'utf8')),
  );
  assert.equal(await page.locator('#save-card').textContent(), 'Baixar JSON do card');
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save-card')]);
  assert.match(file.suggestedFilename(), /\.json$/);
  assert.deepEqual(failures, []);
});
