import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// WebMCP de verdade, no próprio Chromium. A proposta ainda fica atrás desta opção do navegador.
test.use({
  launchOptions: { args: ['--enable-features=WebMCP', '--enable-blink-features=WebMCP'] },
});

const URL = '/lab/html-vivo/';
const TOOLS = ['mostrar-em-3d', 'personalizar-caneca', 'preparar-pedido', 'ver-caneca'];

const toolNames = (page: Page) =>
  page.evaluate(async () => {
    const tools = await (document as any).modelContext.getTools();
    return tools.map((tool: { name: string }) => tool.name).sort();
  });
/** Chama uma ferramenta como um agente chamaria: pela API do navegador. */
const callTool = (page: Page, name: string, input: object) =>
  page.evaluate(
    async ([name, input]) => {
      const context = (document as any).modelContext;
      const tool = (await context.getTools()).find((t: { name: string }) => t.name === name);
      return JSON.parse(await context.executeTool(tool, input));
    },
    [name, input] as const,
  );

test.describe('Página pronta para agentes (/lab/html-vivo/#agentes)', () => {
  test('o agente acha as ações sem rolar e muda a caneca pelo formulário da página', async ({
    page,
  }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto(URL);
    await expect.poll(() => toolNames(page)).toEqual(TOOLS);
    await expect(page.locator('#ag-support')).toContainText('Este navegador tem WebMCP');

    const before = await callTool(page, 'ver-caneca', {});
    expect(before).toMatchObject({ nome: 'Cafeína', cor: 'grafite', luz: true, cena: 'fechada' });
    const after = await callTool(page, 'personalizar-caneca', { nome: 'Ana', cor: 'amarelo' });
    expect(after).toMatchObject({ nome: 'Ana', cor: 'amarelo', luz: true });
    await expect(page.locator('#hv-name')).toHaveValue('Ana');
    await expect(page.locator('#hv-page')).toHaveAttribute('data-finish', 'amarelo');
    await expect(page.locator('#ag-log li')).toHaveCount(2);

    // Pedido inválido volta com o motivo e não muda nada.
    for (const [input, reason] of [
      [{ nome: 'Um nome comprido', cor: 'branco' }, 'cabem 10'],
      [{ cor: 'azul' }, 'grafite, amarelo, branco'],
      [{}, 'Informe nome, cor ou luz'],
    ] as const) {
      expect((await callTool(page, 'personalizar-caneca', input)).erro).toContain(reason);
    }
    expect(await callTool(page, 'ver-caneca', {})).toMatchObject({ nome: 'Ana', cor: 'amarelo' });

    // O que vem do agente aparece no diário como texto.
    await callTool(page, 'personalizar-caneca', { nome: '<b>x</b>' });
    await expect(page.locator('#ag-log')).toContainText('<b>x</b>');
    await expect(page.locator('#ag-log b')).toHaveCount(0);

    // Ler e personalizar não baixam o 3D.
    expect(requested.filter((url) => /html-canvas-scene|three-runtime|\.glb/.test(url))).toEqual(
      [],
    );
  });

  test('o agente preenche o pedido, mas só a pessoa confirma', async ({ page }) => {
    await page.goto(URL);
    await expect.poll(() => toolNames(page)).toEqual(TOOLS);
    const answer = callTool(page, 'preparar-pedido', { quantidade: 12, observacao: 'Recepção' });
    await expect(page.locator('#ag-order')).toHaveAttribute('data-waiting', '');
    await expect(page.locator('#ag-amount')).toHaveValue('12');
    await expect(page.locator('#ag-order-status')).toContainText('Confira os campos');
    await expect(page.locator('#ag-log')).not.toContainText('Confirmou');

    await page.locator('#ag-confirm').click();
    expect(await answer).toMatchObject({ confirmado: true, demonstracao: true });
    await expect(page.locator('#ag-order')).not.toHaveAttribute('data-waiting', '');
    await expect(page.locator('#ag-order-status')).toContainText('12 canecas (grafite');
  });

  test('o agente abre a cena 3D e a página continua acessível', async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL);
    await expect.poll(() => toolNames(page)).toEqual(TOOLS);
    const shown = await callTool(page, 'mostrar-em-3d', { vista: 'mesa', giro: 20 });
    expect(shown).toMatchObject({ cena: 'aberta', vista: 'mesa' });
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-yaw', '20');
    await expect(page.locator('#hv-stage')).toBeInViewport();
    // O formulário foi para dentro do canvas e continua obedecendo.
    await callTool(page, 'personalizar-caneca', { nome: 'Bia' });
    await expect(page.locator('#hv-label')).toHaveText('Bia');
    expect((await callTool(page, 'mostrar-em-3d', { giro: 90 })).erro).toContain('42');
    expect((await new AxeBuilder({ page }).include('#agentes').analyze()).violations).toEqual([]);
  });

  test('se a cena não abre, o agente recebe o motivo', async ({ page }) => {
    await page.route(/computador-.*\.glb$/, (route) => route.abort());
    await page.goto(URL);
    await expect.poll(() => toolNames(page)).toEqual(TOOLS);
    expect((await callTool(page, 'mostrar-em-3d', {})).erro).toContain('A cena não abriu');
  });

  test('sem WebMCP, a demonstração usa as mesmas ações e para no pedido', async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      delete (Document.prototype as { modelContext?: unknown }).modelContext;
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(URL);
    await page.locator('#agentes').scrollIntoViewIfNeeded();
    await expect(page.locator('#ag-support')).toContainText('ainda não tem WebMCP');
    await page.locator('#ag-play').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#ag-confirm')).toBeFocused({ timeout: 60_000 });
    await expect(page.locator('#hv-name')).toHaveValue('Ana');
    await expect(page.locator('#ag-log li')).toHaveCount(5);
    await expect(page.locator('#ag-log')).not.toContainText('Confirmou');
    await page.keyboard.press('Enter');
    await expect(page.locator('#ag-order-status')).toContainText(
      '12 canecas (amarelo, com o nome Ana)',
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({ page }).include('#agentes').analyze()).violations).toEqual([]);
    }
  });

  test('sem JavaScript, as ações e o pedido continuam explicados', async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(URL);
    await expect(page.locator('.ag-tools dt')).toHaveCount(4);
    await expect(page.locator('#ag-support')).toContainText('dependem de JavaScript');
    await expect(page.locator('#ag-play')).toBeHidden();
    await context.close();
  });
});
