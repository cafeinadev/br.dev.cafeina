import assert from 'node:assert/strict';
import { test } from 'node:test';
import AxeBuilder from '@axe-core/playwright';
import { chromium } from 'playwright';
import { createServer } from 'vite';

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
