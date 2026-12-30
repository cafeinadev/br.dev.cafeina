/**
 * Pôster da captura em Gaussian Splatting (/lab/spatial/#gaussian-splat, #210), desenhado pelo
 * próprio motor WebGL2 no enquadramento inicial, com fundo transparente. Lê a captura local de
 * apps/lab/media/splats/ (npm run splat:build) e grava apps/lab/media/planta-poster.webp.
 *
 * Uso: npm run splat:poster   (PLAYWRIGHT_CHROMIUM_EXECUTABLE=/caminho/chromium, se preciso)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(import.meta.dirname, '..');
const MEDIA = resolve(ROOT, 'apps/lab/media');
const capture = readFileSync(resolve(MEDIA, 'splats/planta.cspl'));

process.env.APP = 'design-system';
const server = await createServer({
  configFile: resolve(ROOT, 'vite.config.js'),
  server: { port: 0, host: '127.0.0.1' },
  logLevel: 'error',
});
await server.listen();
const { port } = server.httpServer.address();
const { chromium } = await import('playwright');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch(executablePath ? { executablePath } : {});
try {
  const page = await browser.newPage({
    viewport: { width: 2600, height: 1500 },
    reducedMotion: 'reduce',
  });
  // O motor não guarda o quadro depois de mostrá-lo; para ler o canvas, aqui ele guarda.
  await page.addInitScript(() => {
    const open = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      return open.call(this, type, { ...options, preserveDrawingBuffer: true });
    };
  });
  await page.route('https://media.cafeina.dev.br/**', (route) =>
    route.fulfill({ body: capture, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto(`http://127.0.0.1:${port}/lab/spatial/#gaussian-splat`);
  await page.locator('#gs-load').click();
  await page.waitForFunction(() => document.querySelector('#gs-stage')?.dataset.backend);
  // Sem placa de vídeo a cena desenha com metade da resolução: 2560 px de palco dão 1280.
  await page.evaluate(() => {
    const stage = document.querySelector('#gs-stage');
    const canvas = document.querySelector('#gs-canvas');
    const width = 1280 / (canvas.width / stage.clientWidth);
    stage.style.cssText = `border:0;width:${width}px;height:${(width * 9) / 16}px;max-width:none`;
    stage.scrollIntoView();
  });
  await page.waitForFunction(() => document.querySelector('#gs-canvas').width === 1280);
  await page.waitForTimeout(500);
  const url = await page.evaluate(() =>
    document.querySelector('#gs-canvas').toDataURL('image/webp', 0.86),
  );
  const data = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(resolve(MEDIA, 'planta-poster.webp'), data);
  console.log(`planta-poster.webp: ${data.length} bytes`);
} finally {
  await browser.close();
  await server.close();
}
