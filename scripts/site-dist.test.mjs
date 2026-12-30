// Pacote de deploy (#112) e verificação dos domínios depois do deploy (#113). Os testes montam
// um dist/ mínimo numa pasta temporária, então não dependem de um build anterior.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import {
  SITES,
  checkDist,
  compareInventories,
  inventory,
  parseRedirects,
  parseSitemap,
  resolveRedirect,
} from './site-dist.mjs';
import { headersFor, parseHeaders } from './site-audit.mjs';
import { expectations, verifyDomains } from './verify-domains.mjs';

const script = resolve(import.meta.dirname, 'site-dist.mjs');
const temp = mkdtempSync(join(tmpdir(), 'site-dist-'));
after(() => rmSync(temp, { recursive: true, force: true }));

function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function sitemapXml(urls) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${url}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}

/** Um dist/ completo e mínimo, com a mesma forma do build real. */
function fixture(name) {
  const root = join(temp, name);
  const og = (origin, slug) =>
    `<meta property="og:image" content="${origin}/brand/og/${slug}.0123456789.jpg" />`;
  write(
    root,
    'landing/index.html',
    '<!doctype html><link rel="stylesheet" href="/assets/index-aaa.css">' +
      og('https://cafeina.dev.br', 'landing'),
  );
  // Capa OG, um arquivo da marca que muda com o mesmo nome e as regras de cache reais (#123).
  for (const [site, slug] of [
    ['landing', 'landing'],
    ['design-system', 'design-system'],
  ]) {
    write(root, `${site}/brand/og/${slug}.0123456789.jpg`, `jpeg ${slug}`);
    write(root, `${site}/brand/tokens.json`, '{}');
    write(root, `${site}/404.html`, '<!doctype html><meta name="robots" content="noindex" />');
    write(
      root,
      `${site}/_headers`,
      readFileSync(resolve(import.meta.dirname, '../public/_headers')),
    );
  }
  write(root, 'landing/assets/index-aaa.css', 'body{color:#111}');
  write(root, 'landing/sitemap.xml', sitemapXml(['https://cafeina.dev.br/']));
  write(
    root,
    'landing/robots.txt',
    'User-agent: *\nAllow: /\n\nSitemap: https://cafeina.dev.br/sitemap.xml\n',
  );
  write(
    root,
    'landing/_redirects',
    readFileSync(resolve(import.meta.dirname, '../apps/landing/_redirects')),
  );
  write(
    root,
    'design-system/index.html',
    '<!doctype html><script type="module" src="/assets/index-bbb.js"></script>' +
      og('https://design-system.cafeina.dev.br', 'design-system'),
  );
  write(root, 'design-system/assets/index-bbb.js', 'console.log(1)');
  write(
    root,
    'design-system/engineering/index.html',
    '<!doctype html><meta property="og:url" content="https://design-system.cafeina.dev.br/engineering/" />',
  );
  write(
    root,
    'design-system/sitemap.xml',
    sitemapXml([
      'https://design-system.cafeina.dev.br/',
      'https://design-system.cafeina.dev.br/engineering/',
    ]),
  );
  write(
    root,
    'design-system/robots.txt',
    'User-agent: *\nSitemap: https://design-system.cafeina.dev.br/sitemap.xml\n',
  );
  write(
    root,
    'design-system/_redirects',
    '/lab https://lab.cafeina.dev.br/ 301\n/lab/* https://lab.cafeina.dev.br/:splat 301\n',
  );
  return root;
}

const run = (args) => {
  try {
    return {
      code: 0,
      out: execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' }),
    };
  } catch (error) {
    return { code: error.status, out: String(error.stderr) };
  }
};

test('o pacote completo passa e o inventário lista bytes e SHA-256 de cada arquivo (#112)', () => {
  const root = fixture('ok');
  assert.deepEqual(checkDist(root), []);
  const files = inventory(root);
  assert.equal(files.length, 19);
  assert.ok(files.every((file) => /^[0-9a-f]{64}$/.test(file.sha256) && file.bytes > 0));
  assert.equal(run(['--dist', root]).code, 0);
});

test('a verificação falha quando falta um arquivo obrigatório do deploy (#112)', () => {
  const required = SITES.flatMap((site) =>
    ['index.html', '404.html', 'sitemap.xml', 'robots.txt', '_redirects'].map(
      (name) => `${site.dir}/${name}`,
    ),
  );
  for (const path of required) {
    const root = fixture('sem-' + path.replace(/\W/g, '-'));
    rmSync(join(root, path));
    const result = run(['--dist', root]);
    assert.equal(result.code, 1, path);
    assert.match(result.out, new RegExp(`${path.replace('.', '\\.')} ausente`), path);
  }
});

test('recusa sitemap HTML ou de outro domínio, robots alheio, redirect errado e asset ausente (#112)', () => {
  const root = fixture('quebrado');
  write(root, 'landing/sitemap.xml', '<!doctype html><html><body>Cafeína Dev</body></html>');
  write(root, 'design-system/sitemap.xml', sitemapXml(['https://cafeina.dev.br/']));
  write(root, 'design-system/robots.txt', 'Sitemap: https://cafeina.dev.br/sitemap.xml\n');
  write(root, 'landing/_redirects', '/design-system https://cafeina.dev.br/ 302\n');
  rmSync(join(root, 'design-system/assets/index-bbb.js'));
  const errors = checkDist(root).join('\n');
  assert.match(errors, /landing\/sitemap\.xml inválido/);
  assert.match(errors, /design-system\/sitemap\.xml lista https:\/\/cafeina\.dev\.br\/, fora de/);
  assert.match(errors, /design-system\/robots\.txt deve indicar só/);
  assert.match(errors, /\/design-system deve dar 301 .* \(recebido: 302/);
  assert.match(errors, /\/design-system\/lab\/ deve dar 301 .* \(recebido: nenhuma regra\)/);
  assert.match(errors, /design-system\/assets\/index-bbb\.js citado no index\.html e ausente/);
});

test('o XML do sitemap precisa estar bem formado', () => {
  assert.throws(
    () =>
      parseSitemap(
        '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>a</loc></urlset>',
      ),
    /sem abertura|sem fechamento/,
  );
  assert.throws(
    () => parseSitemap('<?xml version="1.0"?><sitemapindex></sitemapindex>'),
    /<urlset>/,
  );
  assert.deepEqual(parseSitemap(sitemapXml(['https://cafeina.dev.br/'])), [
    'https://cafeina.dev.br/',
  ]);
});

test('as regras de _redirects seguem a ordem e o :splat da Cloudflare Pages', () => {
  const rules = parseRedirects(
    '# antigo\n/lab https://lab.cafeina.dev.br/ 301\n/lab/* https://lab.cafeina.dev.br/:splat 301\n',
  );
  assert.deepEqual(resolveRedirect(rules, '/lab/vfx/'), {
    status: 301,
    location: 'https://lab.cafeina.dev.br/vfx/',
  });
  assert.deepEqual(resolveRedirect(rules, '/lab'), {
    status: 301,
    location: 'https://lab.cafeina.dev.br/',
  });
  assert.equal(resolveRedirect(rules, '/engineering/'), null);
});

test('o deploy recusa um artefato diferente do inventário aprovado (#112)', () => {
  const root = fixture('inventario');
  const approved = join(temp, 'inventario.json');
  assert.equal(run(['--dist', root, '--write-inventory', approved]).code, 0);
  assert.equal(run(['--dist', root, '--compare', approved]).code, 0);
  const downloaded = join(temp, 'baixado');
  cpSync(root, downloaded, { recursive: true });
  write(downloaded, 'landing/assets/index-aaa.css', 'body{color:red}');
  write(downloaded, 'landing/extra.txt', 'x');
  rmSync(join(downloaded, 'design-system/assets/index-bbb.js'));
  const diffs = compareInventories(
    JSON.parse(readFileSync(approved, 'utf8')),
    inventory(downloaded),
  );
  assert.deepEqual(diffs.sort(), [
    'alterado: landing/assets/index-aaa.css (16 B → 15 B)',
    'ausente: design-system/assets/index-bbb.js',
    'extra: landing/extra.txt',
  ]);
  const result = run(['--dist', downloaded, '--compare', approved]);
  assert.equal(result.code, 1);
});

/** Simula a Cloudflare Pages: arquivos estáticos e _redirects; `mode` injeta as falhas vistas em produção. */
async function pagesServer(dir, mode = 'ok', requests = []) {
  const rules = parseRedirects(readFileSync(join(dir, '_redirects'), 'utf8'));
  const headerRules = parseHeaders(readFileSync(join(dir, '_headers'), 'utf8'));
  const index = readFileSync(join(dir, 'index.html'));
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const redirect = mode === 'sem-redirect' ? null : resolveRedirect(rules, path);
    if (redirect) {
      // Como a Cloudflare Pages: destino no próprio domínio vira caminho relativo.
      const origin = new URL(redirect.location).origin;
      const location =
        mode === 'redirect-relativo' &&
        SITES.some((site) => site.origin === origin && path.startsWith('/design-system'))
          ? new URL(redirect.location).pathname
          : redirect.location;
      res.writeHead(redirect.status, { location }).end();
      return;
    }
    const types = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'text/javascript',
      '.xml': 'application/xml',
      '.txt': 'text/plain',
      '.jpg': 'image/jpeg',
      '.json': 'application/json',
    };
    try {
      if (mode === 'sitemap-html' && path === '/sitemap.xml') throw new Error('fallback');
      const file = join(dir, path.endsWith('/') ? path + 'index.html' : path);
      let body = readFileSync(file);
      // Cabeçalhos de _headers, como a Pages; `sem-cache-imutavel` volta à regra antiga de um ano
      // para tudo em /brand/ e `capa-trocada` serve outra imagem no nome da capa.
      const headers = Object.fromEntries(headersFor(headerRules, path));
      if (mode === 'sem-cache-imutavel' && path.startsWith('/brand/'))
        headers['cache-control'] = 'public, max-age=31536000, immutable';
      if (mode === 'capa-trocada' && path.startsWith('/brand/og/'))
        body = Buffer.from('outra capa');
      res
        .writeHead(200, {
          ...headers,
          'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream',
        })
        .end(body);
    } catch {
      // Com 404.html, a Pages responde 404 sem cache. Sem ele, devolve a página inicial com 200
      // (o defeito da #113) e com os cabeçalhos do caminho pedido, inclusive o cache imutável.
      requests.push(path);
      const oldFallback = ['sem-redirect', 'sitemap-html', 'rota-na-inicial'].includes(mode);
      if (
        mode !== 'sem-404' &&
        !(oldFallback && !path.startsWith('/brand/')) &&
        existsSync(join(dir, '404.html'))
      )
        res
          .writeHead(404, { 'content-type': 'text/html', 'cache-control': 'no-store' })
          .end(readFileSync(join(dir, '404.html')));
      else
        res
          .writeHead(200, {
            ...Object.fromEntries(headersFor(headerRules, path)),
            'content-type': 'text/html',
          })
          .end(index);
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

async function sitesFor(root, modes = {}) {
  const origins = {};
  for (const site of SITES)
    origins[site.id] = await pagesServer(join(root, site.dir), modes[site.id]);
  return expectations(root, origins);
}

const quiet = { attempts: 2, delay: 10, timeout: 2_000, log: () => {} };

test('a verificação dos domínios aprova o build publicado (#113)', async () => {
  const sites = await sitesFor(fixture('pages-ok'));
  assert.deepEqual(await verifyDomains(sites, quiet), []);
});

test('aceita o Location relativo que a Pages usa para o próprio domínio (#113)', async () => {
  const sites = await sitesFor(fixture('pages-relativo'), { landing: 'redirect-relativo' });
  assert.deepEqual(await verifyDomains(sites, quiet), []);
});

test('recusa Location relativo que aponta para outro caminho (#113)', async () => {
  const root = fixture('pages-relativo-errado');
  write(
    root,
    'landing/_redirects',
    '/design-system https://cafeina.dev.br/blog/ 301\n/design-system/* https://cafeina.dev.br/blog/ 301\n',
  );
  const sites = await sitesFor(root, { landing: 'redirect-relativo' });
  const errors = await verifyDomains(sites, quiet);
  assert.deepEqual(
    errors.map((e) => e.received),
    ['301 Location: /blog/', '301 Location: /blog/'],
  );
});

test('a verificação dos domínios recusa HTML com 200 no sitemap e redirect que não acontece (#113)', async () => {
  const sites = await sitesFor(fixture('pages-quebrado'), {
    landing: 'sem-redirect',
    'design-system': 'sitemap-html',
  });
  const errors = await verifyDomains(sites, quiet);
  const text = errors.map((e) => `${new URL(e.url).pathname} | ${e.expected} | ${e.received}`);
  assert.deepEqual(text, [
    '/design-system | 301 Location: https://cafeina.dev.br/ | 200 Location: (nenhum)',
    '/design-system/lab/ | 301 Location: https://cafeina.dev.br/ | 200 Location: (nenhum)',
    '/sitemap.xml | 200 com XML | 200 text/html (HTML no lugar do sitemap)',
  ]);
});

test('a verificação dos domínios recusa outra versão do site e para depois das tentativas (#113)', async () => {
  const root = fixture('pages-antigo');
  const sites = await sitesFor(root);
  // O build aprovado mudou o CSS, mas o domínio ainda serve o anterior.
  const approved = join(temp, 'pages-aprovado');
  cpSync(root, approved, { recursive: true });
  write(approved, 'landing/assets/index-aaa.css', 'body{color:#222}');
  const newer = expectations(
    approved,
    Object.fromEntries(sites.map((site) => [site.id, site.base])),
  );
  const logs = [];
  const errors = await verifyDomains(newer, {
    ...quiet,
    attempts: 3,
    log: (line) => logs.push(line),
  });
  assert.equal(logs.length, 3);
  assert.equal(errors.length, 1);
  assert.match(errors[0].expected, /^SHA-256 /);
  assert.match(errors[0].url, /\/assets\/index-aaa\.css$/);
});

test('sem resposta, a verificação falha dentro do tempo limite e informa a URL (#113)', async () => {
  const sites = expectations(fixture('fora-do-ar'), {
    landing: 'http://127.0.0.1:9',
    'design-system': 'http://127.0.0.1:9',
  });
  const errors = await verifyDomains(sites, { ...quiet, attempts: 1 });
  assert.ok(errors.length > 0);
  assert.match(errors[0].received, /^sem resposta/);
});

test('cada rota do sitemap precisa servir o próprio HTML, não a página inicial (#116)', async () => {
  const root = fixture('pages-rota-ausente');
  // O sitemap aprovado lista /engineering/, mas o domínio não tem a página: a Pages devolve a
  // página inicial com 200, e isso não pode passar.
  rmSync(join(root, 'design-system/engineering'), { recursive: true });
  const sites = await sitesFor(root, { 'design-system': 'rota-na-inicial' });
  const errors = await verifyDomains(sites, quiet);
  assert.deepEqual(
    errors.map((e) => `${new URL(e.url).pathname} | ${e.expected} | ${e.received}`),
    [
      '/engineering/ | HTML da rota (og:url https://design-system.cafeina.dev.br/engineering/) | HTML de outra página',
    ],
  );
});

test('a capa OG servida tem os bytes do build e cache imutável, e o tokens.json revalida (#123)', async () => {
  const sites = await sitesFor(fixture('pages-cache'), {
    landing: 'capa-trocada',
    'design-system': 'sem-cache-imutavel',
  });
  const errors = await verifyDomains(sites, quiet);
  assert.deepEqual(
    errors.map(
      (e) =>
        `${new URL(e.url).pathname} | ${e.expected} | ${e.received.replace(/[0-9a-f]{12}…/, 'X')}`,
    ),
    [
      '/brand/og/landing.0123456789.jpg | SHA-256 ' +
        sites[0].ogSha256.slice(0, 12) +
        '… | SHA-256 X',
      '/brand/tokens.json | Cache-Control com revalidação | public, max-age=31536000, immutable',
    ],
  );
});

test('caminho com hash que não existe precisa responder 404 sem cache imutável', async () => {
  const sites = await sitesFor(fixture('pages-sem-404'), { landing: 'sem-404' });
  const errors = await verifyDomains(sites, quiet);
  assert.equal(errors.length, 1);
  assert.match(errors[0].url, /\/brand\/og\/ausente-\w+\.jpg$/);
  assert.match(errors[0].received, /^200 text\/html, .*immutable/);
});

test('enquanto o domínio serve o build anterior, a capa nova não é pedida', async () => {
  // Só a capa mudou: o CSS é o mesmo, como no deploy que pôs HTML no cache da capa.
  const old = fixture('pages-capa-antiga');
  const approved = join(temp, 'pages-capa-nova');
  cpSync(old, approved, { recursive: true });
  const page = readFileSync(join(approved, 'landing/index.html'), 'utf8');
  write(approved, 'landing/index.html', page.replace('0123456789', 'abcdef0123'));
  write(approved, 'landing/brand/og/landing.abcdef0123.jpg', 'jpeg novo');
  const missed = [];
  const errors = await verifyDomains(
    expectations(approved, {
      landing: await pagesServer(join(old, 'landing'), 'ok', missed),
      'design-system': await pagesServer(join(old, 'design-system')),
    }),
    quiet,
  );
  assert.deepEqual(
    errors.map((e) => `${new URL(e.url).pathname} | ${e.received}`),
    ['/ | HTML de outra versão'],
  );
  assert.deepEqual(missed, []);
});
