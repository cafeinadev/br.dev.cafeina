import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// Speculation Rules do Lab (#201): só o documento do destino é antecipado.
const HEAVY = /\.(mp4|glb)(?:[?#]|$)/i;

/** Registra os prefetches concluídos, os pedidos de vídeo e modelo 3D e a transição de cada página. */
async function watch(page: Page) {
  const heavy: string[] = [];
  const prefetched: string[] = [];
  page.on('request', (request) => {
    if (HEAVY.test(request.url())) heavy.push(request.url());
  });
  page.on('response', (response) => {
    const request = response.request();
    if (response.ok() && request.headers()['sec-purpose']?.includes('prefetch'))
      prefetched.push(new URL(request.url()).pathname);
  });
  await page.addInitScript(() => {
    addEventListener('pagereveal', (event) => {
      document.documentElement.dataset.transition = String(
        Boolean((event as Event & { viewTransition?: unknown }).viewTransition),
      );
    });
  });
  return { heavy, prefetched };
}

/** A página veio do prefetch e entrou com a View Transition entre documentos. */
async function expectInstant(page: Page, path: string) {
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.locator('html')).toHaveAttribute('data-transition', 'true');
  const delivery = await page.evaluate(
    () =>
      (
        performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming & {
          deliveryType: string;
        }
      ).deliveryType,
  );
  expect(delivery).toBe('navigational-prefetch');
}

test('ponteiro: cards, colmeia e paleta antecipam só o documento e mantêm a transição', async ({
  page,
}) => {
  const { heavy, prefetched } = await watch(page);
  const prefetch = async (link: Locator, path: string) => {
    await expect(link).toHaveAttribute('href', path);
    await link.hover();
    await expect.poll(() => prefetched).toContain(path);
    expect(heavy).toEqual([]);
  };

  await page.goto('/lab/');
  const card = page.locator('a.experience-action[href="/lab/cinema/"]');
  await prefetch(card, '/lab/cinema/');
  await card.click();
  await expectInstant(page, '/lab/cinema/');

  await expect(page.locator('video:not([preload="none"])')).toHaveCount(0);
  await page.locator('[data-lab-menu-open]').click();
  const studio = page.locator('.lab-menu__studio[href="/lab/spatial/"]');
  await prefetch(studio, '/lab/spatial/');
  await studio.click();
  await expectInstant(page, '/lab/spatial/');

  await page.keyboard.press('Control+k');
  await page.locator('#cd-cmd-input').fill('/lab/real-estate/');
  const result = page.locator('#cd-cmd-list a[aria-selected="true"]');
  await prefetch(result, '/lab/real-estate/');
  await result.click();
  await expectInstant(page, '/lab/real-estate/');
  expect(heavy).toEqual([]);
});

test('teclado: foco no card e na colmeia e seleção na paleta antecipam o documento', async ({
  page,
}) => {
  const { heavy, prefetched } = await watch(page);
  await page.goto('/lab/');
  // Um Tab antes põe a página em modo teclado; o foco no card passa a ser visível.
  await page.keyboard.press('Tab');
  await page.locator('a.experience-action[href="/lab/cinema/"]').focus();
  await expect.poll(() => prefetched).toContain('/lab/cinema/');
  await page.keyboard.press('Enter');
  await expectInstant(page, '/lab/cinema/');

  await page.locator('[data-lab-menu-open]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.lab-menu')).toBeVisible();
  await page.locator('.lab-menu__studio[href="/lab/typography/"]').focus();
  await expect.poll(() => prefetched).toContain('/lab/typography/');
  await page.keyboard.press('Enter');
  await expectInstant(page, '/lab/typography/');

  await page.keyboard.press('Control+k');
  await page.locator('#cd-cmd-input').fill('/lab/film/');
  await expect.poll(() => prefetched).toContain('/lab/film/');
  await expect(page.locator('#cd-cmd-input')).toBeFocused();
  expect((await new AxeBuilder({ page }).include('#cd-cmd-dialog').analyze()).violations).toEqual(
    [],
  );
  await page.keyboard.press('Enter');
  await expectInstant(page, '/lab/film/');
  expect(heavy).toEqual([]);
});

test('Menu, Buscar e âncoras da própria página não antecipam nada', async ({ page }) => {
  const { prefetched } = await watch(page);
  await page.goto('/lab/film/');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  for (const selector of ['[data-lab-menu-open]', '[data-cmd-open]']) {
    await page.locator(selector).first().hover();
    await page.waitForTimeout(400); // o dobro da espera do "moderate"
    await page.locator(selector).first().focus();
    await page.waitForTimeout(200);
  }
  expect(prefetched).toEqual([]);
});

test('o link do card continua navegável sem JavaScript nem prefetch', async ({ browser }) => {
  const page = await browser.newPage({ javaScriptEnabled: false });
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.headers()['sec-purpose'] || HEAVY.test(request.url())) requests.push(request.url());
  });
  await page.goto('/lab/');
  await page.locator('a.experience-action[href="/lab/cinema/"]').click();
  await expect(page).toHaveURL(/\/lab\/cinema\/$/);
  await expect(page.locator('video').first()).toHaveAttribute('preload', 'none');
  expect(requests).toEqual([]);
  await page.close();
});
