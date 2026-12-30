import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Quadro a quadro em Film (#205). O filme de teste (192 quadros, um keyframe a cada 12) traz o
// número do quadro em oito barras, um bit por barra: a conferência é nos pixels do canvas.
const FILM = readFileSync('tests/fixtures/scrub/quadros-gop12.mp4');
const LAST = 191;

async function serveFilm(page: Page, body: Buffer = FILM) {
  const requests: string[] = [];
  await page.route('https://media.cafeina.dev.br/**', async (route) => {
    requests.push(route.request().url());
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()['range'] ?? '');
    const start = Number(range?.[1] ?? 0);
    const end = range?.[2] ? Number(range[2]) : body.length - 1;
    await route.fulfill({
      status: range ? 206 : 200,
      contentType: 'video/mp4',
      headers: {
        'access-control-allow-origin': '*',
        'accept-ranges': 'bytes',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${body.length}` } : {}),
      },
      body: body.subarray(start, end + 1),
    });
  });
  return requests;
}

async function openScroll(page: Page) {
  await page.goto('/lab/film/');
  const toggle = page.locator('#lamp-scroll-toggle');
  await toggle.scrollIntoViewIfNeeded();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
}

const stage = (page: Page) => page.locator('#lamp-scroll-stage');

/** Rola até uma fração do filme e devolve o quadro esperado para a posição em que parou. */
async function scrollToProgress(page: Page, progress: number) {
  await page.evaluate((value) => {
    const spacer = document.querySelector('#lamp-scroll-track .pin-spacer') as HTMLElement;
    const start = spacer.getBoundingClientRect().top + scrollY - 24;
    scrollTo({ top: start + innerHeight * 2.2 * value, behavior: 'instant' });
  }, progress);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const current = await stage(page).evaluate((el) =>
    Number(el.style.getPropertyValue('--lamp-progress')),
  );
  return current * LAST;
}

const readBars = (page: Page) =>
  page.locator('.lamp-scroll__stage canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    // O desenho pertence ao worker: a leitura passa por uma cópia.
    const context = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
    if (!context) return -1;
    context.drawImage(canvas, 0, 0);
    let frame = 0;
    for (let bit = 0; bit < 8; bit += 1) {
      const x = Math.floor(((bit + 0.5) * canvas.width) / 8);
      const [red] = context.getImageData(x, Math.floor(canvas.height / 2), 1, 1).data;
      if ((red ?? 0) > 127) frame += 2 ** bit;
    }
    return frame;
  });

test.describe('Luz de estúdio quadro a quadro (/lab/film/)', () => {
  test('mostra o quadro exato para frente, para trás e em saltos', async ({ page }) => {
    const requests = await serveFilm(page);
    await openScroll(page);
    await expect(stage(page)).toHaveAttribute('data-engine', 'webcodecs');
    await expect(page.locator('#lamp-scroll-engine')).toContainText('WebCodecs');
    await expect(page.locator('#lamp-scroll-video')).toBeHidden();

    for (const progress of [0.1, 0.12, 0.35, 0.9, 1, 0.88, 0.5, 0.48, 0.47, 0.05, 0]) {
      const expected = await scrollToProgress(page, progress);
      // O atributo tem quatro casas: a tolerância cobre só o arredondamento dele.
      await expect
        .poll(async () => Math.abs((await readBars(page)) - expected))
        .toBeLessThanOrEqual(0.52);
      await expect(page.locator('.lamp-scroll__stage canvas')).toHaveAttribute(
        'data-frame',
        String(await readBars(page)),
      );
    }
    // Um arquivo só, baixado uma vez.
    expect(requests).toHaveLength(1);
  });

  test('capítulos pelo teclado, axe e 320 px com o canvas ativo', async ({ page }) => {
    await serveFilm(page);
    await page.setViewportSize({ width: 320, height: 640 });
    await openScroll(page);
    await expect(stage(page)).toHaveAttribute('data-engine', 'webcodecs');
    await page.locator('[data-lamp-chapter="2"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#lamp-scroll-caption-title')).toHaveText('Encaixe da base');
    await expect.poll(() => readBars(page)).toBeGreaterThan(180);
    await page.locator('[data-lamp-chapter="0"]').focus();
    await page.keyboard.press('Space');
    await expect.poll(() => readBars(page)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const axe = await new AxeBuilder({ page }).include('#cinematography-studio').analyze();
    expect(axe.violations).toEqual([]);
    await page.locator('#lamp-scroll-exit').click();
    await expect(stage(page)).toBeHidden();
    await expect(page.locator('#lamp-scroll-toggle')).toBeFocused();
  });

  for (const { name, setup, reason } of [
    {
      name: 'sem VideoDecoder',
      setup: () => Reflect.deleteProperty(window, 'VideoDecoder'),
      reason: 'não tem VideoDecoder',
    },
    {
      name: 'com memória restrita',
      setup: () => Object.defineProperty(navigator, 'deviceMemory', { value: 2 }),
      reason: 'memória restrita',
    },
  ]) {
    test(`usa o vídeo nativo ${name}`, async ({ page }) => {
      await serveFilm(page);
      await page.addInitScript(setup);
      await openScroll(page);
      await expect(stage(page)).toHaveAttribute('data-engine', 'video');
      await expect(page.locator('#lamp-scroll-engine')).toContainText(reason);
      await expect(page.locator('.lamp-scroll__stage canvas')).toHaveCount(0);
      const video = page.locator('#lamp-scroll-video');
      await expect(video).toBeVisible();
      await page.locator('[data-lamp-chapter="1"]').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#lamp-scroll-caption-title')).toHaveText('Vidro âmbar');
      await expect
        .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime))
        .toBeGreaterThan(3.5);
    });
  }

  test('troca para o vídeo nativo se a decodificação falhar no meio do filme', async ({ page }) => {
    // Só o último terço vem corrompido: o começo abre no WebCodecs.
    const broken = Buffer.from(FILM);
    broken.fill(0xff, Math.floor(FILM.length * 0.66));
    await serveFilm(page, broken);
    await openScroll(page);
    await expect(stage(page)).toHaveAttribute('data-engine', 'webcodecs');
    await scrollToProgress(page, 0.95);
    await expect(stage(page)).toHaveAttribute('data-engine', 'video');
    await expect(page.locator('#lamp-scroll-video')).toBeVisible();
    await expect(page.locator('.lamp-scroll__stage canvas')).toHaveCount(0);
  });

  test('nada é pedido na carga nem com movimento reduzido', async ({ page }) => {
    const requests = await serveFilm(page);
    const scripts: string[] = [];
    page.on('request', (request) => scripts.push(request.url()));
    await page.goto('/lab/film/');
    await page.locator('#lamp-scroll-toggle').scrollIntoViewIfNeeded();
    await expect(page.locator('#lamp-scroll-toggle')).toBeEnabled();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('#lamp-scroll-toggle')).toBeDisabled();
    await page.reload();
    await page.locator('#lamp-scroll-toggle').scrollIntoViewIfNeeded();
    await expect(page.locator('#lamp-scroll-status')).toContainText('Movimento reduzido');
    await expect(page.locator('#lamp-scroll-toggle')).toBeDisabled();
    await expect(stage(page)).toBeHidden();
    expect(requests).toEqual([]);
    expect(scripts.filter((url) => /frame-scrubber|scroll-video/.test(url))).toEqual([]);

    // Reduzir o movimento com o modo aberto fecha o palco.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('#lamp-scroll-toggle').click();
    await expect(stage(page)).toHaveAttribute('data-engine', 'webcodecs');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(stage(page)).toBeHidden();
    await expect(page.locator('.lamp-scroll__stage canvas')).toHaveCount(0);
    expect(page.workers().filter((w) => w.url().includes('frame-scrubber'))).toHaveLength(0);
  });
});
