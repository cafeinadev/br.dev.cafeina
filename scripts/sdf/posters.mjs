/**
 * Pôsteres do Texto SDF e ray marching (/lab/vfx/#sdf-studio, #67), renderizados pelo próprio
 * shader GLSL da seção: sobe o servidor de desenvolvimento do Vite, abre a rota com movimento
 * reduzido (quadro parado), escolhe o modo e salva o canvas em WebP 1280 × 720.
 *
 * Uso: npm run sdf:posters   (PLAYWRIGHT_CHROMIUM_EXECUTABLE=/caminho/chromium, se preciso)
 * Saída: src/design-system/lab/media/sdf-text-poster.webp e sdf-march-poster.webp
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

const ROOT = resolve(import.meta.dirname, '..', '..');
const MEDIA = resolve(ROOT, 'src/design-system/lab/media');
const SHOTS = [
  { mode: 'text', file: 'sdf-text-poster.webp', morph: '0', zoom: '1' },
  { mode: 'march', file: 'sdf-march-poster.webp' },
];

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
  // 1280 × 720 de palco: a seção ocupa a largura e o dpr 1 fixa o tamanho do canvas.
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    reducedMotion: 'reduce',
  });
  await page.goto(`http://127.0.0.1:${port}/lab/vfx/#sdf-studio`);
  await page.addStyleTag({
    content: '#sdfs-stage { width: 1280px !important; max-width: none !important; }',
  });
  const stage = page.locator('#sdfs-stage');
  await stage.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('#sdfs-stage')?.dataset.sdfsBackend);
  for (const shot of SHOTS) {
    await page.selectOption('#sdfs-mode', shot.mode);
    if (shot.zoom) await page.locator('#sdfs-zoom').fill(shot.zoom);
    if (shot.morph) await page.locator('#sdfs-morph').fill(shot.morph);
    await page.evaluate(
      () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))),
    );
    const url = await page.evaluate(() =>
      document.querySelector('#sdfs-canvas').toDataURL('image/webp', 0.86),
    );
    const data = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(resolve(MEDIA, shot.file), data);
    console.log(`${shot.file}: ${data.length} bytes`);
  }
} finally {
  await browser.close();
  await server.close();
}
