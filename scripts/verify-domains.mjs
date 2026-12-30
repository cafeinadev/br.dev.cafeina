// Confere os dois domínios depois do deploy na Cloudflare Pages (#113), contra o pacote aprovado
// em dist/: a página inicial cita os assets deste build e serve os mesmos bytes, o robots.txt e
// o sitemap.xml (XML, não HTML) são os do próprio domínio, cada rota do sitemap responde 200 com
// HTML (#116), e os redirecionamentos respondem 301
// com o Location certo, sem seguir o redirecionamento. A capa og:image da página inicial e o asset
// com hash precisam vir com os bytes do build e cache imutável, e o tokens.json, que muda com o
// mesmo nome, não pode ser imutável (#123).
//
//   node scripts/verify-domains.mjs [--dist dist] [--attempts 6] [--delay 10000] [--timeout 10000]
//                                   [--origin landing=http://127.0.0.1:8788]
//
// Repete a rodada inteira até passar ou acabar as tentativas (propagação do deploy). Em erro,
// sai com código 1 e lista URL, esperado e recebido.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SITES, htmlAssets, parseSitemap, robotsErrors } from './site-dist.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** O que cada domínio precisa servir, lido do pacote aprovado. */
export function expectations(distRoot, origins = {}) {
  return SITES.map((site) => {
    const dir = join(distRoot, site.dir);
    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    const assets = htmlAssets(html);
    if (assets.length === 0)
      throw new Error(`${site.dir}/index.html não cita nenhum asset com hash`);
    // Um asset basta para identificar o build: o nome e os bytes mudam a cada versão.
    const asset = assets.find((path) => path.endsWith('.css')) ?? assets[0];
    const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    if (!ogImage?.startsWith(site.origin + '/brand/og/'))
      throw new Error(`${site.dir}/index.html sem og:image em ${site.origin}/brand/og/`);
    const ogPath = ogImage.slice(site.origin.length);
    return {
      id: site.id,
      origin: site.origin,
      base: origins[site.id] ?? site.origin,
      asset,
      assetSha256: sha256(readFileSync(join(dir, asset))),
      ogPath,
      ogSha256: sha256(readFileSync(join(dir, ogPath))),
      sitemap: parseSitemap(readFileSync(join(dir, 'sitemap.xml'), 'utf8')),
      redirects: site.redirects,
    };
  });
}

async function request(url, timeout) {
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
      headers: { 'cache-control': 'no-cache' },
    });
    const body = Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers: response.headers, body };
  } catch (error) {
    return { status: 0, error: error.cause?.code ?? error.name ?? String(error) };
  }
}

const describe = (response) =>
  response.status === 0
    ? `sem resposta (${response.error})`
    : `${response.status}${response.headers.get('content-type') ? ` ${response.headers.get('content-type')}` : ''}`;

const isHtml = (response) =>
  /text\/html/.test(response.headers.get('content-type') ?? '') ||
  /^\s*<(!doctype\s+html|html)\b/i.test(response.body.toString('utf8', 0, 256));

/** Uma rodada de verificações de um domínio. Devolve os erros (URL, esperado, recebido). */
export async function checkSite(site, { timeout = 10_000 } = {}) {
  const errors = [];
  const fail = (path, expected, received) =>
    errors.push({ url: site.base + path, expected, received });

  const home = await request(site.base + '/', timeout);
  if (home.status !== 200 || !isHtml(home)) fail('/', '200 com HTML', describe(home));
  else {
    // A capa entra na conferência porque um deploy pode trocar só ela e manter o mesmo CSS.
    const body = home.body.toString('utf8');
    const absent = [site.asset, site.ogPath].find((path) => !body.includes(path));
    if (absent) fail('/', `HTML deste build, citando ${absent}`, 'HTML de outra versão');
  }
  // Os nomes com hash só são pedidos depois que o domínio publica este build. Antes disso eles não
  // existem, e a resposta errada poderia ficar no cache da borda com o cabeçalho imutável.
  if (errors.length > 0) return errors;

  const asset = await request(site.base + site.asset, timeout);
  if (asset.status !== 200) fail(site.asset, '200', describe(asset));
  else if (sha256(asset.body) !== site.assetSha256)
    fail(
      site.asset,
      `SHA-256 ${site.assetSha256.slice(0, 12)}…`,
      `SHA-256 ${sha256(asset.body).slice(0, 12)}…`,
    );

  const cache = (response) => response.headers.get('cache-control') ?? '(sem Cache-Control)';
  if (asset.status === 200 && !/\bimmutable\b/.test(cache(asset)))
    fail(site.asset, 'Cache-Control imutável (nome com hash)', cache(asset));

  // Capa OG: a URL da metatag serve os bytes deste build, como JPEG e com cache imutável.
  const og = await request(site.base + site.ogPath, timeout);
  if (og.status !== 200 || !/image\/jpeg/.test(og.headers.get('content-type') ?? ''))
    fail(site.ogPath, '200 image/jpeg', describe(og));
  else if (sha256(og.body) !== site.ogSha256)
    fail(
      site.ogPath,
      `SHA-256 ${site.ogSha256.slice(0, 12)}…`,
      `SHA-256 ${sha256(og.body).slice(0, 12)}…`,
    );
  else if (!/\bimmutable\b/.test(cache(og)))
    fail(site.ogPath, 'Cache-Control imutável (nome com hash)', cache(og));

  // Um caminho com hash que não existe responde 404 sem cache, e não a página inicial com 200.
  const missing = `/brand/og/ausente-${Date.now().toString(36)}.jpg`;
  const absent = await request(site.base + missing, timeout);
  if (absent.status !== 404 || /\bimmutable\b/.test(cache(absent)))
    fail(
      missing,
      '404 sem cache imutável',
      absent.status === 0 ? describe(absent) : `${describe(absent)}, ${cache(absent)}`,
    );

  const tokens = await request(site.base + '/brand/tokens.json', timeout);
  if (tokens.status !== 200) fail('/brand/tokens.json', '200', describe(tokens));
  else if (/\bimmutable\b/.test(cache(tokens)))
    fail('/brand/tokens.json', 'Cache-Control com revalidação', cache(tokens));

  const robots = await request(site.base + '/robots.txt', timeout);
  const robotsProblem =
    robots.status === 200 ? robotsErrors(robots.body.toString('utf8'), site.origin)[0] : null;
  if (robots.status !== 200) fail('/robots.txt', '200 com texto', describe(robots));
  else if (robotsProblem) fail('/robots.txt', `Sitemap: ${site.origin}/sitemap.xml`, robotsProblem);

  const sitemap = await request(site.base + '/sitemap.xml', timeout);
  if (sitemap.status !== 200) fail('/sitemap.xml', '200 com XML', describe(sitemap));
  else if (isHtml(sitemap))
    fail('/sitemap.xml', '200 com XML', `${describe(sitemap)} (HTML no lugar do sitemap)`);
  else {
    try {
      const urls = parseSitemap(sitemap.body.toString('utf8'));
      const foreign = urls.filter((url) => !url.startsWith(site.origin + '/'));
      const missing = site.sitemap.filter((url) => !urls.includes(url));
      if (foreign.length > 0) fail('/sitemap.xml', `só URLs de ${site.origin}`, foreign.join(', '));
      else if (missing.length > 0 || urls.length !== site.sitemap.length)
        fail(
          '/sitemap.xml',
          `${site.sitemap.length} URLs do build`,
          `${urls.length} URLs, faltando ${missing.join(', ') || 'nenhuma'}`,
        );
    } catch (error) {
      fail('/sitemap.xml', 'XML de sitemap válido', error.message);
    }
  }

  // Toda rota do sitemap aprovado responde 200 com o HTML dela mesma (og:url da rota), sem
  // redirecionar: a página inicial servida no lugar de uma rota ausente não passa (#116).
  for (const url of site.sitemap) {
    const path = url.slice(site.origin.length);
    if (path === '/' || !url.startsWith(site.origin + '/')) continue;
    const page = await request(site.base + path, timeout);
    if (page.status !== 200 || !isHtml(page)) fail(path, '200 com HTML', describe(page));
    else if (!page.body.toString('utf8').includes(`property="og:url" content="${url}"`))
      fail(path, `HTML da rota (og:url ${url})`, 'HTML de outra página');
  }

  for (const { from, to } of site.redirects) {
    const response = await request(site.base + from, timeout);
    const location = response.status ? response.headers.get('location') : null;
    // A Pages devolve `Location: /` quando o destino é o próprio domínio: o navegador resolve o
    // caminho relativo contra a URL pedida, então comparamos o endereço resolvido no domínio real.
    const target = location === null ? null : new URL(location, site.origin + from).href;
    if (response.status !== 301 || target !== to)
      fail(
        from,
        `301 Location: ${to}`,
        response.status
          ? `${response.status} Location: ${location ?? '(nenhum)'}`
          : describe(response),
      );
  }
  return errors;
}

/** Repete as verificações até passarem ou acabarem as tentativas. */
export async function verifyDomains(
  sites,
  { attempts = 6, delay = 10_000, timeout = 10_000, log = console.log } = {},
) {
  let errors = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    errors = (await Promise.all(sites.map((site) => checkSite(site, { timeout })))).flat();
    if (errors.length === 0) {
      log(
        `✓ ${sites.map((site) => site.base).join(' e ')} servem o build aprovado (tentativa ${attempt}/${attempts})`,
      );
      return [];
    }
    log(`… tentativa ${attempt}/${attempts}: ${errors.length} verificação(ões) pendente(s)`);
    if (attempt < attempts) await new Promise((done) => setTimeout(done, delay));
  }
  return errors;
}

async function main(argv) {
  const option = (name, fallback) => {
    const index = argv.indexOf(name);
    return index === -1 ? fallback : argv[index + 1];
  };
  const origins = {};
  argv.forEach((arg, index) => {
    if (arg !== '--origin') return;
    const [id, url] = argv[index + 1].split('=');
    origins[id] = url.replace(/\/$/, '');
  });
  const sites = expectations(resolve(option('--dist', 'dist')), origins);
  const errors = await verifyDomains(sites, {
    attempts: Number(option('--attempts', 6)),
    delay: Number(option('--delay', 10_000)),
    timeout: Number(option('--timeout', 10_000)),
  });
  if (errors.length > 0) {
    console.error(
      '✗ Os domínios não servem o build aprovado:\n' +
        errors
          .map((e) => `  - ${e.url}\n      esperado: ${e.expected}\n      recebido: ${e.received}`)
          .join('\n'),
    );
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main(process.argv.slice(2));
