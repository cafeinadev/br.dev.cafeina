import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// Landing 4.0 ("Vaca Roxa"): paridade 0-JS, coreografia Apple, portfólio Mega Equipamentos e #prototipador.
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

test.describe('Landing 4.0 · matriz de qualidade (#50, #270–#278)', () => {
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

    const question = page.locator('#contato summary').first();
    await question.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#contato details p').first()).toBeVisible();
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    expect(errors).toEqual([]);
    await context.close();
  });

  test('paridade 0-JS: fluxo comercial, portfólio Mega Equipamentos, #prototipador :has() e contatos', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 720 },
    });
    const page = await context.newPage();
    await page.goto(LANDING);
    await expect(page.locator('h1')).toBeVisible();
    for (const id of [
      '#inicio',
      '#metodo',
      '#velocidade',
      '#prototipador',
      '#portfolio',
      '#sobre',
      '#contato',
      '#canais',
    ]) {
      await expect(page.locator(id)).toBeAttached();
    }
    await expect(page.locator('.edge-cases')).toBeVisible();
    await expect(page.locator('#portfolio')).toContainText('Mega Equipamentos');
    await expect(page.locator('#portfolio')).not.toContainText('Luz de estúdio');
    await expect(page.locator('#contato a[href^="https://wa.me/"]').first()).toBeVisible();
    await expect(page.locator('#contato a[href^="mailto:contato@cafeina.dev.br"]')).toBeVisible();

    // Troca de estilo e segmento no #prototipador funciona sem JS via CSS :has().
    await page.locator('input[name="proto-style"][value="arquitetonico"]').check();
    const bgBefore = await page
      .locator('#proto-stage')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.locator('input[name="proto-style"][value="industrial"]').check();
    const bgAfter = await page
      .locator('#proto-stage')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgAfter).not.toBe(bgBefore);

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
    await expect(page.locator('.exposure img')).toHaveCSS('animation-name', 'none');
    await expect(page.locator('#contato-title')).toHaveCSS('filter', 'none');
    await expect(page.locator('#contato-title')).toHaveCSS('opacity', '1');
    for (const el of await page.locator('.flow-step, .flow-visual').all()) {
      await expect(el).toHaveCSS('animation-name', 'none');
      await expect(el).toHaveCSS('opacity', '1');
    }
    await context.close();
  });

  test('vitrine do Lab sempre visível e destaque dinâmico por setor (#263, #272)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(LANDING);
    const cases = page.locator('.edge-cases');
    await expect(cases).toBeVisible();
    await expect(cases.locator('a')).toHaveCount(4);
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

  test('contato (#239, #278): foco óptico em CSS puro assenta nítido na rolagem, no foco e em movimento reduzido', async ({
    browser,
  }) => {
    const motionCtx = await browser.newContext({
      reducedMotion: 'no-preference',
      viewport: { width: 1440, height: 900 },
    });
    const page = await motionCtx.newPage();
    await page.goto(LANDING);

    const title = page.locator('#contato-title');
    const beforeScroll = await title.evaluate((el) => getComputedStyle(el).filter);
    expect(beforeScroll).toContain('blur(');

    await page.locator('#contato a').first().focus();
    await expect.poll(() => title.evaluate((el) => getComputedStyle(el).filter)).toBe('none');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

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

  test('portfólio com Mega Equipamentos (sem Luz de estúdio) e FAQ B2B (#272)', async ({ page }) => {
    await page.goto(LANDING);
    await expect(page.locator('#portfolio')).not.toContainText('Luz de estúdio');
    const megaLink = page.locator('#portfolio a[href="https://megaequip.com.br/"]');
    await expect(megaLink).toBeVisible();
    await expect(page.locator('#portfolio li strong')).toHaveText([
      'Mega Equipamentos',
      'Bravo Equipamentos',
      'Jairo Rocha',
      'RU da UFPE',
    ]);
    await expect(page.locator('#contato details')).toHaveCount(4);
    await expect(page.locator('#contato a[href^="mailto:contato@cafeina.dev.br"]')).toBeVisible();
    await page.locator('.talk').click();
    await expect(page).toHaveURL(/#prototipador$/);
  });

  test('#prototipador (#273–#276): personalização, fachada local, voz pt-BR, áudio e PDF assinável', async ({
    page,
  }) => {
    const externalUploads: string[] = [];
    page.on('request', (req) => {
      if (req.method() === 'POST') externalUploads.push(req.url());
    });

    await page.addInitScript(() => {
      class MockSpeechRecognition {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        start() {
          this.onstart?.();
          setTimeout(() => {
            this.onresult?.({
              results: [
                [
                  {
                    transcript:
                      'Tenho uma locadora de equipamentos em Caruaru e quero orçamento em PDF e WhatsApp',
                  },
                ],
              ],
            });
            this.onend?.();
          }, 15);
        }
        stop() {
          this.onend?.();
        }
      }

      class MockMediaRecorder {
        state = 'inactive';
        mimeType = 'audio/webm';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        static isTypeSupported() {
          return true;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['fake-opus'], { type: 'audio/webm' }) });
          this.onstop?.();
        }
      }

      const mockStream = {
        getTracks: () => [{ stop() {} }],
      };

      (window as unknown as Record<string, unknown>).SpeechRecognition = MockSpeechRecognition;
      (window as unknown as Record<string, unknown>).MediaRecorder = MockMediaRecorder;
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: async () => mockStream },
      });

      // Captura eventos enviados ao BroadcastChannel('cafeina-leads').
      const received: unknown[] = [];
      (window as unknown as Record<string, unknown>).__cafeinaAlerts = received;
      const ch = new BroadcastChannel('cafeina-leads');
      ch.addEventListener('message', (ev) => received.push(ev.data));
    });

    await page.goto(`${LANDING}#prototipador`);
    await page.evaluate(() => {
      document.documentElement.style.scrollBehavior = 'auto';
    });
    await page.locator('#prototipador').scrollIntoViewIfNeeded();
    await expect(page.locator('#prototipador')).toHaveAttribute('data-facade-mounted', 'true', {
      timeout: 15_000,
    });
    await expect(page.locator('#prototipador')).toHaveAttribute('data-voice-mounted', 'true', {
      timeout: 15_000,
    });
    await expect(page.locator('#prototipador')).toHaveAttribute('data-quote-pdf-mounted', 'true', {
      timeout: 15_000,
    });
    await expect(page.locator('#proto-voice-dictate')).toBeVisible({ timeout: 5_000 });

    // Personalização em tempo real + URL compartilhável.
    await page.locator('#proto-company').fill('Alfa Locações');
    await page.locator('#proto-city').fill('Caruaru');
    await expect(page.locator('#proto-stage')).toContainText('Alfa Locações');
    await expect(page).toHaveURL(/empresa=Alfa/);

    // Fachada (amostra local em Canvas 2D, paleta WCAG AA e zero upload).
    const industrialSample = page.locator('#proto-facade-samples [data-sample="industrial"]');
    await industrialSample.evaluate((el) =>
      el.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await industrialSample.click();
    await expect(page.locator('#proto-facade-swatches')).toContainText('AA', { timeout: 10_000 });
    await expect(page.locator('#proto-mock-facade-img')).toBeVisible();

    // Voz pt-BR (SpeechRecognition mock).
    const dictateBtn = page.locator('#proto-voice-dictate');
    await dictateBtn.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await dictateBtn.click();
    await expect(page.locator('#proto-voice-summary')).toBeVisible({ timeout: 5_000 });
    await expect(page.locator('#proto-voice-summary')).toContainText('Caruaru');
    await expect(page.locator('input[name="proto-segment"][value="locacao"]')).toBeChecked();
    await expect(page.locator('input[name="proto-motor"][value="pdf"]')).toBeChecked();

    // Gravação local (MediaRecorder mock).
    const recordBtn = page.locator('#proto-voice-record');
    await recordBtn.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await recordBtn.click();
    await expect(page.locator('#proto-voice-stop')).toBeVisible();
    await page.locator('#proto-voice-stop').click();
    await expect(page.locator('#proto-voice-audio')).toBeVisible();
    await expect(page.locator('#proto-voice-download')).toBeVisible();

    // Aceite eletrônico + PDF assinável + evento BroadcastChannel.
    const typedCheck = page.locator('#proto-sig-typed');
    await typedCheck.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await typedCheck.check();
    const pdfBtn = page.locator('#proto-pdf-btn');
    await pdfBtn.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const [dl] = await Promise.all([page.waitForEvent('download'), pdfBtn.click()]);
    expect(dl.suggestedFilename()).toMatch(/\.pdf$/);

    await expect
      .poll(async () =>
        page.evaluate(
          () => (window as unknown as { __cafeinaAlerts: Array<{ source: string }> }).__cafeinaAlerts,
        ),
      )
      .toEqual(expect.arrayContaining([expect.objectContaining({ source: 'landing' })]));

    expect(externalUploads).toEqual([]);
    expect((await new AxeBuilder({ page }).include('#prototipador').analyze()).violations).toEqual(
      [],
    );
  });

  test('SEO: JSON-LD com pessoa, serviço, Mega Equipamentos, 4 FAQs e imagem OG 1200 × 630 (#52)', async ({
    request,
  }) => {
    const html = await (await request.get(LANDING)).text();
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const graph = JSON.parse(json!)['@graph'] as {
      '@type': string;
      name?: string;
      mainEntity?: unknown[];
    }[];
    const types = graph.map((node) => node['@type']);
    expect(types).toEqual(expect.arrayContaining(['WebSite', 'Person', 'ProfessionalService']));
    const faq = graph.find((node) => node['@type'] === 'FAQPage');
    expect(faq?.mainEntity).toHaveLength(4);
    expect(html).toContain('Fotografia com IA');
    expect(html).toContain('Mega Equipamentos');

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
