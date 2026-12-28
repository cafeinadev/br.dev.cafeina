import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator } from '@playwright/test';

test('cards, colmeia e paleta antecipam só o documento do estúdio', async ({ page }) => {
  const media: string[] = [];
  const prefetched: string[] = [];
  page.on('request', (request) => {
    if (/\.(mp4|glb)(?:[?#]|$)/i.test(request.url())) media.push(request.url());
  });
  page.on('response', (response) => {
    const request = response.request();
    if (response.ok() && request.headers()['sec-purpose']?.includes('prefetch')) {
      prefetched.push(new URL(request.url()).pathname);
    }
  });

  const prefetch = async (link: Locator, path: string) => {
    await expect(link).toHaveAttribute('href', path);
    await link.hover();
    await expect.poll(() => prefetched).toContain(path);
    expect(media).toEqual([]);
  };

  await page.goto('/lab/');
  const card = page.locator('a.experience-action[href="/lab/cinema/"]');
  await prefetch(card, '/lab/cinema/');
  await card.click();
  await expect(page).toHaveURL(/\/lab\/cinema\/$/);

  await expect(page.locator('video:not([preload="none"])')).toHaveCount(0);
  await page.locator('[data-lab-menu-open]').click();
  const studio = page.locator('.lab-menu__studio[href="/lab/typography/"]');
  await prefetch(studio, '/lab/typography/');
  await studio.click();
  await expect(page).toHaveURL(/\/lab\/typography\/$/);

  await page.keyboard.press('Control+k');
  await page.locator('#cd-cmd-input').fill('/lab/real-estate/');
  const result = page.locator('#cd-cmd-list a[aria-selected="true"]');
  await prefetch(result, '/lab/real-estate/');
  expect((await new AxeBuilder({ page }).include('#cd-cmd-dialog').analyze()).violations).toEqual(
    [],
  );
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/lab\/real-estate\/$/);
  expect(media).toEqual([]);
});

test('o link do card continua navegável sem JavaScript nem prefetch', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.headers()['sec-purpose'] || /\.(mp4|glb)(?:[?#]|$)/i.test(request.url()))
      requests.push(request.url());
  });
  await page.goto('/lab/');
  await page.locator('a.experience-action[href="/lab/cinema/"]').click();
  await expect(page).toHaveURL(/\/lab\/cinema\/$/);
  await expect(page.locator('video').first()).toHaveAttribute('preload', 'none');
  expect(requests).toEqual([]);
  await page.close();
});
