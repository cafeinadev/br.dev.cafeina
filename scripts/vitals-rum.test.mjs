// Métricas de campo (#207): contrato do Worker, consultas e seção do Engineering.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import worker, { toDataPoint } from '../apps/lab/worker/index.ts';
import { buildQueries, MIN_VISITS, renderBlock, renderText, summarize } from './vitals-rum.mjs';

const ORIGIN = 'https://lab.cafeina.dev.br';
const visit = {
  app: 'creative-lab',
  route: '/vfx/',
  viewport: 'mobile',
  lcp: 1240,
  cls: 0.012,
  inp: 48,
  inpStatus: 'measured',
  reducedMotion: false,
  gpu: 'WebGL2',
  reason: 'no-api',
};
const body = (extra) => JSON.stringify({ ...visit, ...extra });

async function send(text, { path = '/_vitals', method = 'POST', headers = {} } = {}) {
  const points = [];
  const response = await worker.fetch(
    new Request(ORIGIN + path, {
      method,
      headers: { Origin: ORIGIN, 'Content-Length': String(text?.length ?? 0), ...headers },
      body: text,
    }),
    { VITALS: { writeDataPoint: (point) => points.push(point) } },
  );
  return { status: response.status, points };
}

test('uma visita válida vira um ponto só com valores de listas fechadas', async () => {
  const { status, points } = await send(body());
  assert.equal(status, 204);
  assert.deepEqual(points, [
    {
      indexes: ['creative-lab /vfx/'],
      blobs: ['creative-lab', '/vfx/', 'mobile', 'measured', 'WebGL2', 'no-api', 'full', ''],
      doubles: [1240, 0.012, 48, 0, 1, 0],
    },
  ]);
  assert.ok(body().length <= 260, `${body().length} B`);
});

test('métrica ausente é gravada como -1, nunca como zero', () => {
  const point = toDataPoint(body({ lcp: null, cls: null, inp: null, inpStatus: 'no-input' }));
  assert.deepEqual(point.doubles, [-1, -1, -1, 0, 1, 0]);
});

test('o que foge do contrato é recusado sem gravar', async () => {
  for (const text of [
    'x',
    'null',
    '[]',
    body({ route: '/nada/' }),
    body({ app: 'outro' }),
    body({ viewport: '390x844' }),
    body({ gpu: 'Apple M4' }),
    body({ reason: 'mensagem do driver' }),
    body({ lcp: -5 }),
    body({ cls: '0' }),
    body({ inp: null }),
    body({ inpStatus: 'no-input' }),
  ]) {
    const { status, points } = await send(text);
    assert.equal(status, 400, text);
    assert.deepEqual(points, []);
  }
});

test('outra origem, corpo grande e pedido de privacidade não gravam', async () => {
  for (const [expected, options] of [
    [403, { headers: { Origin: 'https://exemplo.com' } }],
    [413, { headers: { 'Content-Length': '4096' } }],
    [204, { headers: { DNT: '1' } }],
    [204, { headers: { 'Sec-GPC': '1' } }],
    [404, { path: '/nada' }],
  ]) {
    const { status, points } = await send(body(), options);
    assert.equal(status, expected);
    assert.deepEqual(points, []);
  }
  assert.equal((await send(undefined, { method: 'GET' })).status, 405);
  // Sem o binding a resposta continua normal.
  const request = new Request(ORIGIN + '/_vitals', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Length': '200' },
    body: body(),
  });
  assert.equal((await worker.fetch(request, {})).status, 204);
});

test('campanhas, agentes e métrica passam antes dos arquivos estáticos', () => {
  const config = readFileSync('apps/lab/wrangler.jsonc', 'utf8');
  const paths = JSON.parse(config.match(/"run_worker_first": (\[[^\]]+\])/)[1]);
  const api = JSON.parse(readFileSync('public/openapi.json', 'utf8'));
  for (const path of [
    '/_vitals',
    '/api/agent/*',
    ...api['x-chatgpt-business'].contentNegotiation.supportedPaths,
  ])
    assert.ok(paths.includes(path), path);
  assert.match(config, /"binding": "ASSETS"/);
  assert.match(config, /"binding": "VITALS"/);
});

test('as consultas corrigem a amostragem e ignoram métrica não medida', () => {
  const queries = buildQueries('cafeina_field_vitals', 28);
  assert.match(
    queries['route.inp'],
    /quantileExactWeighted\(0\.75\)\(double3, _sample_interval\).*INTERVAL '28' DAY.*double3 >= 0 GROUP BY route, viewport/,
  );
  assert.throws(() => buildQueries('cafeina_field_vitals', 91));
  assert.throws(() => buildQueries('cafeina_field_vitals', NaN));
  assert.throws(() => buildQueries('a; DROP', 7));
});

const rows = () => {
  const metric = (p75, visits = '40') => [{ viewport: 'mobile', visits, p75 }];
  const onRoute = (list) => list.map((row) => ({ route: '/vfx/', ...row }));
  const visits = [{ viewport: 'mobile', visits: '40' }];
  return {
    'total.visits': visits,
    'total.lcp': metric(1840),
    'total.cls': metric(0.0124),
    'total.inp': metric(96, String(MIN_VISITS - 1)),
    'route.visits': [
      ...onRoute(visits),
      { route: '/film/', viewport: 'desktop', visits: String(MIN_VISITS - 1) },
    ],
    'route.lcp': onRoute(metric(1840)),
    'route.cls': onRoute(metric(0.0124)),
    'route.inp': [],
    status: [{ status: 'no-input', visits: '21' }],
    gpu: [
      { backend: 'none', reason: '', visits: '19' },
      { backend: 'WebGPU', reason: '', visits: '30' },
      { backend: 'WebGL2', reason: 'no-api', visits: '10' },
    ],
    motion: [
      { motion: 'full', visits: '55' },
      { motion: 'reduce', visits: '4' },
    ],
  };
};
const options = { days: 28, generatedAt: '2027-01-15T12:00:00Z', routes: ['/', '/film/', '/vfx/'] };

test('grupos pequenos ficam de fora e a GPU conta só quem abriu uma cena', () => {
  const summary = summarize(rows(), options);
  assert.equal(summary.kind, 'field');
  assert.equal(summary.visits, 59);
  assert.equal(summary.total[0].inpMs, null);
  assert.deepEqual(
    summary.routes.map(({ route }) => route),
    ['/vfx/'],
  );
  assert.equal(summary.gpu.visits, 40);
  const html = renderBlock(summary);
  assert.match(html, /<td>celular<\/td><td>40<\/td><td>1,84 s<\/td><td>0,012<\/td><td>—<\/td>/);
  assert.match(html, /WebGPU: 75,0%; WebGL2 \(navegador sem WebGPU\): 25,0%/);
  assert.match(renderText(summary), /59 visitas em 28 dias/);
});

test('sem dados, a seção diz que ainda não há visitas suficientes', () => {
  assert.match(renderBlock(null), /Ainda não há visitas suficientes/);
  const empty = Object.fromEntries(Object.keys(rows()).map((key) => [key, []]));
  assert.match(renderBlock(summarize(empty, options)), /Ainda não há visitas suficientes/);
});

test('variante, chegada pelo CTA, cena e PDF são dimensões fechadas da visita', () => {
  const point = toDataPoint(body({ variant: 'B', cta: true, pdf: true }));
  assert.equal(point.blobs[7], 'B');
  assert.deepEqual(point.doubles.slice(3), [1, 1, 1]);
  for (const invalid of [
    { variant: 'A;DROP' },
    { variant: ' b ' },
    { variant: 1 },
    { cta: '1' },
    { pdf: 'cliente' },
  ]) {
    assert.equal(toDataPoint(body(invalid)), null);
  }
  assert.match(
    buildQueries('cafeina_field_vitals', 28).variants,
    /blob8 IN \('A','B'\) GROUP BY variant/,
  );
});
