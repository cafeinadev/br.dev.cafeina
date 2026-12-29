import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Guarda cada AudioContext criado, para ler o estado real do áudio e não só o do botão. */
async function watchAudio(page: Page) {
  await page.addInitScript(() => {
    const contexts: AudioContext[] = [];
    Reflect.set(window, 'audioContexts', contexts);
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
    // O Playwright não vê a requisição do worklet: conta as cargas e simula a falha na própria API.
    const load = AudioWorklet.prototype.addModule;
    Reflect.set(window, 'workletLoads', 0);
    AudioWorklet.prototype.addModule = function (url, options) {
      Reflect.set(window, 'workletLoads', Reflect.get(window, 'workletLoads') + 1);
      if (Reflect.get(window, 'failWorklet')) return Promise.reject(new DOMException('rede'));
      return load.call(this, url, options);
    };
  });
  const worklets = () => page.evaluate(() => Reflect.get(window, 'workletLoads') as number);
  const states = () =>
    page.evaluate(() =>
      (Reflect.get(window, 'audioContexts') as AudioContext[]).map(({ state }) => state),
    );
  return { worklets, states };
}
const setHidden = (page: Page, hidden: boolean) =>
  page.evaluate((value) => {
    if (value) Object.defineProperty(document, 'hidden', { configurable: true, value });
    else Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test('som contínuo: só baixa no gesto, soa de verdade e para em cada regra do SPEC (#206)', async ({
  page,
}) => {
  const { worklets, states } = await watchAudio(page);
  await page.goto('/lab/interaction/');
  const flow = page.locator('#sonic-flow');
  await flow.scrollIntoViewIfNeeded();
  const control = flow.locator('.audio-control');
  const toggle = control.locator('.audio-control__toggle');
  const level = () =>
    control
      .locator('.audio-control__meter')
      .evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--level')));
  await expect(control).toHaveAttribute('data-audio', 'off');
  await expect(toggle).toHaveText('Ligar som contínuo');
  expect(await worklets()).toBe(0);
  expect(await states()).toEqual([]);

  // Teclado: liga no botão, e o foco continua nele.
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(control).toHaveAttribute('data-audio', 'on');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveText('Desligar som contínuo');
  expect(await worklets()).toBe(1);
  await expect.poll(states).toEqual(['running']);
  // O medidor lê o analisador: acima de zero, o worklet está gerando amostras.
  await expect.poll(level).toBeGreaterThan(0.01);
  await expect(page.locator('#sf-readout')).toContainText(/Elétrica · -\d+ dB/);

  // Energia zero é silêncio; as setas trazem o som de volta.
  await page.locator('#sf-energy').focus();
  await page.keyboard.press('Home');
  await expect(page.locator('#sf-readout')).toContainText('em silêncio');
  await page.locator('#sf-canvas').hover({ position: { x: 20, y: 40 } });
  await page.mouse.move(700, 400, { steps: 12 });
  await page.locator('#sf-energy').press('End');
  await expect.poll(level).toBeGreaterThan(0.1);
  await flow.getByLabel('Metal').check();
  await expect(page.locator('#sf-readout')).toContainText(/Metal · -\d+ dB/);

  // Aba oculta: suspende e volta.
  await setHidden(page, true);
  await expect.poll(states).toEqual(['suspended']);
  await expect(control).toHaveAttribute('data-audio', 'waiting');
  await setHidden(page, false);
  await expect.poll(states).toEqual(['running']);

  // Fora da tela: suspende e volta.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(flow).not.toBeInViewport();
  await expect.poll(states).toEqual(['suspended']);
  await flow.scrollIntoViewIfNeeded();
  await expect.poll(states).toEqual(['running']);

  // Botão: silencia. Religar usa o mesmo contexto e não baixa nada de novo.
  await toggle.click();
  await expect(control).toHaveAttribute('data-audio', 'off');
  await expect.poll(states).toEqual(['suspended']);
  await toggle.click();
  await expect.poll(states).toEqual(['running']);
  expect(await worklets()).toBe(1);

  // Movimento reduzido: para e não deixa ligar. Ao voltar, o som continua desligado.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(states).toEqual(['suspended']);
  await expect(toggle).toBeDisabled();
  await expect(control).toContainText('Movimento reduzido');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(toggle).toBeEnabled();
  await expect(control).toHaveAttribute('data-audio', 'off');
  expect(await states()).toEqual(['suspended']);

  // A escolha não fica salva.
  await toggle.click();
  await expect(control).toHaveAttribute('data-audio', 'on');
  await page.reload();
  await flow.scrollIntoViewIfNeeded();
  await expect(control).toHaveAttribute('data-audio', 'off');
  expect(await states()).toEqual([]);

  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect((await new AxeBuilder({ page }).include('#sonic-lab').analyze()).violations).toEqual([]);
  }
});

test('som contínuo: a carga do símbolo sobe o som, e um controle desliga o outro (#206)', async ({
  page,
}) => {
  const { states } = await watchAudio(page);
  await page.goto('/lab/interaction/');
  const rive = page.locator('#rive-mark');
  await rive.scrollIntoViewIfNeeded();
  await expect(rive.locator('#rive-canvas')).toBeVisible();
  const control = rive.locator('.audio-control');
  await control.locator('.audio-control__toggle').click();
  await expect(control).toHaveAttribute('data-audio', 'on');
  const level = () =>
    control
      .locator('.audio-control__meter')
      .evaluate((el) => Number((el as HTMLElement).style.getPropertyValue('--level')));
  await page.locator('#rive-stage').focus();
  await page.waitForTimeout(400);
  const idle = await level();
  await page.keyboard.down('Enter');
  await expect.poll(level).toBeGreaterThan(idle * 1.6);
  await page.keyboard.up('Enter');

  // O outro controle assume o mesmo contexto; o primeiro desliga e não suspende o segundo.
  const flow = page.locator('#sonic-flow .audio-control');
  await page.locator('#sonic-flow').scrollIntoViewIfNeeded();
  await flow.locator('.audio-control__toggle').click();
  await expect(flow).toHaveAttribute('data-audio', 'on');
  await expect(control).toHaveAttribute('data-audio', 'off');
  await page.waitForTimeout(150);
  expect(await states()).toEqual(['running']);
});

test('som contínuo: sem AudioWorklet, com falha de rede e sem JavaScript, o resto funciona (#206)', async ({
  browser,
}) => {
  const bare = await browser.newPage();
  await bare.addInitScript(() => Reflect.deleteProperty(window, 'AudioWorkletNode'));
  await bare.goto('/lab/interaction/#sonic-lab');
  const control = bare.locator('#sonic-flow .audio-control');
  await expect(control).toContainText('não tem AudioWorklet');
  await expect(control.locator('.audio-control__toggle')).toBeDisabled();
  await bare.locator('#sonic-audio-toggle').check();
  await bare.locator('[data-sonic-timbre="chime"]').click();
  await expect(bare.locator('#sonic-status')).toContainText('Electric Brand Chime');
  await bare.close();

  const offline = await browser.newPage();
  const { states } = await watchAudio(offline);
  await offline.addInitScript(() => Reflect.set(window, 'failWorklet', true));
  await offline.goto('/lab/interaction/#sonic-lab');
  const retry = offline.locator('#sonic-flow .audio-control');
  await retry.locator('.audio-control__toggle').click();
  await expect(retry).toContainText('Tente ligar de novo');
  await expect(retry).toHaveAttribute('data-audio', 'off');
  expect(await states()).toEqual(['closed']);
  await offline.evaluate(() => Reflect.set(window, 'failWorklet', false));
  await retry.locator('.audio-control__toggle').click();
  await expect(retry).toHaveAttribute('data-audio', 'on');
  await offline.close();

  const noJs = await browser.newPage({ javaScriptEnabled: false });
  await noJs.goto('/lab/interaction/#sonic-lab');
  await expect(noJs.locator('#sonic-flow .audio-control')).toBeHidden();
  await expect(noJs.locator('#sf-canvas')).toBeHidden();
  await expect(noJs.locator('#sf-readout')).toContainText('precisa de JavaScript');
  await noJs.close();
});

test('som contínuo: a fusão em Do grão ao raio muda o som e ele para fora da tela (#206)', async ({
  page,
}) => {
  test.slow();
  const { worklets, states } = await watchAudio(page);
  await page.goto('/lab/vfx/');
  const section = page.locator('#ray-cafe');
  await section.scrollIntoViewIfNeeded();
  const control = section.locator('.audio-control');
  await expect(control).toBeHidden();
  await section.getByRole('button', { name: 'Carregar cena 3D' }).click();
  await expect(control).toBeVisible({ timeout: 60_000 });
  expect(await worklets()).toBe(0);
  // Cena parada: no renderizador por software da CI ela disputaria a CPU com o áudio.
  await section.locator('#rc-toggle').click();
  await control.locator('.audio-control__toggle').click();
  await expect(control).toHaveAttribute('data-audio', 'on', { timeout: 20_000 });
  const loudest = (value: string) =>
    section.locator('#rc-course').evaluate(async (el, next) => {
      const input = el as HTMLInputElement;
      input.value = next;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((done) => setTimeout(done, 700));
      const meter = document.querySelector<HTMLElement>('#ray-cafe .audio-control__meter')!;
      let sum = 0;
      for (let i = 0; i < 20; i++) {
        await new Promise((done) => setTimeout(done, 40));
        sum += Number(meter.style.getPropertyValue('--level'));
      }
      return sum / 20;
    }, value);
  const whole = await loudest('2');
  expect(await loudest('2.5')).toBeGreaterThan(whole * 1.5);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await expect.poll(states, { timeout: 15_000 }).toEqual(['suspended']);
});
