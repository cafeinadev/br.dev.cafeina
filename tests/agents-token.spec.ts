import { expect, test } from '@playwright/test';

// O token do origin trial só vale no domínio publicado. O teste serve o build local nesse endereço,
// sem ligar nenhuma opção do navegador, e confere que o próprio Chromium aceita o token.
const ORIGIN = 'https://lab.cafeina.dev.br';

test('o token do origin trial liga o WebMCP para quem visita o Lab', async ({ page, baseURL }) => {
  await page.route(`${ORIGIN}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());
    await route.fulfill({
      response: await route.fetch({ url: `${baseURL}${pathname}${search}` }),
    });
  });
  await page.goto(`${ORIGIN}/lab/html-vivo/`);
  const token = await page.locator('meta[http-equiv="origin-trial"]').getAttribute('content');
  const payload = Buffer.from(token!, 'base64').subarray(69).toString('utf8');
  const { origin, feature, expiry, isSubdomain } = JSON.parse(payload);
  expect({ origin, feature, isSubdomain }).toEqual({
    origin: 'https://cafeina.dev.br:443',
    feature: 'WebMCP',
    isSubdomain: true,
  });
  test.skip(expiry * 1000 < Date.now(), 'token vencido: renove no origin trial do Chrome');

  await expect(page.locator('#agentes')).toHaveAttribute('data-webmcp', 'pronto');
  await expect
    .poll(() => page.evaluate(async () => (await (document as any).modelContext.getTools()).length))
    .toBe(4);
});
