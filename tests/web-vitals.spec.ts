import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, expect, test, type Page } from '@playwright/test';
import { readBudgets } from '../scripts/export-registry.mjs';
import { loadRoutes } from '../scripts/routes.mjs';
import { PRESENTED_WEBGPU_ARGS } from './fixtures/webgpu-args';

/**
 * Web Vitals de laboratório (2.9 / #53, #121): LCP, CLS e INP medidos com PerformanceObserver,
 * sem dependências, em toda rota do routes.json. Os limites vêm desse manifesto (#116) e cada
 * medição vai para test-results/web-vitals/ com SHA, aplicativo, rota, viewport e navegador
 * (relatório e comparação com a main em npm run vitals:report).
 *
 * O INP distingue três casos (#121): `measured` (alguma interação passou do limiar de 16 ms do
 * Event Timing e o valor é a maior delas), `below-threshold` (houve entrada observada, mas
 * nenhuma interação chegou a 16 ms; o valor é o do first-input, que não tem limiar) e `no-input`
 * (nenhuma entrada chegou à página, o valor fica null e o teste falha). Um 0 ms só aparece
 * quando foi medido.
 */

type Budget = {
  app: 'landing' | 'design-system';
  route: string;
  lcpMs: number;
  cls: number;
  inpMs: number;
};

const ORIGINS = {
  landing: 'http://127.0.0.1:4201',
  'design-system': 'http://127.0.0.1:4300',
} as const;
const REPORT_DIR = 'test-results/web-vitals';
const VIEWPORT = { width: 1440, height: 900 } as const;
const manifest = loadRoutes();
const budgets: Budget[] = [
  ...(readBudgets(process.cwd()).webVitals.routes as Budget[]),
  // Prévias internas: medidas com os limites delas, fora do registry e da tabela do Engineering.
  ...manifest.internal.map((route) => ({
    app: 'design-system' as const,
    route: route.integrationPath as string,
    ...route.webVitals,
  })),
];

/** SHA medido: o da cabeça do PR (VITALS_SHA na CI), senão o do checkout. */
function measuredSha(): string | null {
  const fromEnv = process.env.VITALS_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}
const SHA = measuredSha();

type Vitals = {
  lcp: number;
  cls: number;
  inp: number;
  interactions: number;
  inputs: number;
  firstInput: number | null;
  /** `blocked` é a parte da página: espera da entrada mais execução, sem a apresentação. */
  events: { name: string; start: number; duration: number; blocked: number; target: string }[];
  dispatched: { type: string; time: number; target: string; hit: boolean }[];
};

type InpStatus = 'measured' | 'below-threshold' | 'no-input';

/**
 * Ações representativas (#121): além do clique no título, uma rota pode declarar uma ação
 * real cujo efeito é conferido e cuja latência é registrada à parte.
 */
type Action = {
  label: string;
  /** Seletor do elemento que deve receber a entrada. */
  target: string;
  run: (page: Page) => Promise<void>;
  verify: (page: Page) => Promise<void>;
};

const ACTIONS: Record<string, Action> = {
  'design-system /lab/': {
    label: 'pausa da escultura de anéis',
    target: '.hub-hero__pause',
    run: async (page) => {
      const pause = page.locator('.hub-hero__pause');
      await pause.scrollIntoViewIfNeeded();
      await expect(page.locator('.hub-hero__art canvas')).toHaveAttribute(
        'data-renderer',
        'worker',
      );
      await pause.click();
    },
    verify: async (page) => {
      await expect(page.locator('.hub-hero__pause')).toHaveText('Retomar anéis');
    },
  },
  'design-system /lab/vfx/': {
    label: 'atalho de busca na seção de partículas',
    target: '#vp-title',
    run: async (page) => {
      // Sem adaptador, o Chrome deste projeto mostra a alternativa estática.
      const title = page.locator('#vp-title');
      await title.scrollIntoViewIfNeeded();
      await expect(page.locator('#vp-canvas')).toHaveAttribute(
        'data-renderer',
        /^(static|main|worker)$/,
      );
      await title.click();
      await page.keyboard.press('Control+k');
    },
    verify: async (page) => {
      await expect(page.locator('#cd-cmd-dialog')).toHaveJSProperty('open', true);
    },
  },
  'design-system /lab/film/': {
    label: 'índice da narrativa → cena Material',
    target: '.narrative__index a[href="#cena-material"]',
    run: async (page) => {
      // Mede o clique, não a montagem: a cena 3D compila os shaders (SwiftShader, na CI) numa
      // tarefa longa logo que a seção aparece, e o clique esperaria por ela.
      await expect(page.locator('#nv-status')).not.toContainText('Carregando', {
        timeout: 20_000,
      });
      // Clique com a página parada, como faz quem usa o índice: durante a rolagem o scrub redesenha
      // a cena a cada quadro, e no WebGL em software (SwiftShader) cada quadro leva ~170 ms.
      const link = page.locator('.narrative__index a[href="#cena-material"]');
      await link.scrollIntoViewIfNeeded();
      await waitForScrollToSettle(page);
      await link.click();
    },
    verify: async (page) => {
      await expect(page).toHaveURL(/#cena-material$/);
      await expect(page.locator('#cena-material')).toBeInViewport();
    },
  },
  'design-system /lab/spatial/': {
    label: 'vitrine antes/depois ← seta',
    target: '#before-after .ba__range',
    run: async (page) => {
      const range = page.locator('#before-after .ba__range').first();
      await range.scrollIntoViewIfNeeded();
      await expect(range).toBeVisible();
      await range.focus();
      await page.keyboard.press('ArrowLeft');
    },
    verify: async (page) => {
      const range = page.locator('#before-after .ba__range').first();
      await expect(range).toHaveAttribute('aria-valuetext', /^49% antes, 51% depois$/);
    },
  },
};

/** Coletores instalados antes de qualquer script da página. */
function installObservers() {
  const describe = (node: EventTarget | null) => {
    if (!(node instanceof Element)) return '';
    const id = node.id ? `#${node.id}` : '';
    const cls = node.classList.length ? `.${[...node.classList].join('.')}` : '';
    return `${node.localName}${id}${cls}`;
  };
  const vitals = {
    lcp: 0,
    cls: 0,
    inp: 0,
    interactions: 0,
    inputs: 0,
    firstInput: null as number | null,
    events: [] as {
      name: string;
      start: number;
      duration: number;
      blocked: number;
      target: string;
    }[],
    dispatched: [] as { type: string; time: number; target: string; hit: boolean }[],
  };
  const scope = window as unknown as { __vitals: typeof vitals; __actionTarget?: Element };
  scope.__vitals = vitals;

  // Entradas que chegaram à página (mesmo as rápidas demais para o Event Timing): sem elas,
  // "nenhuma interação" e "0 ms" seriam indistinguíveis.
  for (const type of ['pointerdown', 'keydown'])
    addEventListener(
      type,
      (event) => {
        if (!event.isTrusted) return;
        vitals.inputs += 1;
        vitals.dispatched.push({
          type,
          time: event.timeStamp,
          target: describe(event.target),
          hit: Boolean(scope.__actionTarget?.contains(event.target as Node)),
        });
      },
      { capture: true },
    );

  // first-input não tem limiar de duração: mede a primeira interação mesmo abaixo de 16 ms.
  new PerformanceObserver((list) => {
    const first = list.getEntries()[0] as PerformanceEventTiming | undefined;
    if (first && vitals.firstInput === null) vitals.firstInput = first.duration;
  }).observe({ type: 'first-input', buffered: true });

  new PerformanceObserver((list) => {
    const last = list.getEntries().at(-1);
    if (last) vitals.lcp = last.startTime;
  }).observe({ type: 'largest-contentful-paint', buffered: true });

  // CLS: maior janela de sessão (intervalo ≤ 1 s entre mudanças, janela ≤ 5 s).
  let session = 0;
  let first = 0;
  let previous = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    })[]) {
      if (entry.hadRecentInput) continue;
      if (session && entry.startTime - previous < 1000 && entry.startTime - first < 5000) {
        session += entry.value;
      } else {
        session = entry.value;
        first = entry.startTime;
      }
      previous = entry.startTime;
      vitals.cls = Math.max(vitals.cls, session);
    }
  }).observe({ type: 'layout-shift', buffered: true });

  // INP: maior duração por interação (menos de 50 interações, então sem descartar outliers).
  const byInteraction = new Map<number, number>();
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEventTiming & {
      interactionId: number;
    })[]) {
      if (!entry.interactionId) continue;
      vitals.events.push({
        name: entry.name,
        start: entry.startTime,
        duration: entry.duration,
        blocked: entry.processingEnd - entry.startTime,
        target: describe(entry.target),
      });
      byInteraction.set(
        entry.interactionId,
        Math.max(byInteraction.get(entry.interactionId) ?? 0, entry.duration),
      );
      vitals.interactions = byInteraction.size;
      vitals.inp = Math.max(...byInteraction.values());
    }
  }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
}

const readVitals = (page: Page) =>
  page.evaluate(() => (window as unknown as { __vitals: Vitals }).__vitals);

function inpOf(vitals: Pick<Vitals, 'interactions' | 'inp' | 'inputs' | 'firstInput'>): {
  status: InpStatus;
  ms: number | null;
} {
  if (vitals.interactions > 0) return { status: 'measured', ms: Math.round(vitals.inp) };
  if (vitals.inputs > 0)
    return { status: 'below-threshold', ms: Math.round(vitals.firstInput ?? 0) };
  return { status: 'no-input', ms: null };
}

/** Roda a ação, confere o efeito e mede só as entradas e eventos que ela gerou. */
async function measureAction(page: Page, action: Action) {
  await page
    .locator(action.target)
    .first()
    .evaluate((node) => {
      (window as unknown as { __actionTarget?: Element }).__actionTarget = node;
    });
  const since = await page.evaluate(() => performance.now());
  await action.run(page);
  await nextRenderingUpdate(page);
  await action.verify(page);
  await page.waitForTimeout(100);
  const vitals = await readVitals(page);
  const dispatched = vitals.dispatched.filter((item) => item.time >= since);
  const events = vitals.events.filter((item) => item.start >= since);
  const hitTarget = dispatched.some((item) => item.hit);
  const status: InpStatus = events.length
    ? 'measured'
    : dispatched.length
      ? 'below-threshold'
      : 'no-input';
  return {
    label: action.label,
    target: action.target,
    status,
    ms: events.length ? Math.round(Math.max(...events.map((e) => e.duration))) : null,
    inputs: dispatched.length,
    hitTarget,
  };
}

/** Espera a rolagem (suave ou com scrub) ficar 10 quadros seguidos no mesmo lugar. */
async function waitForScrollToSettle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let last = scrollY;
        let still = 0;
        const tick = () => {
          still = scrollY === last ? still + 1 : 0;
          last = scrollY;
          if (still >= 10) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  // O scrub do GSAP (0,6 s) ainda alcança a posição depois que a rolagem para.
  await page.waitForTimeout(800);
}

async function nextRenderingUpdate(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test.describe('Web Vitals de laboratório (#53)', () => {
  test('as ações representativas apontam para rotas do routes.json (#121)', () => {
    const keys = new Set(budgets.map(({ app, route }) => `${app} ${route}`));
    expect(Object.keys(ACTIONS).filter((key) => !keys.has(key))).toEqual([]);
  });

  test('cada rota do routes.json tem orçamento, uma única vez', () => {
    const keys = budgets.map(({ app, route }) => `${app} ${route}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(manifest.routes.length + manifest.internal.length);
  });

  for (const budget of budgets) {
    const label = `${budget.app} ${budget.route}`;
    test(`${label}: LCP ≤ ${budget.lcpMs} ms, CLS ≤ ${budget.cls}, INP ≤ ${budget.inpMs} ms`, async ({
      launchOptions,
      channel,
      headless,
    }) => {
      test.setTimeout(60_000);
      // Navegador próprio, como o de quem chega: o processo da GPU ainda termina as cenas 3D da
      // página anterior depois que ela fecha, e o LCP da seguinte esperava por ele (até 3,8 s na CI).
      const browser = await chromium.launch({ ...launchOptions, channel, headless });
      const context = await browser.newContext({ viewport: VIEWPORT });
      const page = await context.newPage();
      await page.addInitScript(installObservers);
      await page.goto(`${ORIGINS[budget.app]}${budget.route}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await nextRenderingUpdate(page);

      // Interações reais (clique no título, teclado) finalizam o LCP e alimentam o INP.
      const heading = page.locator('h1').first();
      await heading.click({ position: { x: 4, y: 4 } });
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await nextRenderingUpdate(page);

      // Rolagem até o fim: seções sob demanda entram na área de visão e contam para o CLS.
      const total = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y <= total; y += 600) {
        await page.mouse.wheel(0, 600);
        await nextRenderingUpdate(page);
      }
      await page.waitForTimeout(300);
      await nextRenderingUpdate(page);

      // Ação representativa da rota (#121), depois da rolagem: a página já montou tudo.
      const action = ACTIONS[label] ? await measureAction(page, ACTIONS[label]) : null;

      const vitals = await readVitals(page);
      const browserLabel = `${browser.browserType().name()} ${browser.version()}`;
      await browser.close();

      const inp = inpOf(vitals);
      const result = {
        kind: 'lab',
        sha: SHA,
        app: budget.app,
        route: budget.route,
        viewport: `${VIEWPORT.width}x${VIEWPORT.height}`,
        browser: browserLabel,
        lcpMs: Math.round(vitals.lcp),
        cls: Math.round(vitals.cls * 1000) / 1000,
        inpMs: inp.ms,
        inpStatus: inp.status,
        interactions: vitals.interactions,
        inputs: vitals.inputs,
        action,
        budget: { lcpMs: budget.lcpMs, cls: budget.cls, inpMs: budget.inpMs },
      };
      mkdirSync(REPORT_DIR, { recursive: true });
      const slug = `${budget.app}${budget.route.replace(/\/$/, '').replace(/\//g, '-')}`;
      writeFileSync(`${REPORT_DIR}/${slug}.json`, `${JSON.stringify(result, null, 2)}\n`);
      console.log(
        `[web-vitals] ${label} · LCP ${result.lcpMs} ms · CLS ${result.cls} · INP ${result.inpMs ?? '—'} ms (${result.inpStatus}, ${result.inputs} entradas)${action ? ` · ação "${action.label}": ${action.ms ?? '<16'} ms (${action.status})` : ''}`,
      );

      expect(result.lcpMs, `LCP de ${label}`).toBeGreaterThan(0);
      expect(result.lcpMs, `LCP de ${label}`).toBeLessThanOrEqual(budget.lcpMs);
      expect(result.cls, `CLS de ${label}`).toBeLessThanOrEqual(budget.cls);
      expect(result.inpStatus, `INP de ${label}: nenhuma entrada chegou à página`).not.toBe(
        'no-input',
      );
      expect(result.inpMs ?? Infinity, `INP de ${label}`).toBeLessThanOrEqual(budget.inpMs);
      if (action) {
        expect(action.status, `ação "${action.label}" sem entrada observada`).not.toBe('no-input');
        expect(action.hitTarget, `ação "${action.label}" não chegou a ${action.target}`).toBe(true);
        expect(action.ms ?? 0, `latência da ação "${action.label}"`).toBeLessThanOrEqual(
          budget.inpMs,
        );
      }
    });
  }
});

// O projeto chromium padrão não oferece adaptador. Mede também o botão com WebGPU
// ativo, sem substituir a medição da rota inteira nem o relatório por rota. O teto vale para a
// parte da página (espera e execução), que é o que o worker libera. A apresentação só é
// registrada: aqui a GPU é emulada na CPU e o tempo dela varia com a carga da máquina.
test('pausar 100 mil partículas em worker não espera a thread principal (#202)', async ({
  baseURL,
}) => {
  const browser = await chromium.launch({
    channel: 'chromium',
    args: PRESENTED_WEBGPU_ARGS,
  });
  try {
    const page = await browser.newPage({ baseURL, viewport: VIEWPORT });
    const budget = budgets.find(({ route }) => route === '/lab/vfx/')!;
    await page.addInitScript(installObservers);
    await page.goto(budget.route);
    await page.locator('.vp-stage').scrollIntoViewIfNeeded();
    await expect(page.locator('#vp-canvas')).toHaveAttribute('data-renderer', 'worker', {
      timeout: 10000,
    });
    await expect(page.locator('#vp-readout')).toContainText('fps · 100.000 partículas', {
      timeout: 10000,
    });
    const play = page.locator('#vp-play');
    await play.click();
    await expect(play).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await readVitals(page)).firstInput).not.toBeNull();
    const vitals = await readVitals(page);
    const blocked = Math.round(Math.max(0, ...vitals.events.map((event) => event.blocked)));
    console.log(
      `[web-vitals] Pausa de 100 mil partículas · página ${blocked} ms · com a apresentação em GPU de software ${inpOf(vitals).ms} ms`,
    );
    expect(blocked).toBeLessThanOrEqual(budget.inpMs);
  } finally {
    await browser.close();
  }
});
