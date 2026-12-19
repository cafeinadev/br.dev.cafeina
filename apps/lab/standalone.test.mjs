import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { preview } from 'vite';
import { loadRoutes } from '../../scripts/routes.mjs';

test('Lab independente serve todos os estúdios e links na raiz', async (t) => {
  const dist = resolve(import.meta.dirname, '../../dist/creative-lab');
  const server = await preview({
    configFile: false,
    appType: 'mpa',
    build: { outDir: dist },
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const context = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 320, height: 768 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  const sitemap = readFileSync(resolve(dist, 'sitemap.xml'), 'utf8');
  const routes = loadRoutes(resolve(import.meta.dirname, '../..')).apps['creative-lab'].routes.map(
    (route) => route.path,
  );
  assert.ok(routes.includes('/'));
  for (const route of routes) {
    const url = 'https://lab.cafeina.dev.br' + route;
    assert.ok(sitemap.includes('<loc>' + url + '</loc>'), route);
    const response = await page.goto(origin + route);
    assert.equal(response.status(), 200, route);
    assert.equal(await page.locator('meta[property="og:url"]').getAttribute('content'), url);
    const links = await page.locator('a[href]').evaluateAll((nodes) => nodes.map((a) => a.href));
    for (const link of links) {
      const target = new URL(link);
      if (target.origin === origin && target.pathname.endsWith('/'))
        assert.ok(routes.includes(target.pathname), link);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320, route);
    const result = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    for (const violation of result.violations) {
      errors.push(
        [route, violation.id, violation.nodes.map((node) => node.target.join(' ')).join(', ')].join(
          ' ',
        ),
      );
    }
  }
  assert.deepEqual(errors, []);
});
