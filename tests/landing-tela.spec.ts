import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// Site em uso dentro do computador da landing (#305).
const LANDING = 'http://127.0.0.1:4201/';

const RAMOS = [
  {
    ramo: 'Orçar',
    passos: ['Aumentar a parede', 'Aumentar a parede', 'Diminuir a parede'],
    aviso: 'Parede de 6 m × 2,60 m: 195 blocos.',
    concluir: 'Pedir orçamento',
    fim: '195 blocos.',
    resultado: 'calculei uma parede de 6 m × 2,60 m, com 195 blocos',
  },
  {
    ramo: 'Visitar',
    passos: ['3 quartos', 'Abrir cozinha'],
    aviso: '3 quartos, cozinha aberta.',
    concluir: 'Quero esta',
    fim: 'Sua planta está pronta.',
    resultado: 'montei uma planta de 3 quartos e cozinha aberta',
  },
  {
    ramo: 'Comprar',
    passos: ['Luz verde', 'Luz rosa'],
    aviso: 'Luminária acesa, luz rosa.',
    concluir: 'Comprar',
    fim: 'Boa escolha.',
    resultado: 'escolhi a luminária com luz rosa',
  },
  {
    ramo: 'Agendar',
    passos: ['quinta', 'sexta', '10:30'],
    aviso: 'sexta, 10:30, escolhido. Falta confirmar.',
    concluir: 'Confirmar sexta 10:30',
    fim: 'Sexta, 10:30.',
    resultado: 'escolhi sexta, 10:30',
  },
];

const lente = (page: Page) => page.locator('.lente');
const naTela = (page: Page, name: string) => lente(page).getByRole('button', { name, exact: true });

/** Leva a rolagem a uma fração do trecho em que a cena do computador fica presa. */
const rolar = (page: Page, fracao: number) =>
  page.evaluate((f) => {
    const secao = document.getElementById('tela')!;
    const cena = secao.querySelector<HTMLElement>('.cena')!;
    const topo = secao.getBoundingClientRect().top + scrollY;
    const folga = Math.min(0, innerHeight - cena.offsetHeight);
    const curso = secao.offsetHeight - cena.offsetHeight;
    window.scrollTo({ top: topo - folga + curso * f, behavior: 'instant' });
  }, fracao);

async function abrir(page: Page) {
  await page.goto(LANDING);
  const parado = page.viewportSize()!.width > 860 ? 0.1 : 0.05;
  await expect(async () => {
    await rolar(page, parado);
    await expect(page.locator('.site.vivo')).toBeAttached({ timeout: 300 });
  }).toPass();
  // A seção ganha altura ao ligar: volta ao mesmo ponto, com os controles sem esmaecer.
  await rolar(page, parado);
}

const escolher = async (page: Page, ramo: string) => {
  // Os toques na tela rolam a página: volta ao ponto em que os controles estão à vista.
  await rolar(page, page.viewportSize()!.width > 860 ? 0.1 : 0.05);
  await page.locator('#tela fieldset').getByRole('radio', { name: ramo }).check({ force: true });
};

const texto = async (link: Locator) =>
  new URL((await link.getAttribute('href'))!).searchParams.get('text');

test.beforeEach(async ({ context }) => {
  await context.route('https://media.cafeina.dev.br/**', (route) => route.abort());
});

for (const { nome, viewport, hasTouch } of [
  { nome: 'mouse em 1440 px', viewport: { width: 1440, height: 900 }, hasTouch: false },
  { nome: 'toque em 390 px', viewport: { width: 390, height: 664 }, hasTouch: true },
])
  test(`tela do computador: os quatro ramos com ${nome}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport, hasTouch });
    await context.route('https://media.cafeina.dev.br/**', (route) => route.abort());
    const page = await context.newPage();
    await abrir(page);
    await page.locator('#nome').fill('Lajes Boa Vista');
    const acionar = async (alvo: Locator) => {
      // Alvo em movimento faz o Playwright rolar a página: espera a planta assentar.
      await expect
        .poll(() =>
          page
            .locator('.planta')
            .evaluateAll((l) => l.flatMap((e) => e.getAnimations({ subtree: true })).length),
        )
        .toBe(0);
      await (hasTouch ? alvo.tap() : alvo.click());
    };
    const conferirAlvos = async (minimo: number, alvos: Locator) => {
      for (const alvo of await alvos.all()) {
        const caixa = (await alvo.boundingBox())!;
        expect(Math.min(caixa.width, caixa.height)).toBeGreaterThanOrEqual(minimo);
      }
    };

    for (const { ramo, passos, aviso, concluir, fim, resultado } of RAMOS) {
      await escolher(page, ramo);
      await expect(lente(page).getByRole('link')).toHaveCount(0);
      await conferirAlvos(24, lente(page).locator('button:visible'));
      for (const passo of passos) await acionar(naTela(page, passo));
      await expect(lente(page).getByRole('status')).toHaveText(aviso);
      await conferirAlvos(24, lente(page).locator('button:visible'));
      await acionar(naTela(page, concluir));

      await expect(lente(page).locator('.fecho b')).toHaveText(fim);
      await expect(lente(page).getByRole('status')).toContainText(fim);
      const link = lente(page).getByRole('link', { name: 'Mandar pelo WhatsApp' });
      await conferirAlvos(44, link);
      const mensagem = await texto(link);
      expect(mensagem).toContain('Sou da Lajes Boa Vista.');
      expect(mensagem).toContain(`(${ramo}): ${resultado}`);
      // Nada abre sozinho.
      expect(page.url()).toBe(LANDING);
      expect(context.pages()).toHaveLength(1);
      expect((await new AxeBuilder({ page }).include('#tela').analyze()).violations, ramo).toEqual(
        [],
      );
      // O computador não girou com os toques.
      await expect(page.locator('#giro')).toHaveValue('0');
    }
    await context.close();
  });

test('tela do computador: teclado, foco visível e volta para mudar a escolha', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await abrir(page);
  await escolher(page, 'Agendar');
  await page.locator('#giro').focus();
  await page.keyboard.press('Tab');
  const quinta = naTela(page, 'quinta');
  await expect(quinta).toBeFocused();
  await expect(quinta).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(quinta).toHaveAttribute('aria-pressed', 'true');
  await naTela(page, '14:00').press('Space');
  await naTela(page, 'Confirmar quinta 14:00').press('Enter');
  // O foco vai para o resultado, e o link é a segunda parada depois dele.
  await expect(lente(page).locator('.fecho p')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(naTela(page, 'Mudar')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(lente(page).getByRole('link', { name: 'Mandar pelo WhatsApp' })).toBeFocused();
  await naTela(page, 'Mudar').press('Enter');
  await expect(naTela(page, 'Confirmar quinta 14:00')).toBeFocused();
});

test('tela do computador: arrastar gira sem acionar, e de costas sai do foco', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await abrir(page);
  await expect(page.locator('#tela')).toHaveClass(/ao-vivo/, { timeout: 30_000 });
  const giro = page.locator('#giro');
  const avancar = naTela(page, 'Aumentar a parede');
  const conta = page.locator('.legenda');
  const caixa = (await avancar.boundingBox())!;
  const [x, y] = [caixa.x + caixa.width / 2, caixa.y + caixa.height / 2];

  // Tremor menor que o limiar ainda é um toque, e o pulso sai junto.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(page.locator('.onda').first()).toBeAttached();
  await page.mouse.move(x + 4, y);
  await page.mouse.up();
  await expect(giro).toHaveValue('0');
  await expect(conta).toContainText('6 m');

  // Arrastar a partir do botão gira o computador e não põe a peça seguinte.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 5 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await expect(giro).not.toHaveValue('0');
  await expect(conta).toContainText('6 m');

  await giro.press('Home');
  await expect(giro).toHaveAttribute('aria-valuetext', /^costas/);
  await expect(lente(page)).toHaveJSProperty('inert', true);
  await giro.fill('0');
  await expect(lente(page)).toHaveJSProperty('inert', false);

  // Rolando, o texto sai e o computador fica inteiro na janela, ainda usável.
  await rolar(page, 0.8);
  await expect(page.locator('#tela')).toHaveClass(/perto/);
  await expect(page.locator('#tela h2')).toHaveJSProperty('inert', true);
  await expect(lente(page)).toHaveJSProperty('inert', false);
  await expect(avancar).toBeInViewport({ ratio: 1 });
  await rolar(page, 0.05);
  await expect(page.locator('#tela h2')).toHaveJSProperty('inert', false);
});

test('tela do computador: movimento reduzido usa tudo sem onda, e sem JavaScript fica a ilustração', async ({
  browser,
}) => {
  const reduzido = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 1440, height: 900 },
  });
  const page = await reduzido.newPage();
  await abrir(page);
  await naTela(page, 'Aumentar a parede').click();
  await expect(page.locator('.onda')).toHaveCount(0);
  await expect(lente(page).getByRole('status')).toHaveText('Parede de 6 m × 2,60 m: 195 blocos.');
  await reduzido.close();

  const semJs = await browser.newContext({ javaScriptEnabled: false });
  const parada = await semJs.newPage();
  await parada.goto(LANDING);
  await expect(lente(parada)).toHaveAttribute('aria-hidden', 'true');
  await expect(lente(parada).locator('button, a, input')).toHaveCount(0);
  await expect(lente(parada).locator('i')).toHaveText(/Pedir orçamento/);
  await semJs.close();
});

test('tela do computador: em celular baixo, o Tab sai do giro e chega aos controles da tela', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await abrir(page);
  await page.locator('#nome').focus();
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(700);
  }
  await expect(page.locator('#giro')).toBeFocused();
  await expect(page.locator('#tela')).not.toHaveClass(/entrando/);
  await page.keyboard.press('Tab');
  await expect(naTela(page, 'Diminuir a parede')).toBeFocused();
});
