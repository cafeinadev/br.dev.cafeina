import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// Landing: abertura por rolagem, tela do computador, laje, sol, portfólio e contato.
const LANDING = 'http://127.0.0.1:4201/';
const REF_DIR = 'test-results/visual-references';
const SECTIONS = [
  'inicio',
  'tela',
  'portfolio',
  'preco',
  'laje',
  'sol',
  'sobre',
  'contato',
  'canais',
];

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

/** Percorre a página para carregar as imagens lazy e montar as demonstrações. */
async function revealAllSections(page: Page) {
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y <= total; y += 600) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.evaluate(() => document.fonts.ready);
}

/** Leva a rolagem a uma fração da abertura (0 a 1). */
async function scrollScene(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const scene = document.getElementById('inicio')!;
    window.scrollTo({ top: f * (scene.offsetHeight - innerHeight), behavior: 'instant' });
  }, fraction);
}

/** O loop fica no R2: os testes usam um arquivo vazio para não depender da rede. */
test.beforeEach(async ({ context }) => {
  await context.route('https://media.cafeina.dev.br/**', (route) => route.abort());
});

test.describe('Landing · matriz de qualidade', () => {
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

    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(LANDING);
      await expect(page.locator('h1')).toHaveCount(1);
      await revealAllSections(page);
      await assertTitleFits(page, `${width} px`);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({ path: `${REF_DIR}/landing-${width}.png` });
    }

    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(LANDING);
    await revealAllSections(page);
    await assertTitleFits(page, '320 px (marca)');
    const fonts = await applyWideFallback(page);
    testInfo.annotations.push({ type: 'fonte 320 px', description: fonts.join(', ') });
    await assertTitleFits(page, `320 px (${fonts.join(', ')})`);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('sem JavaScript: todo o conteúdo, a troca de ramo em CSS e nenhum controle morto', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 720 },
    });
    const page = await context.newPage();
    await page.goto(LANDING);
    await expect(page.locator('h1')).toBeVisible();
    for (const id of SECTIONS) await expect(page.locator(`#${id}`)).toBeVisible();
    for (const line of await page.locator('.fala').all())
      await expect(line).toHaveCSS('opacity', '1');
    await expect(page.locator('.pecas li:visible')).toHaveCount(5);
    for (const id of ['nome', 'etapa', 'hora']) await expect(page.locator(`#${id}`)).toBeHidden();

    const headline = page.locator('.site strong span:visible');
    await expect(headline).toHaveText('Calcule a parede.');
    await page.getByRole('radio', { name: 'Serviço' }).check();
    await expect(headline).toHaveText('Escolha o seu horário.');
    await expect(page.locator('.agenda')).toBeVisible();

    await expect(page.locator('#contato a[href^="https://wa.me/"]')).toBeVisible();
    await expect(page.locator('#contato a[href^="mailto:contato@cafeina.dev.br"]')).toBeVisible();
    await assertTitleFits(page, '320 px sem JavaScript');
    await context.close();
  });

  test('movimento reduzido: foto e frases paradas, sem baixar os quadros nem o vídeo', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const heavy: string[] = [];
    page.on('request', (request) => {
      if (/\/assets\/\d\d-|\.mp4/.test(request.url())) heavy.push(request.url());
    });
    await page.goto(LANDING);
    await revealAllSections(page);
    await expect(page.locator('.quadro canvas')).toHaveCSS('opacity', '0');
    for (const line of await page.locator('.fala').all())
      await expect(line).toHaveCSS('opacity', '1');
    await expect(page.locator('#contato video')).toHaveCount(0);
    // A laje parada usa só um quadro por etapa.
    expect(new Set(heavy.filter((url) => /\/63-|\/43-|\/34-|\/16-|\/00-/.test(url))).size).toBe(5);
    expect(heavy.filter((url) => !/\/63-|\/43-|\/34-|\/16-|\/00-/.test(url))).toEqual([]);
    await expect(page.locator('.escuro')).toBeHidden();
    await context.close();
  });

  for (const { name, viewport } of [
    { name: 'deitada', viewport: { width: 1440, height: 900 } },
    { name: 'em-pe', viewport: { width: 390, height: 844 } },
  ]) {
    test(`abertura por rolagem (${name}): quadros, frases e luz amarela`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const failed: string[] = [];
      page.on('response', (response) => {
        if (response.status() >= 400) failed.push(response.url());
      });
      await page.goto(LANDING);
      const before = await page.evaluate(() => document.documentElement.scrollHeight);
      await scrollScene(page, 0.5);
      await expect(page.locator('#inicio')).toHaveAttribute('data-cena', name, { timeout: 20_000 });
      // A altura vem do CSS: carregar a cena não muda o tamanho da página.
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before);
      await expect(page.locator('.quadro canvas')).toHaveCSS('opacity', '1');
      await expect(page.locator('.fala').first()).toHaveCSS('opacity', '1');
      await expect(page.locator('.fala').last()).toHaveCSS('opacity', '0');
      await scrollScene(page, 0.74);
      await expect(page.locator('.fala').last()).toHaveCSS('opacity', '1');
      await scrollScene(page, 0.95);
      await expect(page.locator('.luz')).toHaveCSS('opacity', '1');
      await scrollScene(page, 0);
      await expect(page.locator('.quadro canvas')).toHaveCSS('opacity', '0');
      expect(failed).toEqual([]);
    });
  }

  test('introdução: a faísca acende a foto, o título se decifra e a rolagem pula tudo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const texto = 'Sites que seu cliente usa antes de comprar.';
    // Sem o vídeo do R2, a luz abre em CSS a partir da faísca.
    await page.goto(LANDING);
    await expect(page.locator('#inicio')).toHaveClass(/decifrando/);
    // Durante o efeito, o nome acessível do título continua inteiro.
    await expect(page.getByRole('heading', { level: 1, name: texto })).toBeAttached();
    await expect(page.locator('#inicio')).toHaveClass(/acesa/, { timeout: 10_000 });
    await expect(page.locator('.escuro')).toHaveCount(0);
    await expect(page.locator('h1')).toHaveText(texto);
    await expect(page.locator('h1 span')).toHaveCount(0);

    // Na mesma visita ela não se repete.
    await page.reload();
    await expect(page.locator('#inicio')).toHaveClass(/acesa/);
    await expect(page.locator('#inicio')).not.toHaveClass(/acendendo/);

    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.locator('#inicio')).toHaveClass(/acendendo/);
    await page.mouse.wheel(0, 200);
    await expect(page.locator('#inicio')).toHaveClass(/acesa/, { timeout: 1500 });
    await expect(page.locator('h1')).toHaveText(texto);
  });

  test('computador: gira ao arrastar e pelo teclado, pulsa e a rolagem atravessa a tela até os sites reais', async ({
    page,
  }) => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 664 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto(LANDING);
      const ir = (fracao: number) =>
        page.evaluate((f) => {
          const secao = document.getElementById('tela')!;
          const cena = secao.querySelector<HTMLElement>('.cena')!;
          const topo = secao.getBoundingClientRect().top + scrollY;
          const folga = Math.min(0, innerHeight - cena.offsetHeight);
          const curso = secao.offsetHeight - cena.offsetHeight;
          window.scrollTo({ top: topo - folga + curso * f, behavior: 'instant' });
        }, fracao);
      const parado = viewport.width > 860 ? 0.4 : 0.05;
      const girado = page.locator('.maquina canvas');
      await expect(async () => {
        await ir(parado);
        await expect(girado).toBeAttached({ timeout: 300 });
      }).toPass();
      await expect(girado).toBeHidden();

      const caixa = (await page.locator('.pc').boundingBox())!;
      const [x, y] = [caixa.x + caixa.width * 0.45, caixa.y + caixa.height * 0.3];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await expect(page.locator('.onda').first()).toBeAttached();
      await page.mouse.move(x - caixa.width * 0.3, y, { steps: 5 });
      await page.waitForTimeout(120);
      await page.mouse.up();
      await expect(girado).toBeVisible();
      await expect(page.locator('#giro')).not.toHaveValue('0');

      // De costas a página some; de volta à frente, a foto parada reassume.
      const giro = page.locator('#giro');
      await giro.press('Home');
      await expect(page.locator('.site')).toBeHidden();
      await expect(giro).toHaveAttribute('aria-valuetext', /^costas/);
      await giro.fill('0');
      await expect(page.locator('.site')).toBeVisible();
      await expect(girado).toBeHidden();
      await expect(page.locator('.onda')).toHaveCount(0);

      await ir(0.7);
      await expect(page.locator('.tunel')).toBeAttached();
      await ir(1);
      await expect(page.locator('#tela')).toHaveClass(/passou/);
      const alvo = await page.locator('#portfolio-titulo').boundingBox();
      expect(alvo!.y).toBeLessThan(viewport.height);
      // O foco de volta num controle atravessado traz a cena de volta.
      await page.locator('#nome').focus();
      await expect(page.locator('#tela')).not.toHaveClass(/entrando/);
      await expect(page.locator('#nome')).toBeInViewport();
    }
  });

  test('demonstrações: nome na tela e no WhatsApp, laje em etapas e hora do sol pelo teclado', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(LANDING);
    const whatsapp = page.locator('#whatsapp');
    const original = await whatsapp.getAttribute('href');
    await page.locator('#tela').scrollIntoViewIfNeeded();
    const name = page.getByLabel('Nome da sua empresa');
    await expect(async () => {
      await name.fill('');
      await name.fill('Lajes Boa Vista');
      await expect(page.locator('#marca')).toHaveText('Lajes Boa Vista', { timeout: 500 });
    }).toPass();
    expect(decodeURIComponent((await whatsapp.getAttribute('href'))!)).toContain(
      'Sou da Lajes Boa Vista',
    );
    await name.fill('');
    await expect(whatsapp).toHaveAttribute('href', original!);

    const step = page.getByLabel('Arraste para montar');
    // O computador ganha altura ao ligar e empurra a laje: a rolagem se repete até ela chegar.
    await expect(async () => {
      await step.scrollIntoViewIfNeeded();
      await expect(page.locator('.pilha')).toHaveClass(/viva/, { timeout: 500 });
    }).toPass();
    await step.press('Home');
    await expect(page.locator('.pecas li:visible h3')).toHaveText('Paredes e escoras');
    await expect(step).toHaveAttribute('aria-valuetext', /^Paredes e escoras/);
    await step.press('End');
    await expect(page.locator('.pecas li:visible h3')).toHaveText('Concreto');

    const hour = page.getByLabel('Hora do dia');
    await hour.scrollIntoViewIfNeeded();
    await expect(page.locator('.ceu')).toHaveClass(/viva/);
    await hour.press('End');
    await expect(page.locator('#sol output')).toHaveText(/17:48\s*O sol está se pondo/);
    await expect(page.locator('.ceu img.on')).toHaveCount(1);
    expect((await new AxeBuilder({ page }).include('#sol').analyze()).violations).toEqual([]);
  });

  test('café em loop: botão de pausa quando o vídeo toca e foto quando ele falta', async ({
    page,
  }) => {
    await page.goto(LANDING);
    await page.locator('#contato').scrollIntoViewIfNeeded();
    const button = page.locator('#contato .pausa');
    await expect(page.locator('#contato video')).toBeAttached();
    await expect(button).toBeHidden();

    // Sem o arquivo do R2, o próprio elemento avisa que começou a tocar.
    const video = page.locator('#contato video');
    await video.evaluate((el: HTMLVideoElement) => {
      let paused = false;
      Object.defineProperty(el, 'paused', { get: () => paused });
      el.play = async () => {
        paused = false;
      };
      el.pause = () => {
        paused = true;
      };
      el.dispatchEvent(new Event('playing'));
    });
    await expect(button).toBeVisible();
    await expect(button).toHaveText('Pausar vídeo');
    await button.press('Enter');
    await expect(button).toHaveText('Tocar vídeo');
    expect(await video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);
    await button.press('Enter');
    await expect(button).toHaveText('Pausar vídeo');
    expect((await new AxeBuilder({ page }).include('#contato').analyze()).violations).toEqual([]);
  });

  test('sites em uso: vídeo por cima da foto, um botão de pausa e foto com movimento reduzido', async ({
    page,
  }) => {
    await page.goto(LANDING);
    await page.locator('#portfolio .fotos').scrollIntoViewIfNeeded();
    const videos = page.locator('#portfolio video');
    await expect(async () => {
      await page.locator('#portfolio .fotos').scrollIntoViewIfNeeded();
      await expect(videos).toHaveCount(3, { timeout: 300 });
    }).toPass();
    const button = page.locator('#portfolio .pausa');
    await expect(button).toBeHidden();
    // Só o endereço registrado em videos.json, e um pedido por vídeo quando ele aparece.
    for (const video of await videos.all())
      await expect(video).toHaveAttribute('src', /\/videos\/uso-[a-z-]+\.[0-9a-f]{12}\.mp4$/);
    await videos.first().dispatchEvent('playing');
    await expect(button).toHaveText('Pausar vídeos');
    await button.press('Enter');
    await expect(button).toHaveText('Tocar vídeos');
    expect((await new AxeBuilder({ page }).include('#portfolio').analyze()).violations).toEqual([]);
    await videos.first().dispatchEvent('error');
    await expect(button).toBeHidden();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await revealAllSections(page);
    await expect(page.locator('video')).toHaveCount(0);
  });

  test('preço: as duas opções com as mesmas linhas, e cada botão diz qual foi escolhida', async ({
    page,
  }) => {
    await page.goto(LANDING);
    for (const largura of [1440, 390]) {
      await page.setViewportSize({ width: largura, height: 800 });
      await expect(page.locator('.top a[href="#preco"]')).toBeVisible();
      await expect(page.locator('.top a[href="#portfolio"]')).toBeVisible();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const opcoes = page.locator('#preco article');
    await expect(opcoes).toHaveCount(2);
    for (const opcao of await opcoes.all())
      await expect(opcao.locator('dt')).toHaveText(['Preço', 'Prazo', 'Inclui']);
    // As linhas das duas opções ficam na mesma altura.
    const alturas = async (i: number) =>
      opcoes
        .nth(i)
        .locator('dt, .pedir')
        .evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(await alturas(0)).toEqual(await alturas(1));
    const texto = async (i: number) =>
      new URL((await opcoes.nth(i).locator('.pedir').getAttribute('href'))!).searchParams.get(
        'text',
      );
    expect(await texto(0)).toBe('Oi, Thiago! Quero conversar sobre a landing page.');
    expect(await texto(1)).toBe('Oi, Thiago! Quero conversar sobre a landing page com simulador.');
    await page.locator('#tela').scrollIntoViewIfNeeded();
    await expect(async () => {
      await page.locator('#nome').fill('');
      await page.locator('#nome').fill('Lajes Boa Vista');
      await expect(page.locator('#marca')).toHaveText('Lajes Boa Vista', { timeout: 500 });
    }).toPass();
    expect(await texto(1)).toBe(
      'Oi, Thiago! Sou da Lajes Boa Vista e quero conversar sobre a landing page com simulador.',
    );
  });

  test('letra do navegador no dobro do tamanho em 320 px: nada sai da tela', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(LANDING);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
      '32px',
    );
    await revealAllSections(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const contato = (await page.locator('.top a[href="#contato"]').boundingBox())!;
    expect(contato.x + contato.width).toBeLessThanOrEqual(320);
  });

  test('portfólio com sites reais, sem links para o Lab, e SEO com capa OG 1200 × 630', async ({
    page,
    request,
  }) => {
    await page.goto(LANDING);
    await expect(page.locator('#portfolio h3')).toHaveText([
      'Recife Outlet',
      'Cleydson Sobral',
      'Dra. Luiza Moneta',
      'Mega Equipamentos',
      'Bravo Equipamentos',
      'Jairo Rocha',
      'RU da UFPE',
    ]);
    const html = await (await request.get(LANDING)).text();
    expect(html).not.toContain('lab.cafeina.dev.br');
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
    const types = (JSON.parse(json!)['@graph'] as { '@type': string }[]).map(
      (node) => node['@type'],
    );
    expect(types).toEqual(expect.arrayContaining(['WebSite', 'Person', 'ProfessionalService']));

    const cover = html.match(
      /<meta property="og:image" content="https:\/\/cafeina\.dev\.br\/brand\/og\/(landing\.[0-9a-f]{10}\.jpg)" \/>/,
    )?.[1];
    expect(cover).toBeTruthy();
    const image = await request.get(`${LANDING}brand/og/${cover}`);
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toContain('image/jpeg');
  });
});
