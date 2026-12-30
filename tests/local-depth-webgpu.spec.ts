import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { build } from 'vite';
import catalog from '../apps/lab/media/ai-models.json' with { type: 'json' };

/**
 * Luz na sua foto com WebGPU em software (#211). Os testes usam um modelo minúsculo, com a mesma
 * estrutura e pesos aleatórios (scripts/depth/web_model.py --tiny), e o gabarito em NumPy dele.
 */
const MODEL = catalog.models[0]!;
const TINY = readFileSync('tests/fixtures/local-depth/tiny.bin');
const PHOTO = 'apps/lab/media/portraits/environmental.webp';

test('o motor em WGSL repete a conta da referência em NumPy', async ({ page }) => {
  const result = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'apps/lab/local-depth-engine.ts', formats: ['es'], fileName: 'engine' },
    },
  })) as unknown as { output: { code: string }[] }[];
  await page.route('**/engine-test.js', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: result[0]!.output[0]!.code }),
  );
  await page.route('**/tiny.bin', (route) => route.fulfill({ body: TINY }));
  await page.goto('/engineering/');
  const depth = await page.evaluate(async () => {
    const { createDepthEngine } = await import('/engine-test.js' as string);
    const model = await (await fetch('/tiny.bin')).arrayBuffer();
    // A mesma imagem do gerador: rampas e um disco.
    const image = new ImageData(84, 56);
    for (let y = 0; y < 56; y++)
      for (let x = 0; x < 84; x++) {
        const disc = (x - 50) ** 2 + (y - 24) ** 2 < 200;
        image.data.set([x * 3, y * 4, disc ? 230 : 40, 255], (y * 84 + x) * 4);
      }

    // Caminho f32 + redução em workgroup (fallback universal) e caminho auto-acelerado (f16 / subgroups).
    const f32Engine = await createDepthEngine(model, { useF16: false, useSubgroups: false });
    const progress: number[] = [];
    const f32Values: Float32Array = await f32Engine.run(image, (done: number) =>
      progress.push(done),
    );
    const f32Again: Float32Array = await f32Engine.run(image);
    const f32Features = f32Engine.features;
    f32Engine.destroy();

    const fastEngine = await createDepthEngine(model);
    const fastValues: Float32Array = await fastEngine.run(image);
    const fastFeatures = fastEngine.features;
    fastEngine.destroy();

    return {
      f32Values: [...f32Values],
      fastValues: [...fastValues],
      f32Features,
      fastFeatures,
      same: f32Values.every((v, i) => v === f32Again[i]),
      progress,
    };
  });
  const file = readFileSync('tests/fixtures/local-depth/expected.bin');
  const expected = new Float32Array(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
  );
  expect(depth.f32Features).toEqual({ f16: false, subgroups: false });
  expect(depth.f32Values).toHaveLength(expected.length);
  expect(Math.max(...expected) - Math.min(...expected)).toBeGreaterThan(1);
  const worstF32 = Math.max(...depth.f32Values.map((value, i) => Math.abs(value - expected[i]!)));
  expect(worstF32).toBeLessThan(1e-3);
  const worstFast = Math.max(...depth.fastValues.map((value, i) => Math.abs(value - expected[i]!)));
  expect(worstFast).toBeLessThan(depth.fastFeatures.f16 ? 2.5e-2 : 1e-3);
  expect(depth.same).toBe(true);
  expect(depth.progress.at(-1)).toBe(1);
});

/** O build aponta para o modelo de verdade: aqui o hash e o tamanho viram os do minúsculo. */
async function serveTiny(page: Page, body: () => Buffer) {
  await page
    .context()
    .route(/\/assets\/(?:ai-models-|local-depth-(?!worker))[^/]+\.js$/, async (route) => {
      const response = await route.fetch();
      const code = (await response.text())
        .replaceAll(MODEL.sha256, createHash('sha256').update(TINY).digest('hex'))
        .replaceAll(new RegExp(`\\b${MODEL.bytes}\\b`, 'g'), String(TINY.length));
      await route.fulfill({ response, body: code });
    });
  await page.context().route(MODEL.url, (route) =>
    route.fulfill({
      body: body(),
      contentType: MODEL.contentType,
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
}

test('baixa só com autorização, confere o hash, guarda o modelo e nunca envia a foto', async ({
  page,
}) => {
  const requests: { url: string; method: string; body: boolean }[] = [];
  page.context().on('request', (request) =>
    requests.push({
      url: request.url(),
      method: request.method(),
      body: request.postDataBuffer() !== null,
    }),
  );
  const models = () => requests.filter(({ url }) => url === MODEL.url).length;
  let tampered = true;
  await serveTiny(page, () => {
    const file = Buffer.from(TINY);
    if (tampered) file[file.length - 1]! ^= 1;
    return file;
  });
  await page.goto('/lab/ai-studio/#local-depth');
  const status = page.locator('#ld-status');
  const start = page.locator('#ld-start');
  await expect(start).toHaveText(/^Baixar o modelo \(\d+,\d MB\)$/);
  await expect(page.locator('#dp-canvas')).toBeVisible();
  expect(models()).toBe(0);
  expect(requests.some(({ url }) => url.includes('local-depth-worker'))).toBe(false);

  // Um byte trocado: não roda e não fica guardado.
  await start.click();
  await expect(status).toContainText('não passou na conferência do SHA-256');
  await expect(start).toHaveText(/^Baixar/);
  expect(models()).toBe(1);

  tampered = false;
  await start.click();
  await expect(status).toContainText('Modelo pronto');
  expect(models()).toBe(2);
  expect((await new AxeBuilder({ page }).include('#local-depth').analyze()).violations).toEqual([]);

  // Da escolha da foto ao resultado na tela, nenhum pedido sai da página nem do worker.
  requests.length = 0;
  await page.setInputFiles('#ld-file', PHOTO);
  await expect(status).toContainText('Pronto em');
  await expect(page.locator('#dp-photo')).toHaveValue('sua-foto');
  await expect(page.locator('#dp-status')).toContainText('Sua foto');
  await page.selectOption('#dp-view', 'normals');
  await expect(page.locator('#dp-status')).toContainText('normais');
  await expect(page.locator('#dp-canvas')).toBeVisible();
  expect(requests.filter(({ url }) => !/^(blob|data):/.test(url))).toEqual([]);

  // Um arquivo que não é imagem não derruba o modelo aberto.
  await page.setInputFiles('#ld-file', {
    name: 'nota.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('texto'),
  });
  await expect(status).toContainText('não abriu como imagem');
  await expect(page.locator('#ld-file')).toBeEnabled();

  // Na volta, o modelo sai do aparelho, sem rede; apagar traz o download de novo.
  await page.reload();
  await expect(start).toHaveText('Abrir o modelo salvo');
  await start.click();
  await expect(status).toContainText('Modelo pronto');
  expect(models()).toBe(0);
  await page.locator('#ld-forget').click();
  await expect(start).toHaveText(/^Baixar/);
  await expect(start).toBeFocused();
  expect(await page.evaluate(() => caches.keys())).toEqual([]);
  expect(requests.every(({ method, body }) => method === 'GET' && !body)).toBe(true);
});

test('o download pode ser cancelado', async ({ page }) => {
  await serveTiny(page, () => TINY);
  await page.context().route(MODEL.url, () => {}); // nunca responde
  await page.goto('/lab/ai-studio/#local-depth');
  await page.locator('#ld-start').click();
  await expect(page.locator('#ld-cancel')).toBeFocused();
  await expect(page.locator('#ld-progress')).toBeVisible();
  await page.locator('#ld-cancel').click();
  await expect(page.locator('#ld-status')).toContainText('Cancelado.');
  await expect(page.locator('#ld-start')).toBeFocused();
});
