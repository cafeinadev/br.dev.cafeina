/**
 * Pôster do estudo de luz de /lab/real-estate/ (#172), renderizado pelo próprio shader GLSL da
 * seção: sobe o servidor de desenvolvimento do Vite, abre a rota, deixa 8h de 21 de junho (os
 * valores iniciais dos controles) e salva o canvas em WebP 1280 × 720.
 *
 * Uso: node creative/real-estate/ficha/insolacao-poster.mjs
 *      (PLAYWRIGHT_CHROMIUM_EXECUTABLE=/caminho/chromium, se preciso)
 * Saída: apps/lab/media/insolacao-poster.webp
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const OUT = resolve(ROOT, 'apps/lab/media/insolacao-poster.webp');

process.env.APP = 'design-system';
const server = await createServer({
  configFile: resolve(ROOT, 'vite.config.js'),
  server: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
await server.listen();
const { port } = server.httpServer.address();
const { chromium } = await import('playwright');
const browser = await chromium.launch(
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
    : {},
);
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(`http://127.0.0.1:${port}/lab/real-estate/#estudo-de-luz`);
  // 1280 × 720 de palco com dpr 1: o canvas sai no tamanho do pôster.
  await page.addStyleTag({
    content: '[data-sun-stage] { width: 1280px !important; max-width: none !important; }',
  });
  await page.locator('[data-sun-stage]').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('[data-sun-stage]')?.dataset.backend, {
    timeout: 60_000,
  });
  await page.evaluate(
    () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))),
  );
  const url = await page.evaluate(() => {
    const canvas = document.querySelector('[data-sun-canvas]');
    // preserveDrawingBuffer é falso: desenha de novo no mesmo quadro da leitura.
    canvas.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise((ok) =>
      requestAnimationFrame(() => ok(canvas.toDataURL('image/webp', 0.82))),
    );
  });
  const data = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(OUT, data);
  console.log(`insolacao-poster.webp: ${data.length} bytes`);
} finally {
  await browser.close();
  await server.close();
}
