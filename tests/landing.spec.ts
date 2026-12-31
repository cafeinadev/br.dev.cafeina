import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// Landing (#50): mesma matriz de qualidade das rotas do Design System.
const LANDING = 'http://127.0.0.1:4201/';
const REF_DIR = 'test-results/visual-references';

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/** Sem overflow e com o h1 inteiro, sem palavra quebrada fora de um `&shy;` (#114). */
async function assertTitleFits(page: Page, label: string) {
  const report = await measureOverflow(page);
  expect(report.scrollWidth, `${label}: ${report.offenders.join(', ')}`).toBeLessThanOrEqual(
    report.clientWidth,
  );
  expect(report.offenders, `${label}: elementos além da borda`).toEqual([]);
  expect(report.h1Clipped, `${label}: h1 recortado`).toBe(false);
  expect(report.brokenWords, `${label}: palavras do h1 quebradas no meio`).toEqual([]);
}

/** Percorre a página para carregar imagens lazy e assentar as animações por rolagem. */
async function revealAllSections(page: Page) {
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.max(400, Math.floor((await page.evaluate(() => window.innerHeight)) * 0.8));
  for (let y = 0; y <= total; y += step) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

test.describe('Landing · matriz de qualidade (#50)', () => {
  test('axe sem violações, sem overflow em 1440/390/320 px (marca e fonte larga) e capturas 390/1440', async ({
    browser,
  }, testInfo) => {
    mkdirSync(REF_DIR, { recursive: true });
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto(LANDING);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toBeVisible();
    await revealAllSections(page);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: `${REF_DIR}/landing-1440.png` });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(LANDING);
    await revealAllSections(page);
    await assertNoHorizontalOverflow(page);
    await page.screenshot({ path: `${REF_DIR}/landing-390.png` });

    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(LANDING);
    await revealAllSections(page);
    await assertTitleFits(page, '320 px (marca)');
    const fonts = await applyWideFallback(page);
    testInfo.annotations.push({ type: 'fonte 320 px', description: fonts.join(', ') });
    await revealAllSections(page);
    await assertTitleFits(page, `320 px (${fonts.join(', ')})`);
    const question = page.locator('#contato summary');
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#contato details p')).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    expect(errors).toEqual([]);
    await context.close();
  });

  test('funciona sem JavaScript: conteúdo, navegação e contatos presentes', async ({ browser }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 720 },
    });
    const page = await context.newPage();
    await page.goto(LANDING);
    await expect(page.locator('h1')).toBeVisible();
    for (const id of ['#portfolio', '#metodo', '#velocidade', '#sobre', '#contato', '#canais']) {
      await expect(page.locator(id)).toBeAttached();
    }
    await expect(page.locator('#contato a[href^="https://wa.me/"]').first()).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await context.close();
  });

  test('movimento reduzido para as animações decorativas e mantém o foco visível', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(LANDING);
    await expect(page.locator('h1')).toBeVisible();
    const infinite = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.playState === 'running' &&
              animation.effect?.getComputedTiming().iterations === Infinity,
          ).length,
    );
    expect(infinite).toBe(0);

    await page.keyboard.press('Tab');
    await expect(page.locator('.skip-link')).toBeFocused();
    const outline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? getComputedStyle(el).outlineStyle : 'none';
    });
    expect(outline).not.toBe('none');
    await context.close();
  });

  test('o ritual segue a ordem dos seis gestos, com Koar de cerâmica, navegação e imagens reais do build', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(LANDING);
    await expect(page.locator('.exposure img')).toHaveCSS('animation-name', 'ignite');
    await expect(page.locator('script[type=module]')).toHaveCount(0);
    const chapters = ['faisca', 'raio', 'grao', 'moagem', 'filtro', 'cafe'];
    const links = page.locator('.index a');
    expect(await links.evaluateAll((els) => els.map((el) => el.getAttribute('href')))).toEqual(
      chapters.map((id) => '#' + id),
    );
    for (const id of chapters) {
      const img = page.locator('#' + id + ' img');
      await img.scrollIntoViewIfNeeded();
      await img.evaluate((el: HTMLImageElement) => el.decode());
    }
    await expect(page.locator('#filtro figcaption')).toContainText('Koar de cerâmica');
    await expect(page.locator('#filtro img')).toHaveAttribute('alt', /Koar de cerâmica/);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.exposure img')).toHaveCSS('animation-name', 'none');
    await links.nth(4).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#filtro')).toBeInViewport();
    await page.locator('#filtro .next').click();
    await expect(page.locator('#cafe')).toBeInViewport();
  });

  test('transições e movimento reduzido nas peças do estúdio', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(LANDING);
    await expect(page.locator('h1')).toHaveCSS('view-transition-name', 'experience-title');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('h1')).toHaveCSS('view-transition-name', 'none');
    for (const el of await page.locator('.words, .scene figure').all()) {
      await expect(el).toHaveCSS('animation-name', 'none');
      await expect(el).toHaveCSS('opacity', '1');
    }
  });

  test('campanhas (#263): vitrine só na versão personalizada e destaque no início', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(LANDING);
    const cases = page.locator('.edge-cases');
    await expect(cases).toBeHidden();
    await expect(page.locator('[data-edge-cta]')).toHaveAttribute('href', '#contato');
    for (const sector of ['solar', 'imobiliario', 'construcao']) {
      const featured = cases.locator(`[data-edge-case="${sector}"]`);
      await featured.evaluate((link, sector) => {
        document.documentElement.dataset.edgeSector = sector;
        document.querySelector('[data-edge-featured]')?.removeAttribute('data-edge-featured');
        link.setAttribute('data-edge-featured', '');
      }, sector);
      await expect(featured).toBeVisible();
      await expect(featured).toHaveCSS('order', '-1');
      await assertNoHorizontalOverflow(page);
    }
  });

  test('contato (#239): foco óptico em CSS puro assenta nítido na rolagem, no foco e em movimento reduzido', async ({
    browser,
  }) => {
    const motionCtx = await browser.newContext({
      reducedMotion: 'no-preference',
      viewport: { width: 1440, height: 900 },
    });
    const page = await motionCtx.newPage();
    await page.goto(LANDING);

    const title = page.locator('#contato-title');
    // Antes de entrar na tela, a animação view-timeline mantém o título em pré-foco; ao focar o CTA via teclado, limpa na hora.
    const beforeScroll = await title.evaluate((el) => getComputedStyle(el).filter);
    expect(beforeScroll).toContain('blur(');

    await page.locator('#contato a').first().focus();
    await expect.poll(() => title.evaluate((el) => getComputedStyle(el).filter)).toBe('none');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    // Ao centralizar a seção de contato na tela, a timeline passa de 100% (nítido: none ou blur(0px), e opacity: 1).
    await page
      .locator('#contato')
      .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect
      .poll(() =>
        title.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { crisp: cs.filter === 'none' || cs.filter === 'blur(0px)', opacity: cs.opacity };
        }),
      )
      .toEqual({ crisp: true, opacity: '1' });
    await motionCtx.close();

    const reducedCtx = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const reducedPage = await reducedCtx.newPage();
    await reducedPage.goto(LANDING);
    const reducedStyle = await reducedPage.locator('#contato-title').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { filter: cs.filter, opacity: cs.opacity };
    });
    expect(reducedStyle).toEqual({ filter: 'none', opacity: '1' });
    await reducedCtx.close();
  });

  test('projetos publicados e contato direto', async ({ page }) => {
    await page.goto(LANDING);
    await expect(page.locator('#portfolio li strong')).toHaveText([
      'RU da UFPE',
      'Jairo Rocha',
      'Bravo Equipamentos', 'Luz de estúdio',
    ]);
    await expect(page.locator('#portfolio li a')).toHaveCount(4);
    await page.locator('.talk').click();
    await expect(page).toHaveURL(/#contato$/);
    await expect(page.locator('#contato .button')).toHaveAttribute(
      'href',
      /^https:\/\/wa.me\/5581997070825/,
    );
  });

  test('SEO: JSON-LD com pessoa, serviço e FAQ, e imagem OG 1200 × 630 (#52)', async ({
    request,
  }) => {
    const html = await (await request.get(LANDING)).text();
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const graph = JSON.parse(json!)['@graph'] as { '@type': string; name?: string }[];
    const types = graph.map((node) => node['@type']);
    expect(types).toEqual(expect.arrayContaining(['WebSite', 'Person', 'ProfessionalService']));
    expect(types).toContain('FAQPage');
    expect(html).toContain('Fotografia com IA');
    // A capa tem o hash do conteúdo no nome (#123), registrado em public/brand/og/manifest.json.
    const cover = html.match(
      /<meta property="og:image" content="https:\/\/cafeina\.dev\.br\/brand\/og\/(landing\.[0-9a-f]{10}\.jpg)" \/>/,
    )?.[1];
    expect(cover).toBeTruthy();
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    const image = await request.get(`${LANDING}brand/og/${cover}`);
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toContain('image/jpeg');
  });
});
