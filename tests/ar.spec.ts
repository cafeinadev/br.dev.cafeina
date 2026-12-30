import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';

/** Celular Android de mentira: o IWER emula a sessão e o hit-test acha uma mesa à frente. */
async function emulateWebXr(page: Page): Promise<void> {
  await page.addInitScript({ path: createRequire(import.meta.url).resolve('iwer/build/iwer.js') });
  await page.addInitScript(() => {
    const { XRDevice, metaQuest3 } = (window as any).IWER;
    const device = new XRDevice(metaQuest3, { stereoEnabled: false });
    device.installRuntime({ forceInstall: true });
    const matrix = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.15, -0.4, 1]);
    const scope = window as any;
    // O IWER desenha no próprio canvas. Um celular entrega à página um framebuffer separado, de
    // tamanho fixo, e é ele que o Three.js espera; os pixels lidos dele provam que há um modelo.
    const Layer = scope.XRWebGLLayer;
    const size = 600;
    let buffer: WebGLFramebuffer | null = null;
    let gl: WebGL2RenderingContext;
    scope.XRWebGLLayer = class extends Layer {
      constructor(session: XRSession, context: WebGL2RenderingContext, init: unknown) {
        super(session, context, init);
        gl = context;
      }
      get framebufferWidth() {
        return size;
      }
      get framebufferHeight() {
        return size;
      }
      getViewport() {
        return { x: 0, y: 0, width: size, height: size };
      }
      get framebuffer() {
        if (buffer) return buffer;
        const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        buffer = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        for (const [format, attachment] of [
          [gl.RGBA8, gl.COLOR_ATTACHMENT0],
          [gl.DEPTH24_STENCIL8, gl.DEPTH_STENCIL_ATTACHMENT],
        ] as const) {
          const storage = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, storage);
          gl.renderbufferStorage(gl.RENDERBUFFER, format, size, size);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, storage);
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
        return buffer;
      }
    };
    /** Pixels opacos no quadro; o resto é a câmera do celular. */
    scope.arDrawn = () => {
      const pixels = new Uint8Array(size * size * 4);
      const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
      return pixels.filter((value, index) => index % 4 === 3 && value > 250).length;
    };
    scope.XRSession.prototype.requestHitTestSource = async () => ({ cancel() {} });
    scope.XRFrame.prototype.getHitTestResults = () => [
      { getPose: () => ({ transform: { matrix } }) },
    ];
    const request = navigator.xr!.requestSession.bind(navigator.xr);
    navigator.xr!.requestSession = async (mode, options) => {
      scope.arOptions = { mode, ...options };
      scope.arSession = await request(mode, options);
      return scope.arSession;
    };
  });
}

const PAGES = [
  { path: '/lab/spatial/', block: '#product-ar', model: 'caneca', visible: 3 },
  { path: '/lab/real-estate/', block: '#plan-ar', model: 'planta-1-mesa', visible: 2 },
] as const;

test.describe('Realidade aumentada (#209)', () => {
  for (const { path, block, model, visible } of PAGES) {
    test(`${path} tem links do Quick Look e QR Code sem JavaScript`, async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false });
      const page = await context.newPage();
      await page.goto(path + block);
      const links = page.locator(`${block} a[rel="ar"]:visible`);
      await expect(links).toHaveCount(visible);
      const link = page.locator(`${block} a[data-ar-model="${model}"]`);
      await expect(link).toHaveAttribute(
        'href',
        new RegExp(`^https://media\\.cafeina\\.dev\\.br/models/${model}\\.[a-f0-9]{12}\\.usdz`),
      );
      // O Safari só abre direto na câmera se a imagem for a única filha do link.
      expect(await link.evaluate((a) => [a.children.length, a.firstElementChild?.tagName])).toEqual(
        [1, 'IMG'],
      );
      await expect(page.locator(`${block} .ar__qr svg`)).toBeVisible();
      await context.close();
    });

    test(`${path} explica e mostra o QR Code onde não há realidade aumentada`, async ({ page }) => {
      const requested: string[] = [];
      page.on('request', (request) => requested.push(request.url()));
      await page.goto(path);
      await page.locator(block).scrollIntoViewIfNeeded();
      await expect(page.locator(block)).toHaveAttribute('data-ar-mode', 'none');
      await expect(page.locator(`${block} :is(a, button)`)).toHaveCount(0);
      await expect(page.locator(`${block} [data-ar-status]`)).toContainText('não abre');
      await expect(page.locator(`${block} .ar__qr`)).toBeVisible();
      expect((await new AxeBuilder({ page }).include(block).analyze()).violations).toEqual([]);
      await page.setViewportSize({ width: 320, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      expect(requested.filter((url) => /ar-scene|\.usdz/.test(url))).toEqual([]);
    });

    test(`${path} mantém o link nativo no iPhone`, async ({ page }) => {
      await page.addInitScript(() => {
        const supports = DOMTokenList.prototype.supports;
        DOMTokenList.prototype.supports = function (token) {
          return token === 'ar' || supports.call(this, token);
        };
      });
      await page.goto(path);
      await page.locator(block).scrollIntoViewIfNeeded();
      await expect(page.locator(block)).toHaveAttribute('data-ar-mode', 'quicklook');
      await expect(page.locator(`${block} a[rel="ar"]:visible`)).toHaveCount(visible);
      await expect(page.locator(`${block} .ar__qr`)).toBeHidden();
    });

    test(`${path} pousa o modelo com WebXR`, async ({ page }) => {
      test.setTimeout(90_000);
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await emulateWebXr(page);
      const requested: string[] = [];
      page.on('request', (request) => requested.push(request.url()));
      await page.goto(path);
      await page.locator(block).scrollIntoViewIfNeeded();
      await expect(page.locator(block)).toHaveAttribute('data-ar-mode', 'webxr');
      const buttons = page.locator(`${block} li button:visible`);
      await expect(buttons).toHaveCount(visible);
      expect((await new AxeBuilder({ page }).include(block).analyze()).violations).toEqual([]);
      expect(requested.filter((url) => /ar-scene/.test(url))).toEqual([]);

      await buttons.first().click();
      const overlay = page.locator('.ar-overlay');
      // O emulador põe o canvas por cima da página; o dom-overlay de verdade fica acima dele.
      await page.addStyleTag({ content: '.ar-overlay { z-index: 2147483647 }' });
      await expect(overlay.getByRole('status')).toContainText('Toque na tela', { timeout: 60_000 });
      const options = await page.evaluate(() => (window as any).arOptions);
      expect(options).toMatchObject({ mode: 'immersive-ar', requiredFeatures: ['hit-test'] });
      await expect(overlay.getByRole('button', { name: 'Girar' })).toBeHidden();
      await page.evaluate(() => (window as any).arSession.dispatchEvent(new Event('select')));
      await expect(overlay.getByRole('status')).toContainText('Pronto');
      // O modelo ocupa uma parte do quadro e o resto continua transparente.
      const drawn = () => page.evaluate(() => (window as any).arDrawn() as number);
      await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThan(2_000);
      expect(await drawn()).toBeLessThan(180_000);
      await overlay.getByRole('button', { name: 'Girar' }).click();
      await overlay.getByRole('button', { name: 'Mudar de lugar' }).click();
      await expect(overlay.getByRole('status')).toContainText('Toque na tela');
      await overlay.getByRole('button', { name: 'Fechar' }).click();
      await expect(overlay).toHaveCount(0);
      await expect(buttons.first()).toBeFocused();
      await expect(page.locator(`${block} [data-ar-status]`)).toContainText('Câmera fechada');
      expect(errors).toEqual([]);
    });
  }

  test('sessão recusada volta para a página com o motivo', async ({ page }) => {
    await emulateWebXr(page);
    await page.addInitScript(() => {
      navigator.xr!.requestSession = () => Promise.reject(new Error('câmera negada'));
    });
    await page.goto('/lab/spatial/');
    await page.locator('#product-ar').scrollIntoViewIfNeeded();
    const button = page.locator('#product-ar li button').first();
    await button.click();
    await expect(page.locator('#product-ar [data-ar-status]')).toContainText('câmera negada');
    await expect(page.locator('.ar-overlay')).toHaveCount(0);
    await expect(button).toBeEnabled();
  });
});
