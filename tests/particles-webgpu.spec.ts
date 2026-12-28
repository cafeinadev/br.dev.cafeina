import { expect, test, type Worker } from '@playwright/test';
import { PRESENTED_WEBGPU_ARGS } from './fixtures/webgpu-args';

test.use({ launchOptions: { args: PRESENTED_WEBGPU_ARGS } });

for (const path of ['worker', 'main']) {
  test(`partículas no caminho ${path}: pausa, teclado e preferência de movimento (#202)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    if (path === 'main') {
      // Só o worker perde navigator.gpu. A página deve readquirir um canvas após transferir.
      await page.route('**/vfx-particles-worker-*.js', async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          body: `Object.defineProperty(navigator,'gpu',{value:undefined});\n${await response.text()}`,
        });
      });
    }
    // Conta os quadros do loop no worker ou na página, sem instrumentar o bundle de produção.
    const workers: Worker[] = [];
    page.on('worker', (worker) => {
      if (worker.url().includes('vfx-particles-worker-')) workers.push(worker);
    });
    await page.goto('/lab/vfx/');
    const canvas = page.locator('#vp-canvas');
    const play = page.locator('#vp-play');
    await page.locator('.vp-stage').scrollIntoViewIfNeeded();
    await expect(canvas).toHaveAttribute('data-renderer', path, { timeout: 10000 });
    await expect(page.locator('#vp-readout')).toContainText('fps · 100.000 partículas');
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    const scope = path === 'worker' ? workers[0] : page;
    await scope.evaluate(() => {
      const submit = GPUQueue.prototype.submit;
      let submits = 0;
      GPUQueue.prototype.submit = function (buffers) {
        submits++;
        return submit.call(this, buffers);
      };
      Object.defineProperty(globalThis, 'submitCount', { get: () => submits });
    });
    const submits = () => scope.evaluate(() => Reflect.get(globalThis, 'submitCount') as number);
    const stopped = async () => {
      await page.waitForTimeout(150);
      const before = await submits();
      await page.waitForTimeout(250);
      expect(await submits()).toBe(before);
    };
    const running = async () => {
      const before = await submits();
      await expect.poll(submits).toBeGreaterThan(before);
    };
    await running();
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await stopped();
    // Com a simulação parada, cada seta desenha um passo.
    const beforeKey = await submits();
    await canvas.press('ArrowRight');
    await expect.poll(submits).toBe(beforeKey + 1);
    await canvas.press('Escape');
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'true');
    await running();
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(page.locator('.vp-stage')).not.toBeInViewport();
    await stopped();
    await page.locator('.vp-stage').scrollIntoViewIfNeeded();
    await running();
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await stopped();
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await running();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(play).toBeDisabled();
    await expect(page.locator('#vp-readout')).toContainText('Quadro estático');
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveAttribute('data-renderer', path);
    await stopped();
  });
}
