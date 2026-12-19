import { loadRoutes } from '../scripts/routes.mjs';
import { expect, test, type Page } from '@playwright/test';

/**
 * Regressão visual (#55): cada rota dos sitemaps em 390 e 1440 px, com movimento reduzido e
 * fontes carregadas, comparada com as baselines de tests/visual/. As baselines são geradas na
 * imagem Docker oficial do Playwright (a mesma do job "Visual diff" da CI), para que fontes e
 * antialias sejam idênticos: atualize com `npm run visual:update`.
 */

const DS_ORIGIN = 'http://127.0.0.1:4300';
const LANDING_ORIGIN = 'http://127.0.0.1:4201';

// Rotas da montagem de integração (DS + Lab em /lab/), do routes.json (#116).
const dsRoutes = loadRoutes().integration.map((route) => route.integrationPath as string);

const targets = [
  { name: 'landing', url: `${LANDING_ORIGIN}/` },
  ...dsRoutes.map((route) => ({
    name: route.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'foundations',
    url: `${DS_ORIGIN}${route}`,
  })),
];

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
] as const;

// Limiar explícito: até 1% dos pixels pode variar (antialias de vídeo/SVG), com tolerância de
// cor 0,2 por pixel. Acima disso o teste falha e o diff vai para o artefato "visual-diffs".
const SCREENSHOT_OPTIONS = {
  maxDiffPixelRatio: 0.01,
  threshold: 0.2,
  animations: 'disabled',
  caret: 'hide',
  scale: 'css',
} as const;

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter((img) => !img.complete && img.loading !== 'lazy')
        .map((img) => img.decode().catch(() => undefined)),
    );
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
  });
  // O Spatial Design troca o GLSL pelo Three.js logo depois do load. Na CI (SwiftShader), a
  // tentativa de WebGPU e a compilação dos shaders seguram o processo da GPU por segundos, e a
  // captura não sai dentro do limite de 5 s do toHaveScreenshot. Esperar a troca acabar em
  // todo palco visível (fora da tela ele fica em idle e não troca nada).
  await page.waitForFunction(
    () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-three]')).every((stage) => {
        const box = stage.getBoundingClientRect();
        const visible = box.bottom > 0 && box.top < innerHeight && box.height > 0;
        return !visible || ['ready', 'failed', 'off'].includes(stage.dataset.three ?? '');
      }),
    null,
    { timeout: 30_000 },
  );
}

test.describe('Regressão visual (#55)', () => {
  test('cobre a landing e todas as rotas do sitemap do Design System', () => {
    expect(targets.length).toBe(dsRoutes.length + 1);
    expect(new Set(targets.map((target) => target.name)).size).toBe(targets.length);
  });

  for (const target of targets) {
    for (const viewport of VIEWPORTS) {
      test(`${target.name} em ${viewport.width} px`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize(viewport);
        await page.goto(target.url, { waitUntil: 'load' });
        await settle(page);
        await expect(page).toHaveScreenshot(`${target.name}-${viewport.width}.png`, {
          ...SCREENSHOT_OPTIONS,
          // Vídeo, canvas e WebGL variam por quadro e por GPU: ficam mascarados.
          mask: [page.locator('video, canvas, iframe')],
        });
      });
    }
  }
});

for (const width of [390, 1440])
  for (const name of ['estar', 'escritorio']) {
    test('Real Estate Studio ' + name + ' em ' + width + ' px', async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/lab/imaging/#real-estate-studio');
      const section = page.locator('#real-estate-studio');
      await section
        .getByRole('radio', { name: name === 'estar' ? 'Sala de estar' : 'Escritório' })
        .check();
      await section.getByRole('button', { name: 'Mobiliada' }).click();
      const stage = section.locator('.estate-stage');
      await stage.scrollIntoViewIfNeeded();
      await stage
        .locator('figure:visible img')
        .evaluateAll(async (imgs) =>
          Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())),
        );
      await settle(page);
      await expect(stage).toHaveScreenshot(
        'estate-' + name + '-' + width + '.png',
        SCREENSHOT_OPTIONS,
      );
    });
  }
