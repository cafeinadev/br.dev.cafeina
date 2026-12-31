import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// Sinal de rolagem e WhatsApp flutuante da landing (#304).
const LANDING = 'http://127.0.0.1:4201/';
const TELAS = [
  { width: 1440, height: 900 },
  { width: 390, height: 664 },
  { width: 320, height: 640 },
];

const rolar = (page: Page, seletor: string, fracao = 0) =>
  page.evaluate(
    ([alvo, f]) => {
      const secao = document.querySelector<HTMLElement>(alvo)!;
      const topo = secao.getBoundingClientRect().top + scrollY;
      window.scrollTo({
        top: topo + f * (secao.offsetHeight - innerHeight),
        behavior: 'instant',
      });
    },
    [seletor, fracao] as const,
  );

test.beforeEach(async ({ context }) => {
  await context.route('https://media.cafeina.dev.br/**', (route) => route.abort());
});

const zap = (page: Page) => page.locator('.zap');

for (const viewport of TELAS) {
  const nome = `${viewport.width}x${viewport.height}`;

  test(`primeira tela (${nome}): sinal de rolagem e nenhum WhatsApp`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    await expect(page.locator('#inicio')).toHaveClass(/acesa/, { timeout: 10_000 });
    const sinal = page.getByRole('link', { name: 'Role para ver' });
    await expect(sinal).toBeInViewport({ ratio: 1 });
    const caixa = (await sinal.boundingBox())!;
    expect(caixa.height).toBeGreaterThanOrEqual(44);
    for (const vizinho of ['.fita .ia', '.abre p']) {
      const outro = (await page.locator(vizinho).boundingBox())!;
      const separados =
        outro.x + outro.width <= caixa.x ||
        outro.y + outro.height <= caixa.y + 6 ||
        outro.y >= caixa.y + caixa.height - 6;
      expect(separados, vizinho).toBe(true);
    }
    await expect(zap(page)).toBeHidden();
    await sinal.click();
    await expect
      .poll(
        () => page.evaluate(() => document.getElementById('tela')!.getBoundingClientRect().top),
        { timeout: 30_000 },
      )
      .toBeLessThanOrEqual(1);
  });

  test(`WhatsApp flutuante (${nome}): nas seções, fora do túnel e do fecho`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    for (const id of ['tela', 'portfolio', 'laje', 'sol', 'sobre']) {
      await rolar(page, `#${id}`);
      await expect(zap(page), id).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.top')).not.toBeInViewport();
    }
    const icone = (await zap(page).boundingBox())!;
    expect(icone.width).toBeGreaterThanOrEqual(44);
    expect(icone.x + icone.width).toBeLessThanOrEqual(viewport.width);
    // Com a cena presa, o ícone não cobre os controles.
    for (const [id, controle] of [
      ['tela', '#giro'],
      ['laje', '#laje input[type=range]'],
      ['sol', '#sol input[type=range]'],
    ]) {
      await rolar(page, `#${id}`, id === 'tela' ? 0.05 : 0.5);
      const c = (await page.locator(controle).boundingBox())!;
      const livre =
        c.x + c.width <= icone.x || c.y + c.height <= icone.y || c.y >= icone.y + icone.height;
      expect(livre, controle).toBe(true);
    }
    await expect(async () => {
      await rolar(page, '#tela', 0.7);
      await expect(page.locator('#tela')).toHaveClass(/entrando/, { timeout: 300 });
    }).toPass();
    await expect(zap(page)).toBeHidden();
    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await expect(zap(page)).toBeHidden();
    await expect(page.locator('#whatsapp')).toBeVisible();
  });
}

test('sinal de rolagem: desce no ritmo da cena e para no gesto da pessoa', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(LANDING);
  await expect(page.locator('#inicio')).toHaveAttribute('data-cena', /./, { timeout: 30_000 });
  const sinal = page.getByRole('link', { name: 'Role para ver' });
  const posicao = () => page.evaluate(() => scrollY);
  const fim = await page.evaluate(
    () => document.getElementById('tela')!.getBoundingClientRect().top + scrollY,
  );
  await sinal.click();
  await page.waitForTimeout(2000);
  const meio = await posicao();
  expect(meio).toBeGreaterThan(fim * 0.02);
  expect(meio).toBeLessThan(fim * 0.4);
  await page.mouse.wheel(0, 1);
  await page.waitForTimeout(200);
  const parada = await posicao();
  await page.waitForTimeout(400);
  expect(await posicao()).toBe(parada);
  // Pelo teclado o percurso continua de onde parou e termina na seção.
  await sinal.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#tela$/, { timeout: 30_000 });
  expect(Math.abs((await posicao()) - fim)).toBeLessThanOrEqual(1);
});

test('sinal de rolagem com movimento reduzido: vai direto à seção', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(LANDING);
  await page.getByRole('link', { name: 'Role para ver' }).click();
  await expect(page).toHaveURL(/#tela$/);
});

test('todos os botões levam o nome da empresa e voltam ao texto padrão', async ({ page }) => {
  await page.goto(LANDING);
  const botoes = page.locator('[data-whatsapp]');
  await expect(botoes).toHaveCount(4);
  const enderecos = () =>
    botoes.evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  const original = await enderecos();
  expect(new Set(original).size).toBe(3);
  await rolar(page, '#tela');
  const campo = page.locator('#nome');
  await expect(async () => {
    await campo.fill('');
    await campo.fill('Lajes Boa Vista');
    await expect(page.locator('#marca')).toHaveText('Lajes Boa Vista', { timeout: 500 });
  }).toPass();
  for (const href of await enderecos())
    expect(decodeURIComponent(href)).toContain('Sou da Lajes Boa Vista');
  await campo.fill('');
  expect(await enderecos()).toEqual(original);
});

test('sem JavaScript: sinal na primeira tela e WhatsApp com link pronto', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: TELAS[1] });
  const page = await context.newPage();
  await page.goto(LANDING);
  await expect(page.locator('.desce')).toBeInViewport({ ratio: 1 });
  await rolar(page, '#sobre');
  await expect(zap(page)).toBeInViewport({ ratio: 1 });
  await expect(zap(page)).toHaveAttribute('href', /^https:\/\/wa\.me\/\d+\?text=/);
  await context.close();
});

test('axe em cada cor de seção e 320 px sem rolagem lateral, também com fonte larga', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of TELAS) {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    for (const id of ['inicio', 'tela', 'portfolio', 'laje', 'sobre']) {
      await rolar(page, `#${id}`);
      const { violations } = await new AxeBuilder({ page })
        .include('#inicio')
        .include('.zap')
        .analyze();
      expect(violations, `${viewport.width} px, ${id}`).toEqual([]);
    }
  }
  await applyWideFallback(page);
  await rolar(page, '#inicio');
  const { scrollWidth, offenders } = await measureOverflow(page);
  expect(scrollWidth).toBe(320);
  expect(offenders).toEqual([]);
  // O logo não encosta no menu.
  const logo = (await page.locator('.top > a:first-child').boundingBox())!;
  const menu = (await page.locator('.top nav').boundingBox())!;
  expect(menu.x).toBeGreaterThanOrEqual(logo.x + logo.width);
  expect(menu.x + menu.width).toBeLessThanOrEqual(320);
});

test('celular deitado: sinal de rolagem inteiro, sem rolar', async ({ page }) => {
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    await expect(page.locator('.desce')).toBeInViewport({ ratio: 1 });
    const titulo = (await page.locator('h1').boundingBox())!;
    expect(titulo.y).toBeGreaterThanOrEqual(56);
  }
});

test('nome devolvido pelo histórico chega aos botões antes da rolagem', async ({ page }) => {
  await page.goto(LANDING);
  await page.locator('#tela').scrollIntoViewIfNeeded();
  await page.locator('#nome').fill('Lajes X');
  // O navegador guarda o formulário pouco depois da mudança.
  await page.waitForTimeout(700);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.goto('about:blank');
  await page.goBack();
  await expect(page.locator('#nome')).toHaveValue('Lajes X');
  await expect(page.locator('.zap')).toHaveAttribute('href', /Lajes%20X/);
});
