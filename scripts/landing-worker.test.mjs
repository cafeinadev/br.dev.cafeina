import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../apps/landing/worker.ts';
import { collectPages } from './og-export.mjs';

const home = 'https://cafeina.dev.br/';
const html = readFileSync('apps/landing/index.html', 'utf8');
const env = {
  ASSETS: {
    fetch: async () =>
      new Response(html, { headers: { 'Content-Type': 'text/html', Vary: 'Accept-Encoding' } }),
  },
};

test('Pages preserva HTML, Vary e cache sem campanha e negocia Markdown em GET/HEAD', async () => {
  const base = await worker.fetch(new Request(home), env);
  assert.equal(await base.text(), html);
  assert.equal(base.headers.get('vary'), 'Accept-Encoding, Accept');
  assert.equal(base.headers.get('set-cookie'), null);
  for (const method of ['GET', 'HEAD']) {
    const result = await worker.fetch(
      new Request(home, { method, headers: { Accept: 'text/markdown' } }),
      {},
    );
    assert.equal(result.headers.get('content-type'), 'text/markdown; charset=utf-8');
    assert.equal(result.headers.get('vary'), 'Accept');
    assert.match(await result.text(), method === 'HEAD' ? /^$/ : /^# Cafeína Dev/);
  }
});

test('Pages personaliza o CTA, mantém a variante e isola respostas da campanha', async (t) => {
  const elements = {};
  class Rewriter {
    on(selector, handler) {
      const el = (elements[selector] = {
        setAttribute(k, v) {
          this[k] = v;
        },
        setInnerContent(text) {
          this.text = text;
        },
      });
      handler.element(el);
      return this;
    }
    transform(response) {
      return response;
    }
  }
  globalThis.HTMLRewriter = Rewriter;
  t.after(() => delete globalThis.HTMLRewriter);
  const response = await worker.fetch(
    new Request(home + '?utm_campaign=solar', { headers: { Cookie: 'cd_var=B' } }),
    env,
  );
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('set-cookie'), /^cd_var=B;.*HttpOnly/);
  assert.equal(elements.html['data-edge-variant'], 'B');
  assert.equal(elements['[data-edge-cta]'].href, 'https://lab.cafeina.dev.br/solar/?v=B&from=cta');
  assert.ok(html.includes('data-edge-case="solar"'));
});

test('JSON-LD publicado contém serviço, oferta, FAQ e etapas dos dois simuladores', () => {
  for (const page of collectPages().filter(({ slug }) =>
    ['landing', 'lab-commerce', 'lab-real-estate', 'lab-solar', 'lab-laje'].includes(slug),
  )) {
    const source = readFileSync(page.file, 'utf8');
    const nodes = [];
    const visit = (value) => {
      if (!value || typeof value !== 'object') return;
      if (value['@type']) nodes.push(value);
      Object.values(value).forEach(visit);
    };
    for (const [, json] of source.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g,
    ))
      visit(JSON.parse(json));
    const find = (type) => nodes.find((n) => n['@type'] === type);
    assert.ok(find('Service')?.name && find('Offer'), page.file);
    const question = find('FAQPage')?.mainEntity?.[0];
    assert.ok(question?.name && question.acceptedAnswer?.text, page.file);
    if (page.site !== 'landing') assert.match(find('Offer').description, /referência/);
    if (['lab-solar', 'lab-laje'].includes(page.slug)) {
      const steps = find('HowTo').step;
      assert.ok(
        steps.length >= 2 &&
          steps.every(
            (step, i) => step['@type'] === 'HowToStep' && step.position === i + 1 && step.text,
          ),
      );
    }
  }
});
