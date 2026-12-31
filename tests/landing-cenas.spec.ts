import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Laje e sol (#307): a rolagem faz só a entrada e o controle fica na mão de quem visita.
const LANDING = 'http://127.0.0.1:4201/';
const TELAS = [
  { width: 1440, height: 900 },
  { width: 390, height: 664 },
];
const CENAS = [
  { id: 'laje', controle: '#etapa', min: 1, max: 5, entrada: 5, escolha: 3 },
  { id: 'sol', controle: '#hora', min: 0, max: 7, entrada: 2, escolha: 6 },
] as const;
const PECAS = ['Paredes e escoras', 'Vigotas', 'Lajotas', 'Malha de aço', 'Concreto'];
const HORAS = ['5:48', '6:36', '8:00', '10:00', '12:00', '15:00', '17:00', '17:48'];

/** Rola até o topo da seção ficar a `distancia` px do topo da tela. */
const rolarAte = (page: Page, id: string, distancia: number) =>
  page.evaluate(
    ([alvo, px]) => {
      const topo = document.getElementById(alvo)!.getBoundingClientRect().top + scrollY;
      window.scrollTo({ top: topo - px, behavior: 'instant' });
    },
    [id, distancia] as const,
  );

/** Abre a página e para com a seção logo abaixo da tela, até a cena baixar o começo e voltar ao primeiro valor. */
async function preparar(page: Page, cena: (typeof CENAS)[number], altura: number) {
  await page.goto(LANDING);
  await expect(async () => {
    await rolarAte(page, cena.id, altura + 100);
    await expect(page.locator(cena.id === 'laje' ? '.pilha' : '.ceu')).toHaveClass(/viva/, {
      timeout: 300,
    });
  }).toPass();
  await expect(page.locator(cena.controle)).toHaveValue(String(cena.min), { timeout: 15_000 });
}

const rolagem = (page: Page) => page.evaluate(() => scrollY);
const alturaDaPagina = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);

test.beforeEach(async ({ context }) => {
  await context.route('https://media.cafeina.dev.br/**', (route) => route.abort());
});

for (const viewport of TELAS) {
  test.describe(`Landing · laje e sol em ${viewport.width} x ${viewport.height}`, () => {
    test.use({ viewport });

    test('a rolagem faz só a entrada, uma vez, e não muda a altura da página', async ({ page }) => {
      await page.goto(LANDING);
      const antes = await alturaDaPagina(page);
      for (const cena of CENAS) {
        const faixa = page.locator(cena.controle);
        await preparar(page, cena, viewport.height);
        // Aos poucos: o valor só cresce e termina no que está no HTML.
        const vistos: number[] = [];
        for (let px = viewport.height; px >= -viewport.height; px -= 60) {
          await rolarAte(page, cena.id, px);
          await page.waitForTimeout(30);
          vistos.push(Number(await faixa.inputValue()));
        }
        expect(vistos).toEqual([...vistos].sort((a, b) => a - b));
        expect(new Set(vistos).size).toBe(cena.entrada - cena.min + 1);
        expect(vistos.at(-1)).toBe(cena.entrada);
        // Voltar não desfaz a entrada.
        await rolarAte(page, cena.id, viewport.height + 100);
        await page.waitForTimeout(200);
        await expect(faixa).toHaveValue(String(cena.entrada));
        expect(await alturaDaPagina(page)).toBe(antes);
      }
    });

    test('o valor escolhido fica depois de sair e voltar, e o controle não rola a página', async ({
      page,
    }) => {
      for (const cena of CENAS) {
        const faixa = page.locator(cena.controle);
        await preparar(page, cena, viewport.height);
        // Usa o controle no meio da entrada, que não pode retomar depois.
        await faixa.evaluate((el) => el.scrollIntoView({ block: 'end', behavior: 'instant' }));
        const parada = await rolagem(page);
        const caixa = (await faixa.boundingBox())!;
        const y = caixa.y + caixa.height / 2;
        const fracao = (cena.escolha - cena.min) / (cena.max - cena.min);
        await page.mouse.move(caixa.x + 14, y);
        await page.mouse.down();
        await page.mouse.move(caixa.x + 14 + (caixa.width - 28) * fracao, y, { steps: 8 });
        await page.mouse.up();
        await expect(faixa).toHaveValue(String(cena.escolha));
        expect(await rolagem(page)).toBe(parada);

        // A imagem persegue o valor: espera assentar para guardar o texto da etapa ou da hora.
        await page.waitForTimeout(800);
        const escolhido = await faixa.getAttribute('aria-valuetext');
        for (const px of [viewport.height + 300, 0, -2 * viewport.height, 0]) {
          await rolarAte(page, cena.id, px);
          await page.waitForTimeout(150);
          await expect(faixa).toHaveValue(String(cena.escolha));
          await expect(faixa).toHaveAttribute('aria-valuetext', escolhido!);
        }
      }
    });

    test('todas as etapas e todas as horas pelo teclado, com contraste AA', async ({ page }) => {
      for (const cena of CENAS) {
        const faixa = page.locator(cena.controle);
        await preparar(page, cena, viewport.height);
        await faixa.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await expect(faixa).toHaveValue(String(cena.entrada));
        await faixa.focus();
        const parada = await rolagem(page);
        await faixa.press('Home');
        for (let valor: number = cena.min; valor <= cena.max; valor++) {
          if (valor > cena.min) await faixa.press('ArrowRight');
          await expect(faixa).toHaveValue(String(valor));
          if (cena.id === 'laje') {
            await expect(page.locator('.pecas li:visible h3')).toHaveText(PECAS[valor - 1]!);
          } else {
            await expect(page.locator('#sol output b')).toHaveText(HORAS[valor]!);
            await expect(page.locator('.ceu img').nth(valor)).toHaveCSS('opacity', '1');
            // O axe não mede texto sobre foto: só o amanhecer é escuro o bastante para o branco.
            await expect(page.locator('#sol')).toHaveCSS(
              'color',
              valor === 0 ? 'rgb(255, 255, 255)' : 'rgb(25, 27, 22)',
            );
          }
        }
        expect(await rolagem(page)).toBe(parada);
        expect(
          (await new AxeBuilder({ page }).include(`#${cena.id}`).analyze()).violations,
        ).toEqual([]);
      }
    });

    test.describe('movimento reduzido', () => {
      test.use({ contextOptions: { reducedMotion: 'reduce' } });

      test('fica no valor do HTML e o controle muda a cena na hora', async ({ page }) => {
        const quadros = new Set<string>();
        page.on('request', (request) => {
          if (/\/assets\/\d\d-/.test(request.url())) quadros.add(request.url());
        });
        await page.goto(LANDING);
        for (const cena of CENAS) {
          const faixa = page.locator(cena.controle);
          await rolarAte(page, cena.id, viewport.height + 100);
          await expect(page.locator(cena.id === 'laje' ? '.pilha' : '.ceu')).toHaveClass(/viva/);
          for (const px of [viewport.height, viewport.height / 2, 0, -viewport.height, 0]) {
            await rolarAte(page, cena.id, px);
            await page.waitForTimeout(80);
            await expect(faixa).toHaveValue(String(cena.entrada));
          }
          await faixa.press('End');
          await expect(faixa).toHaveValue(String(cena.max));
          await rolarAte(page, cena.id, viewport.height);
          await expect(faixa).toHaveValue(String(cena.max));
        }
        await expect(page.locator('#sol output b')).toHaveText('17:48');
        expect(quadros.size).toBe(5);
      });
    });
  });
}

test('voltar no histórico no meio da entrada não prende a cena, e a escolha da pessoa volta', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LANDING);
  const etapa = page.locator('#etapa');
  await rolarAte(page, 'laje', 1100);
  await expect(etapa).toHaveValue('1');
  await page.goto('about:blank');
  await page.goBack();
  await expect(async () => {
    await rolarAte(page, 'laje', 0);
    await expect(etapa).toHaveValue('5', { timeout: 300 });
  }).toPass();
  await etapa.fill('3');
  // O navegador guarda o formulário pouco depois da mudança.
  await page.waitForTimeout(700);
  await page.goto('about:blank');
  await page.goBack();
  await expect(etapa).toHaveValue('3');
});
