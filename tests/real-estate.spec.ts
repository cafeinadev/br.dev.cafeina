import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
const path = '/lab/imaging/#real-estate-studio';
test('Sala virtual sem JavaScript', async ({ browser }) => {
  const ctx = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 320, height: 800 },
  });
  try {
    const page = await ctx.newPage();
    await page.goto(path);
    await expect(page.locator('.estate figure:visible')).toHaveCount(3);
    await expect(page.locator('.estate input:visible')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally {
    await ctx.close();
  }
});
test('Sala virtual com ponteiro, teclado e movimento reduzido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(path);
  const scope = page.locator('#real-estate-studio'),
    range = scope.getByRole('slider');
  await expect(range).toBeVisible();
  for (const width of [320, 390, 900, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await range.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const box = (await range.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    for (const f of [1.05, 0.25, 0.5, 0.75]) {
      const x = box.x + box.width * f;
      await page.mouse.move(x, y, { steps: 3 });
      if (f > 1) continue;
      const knob = (await scope.locator('.estate-line span').boundingBox())!;
      expect(Math.abs(knob.x + knob.width / 2 - x)).toBeLessThan(2);
    }
    await page.mouse.up();
    await range.press('ArrowLeft');
    await expect(range).toHaveValue('74');
    await scope.getByRole('radio', { name: 'Escritório' }).check();
    await expect(range).toHaveValue('74');
    await expect(scope.locator('[data-office]')).toBeVisible();
    await range.press('End');
    await expect(range).toHaveValue('100');
    await scope.getByRole('radio', { name: 'Sala de estar' }).check();
    await expect(range).toHaveValue('100');
    await expect(range).toHaveAttribute('aria-valuetext', '100% vazia, 0% sala de estar');
    await range.press('Home');
    await expect(range).toHaveValue('0');
    await scope.getByRole('button', { name: 'Comparar' }).click();
    await expect(range).toHaveValue('74');
    if (width === 320 || width === 1440)
      expect(
        (await new AxeBuilder({ page }).include('#real-estate-studio').analyze()).violations,
      ).toEqual([]);
  }
});
test('Arraste por toque', async ({ browser }) => {
  const ctx = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 844 },
  });
  try {
    const page = await ctx.newPage();
    await page.goto(path);
    await page.locator('.estate').evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
    const range = page.locator('.estate input[type=range]');
    await expect(range).toBeVisible();
    await range.scrollIntoViewIfNeeded();
    const b = (await range.boundingBox())!;
    const cd = await ctx.newCDPSession(page);
    for (const [type, x] of [
      ['touchStart', 0.2],
      ['touchMove', 0.65],
      ['touchEnd', 0.65],
    ] as const) {
      await cd.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: b.x + b.width * x, y: b.y + b.height / 2 }],
      });
    }
    await expect(range).toHaveValue('65');
  } finally {
    await ctx.close();
  }
});
