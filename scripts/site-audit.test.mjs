// site:audit (#123): monta um dist/ mínimo numa pasta temporária, com a forma dos builds reais, e
// confere cada classe de achado: erro local, redirecionamento no caminho, capa trocada, cache
// imutável sem hash, órfão, exceção documentada e link externo (quebrado ou transitório).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { loadRoutes } from './routes.mjs';
import { labSpeculationRules } from './speculation.mjs';
import {
  audit,
  checkExternal,
  configErrors,
  cssUrls,
  headersFor,
  htmlRefs,
  jsRefs,
  localErrors,
  parseHeaders,
} from './site-audit.mjs';

const temp = mkdtempSync(join(tmpdir(), 'site-audit-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const HEADERS = readFileSync(resolve(import.meta.dirname, '../public/_headers'), 'utf8');

function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const cover = (bytes) => `${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}`;

const baseConfig = () => ({
  exceptions: [],
  orphans: [],
  dynamic: [],
  requiredLinks: [
    {
      site: 'landing',
      page: '/',
      href: 'https://lab.cafeina.dev.br/film/#cinematography-studio',
      reason: 'direto ao filme',
    },
  ],
});

/** Landing, Design System e Lab (este na montagem de integração, sob /lab/). */
function fixture(name, { landingLinks = '', labDist = 'integration' } = {}) {
  const root = join(temp, name);
  const landingCover = 'capa da landing';
  const labCover = 'capa do lab';
  write(root, `landing/brand/og/landing.${cover(landingCover)}.jpg`, landingCover);
  write(root, `landing/brand/og/lab.${cover(labCover)}.jpg`, labCover);
  write(root, 'landing/brand/foto-528.webp', 'webp');
  write(root, 'landing/brand/foto-960.webp', 'webp');
  write(root, 'landing/brand/fonts/marca.woff2', 'woff2');
  write(root, 'landing/brand/sobra.webp', 'ninguém cita');
  write(
    root,
    'landing/assets/index-AbCdEf12.css',
    'body{background:url(/brand/fonts/marca.woff2)}',
  );
  write(root, 'landing/_headers', HEADERS);
  write(
    root,
    'landing/index.html',
    `<!doctype html><html><head>
<link rel="stylesheet" href="/assets/index-AbCdEf12.css">
<meta property="og:image" content="https://cafeina.dev.br/brand/og/landing.${cover(landingCover)}.jpg" />
<meta name="twitter:image" content="https://cafeina.dev.br/brand/og/landing.${cover(landingCover)}.jpg" />
</head><body id="topo">
<a href="#topo">Topo</a>
<img src="/brand/foto-528.webp" srcset="/brand/foto-528.webp 528w, /brand/foto-960.webp 960w" alt="">
<a href="https://lab.cafeina.dev.br/film/#cinematography-studio">Filme</a>
<a href="https://design-system.cafeina.dev.br/">DS</a>
<a href="https://exemplo.com.br/">Cliente</a>
<a href="mailto:oi@cafeina.dev.br">E-mail</a>
${landingLinks}
</body></html>`,
  );

  write(root, 'design-system/_headers', HEADERS);
  write(
    root,
    'design-system/_redirects',
    '/lab https://lab.cafeina.dev.br/ 301\n/lab/* https://lab.cafeina.dev.br/:splat 301\n',
  );
  write(
    root,
    'design-system/index.html',
    '<!doctype html><script type="module" src="/assets/index-Zz9Yy8Xx.js"></script><a href="/engineering/">Eng</a>',
  );
  write(
    root,
    'design-system/assets/index-Zz9Yy8Xx.js',
    'const m=()=>import("./lazy-Qq1Ww2Ee.js");const u=new URL(`/assets/modelo-Mm3Nn4Bb.glb`,``+import.meta.url);',
  );
  write(root, 'design-system/assets/lazy-Qq1Ww2Ee.js', 'fetch("/brand/dados.json")');
  write(root, 'design-system/assets/modelo-Mm3Nn4Bb.glb', 'glb');
  write(root, 'design-system/brand/dados.json', '{}');
  write(root, 'design-system/engineering/index.html', '<!doctype html><a href="/">DS</a>');

  const labPrefix = labDist === 'integration' ? 'integration/lab' : 'creative-lab';
  write(root, `${labPrefix.split('/')[0]}/index.html`, '<!doctype html><p>raiz</p>');
  write(root, `${labPrefix}/index.html`, '<!doctype html><section id="cinematography-studio">');
  write(
    root,
    `${labPrefix}/film/index.html`,
    '<!doctype html><section id="cinematography-studio"></section>',
  );
  return root;
}

const run = (root, config = baseConfig(), siteIds = ['landing', 'design-system']) =>
  audit({ distRoot: root, config, siteIds });

test('o build coerente passa: srcset, CSS, chunks, modelo, âncoras e caminho direto ao filme', () => {
  const report = run(fixture('ok'));
  assert.deepEqual(localErrors(report), []);
  assert.equal(report.sites.landing.routes['/'].links, 10);
  assert.deepEqual(Object.keys(report.external), ['https://exemplo.com.br/']);
  assert.deepEqual(
    report.orphans.map((o) => o.path),
    ['/brand/og/lab.' + cover('capa do lab') + '.jpg', '/brand/sobra.webp'],
  );
});

test('link que para no Hub ou passa por redirecionamento é erro local, com a rota de origem', () => {
  const root = fixture('desvio', {
    landingLinks: [
      '<a href="https://design-system.cafeina.dev.br/lab/film/">Filme pelo DS</a>',
      '<a href="https://lab.cafeina.dev.br/film">Sem barra</a>',
    ].join('\n'),
  });
  // Sem o link direto exigido: a landing só aponta para o Hub.
  const html = readFileSync(join(root, 'landing/index.html'), 'utf8').replace(
    'https://lab.cafeina.dev.br/film/#cinematography-studio',
    'https://lab.cafeina.dev.br/#cinematography-studio',
  );
  writeFileSync(join(root, 'landing/index.html'), html);
  const errors = localErrors(run(root)).join('\n');
  assert.match(
    errors,
    /landing:\/: href https:\/\/design-system\.cafeina\.dev\.br\/lab\/film\/: passa por 1 redirecionamento\(s\) \(301 → https:\/\/lab\.cafeina\.dev\.br\/film\/\)/,
  );
  assert.match(
    errors,
    /href https:\/\/lab\.cafeina\.dev\.br\/film: passa por 1 redirecionamento\(s\) \(308/,
  );
  assert.match(
    errors,
    /landing:\/ não liga direto para https:\/\/lab\.cafeina\.dev\.br\/film\/#cinematography-studio/,
  );
});

test('arquivo ausente, âncora inexistente, srcset e url() quebrados e chunk sumido', () => {
  const root = fixture('quebrado', {
    landingLinks: [
      '<a href="#nao-existe">x</a>',
      '<a href="https://lab.cafeina.dev.br/film/#outra">x</a>',
      '<img src="/brand/foto-528.webp" srcset="/brand/foto-1344.webp 1344w" alt="">',
    ].join('\n'),
  });
  write(
    root,
    'landing/assets/index-AbCdEf12.css',
    'body{background:url("/brand/fonts/sumiu.woff2")}',
  );
  rmSync(join(root, 'design-system/assets/lazy-Qq1Ww2Ee.js'));
  const errors = localErrors(run(root)).join('\n');
  assert.match(
    errors,
    /landing:\/: href #nao-existe: âncora #nao-existe inexistente em index\.html/,
  );
  assert.match(errors, /âncora #outra inexistente em lab\/film\/index\.html/);
  assert.match(errors, /srcset \/brand\/foto-1344\.webp: arquivo ou página inexistente/);
  assert.match(errors, /\/brand\/fonts\/sumiu\.woff2 ausente no build/);
  assert.match(errors, /\.\/lazy-Qq1Ww2Ee\.js ausente no build/);
});

test('capa OG trocada por outra de mesmas dimensões e cache imutável sem hash são recusados', () => {
  const root = fixture('capa');
  const name = `landing/brand/og/landing.${cover('capa da landing')}.jpg`;
  writeFileSync(join(root, name), 'capa do lab');
  write(root, 'landing/brand/og/antiga.jpg', 'sem hash');
  const errors = localErrors(run(root)).join('\n');
  assert.match(
    errors,
    /capa https:\/\/cafeina\.dev\.br\/brand\/og\/landing\.[0-9a-f]{10}\.jpg: o nome não traz o hash/,
  );
  assert.match(
    errors,
    /landing\/_headers: cache imutável em arquivo sem hash no nome: .*\/brand\/og\/antiga\.jpg/,
  );
});

test('as regras de _headers se somam e o "!" remove o valor anterior', () => {
  const rules = parseHeaders(HEADERS);
  assert.match(headersFor(rules, '/assets/index-AbCdEf12.js').get('cache-control'), /immutable/);
  assert.match(
    headersFor(rules, '/brand/og/lab.0123456789.jpg').get('cache-control'),
    /^public, max-age=31536000, immutable$/,
  );
  assert.match(headersFor(rules, '/brand/foto.webp').get('cache-control'), /must-revalidate/);
  assert.equal(
    headersFor(rules, '/brand/og/manifest.json').get('cache-control'),
    'public, max-age=300, must-revalidate',
  );
  assert.equal(headersFor(rules, '/').get('x-content-type-options'), 'nosniff');
});

test('exceções documentadas silenciam um achado; sem motivo, o arquivo de configuração é recusado', () => {
  const root = fixture('excecao', { landingLinks: '<a href="/rascunho/">x</a>' });
  const config = baseConfig();
  config.exceptions.push({
    url: 'https://cafeina.dev.br/rascunho/',
    reason: 'página sai na próxima versão',
  });
  config.exceptions.push({ url: 'https://nada.example/*', reason: 'obsoleta' });
  config.orphans.push({ path: '/brand/sobra.webp', reason: 'kit de imprensa' });
  const report = run(root, config);
  assert.deepEqual(localErrors(report), []);
  assert.match(report.warnings.join('\n'), /exceção https:\/\/nada\.example\/\* não casou/);
  assert.equal(
    report.orphans.find((o) => o.path === '/brand/sobra.webp').accepted,
    'kit de imprensa',
  );
  assert.deepEqual(configErrors({ ...baseConfig(), orphans: [{ path: '/x' }] }), [
    'site-audit.json: orphans[0] sem "reason".',
  ]);
});

test('o Lab é lido do próprio build quando existe', () => {
  const root = fixture('lab-proprio', { labDist: 'creative-lab' });
  rmSync(join(root, 'integration'), { recursive: true, force: true });
  assert.deepEqual(localErrors(run(root)), []);
  const report = run(root, baseConfig(), null);
  assert.ok(report.sites['creative-lab'].routes['/film/']);
});

test('o Lab exige speculationrules válido e apenas prefetch nas rotas do manifesto', () => {
  const root = fixture('prefetch', { labDist: 'creative-lab' });
  const paths = loadRoutes().apps['creative-lab'].routes.map(({ path }) => path);
  const rules = labSpeculationRules(paths);
  const [pointer, keyboard] = rules.prefetch;
  const script = (json) => `<script type="speculationrules">${JSON.stringify(json)}</script>`;
  const valid = script(rules);
  const errors = (html) => {
    write(root, 'creative-lab/film/index.html', html);
    return run(root, baseConfig(), null).sites['creative-lab'].routes['/film/'].errors;
  };
  assert.deepEqual(errors(valid), []);
  for (const html of [
    '<!--' + valid + '-->',
    valid + valid,
    '<script type="speculationrules">{</script>',
    script({ prerender: rules.prefetch }),
    script({ prefetch: [{ ...pointer, eagerness: 'eager' }, keyboard] }),
    script(labSpeculationRules(['/*'])),
  ]) {
    assert.match(errors(html).join(' '), /speculationrules/);
  }
});

test('links externos: 404 é quebra; rede, timeout, 429 e 5xx são indisponibilidade transitória', async () => {
  const answers = {
    'https://ok.example/': [200],
    'https://sumiu.example/': [404],
    'https://instavel.example/': [503, 503],
    'https://limite.example/': [429, 200],
    'https://fora.example/': ['erro', 'erro'],
    'https://head.example/': [405, 200],
  };
  const calls = {};
  const fetchImpl = async (url, { method }) => {
    calls[url] = (calls[url] ?? 0) + 1;
    const next = answers[url].shift();
    if (next === 'erro')
      throw Object.assign(new Error('falhou'), { cause: { code: 'ECONNRESET' } });
    return { status: next, method };
  };
  const results = await checkExternal(Object.keys(answers), { fetchImpl, delay: 1 });
  assert.deepEqual(Object.fromEntries(Object.entries(results).map(([url, r]) => [url, r.class])), {
    'https://ok.example/': 'ok',
    'https://sumiu.example/': 'broken',
    'https://instavel.example/': 'transient',
    'https://limite.example/': 'ok',
    'https://fora.example/': 'transient',
    'https://head.example/': 'ok',
  });
  assert.equal(results['https://fora.example/'].error, 'ECONNRESET');
});

test('extração: srcset, url() sem aspas, JSON-LD e imports do Vite', () => {
  const refs = htmlRefs(
    '<img srcset="/a.webp 1x, /b.webp 2x"><div style="background:url(/c.svg)"></div>' +
      '<script type="application/ld+json">{"image":"https://cafeina.dev.br/d.jpg","@id":"https://cafeina.dev.br/#x"}</script>' +
      '<!-- <a href="/comentado/"> -->',
  ).map((r) => r.value);
  assert.deepEqual(refs, ['/a.webp', '/b.webp', '/c.svg', 'https://cafeina.dev.br/d.jpg']);
  assert.deepEqual(
    cssUrls('a{b:url(/x.woff2)}c{d:url("y.svg")}e{f:url(data:image/png;base64,AA)}'),
    ['/x.woff2', 'y.svg'],
  );
  assert.deepEqual(
    jsRefs(
      'm.f=["assets/a-AAAAAAAA.js"];import("./b-BBBBBBBB.js");new URL(`/assets/c-CCCCCCCC.glb`,``+import.meta.url);x(`/brand/og/${y}`);z("/brand/p.webp")',
    ).sort(),
    ['./b-BBBBBBBB.js', '/assets/a-AAAAAAAA.js', '/assets/c-CCCCCCCC.glb', '/brand/p.webp'],
  );
});
