import { expect, test } from '@playwright/test';

// Cafeína Studio (CS14 / #295) no caminho WebGPU, com o adaptador em software do projeto.
test('Cafeína Studio abre em WebGPU e chega a uma peça', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  // O processo da GPU em software pode cair no meio do teste, e o Three.js ainda espera respostas dele.
  const lost = /Instance (dropped|reference)/;
  page.on('pageerror', (error) => {
    if (!lost.test(error.message)) errors.push(error.message);
  });
  await page.goto('/lab/cafeina-studio/');
  await page.getByRole('button', { name: 'Abrir em 3D' }).click();
  const stage = page.locator('#cst-stage');
  await expect(stage).toHaveAttribute('data-backend', /WebG/, { timeout: 90_000 });
  // Sem placa de vídeo o WebGPU pode cair para WebGL2; então o motivo precisa aparecer.
  if ((await stage.getAttribute('data-backend')) === 'WebGPU')
    await expect(page.locator('#cst-status')).toContainText('3D ativo em WebGPU');
  else await expect(page.locator('#cst-status')).toContainText('WebGPU indisponível:');
  await page.getByRole('button', { name: 'Ver de perto: Braço robótico' }).click();
  await expect(stage).toHaveAttribute('data-view', 'oficina-braco', { timeout: 60_000 });
  expect(errors).toEqual([]);
});
