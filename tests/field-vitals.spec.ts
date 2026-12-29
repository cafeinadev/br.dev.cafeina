import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { toDataPoint } from '../apps/lab/worker/index';
import type { FieldVitals } from '../apps/lab/field-vitals';
import { loadRoutes } from '../scripts/routes.mjs';

/**
 * Métricas de campo (#207). O envio só existe em lab.cafeina.dev.br, então o teste serve o build
 * local nesse endereço, sem rede: cada pedido do domínio é respondido pelo preview.
 */
const LAB = 'https://lab.cafeina.dev.br';
const PREVIEW = 'http://127.0.0.1:4300';
const routes: string[] = loadRoutes().apps['creative-lab'].routes.map(
  (route: { path: string }) => route.path,
);

async function publish(context: BrowserContext, status = 204) {
  const beacons: FieldVitals[] = [];
  const errors: string[] = [];
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  await context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  });
  await context.route(`${LAB}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/_vitals') {
      beacons.push(JSON.parse(route.request().postData()!));
      return route.fulfill({ status });
    }
    const shared = /^\/(assets|brand|lab)\//.test(pathname);
    const response = await route.fetch({ url: PREVIEW + (shared ? '' : '/lab') + pathname });
    return route.fulfill({ response });
  });
  return { beacons, errors };
}

const ready = (page: Page) =>
  // O módulo carregou e o navegador já registrou a primeira pintura grande.
  page.waitForFunction(
    () =>
      'labGpu' in window &&
      !Array.isArray(window.labGpu) &&
      new Promise((done) =>
        new PerformanceObserver(() => done(true)).observe({
          type: 'largest-contentful-paint',
          buffered: true,
        }),
      ),
  );
/** Esconde a página como a troca de aba faz: o Playwright não intercepta o envio de quem já saiu. */
const leave = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    dispatchEvent(new Event('pagehide'));
  });

test('toda rota do Lab envia um único registro que o Worker aceita', async ({ context }) => {
  test.setTimeout(90_000);
  const { beacons, errors } = await publish(context);
  const page = await context.newPage();
  for (const path of routes) {
    await page.goto(LAB + path);
    await ready(page);
    await leave(page);
    await expect.poll(() => beacons.length, { message: path }).toBe(1);
    const [data] = beacons.splice(0);
    expect(data).toMatchObject({ route: path, viewport: 'desktop', inpStatus: 'no-input' });
    expect(data!.inp).toBeNull();
    expect(data!.lcp, path).toBeGreaterThan(0);
    const body = JSON.stringify(data);
    expect(body.length).toBeLessThanOrEqual(260);
    expect(toDataPoint(body), path).not.toBeNull();
  }
  expect(errors).toEqual([]);
});

test('registra a interação, o celular, o movimento reduzido e o backend', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const { beacons } = await publish(context);
  const page = await context.newPage();
  await page.goto(`${LAB}/vfx/`);
  await ready(page);
  await page.locator('h1').click();
  const status = page.locator('#sdf-field [role="status"]').first();
  await page.locator('#sdf-field').scrollIntoViewIfNeeded();
  await expect(status).toContainText(/ativo|Gradiente/);
  await leave(page);
  await expect.poll(() => beacons.length).toBe(1);
  const [data] = beacons;
  expect(data).toMatchObject({ viewport: 'mobile', reducedMotion: true });
  expect(['measured', 'below-threshold']).toContain(data!.inpStatus);
  expect(data!.inp).not.toBeNull();
  // O Chrome deste projeto não tem adaptador WebGPU nem placa de vídeo.
  expect(['software', 'WebGL2', 'poster']).toContain(data!.gpu);
  expect(data!.reason).toMatch(/^no-/);
  expect(toDataPoint(JSON.stringify(data))).not.toBeNull();
  await context.close();
});

for (const [signal, value] of [
  ['doNotTrack', '1'],
  ['globalPrivacyControl', true],
  ['webdriver', true],
] as const) {
  test(`${signal} desliga o envio`, async ({ context }) => {
    const { beacons } = await publish(context);
    await context.addInitScript(
      ([name, set]) => Object.defineProperty(Navigator.prototype, name, { get: () => set }),
      [signal, value] as const,
    );
    const page = await context.newPage();
    const module = page.waitForResponse(/\/field-vitals-/);
    await page.goto(`${LAB}/cinema/`);
    await module;
    await page.waitForLoadState('networkidle');
    await leave(page);
    await page.waitForTimeout(300);
    expect(beacons).toEqual([]);
  });
}

test('endpoint ausente não quebra a página', async ({ context }) => {
  const { beacons, errors } = await publish(context, 404);
  const page = await context.newPage();
  await page.goto(`${LAB}/cinema/`);
  await ready(page);
  await leave(page);
  await expect.poll(() => beacons.length).toBe(1);
  expect(errors).toEqual([]);
});

test('o preview local não baixa o módulo nem envia nada', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  await page.goto(`${PREVIEW}/lab/cinema/`, { waitUntil: 'networkidle' });
  await leave(page);
  expect(asked.filter((url) => /field-vitals|_vitals/.test(url))).toEqual([]);
});
