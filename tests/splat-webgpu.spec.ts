import { expect, test } from '@playwright/test';
import { centerColor, serveCapture, serveShCapture } from './fixtures/splat-capture';
import { PRESENTED_WEBGPU_ARGS } from './fixtures/webgpu-args';

// Espera pela cena (até 60 s) mais as capturas, tudo em GPU de software.
test.describe.configure({ timeout: 90_000 });
test.use({ launchOptions: { args: PRESENTED_WEBGPU_ARGS } });

/** Cada leitura é uma captura de tela, que na CI pode passar dos 5 s do limite padrão. */
const SHOT = { timeout: 20_000 };

const open = async (page: import('@playwright/test').Page) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveCapture(page);
  await page.goto('/lab/spatial/');
  await page.locator('#gaussian-splat').scrollIntoViewIfNeeded();
  await page.locator('#gs-load').click();
};

test('Gaussian Splatting: o radix sort em WGSL acompanha a câmera (#210)', async ({ page }) => {
  await open(page);
  const stage = page.locator('#gs-stage');
  // A cena só abre em WebGPU se a ordem lida da GPU for válida.
  await expect(stage).toHaveAttribute('data-backend', 'WebGPU', { timeout: 60_000 });
  await expect(page.locator('#gs-readout')).toContainText('6.002 manchas · ordenação na GPU');
  await expect.poll(() => centerColor(page), SHOT).toBe('vermelho');
  const canvas = page.locator('#gs-canvas');
  for (let i = 0; i < 12; i++) await canvas.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-azimuth', '180');
  await expect.poll(() => centerColor(page), SHOT).toBe('azul');
});

test('Gaussian Splatting: ordem errada na GPU reabre em WebGL2 com o motivo (#210)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Um driver que não executa o compute deixa os pares zerados.
    GPUComputePassEncoder.prototype.dispatchWorkgroups = () => undefined;
  });
  await open(page);
  await expect(page.locator('#gs-stage')).toHaveAttribute('data-backend', 'WebGL2', {
    timeout: 60_000,
  });
  await expect(page.locator('#gs-status')).toContainText('ordem inválida');
  await expect.poll(() => centerColor(page), SHOT).toBe('vermelho');
});

test('Gaussian Splatting: Harmônicos Esféricos de grau 2 mudam a cor com o ângulo em WebGPU (#234)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await serveShCapture(page);
  await page.goto('/lab/spatial/');
  await page.locator('#gaussian-splat').scrollIntoViewIfNeeded();
  await page.locator('#gs-load').click();
  const stage = page.locator('#gs-stage');
  await expect(stage).toHaveAttribute('data-backend', 'WebGPU', { timeout: 60_000 });
  await expect(page.locator('#gs-readout')).toContainText('SH grau 2');
  await expect.poll(() => centerColor(page), SHOT).toBe('vermelho');
  const canvas = page.locator('#gs-canvas');
  for (let i = 0; i < 12; i++) await canvas.press('ArrowRight');
  await expect(stage).toHaveAttribute('data-azimuth', '180');
  await expect.poll(() => centerColor(page), SHOT).toBe('azul');
});
