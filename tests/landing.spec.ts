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

  test('sem movimento reduzido, o hero anima (controle do teste anterior)', async ({ browser }) => {
    const context = await browser.newContext({
      reducedMotion: 'no-preference',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto(LANDING);
    const infinite = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations === Infinity)
          .length,
    );
    expect(infinite).toBeGreaterThan(0);
    await context.close();
  });

  test('transições (#262): nomes únicos nos destaques e desativação ao reduzir movimento', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto(LANDING);
    const highlights = page.locator(
      '.header__brand, .hero__title, #luz-de-estudio, #case-commerce, #case-ai-studio, #case-real-estate',
    );
    const names = () =>
      highlights.evaluateAll((items) =>
        items.map((item) => getComputedStyle(item).viewTransitionName),
      );
    expect(await names()).toEqual([
      'hero-brand',
      'experience-title',
      'vt-cinema-studio',
      'vt-commerce',
      'vt-ai-studio',
      'vt-real-estate',
    ]);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await names()).toEqual(Array(6).fill('none'));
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

  test('velocidade (#262): comparador 0-JS acessível, sem overflow em 320 px e estado final em movimento reduzido', async ({
    browser,
  }, testInfo) => {
    const noJsCtx = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsCtx.newPage();
    await noJsPage.goto(LANDING);
    const section = noJsPage.locator('#velocidade');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
    await expect(section.locator('h2')).toHaveCount(1);
    await expect(section.locator('table caption')).toContainText(
      'Valores ilustrativos de referência',
    );
    await expect(section).toContainText('LCP ~4,5 s');
    await expect(section).toContainText('LCP < 0,3 s');
    await expect(section).toContainText('0 B JS');
    await noJsCtx.close();

    const reducedCtx = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 320, height: 720 },
    });
    const page = await reducedCtx.newPage();
    await page.goto(LANDING);
    await revealAllSections(page);
    await page.locator('#velocidade').scrollIntoViewIfNeeded();
    await expect(page.locator('#velocidade')).toBeVisible();
    await assertTitleFits(page, '320 px #velocidade (marca)');

    const barState = await page.locator('.speed-bar__fill').evaluateAll((els) =>
      els.map((el) => {
        const cs = getComputedStyle(el);
        return { animationName: cs.animationName, scale: cs.scale };
      }),
    );
    expect(barState).toEqual([
      { animationName: 'none', scale: 'none' },
      { animationName: 'none', scale: 'none' },
    ]);

    const fonts = await applyWideFallback(page);
    testInfo.annotations.push({ type: 'fonte #velocidade 320 px', description: fonts.join(', ') });
    await revealAllSections(page);
    await assertTitleFits(page, `320 px #velocidade (${fonts.join(', ')})`);
    expect((await new AxeBuilder({ page }).include('#velocidade').analyze()).violations).toEqual(
      [],
    );
    await reducedCtx.close();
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

    // Ao centralizar a seção de contato na tela, a timeline passa de 100% (filter: none e opacity: 1).
    await page
      .locator('#contato')
      .evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect
      .poll(() =>
        title.evaluate((el) => {
          const cs = getComputedStyle(el);
          return { filter: cs.filter, opacity: cs.opacity };
        }),
      )
      .toEqual({ filter: 'none', opacity: '1' });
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

  test('portfólio vivo: cases do Commerce e do AI Studio com mídia, legenda de IA e CTAs (#51)', async ({
    page,
  }) => {
    await page.goto(LANDING);
    const cases = [
      {
        id: '#case-commerce',
        lab: 'https://lab.cafeina.dev.br/commerce/#scope-configurator',
      },
      {
        id: '#case-ai-studio',
        lab: 'https://lab.cafeina.dev.br/ai-studio/#model-inspector',
      },
    ];
    for (const { id, lab } of cases) {
      const article = page.locator(id);
      await article.scrollIntoViewIfNeeded();
      await expect(article.locator('h4')).toBeVisible();
      await expect(article.locator(`a[href="${lab}"]`)).toBeVisible();
      await expect(article.locator('a[href="#contato"]')).toBeVisible();
      const image = article.locator('img');
      await expect(image).toHaveAttribute('srcset', /528w.*960w.*1344w/);
      await expect(image).not.toHaveAttribute('alt', '');
      await expect
        .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(page.locator('#case-ai-studio figcaption')).toContainText('gerado com IA');
  });

  test('case imobiliário: render, legenda, link para a busca e JSON-LD (#173)', async ({
    page,
  }) => {
    await page.goto(LANDING);
    const article = page.locator('#case-real-estate');
    await article.scrollIntoViewIfNeeded();
    await expect(article.locator('h4')).toHaveText('Vertical imobiliária');
    await expect(
      article.locator('a[href="https://lab.cafeina.dev.br/real-estate/#real-estate-search"]'),
    ).toBeVisible();
    await expect(article.locator('a[href="#contato"]')).toBeVisible();
    const image = article.locator('img');
    await expect(image).toHaveAttribute('srcset', /528w.*960w/);
    await expect(image).not.toHaveAttribute('alt', '');
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(article.locator('figcaption')).toContainText('fictício');
    const ids = await page.evaluate(() =>
      [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((el) => {
        const data = JSON.parse(el.textContent || '{}');
        return (data['@graph'] ?? [data]).map((item: { '@id'?: string }) => item['@id']);
      }),
    );
    expect(ids).toContain('https://cafeina.dev.br/#case-real-estate');
  });

  test('SEO: JSON-LD com pessoa, serviço e cases, e imagem OG 1200 × 630 (#52)', async ({
    request,
  }) => {
    const html = await (await request.get(LANDING)).text();
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const graph = JSON.parse(json!)['@graph'] as { '@type': string; name?: string }[];
    const types = graph.map((node) => node['@type']);
    expect(types).toEqual(expect.arrayContaining(['WebSite', 'Person', 'ProfessionalService']));
    expect(
      graph.filter((node) => node['@type'] === 'CreativeWork').map((node) => node.name),
    ).toEqual(['Commerce Studio', 'AI Studio', 'Vertical imobiliária', 'Luz de estúdio']);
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
