import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { centerColor, serveCapture, serveShCapture } from './fixtures/splat-capture';

// Gaussian Splatting em /lab/spatial/ (#210). Este projeto não tem adaptador WebGPU, então aqui
// roda o caminho WebGL2 com a ordenação no worker; o WebGPU está em splat-webgpu.spec.ts.
const stage = (page: Page) => page.locator('#gs-stage');
const canvas = (page: Page) => page.locator('#gs-canvas');

async function openScene(page: Page) {
  await page.goto('/lab/spatial/');
  await page.locator('#gaussian-splat').scrollIntoViewIfNeeded();
  await page.locator('#gs-load').click();
  await expect(stage(page)).toHaveAttribute('data-backend', 'WebGL2', { timeout: 30_000 });
  // As imagens que chegam depois empurram a página, e a cena só desenha com o palco na tela.
  await stage(page).scrollIntoViewIfNeeded();
}

test.describe('Objeto real em 3D (/lab/spatial/#gaussian-splat)', () => {
  test('nada é baixado antes do clique, e a ordem de profundidade acompanha o giro', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const requests = await serveCapture(page);
    await page.goto('/lab/spatial/');
    await page.locator('#gaussian-splat').scrollIntoViewIfNeeded();
    await expect(page.locator('#gs-load')).toBeVisible();
    await expect(page.locator('#gs-poster')).toBeVisible();
    await expect(canvas(page)).toBeHidden();
    expect(requests).toHaveLength(0);

    await page.locator('#gs-load').click();
    await expect(stage(page)).toHaveAttribute('data-backend', 'WebGL2', { timeout: 30_000 });
    expect(requests).toHaveLength(1);
    await expect(page.locator('#gs-status')).toContainText('WebGPU indisponível:');
    // Movimento reduzido: sem giro automático e troca direta de enquadramento.
    await expect(page.locator('#gs-spin')).toBeDisabled();
    await expect(canvas(page)).toBeFocused();
    await expect.poll(() => centerColor(page)).toBe('vermelho');
    for (let i = 0; i < 12; i++) await canvas(page).press('ArrowRight');
    await expect(stage(page)).toHaveAttribute('data-azimuth', '180');
    await expect.poll(() => centerColor(page)).toBe('azul');
    await canvas(page).press('0');
    await expect(stage(page)).toHaveAttribute('data-azimuth', '0');
    await expect.poll(() => centerColor(page)).toBe('vermelho');
  });

  test('ponteiro, teclado, enquadramentos anunciados e pausa do giro', async ({ page }) => {
    await serveCapture(page);
    await openScene(page);
    const spin = page.locator('#gs-spin');
    const status = page.locator('#gs-status');
    const azimuth = async () => Number(await stage(page).getAttribute('data-azimuth'));

    await expect(spin).toHaveAttribute('aria-pressed', 'true');
    const before = await azimuth();
    await expect.poll(azimuth).not.toBe(before);
    await canvas(page).press('Space');
    await expect(spin).toHaveText('Girar');
    await expect(status).toHaveText('Giro pausado.');
    await page.waitForTimeout(150);
    const paused = await azimuth();
    await page.waitForTimeout(300);
    expect(await azimuth()).toBe(paused);

    await canvas(page).press('2');
    await expect(status).toHaveText('Enquadramento: Folhas de perto.');
    const near = page.getByRole('button', { name: 'Folhas de perto' });
    await expect(near).toHaveAttribute('aria-pressed', 'true');
    await expect(stage(page)).toHaveAttribute('data-distance', '0.95');
    await canvas(page).press('-');
    await expect(near).toHaveAttribute('aria-pressed', 'false');
    await expect(stage(page)).not.toHaveAttribute('data-distance', '0.95');

    await page.locator('#gs-reset').click();
    await expect(status).toHaveText('Enquadramento: De frente.');
    await expect(stage(page)).toHaveAttribute('data-azimuth', '0');
    await canvas(page).scrollIntoViewIfNeeded();
    const box = (await canvas(page).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(stage(page)).toHaveAttribute('data-azimuth', '40');
    await page.mouse.wheel(0, -200);
    await expect(stage(page)).not.toHaveAttribute('data-distance', '1.80');
  });

  test('a pinça aproxima no toque', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await serveCapture(page);
    await openScene(page);
    await canvas(page).evaluate((el) => {
      const { left, top } = el.getBoundingClientRect();
      el.setPointerCapture = () => {};
      const send = (type: string, pointerId: number, x: number) =>
        el.dispatchEvent(
          new PointerEvent(type, { pointerId, clientX: left + x, clientY: top + 80 }),
        );
      send('pointerdown', 1, 100);
      send('pointerdown', 2, 200);
      send('pointermove', 2, 250);
      send('pointerup', 1, 100);
      send('pointerup', 2, 250);
    });
    await expect(stage(page)).toHaveAttribute('data-distance', '1.20');
  });

  test('rede fora do ar deixa o pôster e permite tentar de novo', async ({ page }) => {
    await page.route('https://media.cafeina.dev.br/**', (route) => route.abort());
    await page.goto('/lab/spatial/');
    await page.locator('#gaussian-splat').scrollIntoViewIfNeeded();
    const load = page.locator('#gs-load');
    await load.click();
    await expect(page.locator('#gs-status')).toContainText('não pôde ser baixada');
    await expect(page.locator('#gs-poster')).toBeVisible();
    await expect(load).toBeFocused();
    await page.unrouteAll();
    await serveCapture(page);
    await load.click();
    await expect(stage(page)).toHaveAttribute('data-backend', 'WebGL2', { timeout: 30_000 });
    await expect(page.locator('#gs-poster')).toBeHidden();
  });

  test('axe e 320 px com a cena aberta', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await serveCapture(page);
    await openScene(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    const axe = await new AxeBuilder({ page }).include('#gaussian-splat').analyze();
    expect(axe.violations).toEqual([]);
  });

  test('Harmônicos Esféricos de grau 2 mudam a cor com o ângulo no fallback WebGL2 (#234)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await serveShCapture(page);
    await openScene(page);
    await expect(page.locator('#gs-readout')).toContainText('SH grau 2');
    await expect.poll(() => centerColor(page)).toBe('vermelho');
    for (let i = 0; i < 12; i++) await canvas(page).press('ArrowRight');
    await expect(stage(page)).toHaveAttribute('data-azimuth', '180');
    await expect.poll(() => centerColor(page)).toBe('azul');
  });
});

test.describe('sem JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('ficam o pôster, o texto e o crédito da captura', async ({ page }) => {
    await page.goto('/lab/spatial/');
    await expect(page.locator('#gs-poster')).toBeVisible();
    await expect(page.locator('#gs-load')).toBeHidden();
    await expect(page.locator('#gaussian-splat')).toContainText('Marcel Padilla');
  });
});
