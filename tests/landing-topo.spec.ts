import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// Topo fixo e botões de WhatsApp da landing (#304).
const LANDING = 'http://127.0.0.1:4201/';
const TELAS = [
  { width: 1440, height: 900 },
  { width: 390, height: 664 },
  { width: 320, height: 640 },
];
const ROTULO = 'Conversar no WhatsApp';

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

for (const viewport of TELAS) {
  const nome = `${viewport.width}x${viewport.height}`;

  test(`primeira tela (${nome}): botão junto do texto, sem rolar`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    await expect(page.locator('#inicio')).toHaveClass(/acesa/, { timeout: 10_000 });
    const botao = page.locator('.abre').getByRole('link', { name: ROTULO });
    await expect(botao).toBeInViewport({ ratio: 1 });
    expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.top .botao')).toBeHidden();
  });

  test(`topo fixo (${nome}): à mão em toda seção e fora do túnel`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    const topo = page.locator('.top');
    const botao = topo.getByRole('link', { name: ROTULO });
    for (const id of ['tela', 'portfolio', 'laje', 'sol', 'sobre', 'contato']) {
      await rolar(page, `#${id}`);
      await expect(botao, id).toBeInViewport({ ratio: 1 });
      expect((await botao.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(topo.locator('nav')).toBeVisible({ visible: viewport.width > 860 });
    await expect(async () => {
      await rolar(page, '#tela', 0.7);
      await expect(page.locator('#tela')).toHaveClass(/entrando/, { timeout: 300 });
    }).toPass();
    await expect(topo).toBeHidden();
    await rolar(page, '#portfolio');
    await expect(botao).toBeVisible();
  });
}

test('âncoras param com o título abaixo do topo', async ({ page }) => {
  for (const viewport of TELAS) {
    await page.setViewportSize(viewport);
    for (const id of ['portfolio', 'sobre', 'contato']) {
      await page.goto('about:blank');
      await page.goto(`${LANDING}#${id}`);
      await expect(page.locator('.top')).toBeVisible();
      await expect(async () => {
        const topo = (await page.locator('.top').boundingBox())!;
        const titulo = (await page.locator(`#${id}-titulo`).boundingBox())!;
        expect(titulo.y).toBeGreaterThanOrEqual(topo.y + topo.height);
      }).toPass();
    }
  }
});

test('teclado: o foco de volta não para embaixo do topo', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of TELAS) {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    await page.locator('#canais a').last().focus();
    const base = (await page.locator('.top').boundingBox())!.height;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Shift+Tab');
      const y = await page.evaluate(() => {
        const alvo = document.activeElement!;
        return alvo.closest('.top') ? null : alvo.getBoundingClientRect().top;
      });
      if (y !== null) expect(y).toBeGreaterThanOrEqual(base - 1);
    }
  }
});

test('todos os botões levam o nome da empresa e voltam ao texto padrão', async ({ page }) => {
  await page.goto(LANDING);
  const botoes = page.locator('[data-whatsapp]');
  await expect(botoes).toHaveCount(3);
  const enderecos = () =>
    botoes.evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href));
  const original = await enderecos();
  expect(new Set(original).size).toBe(1);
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

test('sem JavaScript: botão na primeira tela e topo fixo com link pronto', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: TELAS[1] });
  const page = await context.newPage();
  await page.goto(LANDING);
  await expect(page.locator('.abre .botao')).toBeInViewport({ ratio: 1 });
  await rolar(page, '#sobre');
  await expect(page.locator('.top .botao')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.top .botao')).toHaveAttribute(
    'href',
    /^https:\/\/wa\.me\/\d+\?text=/,
  );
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
      const { violations } = await new AxeBuilder({ page }).include('.top').analyze();
      expect(violations, `${viewport.width} px, ${id}`).toEqual([]);
    }
  }
  await applyWideFallback(page);
  for (const id of ['inicio', 'sobre']) {
    await rolar(page, `#${id}`);
    const { scrollWidth, offenders } = await measureOverflow(page);
    expect(scrollWidth).toBe(320);
    expect(offenders).toEqual([]);
    // O logo não encosta no que está à direita dele.
    const logo = (await page.locator('.top > a:first-child').boundingBox())!;
    const vizinho = page.locator(id === 'inicio' ? '.top nav' : '.top .botao');
    expect((await vizinho.boundingBox())!.x).toBeGreaterThanOrEqual(logo.x + logo.width);
  }
});

test('celular deitado: botão da primeira tela inteiro, sem rolar', async ({ page }) => {
  for (const viewport of [
    { width: 844, height: 390 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(LANDING);
    await expect(page.locator('.abre .botao')).toBeInViewport({ ratio: 1 });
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
  await expect(page.locator('.abre [data-whatsapp]')).toHaveAttribute('href', /Lajes%20X/);
});
