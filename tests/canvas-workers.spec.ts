import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('anéis no worker param no botão, fora da tela, com a aba oculta e em movimento reduzido (#202)', async ({
  page,
}) => {
  const started = page.waitForEvent('worker', (worker) =>
    worker.url().includes('hero-rings-worker-'),
  );
  await page.goto('/lab/');
  const canvas = page.locator('.hub-hero__art canvas');
  const pause = page.locator('.hub-hero__pause');
  await expect(canvas).toHaveAttribute('data-renderer', 'worker');
  const worker = await started;
  // Conta os quadros reais dentro do worker sem instrumentar o bundle de produção.
  await worker.evaluate(() => {
    const request = self.requestAnimationFrame.bind(self);
    let frames = 0;
    self.requestAnimationFrame = (tick) =>
      request((now) => {
        frames++;
        tick(now);
      });
    Object.defineProperty(self, 'renderCount', { get: () => frames });
  });
  const frames = () => worker.evaluate(() => Reflect.get(self, 'renderCount') as number);
  const stopped = async () => {
    await page.waitForTimeout(100);
    const before = await frames();
    await page.waitForTimeout(150);
    expect(await frames()).toBe(before);
  };
  const running = async () => {
    const before = await frames();
    await canvas.click();
    await expect.poll(frames).toBeGreaterThan(before);
  };
  await running();
  await pause.focus();
  await page.keyboard.press('Space');
  await expect(pause).toHaveText('Retomar anéis');
  await stopped();
  await pause.click();
  await running();
  await page.evaluate(() => window.scrollTo({ top: innerHeight * 2, behavior: 'instant' }));
  await expect(canvas).not.toBeInViewport();
  await stopped();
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
  await expect(canvas).toBeHidden();
  await expect(pause).toBeHidden();
  await expect(page.locator('.hub-hero__art img')).toBeVisible();
  await stopped();
});

test('anéis sem transferência usam 2D na página e mantêm o botão acessível (#202)', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(HTMLCanvasElement.prototype, 'transferControlToOffscreen'),
  );
  await page.goto('/lab/');
  await page.setViewportSize({ width: 320, height: 700 });
  const art = page.locator('.hub-hero__art');
  await expect(art.locator('canvas')).toHaveAttribute('data-renderer', 'main');
  await page.getByRole('button', { name: 'Pausar anéis' }).click();
  await expect(page.getByRole('button', { name: 'Retomar anéis' })).toBeVisible();
  // Pausada, a escultura acompanha a mudança de tamanho sem deformar.
  await page.setViewportSize({ width: 768, height: 700 });
  const canvas = art.locator('canvas');
  await expect
    .poll(() =>
      canvas.evaluate((node: HTMLCanvasElement) => {
        const { data } = node.getContext('2d')!.getImageData(0, 0, node.width, node.height);
        return node.width === node.clientWidth && data.some(Boolean);
      }),
    )
    .toBe(true);
  expect((await new AxeBuilder({ page }).include('.hub-hero').analyze()).violations).toEqual([]);
});
