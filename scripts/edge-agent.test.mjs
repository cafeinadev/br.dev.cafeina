// Sprint 3.7 (#263, #264): Edge Personalization, Markdown Negotiation, Agent APIs, OpenAPI 3.1 & Schema.org.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import blueprint from '../creative/3d/blueprint.json' with { type: 'json' };
import { ORIENTATIONS, SOLAR_LIMITS } from '../apps/lab/solar-math.ts';
import {
  buildSchemaOrgTemplates,
  createMarkdownResponse,
  markdownForPath,
  wantsMarkdown,
} from '../apps/lab/worker/agent-negotiate.ts';
import {
  ALLOWED_VARIANTS,
  personalizeHtml,
  pickVariant,
  resolveCampaignCopy,
  sanitizeVariant,
  shouldPersonalize,
} from '../apps/lab/worker/edge-personalize.ts';
import worker from '../apps/lab/worker/index.ts';

const ORIGIN = 'https://lab.cafeina.dev.br';

test('wantsMarkdown interpreta Accept com rigor de quality-factor', () => {
  const req = (accept) =>
    new Request(`${ORIGIN}/lab/laje/`, accept === undefined ? {} : { headers: { Accept: accept } });

  assert.equal(wantsMarkdown(req('text/markdown')), true);
  assert.equal(wantsMarkdown(req('text/markdown; charset=utf-8')), true);
  assert.equal(wantsMarkdown(req('text/markdown;q=0.9, text/html;q=0.8')), true);
  assert.equal(wantsMarkdown(req('text/markdown, text/html')), true);
  assert.equal(wantsMarkdown(req('text/markdown;q=0, text/html;q=0.9')), false);
  assert.equal(wantsMarkdown(req('text/markdown;q=0')), false);
  assert.equal(wantsMarkdown(req('text/html;q=1.0, text/markdown;q=0.5')), false);
  assert.equal(wantsMarkdown(req('text/html, application/xhtml+xml')), false);
  assert.equal(wantsMarkdown(req('*/*')), false);
  assert.equal(wantsMarkdown(req(undefined)), false);
});

test('markdownForPath devolve conteúdo estruturado para as 6 rotas principais', () => {
  const required = [
    '/',
    '/lab/',
    '/lab/laje/',
    '/lab/solar/',
    '/lab/real-estate/',
    '/lab/commerce/',
  ];
  for (const path of required) {
    const md = markdownForPath(path);
    assert.ok(md && md.startsWith('# '), `markdown ausente para ${path}`);
    assert.match(md, /openapi\.json/);
    assert.match(md, /registry\.json/);
  }
  assert.equal(markdownForPath('/lab/laje'), markdownForPath('/lab/laje/'));
  assert.equal(markdownForPath('/rota-inexistente/'), null);

  const rootMd = markdownForPath('/');
  assert.match(rootMd, /Vaca Roxa/);
  assert.match(rootMd, /Mega Equipamentos/);
  assert.match(rootMd, /https:\/\/megaequip\.com\.br/);
  assert.match(rootMd, /#prototipador/);
  assert.match(rootMd, /Canvas 2D/);
  assert.match(rootMd, /PDF A4/);

  const res = createMarkdownResponse(markdownForPath('/lab/laje/'));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.equal(res.headers.get('Vary'), 'Accept');
  assert.equal(res.headers.get('Cache-Control'), 'public, max-age=300');

  const headRes = createMarkdownResponse(markdownForPath('/lab/laje/'), 'HEAD');
  assert.equal(headRes.body, null);
});

test('sanitizeVariant e pickVariant são determinísticos e sem PII', () => {
  assert.deepEqual([...ALLOWED_VARIANTS], ['A', 'B']);
  assert.equal(sanitizeVariant('A'), 'A');
  assert.equal(sanitizeVariant(' b '), 'B');
  assert.equal(sanitizeVariant('C'), '');
  assert.equal(sanitizeVariant(null), '');
  assert.equal(sanitizeVariant(123), '');
  assert.equal(sanitizeVariant('A; DROP'), '');

  const fixedDate = new Date('2026-12-30T12:00:00Z');
  // 1) Override explícito por query string vence cookie e cf-ray.
  assert.equal(
    pickVariant(
      new Request(`${ORIGIN}/lab/?v=b`, {
        headers: { Cookie: 'cd_var=A', 'cf-ray': '12345-REC' },
      }),
      fixedDate,
    ),
    'B',
  );
  // 2) Cookie existente vence cf-ray.
  assert.equal(
    pickVariant(
      new Request(`${ORIGIN}/lab/`, {
        headers: { Cookie: 'foo=1; cd_var=b; bar=2', 'cf-ray': '12345-REC' },
      }),
      fixedDate,
    ),
    'B',
  );
  // 3) O identificador da requisição não interfere no sorteio.
  const rayReq = () => new Request(`${ORIGIN}/lab/`, { headers: { 'cf-ray': '9a8b7c6d5e4f-REC' } });
  const v1 = pickVariant(rayReq(), fixedDate);
  const v2 = pickVariant(
    new Request(ORIGIN, { headers: { 'cf-ray': '9a8b7c6d5e4e-REC' } }),
    fixedDate,
  );
  assert.equal(v1, v2);
  assert.ok(v1 === 'A' || v1 === 'B');
  // 4) Bucket diário + User-Agent é determinístico.
  const uaReq = () => new Request(`${ORIGIN}/lab/`, { headers: { 'user-agent': 'TestAgent/1.0' } });
  assert.equal(pickVariant(uaReq(), fixedDate), pickVariant(uaReq(), fixedDate));
  // 5) Fallback sem sinais é 'A'.
  assert.equal(pickVariant(new Request(`${ORIGIN}/lab/`), fixedDate), 'A');
});

test('resolveCampaignCopy adapta setor e cidade opcional com sanitização', () => {
  const construcao = resolveCampaignCopy(new URL(`${ORIGIN}/lab/?setor=construcao`), 'Recife');
  assert.equal(construcao.sector, 'construcao');
  assert.match(construcao.headline, /laje/i);
  assert.equal(construcao.regionalNote, 'Atendimento e referência técnica para Recife.');

  const imob = resolveCampaignCopy(
    new URL(`${ORIGIN}/lab/?utm_campaign=lancamento_imobiliario_bv`),
  );
  assert.equal(imob.sector, 'imobiliario');
  assert.equal(imob.regionalNote, null);

  const solar = resolveCampaignCopy(
    new URL(`${ORIGIN}/lab/?utm_campaign=fotovoltaico_q1`),
    '  Caruaru <script>  ',
  );
  assert.equal(solar.sector, 'solar');
  assert.doesNotMatch(solar.regionalNote ?? '', /[<>]/);
  assert.match(solar.regionalNote ?? '', /Caruaru/);

  const fallback = resolveCampaignCopy(new URL(`${ORIGIN}/lab/`));
  assert.equal(fallback.sector, 'default');
  assert.equal(fallback.regionalNote, null);

  assert.equal(shouldPersonalize(new URL(`${ORIGIN}/lab/`)), false);
  assert.equal(shouldPersonalize(new URL(`${ORIGIN}/lab/?utm_campaign=x`)), true);
  assert.equal(shouldPersonalize(new URL(`${ORIGIN}/lab/?setor=solar`)), true);
  assert.equal(shouldPersonalize(new URL(`${ORIGIN}/lab/?v=a`)), true);
});

test('personalizeHtml preserva resposta não-HTML e sem HTMLRewriter, e reescreve com HTMLRewriter', () => {
  const copy = resolveCampaignCopy(new URL(`${ORIGIN}/lab/?setor=solar`), 'Recife');

  // Não-HTML permanece intacto mesmo se HTMLRewriter existir.
  const jsonRes = new Response('{"ok":true}', {
    headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(personalizeHtml(jsonRes, copy, 'B'), jsonRes);

  // Sem HTMLRewriter global, devolve resposta original intacta.
  const prev = globalThis.HTMLRewriter;
  delete globalThis.HTMLRewriter;
  try {
    const htmlRes = new Response('<html><h1 data-edge-headline>Orig</h1></html>', {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
    assert.equal(personalizeHtml(htmlRes, copy, 'B'), htmlRes);

    // Com mock de HTMLRewriter, registra seletores, variantes e cabeçalho Vary.
    const ops = [];
    globalThis.HTMLRewriter = class MockRewriter {
      on(selector, handler) {
        ops.push({ selector, handler });
        return this;
      }
      transform(response) {
        for (const { selector, handler } of ops) {
          const attrs = {};
          const el = {
            setAttribute(name, value) {
              attrs[name] = value;
              return el;
            },
            setInnerContent(text, options) {
              attrs._text = text;
              attrs._html = options?.html;
              return el;
            },
          };
          handler.element(el);
          ops.find((item) => item.selector === selector).result = attrs;
        }
        return response;
      }
    };

    const rewritten = personalizeHtml(
      new Response('<html></html>', {
        headers: { 'Content-Type': 'text/html; charset=utf-8', Vary: 'Accept-Encoding' },
      }),
      copy,
      'B',
    );
    assert.equal(rewritten.headers.get('Vary'), 'Accept-Encoding, Accept, Cookie');
    assert.equal(rewritten.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(
      ops.find((o) => o.selector === '[data-edge-cta]').result.href,
      ORIGIN + '/solar/?v=B&from=cta',
    );
    assert.ok(
      'data-edge-featured' in ops.find((o) => o.selector === '[data-edge-case="solar"]').result,
    );
    assert.deepEqual(ops.find((o) => o.selector === 'html').result, {
      'data-edge-variant': 'B',
      'data-edge-sector': 'solar',
    });
    assert.equal(
      ops.find((o) => o.selector === '[data-edge-headline]').result._text,
      copy.headlineB,
    );
    assert.equal(ops.find((o) => o.selector === '[data-edge-headline]').result._html, false);
    assert.equal(ops.find((o) => o.selector === '[data-edge-cta]').result._text, copy.ctaLabelB);
    assert.match(ops.find((o) => o.selector === '[data-edge-kicker]').result._text, /Recife/);
  } finally {
    if (prev === undefined) delete globalThis.HTMLRewriter;
    else globalThis.HTMLRewriter = prev;
  }
});

test('worker negocia Markdown e expõe APIs stateless /api/agent/laje e /api/agent/solar', async () => {
  // Accept: text/markdown em rota suportada.
  const mdRes = await worker.fetch(
    new Request(`${ORIGIN}/lab/laje/`, { headers: { Accept: 'text/markdown' } }),
    {},
  );
  assert.equal(mdRes.status, 200);
  assert.equal(mdRes.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
  assert.match(await mdRes.text(), /Laje em camadas/);

  // OPTIONS CORS preflight.
  const optRes = await worker.fetch(
    new Request(`${ORIGIN}/api/agent/laje`, { method: 'OPTIONS' }),
    {},
  );
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('Access-Control-Allow-Origin'), '*');

  // Método incorreto.
  const getRes = await worker.fetch(new Request(`${ORIGIN}/api/agent/solar`), {});
  assert.equal(getRes.status, 405);

  // POST /api/agent/laje válido.
  const lajeRes = await worker.fetch(
    new Request(`${ORIGIN}/api/agent/laje`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ span: 4, width: 3, height: 12, filling: 'ceramica' }),
    }),
    {},
  );
  assert.equal(lajeRes.status, 200);
  const lajeJson = await lajeRes.json();
  assert.equal(lajeJson.technical.area, 12);
  assert.ok(lajeJson.quote.totalBrl > 0);
  assert.match(lajeJson.shareUrl, /^https:\/\/lab\.cafeina\.dev\.br\/laje\/\?/);
  assert.match(lajeJson.disclaimer, /demonstrativa/i);

  // POST /api/agent/laje fora do limite.
  const lajeBad = await worker.fetch(
    new Request(`${ORIGIN}/api/agent/laje`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ span: 12, width: 3 }),
    }),
    {},
  );
  assert.equal(lajeBad.status, 400);

  // POST /api/agent/solar válido.
  const solarRes = await worker.fetch(
    new Request(`${ORIGIN}/api/agent/solar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ billBrl: 850, orientation: 'norte', roofWidth: 9, roofLength: 7 }),
    }),
    {},
  );
  assert.equal(solarRes.status, 200);
  const solarJson = await solarRes.json();
  assert.ok(solarJson.sizing.modules > 0);
  assert.ok(solarJson.sizing.kwp > 0);
  assert.equal(solarJson.months.length, 12);
  assert.match(solarJson.shareUrl, /^https:\/\/lab\.cafeina\.dev\.br\/solar\/\?/);

  // POST /api/agent/solar inválido.
  const solarBad = await worker.fetch(
    new Request(`${ORIGIN}/api/agent/solar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ billBrl: 50 }),
    }),
    {},
  );
  assert.equal(solarBad.status, 400);

  // GET /openapi.json delega para env.ASSETS.
  const openApiRes = await worker.fetch(new Request(`${ORIGIN}/openapi.json`), {
    ASSETS: {
      fetch: async () =>
        new Response('{"openapi":"3.1.0"}', {
          headers: { 'Content-Type': 'application/json' },
        }),
    },
  });
  assert.equal(openApiRes.status, 200);
});

test('public/openapi.json é OpenAPI 3.1 válido e espelha limites de blueprint e solar-math', () => {
  const spec = JSON.parse(readFileSync('public/openapi.json', 'utf8'));
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.info?.title && spec.info?.version);
  assert.equal(spec.paths['/api/agent/laje'].post.operationId, 'estimateLaje');
  assert.equal(spec.paths['/api/agent/solar'].post.operationId, 'estimateSolar');
  assert.equal(spec.paths['/brand/registry.json'].get.operationId, 'getBrandRegistry');

  // Limites da laje idênticos ao blueprint.json.
  const lajeProps = spec.components.schemas.LajeRequest.properties;
  assert.equal(lajeProps.span.minimum, blueprint.laje.limites.vao[0] / 100);
  assert.equal(lajeProps.span.maximum, blueprint.laje.limites.vao[1] / 100);
  assert.equal(lajeProps.width.minimum, blueprint.laje.limites.largura[0] / 100);
  assert.equal(lajeProps.width.maximum, blueprint.laje.limites.largura[1] / 100);
  assert.deepEqual(
    lajeProps.height.enum,
    blueprint.laje.alturas.map((h) => h.total),
  );
  assert.deepEqual(lajeProps.filling.enum, Object.keys(blueprint.laje.enchimentos));

  // Limites solares idênticos ao SOLAR_LIMITS e ORIENTATIONS de solar-math.ts.
  const solarProps = spec.components.schemas.SolarRequest.properties;
  assert.equal(solarProps.billBrl.minimum, SOLAR_LIMITS.billBrl[0]);
  assert.equal(solarProps.billBrl.maximum, SOLAR_LIMITS.billBrl[1]);
  assert.equal(solarProps.tariffBrl.minimum, SOLAR_LIMITS.tariffBrl[0]);
  assert.equal(solarProps.tariffBrl.maximum, SOLAR_LIMITS.tariffBrl[1]);
  assert.equal(solarProps.tiltDeg.minimum, SOLAR_LIMITS.tiltDeg[0]);
  assert.equal(solarProps.tiltDeg.maximum, SOLAR_LIMITS.tiltDeg[1]);
  assert.equal(solarProps.roofWidth.minimum, SOLAR_LIMITS.roofWidth[0]);
  assert.equal(solarProps.roofWidth.maximum, SOLAR_LIMITS.roofWidth[1]);
  assert.equal(solarProps.roofLength.minimum, SOLAR_LIMITS.roofLength[0]);
  assert.equal(solarProps.roofLength.maximum, SOLAR_LIMITS.roofLength[1]);
  assert.equal(solarProps.hsp.minimum, SOLAR_LIMITS.hsp[0]);
  assert.equal(solarProps.hsp.maximum, SOLAR_LIMITS.hsp[1]);
  assert.deepEqual(solarProps.orientation.enum, Object.keys(ORIENTATIONS));

  // ChatGPT Business setup.
  assert.ok(spec['x-chatgpt-business']?.importUrl);
  assert.ok(Array.isArray(spec['x-chatgpt-business']?.setupSteps));
  assert.ok(spec['x-chatgpt-business'].setupSteps.length >= 3);

  // Landing 4.0 prototyper metadata.
  assert.equal(spec['x-landing-prototyper']?.featuredCase?.url, 'https://megaequip.com.br');
  assert.match(spec['x-landing-prototyper']?.url ?? '', /#prototipador/);
  assert.match(spec.info.description, /Mega Equipamentos/);

  // Templates Schema.org em openapi.json batem com o helper.
  const templates = buildSchemaOrgTemplates();
  assert.deepEqual(spec['x-schema-org-templates'], templates);
});

test('buildSchemaOrgTemplates gera JSON-LD válido para Service, Offer, FAQPage e HowTo', () => {
  const templates = buildSchemaOrgTemplates();
  for (const type of ['Service', 'Offer', 'FAQPage', 'HowTo']) {
    const doc = templates[type];
    assert.ok(doc, `template ausente: ${type}`);
    assert.equal(doc['@context'], 'https://schema.org');
    assert.equal(doc['@type'], type);
  }
  assert.equal(templates.Offer.priceCurrency, 'BRL');
  assert.ok(templates.FAQPage.mainEntity.length >= 2);
  assert.ok(templates.HowTo.step.length >= 3);
});

test('domínio independente negocia as verticais e separa caches por Accept', async () => {
  const api = JSON.parse(readFileSync('public/openapi.json', 'utf8'));
  const env = {
    ASSETS: {
      fetch: () =>
        new Response('<html>original</html>', {
          headers: { Vary: 'Accept-Encoding', 'Content-Type': 'text/html' },
        }),
    },
  };
  for (const path of api['x-chatgpt-business'].contentNegotiation.supportedPaths) {
    const request = new Request(ORIGIN + path);
    const response = await worker.fetch(request, env);
    assert.equal(response.headers.get('Vary'), 'Accept-Encoding, Accept');
    assert.equal(await response.text(), '<html>original</html>');
    const md = await worker.fetch(
      new Request(request, { headers: { Accept: 'text/markdown' } }),
      env,
    );
    assert.equal(await md.text(), markdownForPath('/lab' + path));
    assert.equal(md.headers.get('Vary'), 'Accept');
  }
});

test('MCP negocia HTTP, expõe as entradas do OpenAPI e calcula sem sessão', async () => {
  const api = JSON.parse(readFileSync('public/openapi.json', 'utf8'));
  const { url, protocolVersion, tools } = api['x-chatgpt-business'].mcp;
  const rpc = (method, params, headers = {}, id = 1) =>
    worker.fetch(
      new Request(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      }),
      {},
    );
  assert.equal((await rpc('initialize', { protocolVersion })).status, 200);
  assert.equal((await rpc('initialize', {}, { Origin: 'https://outro.example' })).status, 403);
  assert.equal((await rpc('ping', {}, { 'MCP-Protocol-Version': 'unknown' })).status, 400);
  assert.equal((await worker.fetch(new Request(url), {})).status, 405);
  const notification = await worker.fetch(
    new Request(url, {
      method: 'POST',
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    }),
    {},
  );
  assert.equal(notification.status, 202);
  const list = await (await rpc('tools/list')).json();
  assert.deepEqual(
    list.result.tools.map((t) => t.name),
    tools,
  );
  for (const [name, parameters, kind] of [
    ['estimateLaje', { span: 4, width: 5 }, 'Laje'],
    ['estimateSolar', { billBrl: 700 }, 'Solar'],
  ]) {
    assert.deepEqual(
      list.result.tools.find((t) => t.name === name).inputSchema,
      api.components.schemas[kind + 'Request'],
    );
    const response = await (await rpc('tools/call', { name, arguments: parameters })).json();
    assert.equal(response.result.isError, false);
    const quote = JSON.parse(response.result.content[0].text);
    assert.ok(quote.shareUrl.startsWith(ORIGIN + '/' + kind.toLowerCase() + '/?'));
    assert.equal(quote.openapiUrl, api['x-chatgpt-business'].importUrl);
    const invalid = await (
      await rpc('tools/call', { name, arguments: { ...parameters, unknown: true } })
    ).json();
    assert.equal(invalid.result.isError, true);
  }
  assert.equal((await rpc('ping', { padding: 'á'.repeat(2100) })).status, 413);
});
