import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Pedidos que saem do site: na abertura da rota não pode haver nenhum, nem do worker (#211). */
const watchRequests = (page: Page) => {
  const urls: string[] = [];
  page.context().on('request', (request) => urls.push(request.url()));
  return () =>
    urls.filter(
      (url) => /local-depth-worker/.test(url) || !/^(http:\/\/127\.0\.0\.1|blob:|data:)/.test(url),
    );
};

test('sem WebGPU, a seção explica o requisito e as fotos prontas continuam (#211)', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined }),
  );
  const outside = watchRequests(page);
  await page.goto('/lab/ai-studio/#local-depth');
  await expect(page.locator('#ld-status')).toContainText('precisa de um navegador com WebGPU');
  await expect(page.locator('#ld-start')).toBeHidden();
  await expect(page.locator('#ld-file')).toBeHidden();
  await expect(page.locator('#dp-canvas')).toBeVisible();
  await page.selectOption('#dp-photo', 'retrato');
  await expect(page.locator('#dp-status')).toContainText('Environmental Portrait');
  expect(outside()).toEqual([]);
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const { violations } = await new AxeBuilder({ page }).include('#local-depth').analyze();
    expect(violations).toEqual([]);
  }
});

test('com movimento reduzido nada é oferecido para baixar (#211)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const outside = watchRequests(page);
  await page.goto('/lab/ai-studio/#local-depth');
  await expect(page.locator('#ld-status')).toContainText('movimento reduzido');
  await expect(page.locator('#ld-start')).toBeHidden();
  await expect(page.locator('#dp-fallback-img')).toBeVisible();
  await expect(page.locator('#dp-canvas')).toBeHidden();
  expect(outside()).toEqual([]);
});
