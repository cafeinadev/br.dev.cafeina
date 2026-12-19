import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { readBudgets } from '../scripts/export-registry.mjs';
import { loadRoutes } from '../scripts/routes.mjs';

/**
 * Web Vitals de laboratório (2.9 / #53): LCP, CLS e INP medidos com PerformanceObserver,
 * sem dependências, em toda rota do routes.json. Os limites vêm desse manifesto (#116) e
 * cada medição vai para test-results/web-vitals/ (relatório em npm run vitals:report).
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
const budgets = readBudgets(process.cwd()).webVitals.routes as Budget[];

/** Coletores instalados antes de qualquer script da página. */
function installObservers() {
  const vitals = { lcp: 0, cls: 0, inp: 0, interactions: 0 };
  (window as unknown as { __vitals: typeof vitals }).__vitals = vitals;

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
    for (const entry of list.getEntries() as (PerformanceEntry & { interactionId: number })[]) {
      if (!entry.interactionId) continue;
      byInteraction.set(
        entry.interactionId,
        Math.max(byInteraction.get(entry.interactionId) ?? 0, entry.duration),
      );
      vitals.interactions = byInteraction.size;
      vitals.inp = Math.max(...byInteraction.values());
    }
  }).observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
}

async function nextRenderingUpdate(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test.describe('Web Vitals de laboratório (#53)', () => {
  test('cada rota do routes.json tem orçamento, uma única vez', () => {
    const keys = budgets.map(({ app, route }) => `${app} ${route}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(loadRoutes().routes.length);
  });

  for (const budget of budgets) {
    const label = `${budget.app} ${budget.route}`;
    test(`${label}: LCP ≤ ${budget.lcpMs} ms, CLS ≤ ${budget.cls}, INP ≤ ${budget.inpMs} ms`, async ({
      browser,
    }) => {
      test.setTimeout(60_000);
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

      const vitals = await page.evaluate(
        () =>
          (
            window as unknown as {
              __vitals: { lcp: number; cls: number; inp: number; interactions: number };
            }
          ).__vitals,
      );
      await context.close();

      const result = {
        app: budget.app,
        route: budget.route,
        lcpMs: Math.round(vitals.lcp),
        cls: Math.round(vitals.cls * 1000) / 1000,
        inpMs: Math.round(vitals.inp),
        interactions: vitals.interactions,
        budget: { lcpMs: budget.lcpMs, cls: budget.cls, inpMs: budget.inpMs },
      };
      mkdirSync(REPORT_DIR, { recursive: true });
      const slug = `${budget.app}${budget.route.replace(/\/$/, '').replace(/\//g, '-')}`;
      writeFileSync(`${REPORT_DIR}/${slug}.json`, `${JSON.stringify(result, null, 2)}\n`);
      console.log(
        `[web-vitals] ${label} · LCP ${result.lcpMs} ms · CLS ${result.cls} · INP ${result.inpMs} ms`,
      );

      expect(result.lcpMs, `LCP de ${label}`).toBeGreaterThan(0);
      expect(result.lcpMs, `LCP de ${label}`).toBeLessThanOrEqual(budget.lcpMs);
      expect(result.cls, `CLS de ${label}`).toBeLessThanOrEqual(budget.cls);
      expect(result.inpMs, `INP de ${label}`).toBeLessThanOrEqual(budget.inpMs);
    });
  }
});
