import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * VFX Bench com WebGPU real em software (SwiftShader, projeto chromium-webgpu) (#57):
 * os quatro módulos WGSL compilam no Tint sem mensagens, o renderer desenha, a comparação
 * lado a lado funciona e o PNG 1920 × 1080 sai do backend WebGPU.
 */

const SHADERS = ['fbm', 'ribbed', 'bayer', 'bloom'] as const;

async function openBench(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/lab/vfx/');
  await page
    .locator('#vfx-bench')
    .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
  await expect(page.locator('input[name="vfx-backend"][value="webgpu"]')).toBeChecked();
  // Quadros sob demanda: o SwiftShader da CI não precisa sustentar a animação contínua.
  if ((await page.locator('#vfx-play').getAttribute('aria-pressed')) === 'true')
    await page.locator('#vfx-play').click();
}

/** Exporta o quadro atual e conta as cores distintas do PNG (amostra 64 × 36). */
async function exportAndCountColors(page: Page) {
  const download = page.waitForEvent('download');
  await page.locator('#vfx-export-png').click();
  const png = await download;
  const bytes = readFileSync((await png.path())!);
  const colors = await page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const probe = document.createElement('canvas');
    probe.width = 64;
    probe.height = 36;
    const ctx = probe.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, 64, 36);
    const data = ctx.getImageData(0, 0, 64, 36).data;
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4)
      seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
    return seen.size;
  }, bytes.toString('base64'));
  return { name: png.suggestedFilename(), bytes, colors };
}

test.describe('VFX Bench · WebGPU + WGSL (#57)', () => {
  test.afterEach(async ({ page }, info) => {
    if (info.status !== info.expectedStatus)
      console.log(`[webgpu] motivo: ${await page.locator('#vfx-backend-reason').textContent()}`);
  });

  test('WebGPU ativo: WGSL compila no Tint, renderiza, compara lado a lado e exporta PNG', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openBench(page);

    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') console.log(`[webgpu] ${msg.text()}`);
    });
    console.log(`[webgpu] ${await page.locator('#vfx-backend-reason').textContent()}`);
    await expect(page.locator('#vfx-backend-reason')).toContainText('WebGPU ativo');
    await expect(page.locator('#vfx-canvas-gpu')).toBeVisible();
    await expect(page.locator('#vfx-canvas')).toBeHidden();
    await expect(page.locator('#vfx-status')).toContainText('WebGPU · WGSL');

    const sources: Record<string, string> = {};
    for (const id of SHADERS) {
      await page.locator(`[data-vfx-shader="${id}"]`).click();
      sources[id] = (await page.locator('#vfx-wgsl-output').textContent()) ?? '';
      expect(sources[id]).toContain('@fragment');
      await expect(page.locator('#vfx-status')).not.toContainText('não compilou');
      const shot = await exportAndCountColors(page);
      expect(shot.name).toBe(`cafeina-vfx-${id}-seed-42-webgpu-1920x1080.png`);
      expect(shot.bytes.readUInt32BE(16)).toBe(1920);
      expect(shot.bytes.readUInt32BE(20)).toBe(1080);
      expect(shot.colors, `quadro WebGPU de ${id}`).toBeGreaterThan(2);
      await expect(page.locator('#vfx-status')).toContainText('PNG 1920×1080 exportado (WGSL)');
    }

    // Verificação estática pelo compilador do navegador (Tint), num dispositivo próprio.
    const compiler = await page.context().newPage();
    await compiler.goto('/engineering/');
    const messages = await compiler.evaluate(async (all) => {
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return { adapter: ['requestAdapter() sem adaptador'] };
      const device = await adapter.requestDevice();
      const out: Record<string, string[]> = {};
      for (const [id, code] of Object.entries(all)) {
        const info = await device.createShaderModule({ code }).getCompilationInfo();
        out[id] = info.messages.map((m) => `${m.type} ${m.lineNum}:${m.linePos} ${m.message}`);
      }
      return out;
    }, sources);
    expect(messages).toEqual({ fbm: [], ribbed: [], bayer: [], bloom: [] });
    await compiler.close();

    await page.locator('input[name="vfx-backend"][value="compare"]').check();
    await expect(page.locator('#vfx-canvas-gpu')).toBeVisible();
    await expect(page.locator('#vfx-canvas')).toBeVisible();
    await expect(page.locator('[data-vfx-tag]').first()).toBeVisible();
    await expect(page.locator('#vfx-status')).toContainText('lado a lado');
    expect((await new AxeBuilder({ page }).include('#vfx-bench').analyze()).violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 720 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('input[name="vfx-backend"][value="webgl"]').check();
    await expect(page.locator('#vfx-canvas-gpu')).toBeHidden();
    await expect(page.locator('#vfx-canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('movimento reduzido congela o quadro WebGPU', async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    await openBench(page);
    await expect(page.locator('#vfx-play')).toBeDisabled();
    await expect(page.locator('#vfx-status')).toContainText('Quadro estático (movimento reduzido)');
    await context.close();
  });
});
