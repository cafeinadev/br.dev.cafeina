import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Cafeína Studio (CS14 / #295), prévia interna: só existe na montagem de integração.
const ROUTE = '/lab/cafeina-studio/';
const web = JSON.parse(readFileSync('creative/3d/cafeina-studio/web.json', 'utf8')) as {
  cameras: Record<string, string[]>;
  pecas: Record<string, { nome: string; dados: string }>;
};
const cameras = Object.keys(web.cameras);

const open = async (page: Page, backend: RegExp) => {
  await page.getByRole('button', { name: 'Abrir em 3D' }).click();
  await expect(page.locator('#cst-stage')).toHaveAttribute('data-backend', backend, {
    timeout: 60_000,
  });
};

/** Conta cada desenho em WebGL2, para provar que a cena parada não gasta quadros. */
const countDraws = (page: Page) =>
  page.addInitScript(() => {
    const counter = window as unknown as { draws: number };
    counter.draws = 0;
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced'] as const) {
      const original = WebGL2RenderingContext.prototype[name] as (...args: unknown[]) => void;
      Object.assign(WebGL2RenderingContext.prototype, {
        [name](this: WebGL2RenderingContext, ...args: unknown[]) {
          counter.draws += 1;
          return original.apply(this, args);
        },
      });
    }
  });
const draws = (page: Page) => page.evaluate(() => (window as unknown as { draws: number }).draws);

test.describe('Cafeína Studio (/lab/cafeina-studio/) (#295)', () => {
  test('é prévia: noindex, fora do sitemap, do menu e do Lab, e sem 3D antes do clique', async ({
    page,
    request,
  }) => {
    const heavy: string[] = [];
    page.on('request', (req) => {
      if (/three-runtime|\.glb|\.ktx2|basis/.test(req.url())) heavy.push(req.url());
    });
    await page.goto(ROUTE);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByRole('button', { name: 'Abrir em 3D' })).toBeVisible();
    await page.locator('#cameras').scrollIntoViewIfNeeded();
    expect(heavy).toEqual([]);
    for (const path of ['/lab/', '/sitemap.xml', '/llms-full.txt', '/brand/registry.json']) {
      const response = await request.get(path);
      if (response.ok()) expect(await response.text(), path).not.toContain('cafeina-studio/');
    }
  });

  test('sem JavaScript ficam o pôster, as sete câmeras em imagem e a lista de peças', async ({
    browser,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(ROUTE);
    await expect(page.locator('#cst-poster')).toBeVisible();
    await expect(page.locator('[data-still] img')).toHaveCount(cameras.length);
    await expect(page.locator('#cameras noscript p')).toBeVisible();
    for (const { nome } of Object.values(web.pecas))
      await expect(page.getByRole('heading', { name: nome, exact: true })).toBeVisible();
    await expect(page.locator('main button:visible, main input:visible')).toHaveCount(0);
    await context.close();
  });

  test('sem GPU as câmeras trocam a imagem do palco e o motivo aparece', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { value: undefined });
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args) {
        return /webgl/.test(args[0]) ? null : Reflect.apply(original, this, args);
      } as typeof original;
    });
    await page.goto(ROUTE);
    // Antes de tentar o 3D, as câmeras já funcionam como imagem.
    await page.getByRole('radio', { name: 'Lounge' }).check({ force: true });
    await expect(page.locator('#cst-poster')).toHaveAttribute('src', /cafeina-studio-lounge/);
    await open(page, /poster/);
    await expect(page.locator('#cst-status')).toContainText('Imagens das câmeras no lugar do 3D');
    await expect(page.locator('#cst-poster')).toBeVisible();
    await expect(page.locator('#cst-canvas')).toBeHidden();
    await page.getByRole('radio', { name: 'Mezanino' }).check({ force: true });
    await expect(page.locator('#cst-poster')).toHaveAttribute('src', /cafeina-studio-mezanino/);
    await expect(page.locator('#cst-poster')).toHaveAttribute('alt', /mezanino/i);
    await expect(page.locator('[data-piece]:visible')).toHaveCount(0);
  });

  test('um modelo que não baixa devolve as imagens, sem área vazia', async ({ page }) => {
    await page.route(/cafeina-studio-casca.*\.glb/, (route) => route.abort());
    await page.goto(ROUTE);
    await open(page, /poster/);
    await expect(page.locator('#cst-poster')).toBeVisible();
    await expect(page.locator('#cst-stage')).not.toHaveAttribute('aria-busy', 'true');
  });

  test('um ambiente que cai depois do 3D aberto mantém a vista e aceita nova tentativa', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } }),
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const models = /cafeina-studio-lounge[^/]*\.glb/;
    await page.route(models, (route) => route.abort());
    await page.goto(ROUTE);
    await page.getByRole('radio', { name: 'Mezanino' }).check({ force: true });
    await open(page, /WebG/);
    const stage = page.locator('#cst-stage');
    const lounge = page.getByRole('radio', { name: 'Lounge' });
    // click, e não check: a marca volta para o mezanino quando o ambiente falha.
    await lounge.click({ force: true });
    await expect(page.locator('#cst-status')).toContainText('Lounge não carregou');
    await expect(page.getByRole('radio', { name: 'Mezanino' })).toBeChecked();
    await expect(stage).toHaveAttribute('data-view', 'mezanino');
    await expect(stage).not.toHaveAttribute('aria-busy', 'true');
    await page.unroute(models);
    await lounge.click({ force: true });
    await expect(stage).toHaveAttribute('data-view', 'lounge', { timeout: 30_000 });
    await expect(lounge).toBeChecked();
  });

  test('WebGL2 com motivo: câmeras e peças pelo teclado, sem quadros com a cena parada', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await countDraws(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(ROUTE);
    const stage = page.locator('#cst-stage');
    const status = page.locator('#cst-status');
    const button = page.getByRole('button', { name: 'Abrir em 3D' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(stage).toHaveAttribute('data-backend', 'WebGL2', { timeout: 60_000 });
    await expect(status).toContainText('WebGPU indisponível');
    await expect(page.locator('#cst-canvas')).toBeFocused();

    await page.getByRole('radio', { name: 'Geral' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-view', 'contracampo', { timeout: 30_000 });
    await expect(page.getByRole('radio', { name: 'Contracampo' })).toBeFocused();

    const piece = page.getByRole('button', { name: 'Ver de perto: Caneca' });
    await piece.focus();
    await page.keyboard.press('Enter');
    await expect(stage).toHaveAttribute('data-view', 'cafe-caneca', { timeout: 30_000 });
    await expect(status).toHaveText(`Caneca: ${web.pecas['cafe-caneca']!.dados}.`);
    await expect(piece).toHaveAttribute('aria-current', 'true');
    await expect(piece).toBeFocused();

    const axe = await new AxeBuilder({ page }).include('#estudio').analyze();
    expect(axe.violations).toEqual([]);

    // Os outros ambientes chegam em sequência; depois disso nada mais desenha.
    await page.waitForLoadState('networkidle');
    await expect
      .poll(
        async () => {
          const before = await draws(page);
          await page.waitForTimeout(600);
          return (await draws(page)) - before;
        },
        { timeout: 40_000 },
      )
      .toBe(0);
    const still = await draws(page);
    await page.locator('#cst-canvas').focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => draws(page)).toBeGreaterThan(still);
  });

  test('a câmera inicial baixa só os ambientes dela antes do primeiro quadro', async ({ page }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'connection', { value: { saveData: true } }),
    );
    const models: string[] = [];
    page.on('request', (req) => {
      const env = /cafeina-studio-([a-z]+)[^/]*\.glb/.exec(req.url())?.[1];
      if (env) models.push(env);
    });
    await page.goto(ROUTE);
    await page.getByRole('radio', { name: 'Mezanino' }).check({ force: true });
    await open(page, /WebG/);
    expect(models.toSorted()).toEqual(web.cameras.mezanino!.toSorted());
    await page.getByRole('button', { name: 'Ver de perto: Caneca' }).click();
    await expect(page.locator('#cst-stage')).toHaveAttribute('data-view', 'cafe-caneca', {
      timeout: 30_000,
    });
    expect(models).toContain('cafe');
    expect(models).not.toContain('oficina');
  });
});
