// site:audit — audita o build final dos sites (#123), sem apagar nada.
//
// Para cada página HTML de dist/<app>, lê links, âncoras, src, srcset, pôsteres, metatags (og:image,
// twitter:image, og:url, canonical), URLs dentro de CSS e de JSON-LD e os recursos que o JS carrega
// sob demanda (chunks, modelos, WASM e caminhos /brand/ citados no código), e resolve cada um como o
// servidor resolveria: arquivo do próprio build, página de outro site da Cafeína Dev (pelo build
// dele) ou regra de _redirects. Também confere os cabeçalhos de _headers (cache imutável só em
// arquivo com hash no nome), as capas OG (hash do nome igual ao do conteúdo) e os caminhos diretos
// obrigatórios de site-audit.json, como o da landing até o filme.
//
// Classes de achado:
//   - erro local: reproduzível no build (arquivo ausente, âncora inexistente, redirecionamento
//     no caminho, capa trocada, cache imutável sem hash). Faz o comando sair com código 1.
//   - externo: links para outros domínios. Só são consultados com --external; 404/410 é quebra
//     definitiva (erro), e rede, timeout, 429 e 5xx são indisponibilidade transitória (aviso).
//   - órfão: arquivo publicado que nada cita. Só é listado para revisão.
// Exceções documentadas ficam em site-audit.json, cada uma com o motivo; exceção que não casa com
// nenhum achado é apontada como obsoleta.
//
//   node scripts/site-audit.mjs [--dist dist] [--sites landing,design-system,creative-lab]
//                               [--external] [--report dist/site-audit.json] [--quiet]
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { OG_FILE } from './og-export.mjs';
import { loadRoutes } from './routes.mjs';
import { parseRedirects, resolveRedirect } from './site-dist.mjs';

const ROOT = resolve(import.meta.dirname, '..');
export const CONFIG_FILE = 'site-audit.json';

/** Sites auditáveis. O Lab pode ser lido do próprio build ou da montagem de integração (/lab/). */
export function siteList(manifest = loadRoutes(ROOT)) {
  return [
    { id: 'landing', dir: 'landing', origin: manifest.apps.landing.origin },
    { id: 'design-system', dir: 'design-system', origin: manifest.apps['design-system'].origin },
    {
      id: 'creative-lab',
      dir: 'creative-lab',
      origin: manifest.apps['creative-lab'].origin,
      fallback: { dir: 'integration', prefix: '/lab' },
    },
  ];
}

// Arquivos que o servidor ou agentes leem sem um link no HTML.
const INFRA_FILES = [
  /^_headers$/,
  /^_redirects$/,
  /^_routes\.json$/,
  /^robots\.txt$/,
  /^sitemap\.xml$/,
  /^favicon\.ico$/,
  /^llms(-full)?\.txt$/,
  /^brand\/(tokens|registry|registry\.schema)\.json$/,
  /^brand\/og\/manifest\.json$/,
  /(^|\/)media-manifest\.json$/,
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const decode = (value) =>
  value
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');

// ---------------------------------------------------------------------------------------------
// Extração

function labPrefetchError(html, paths) {
  const body = html.replace(/<!--[\s\S]*?-->/g, '');
  const scripts = [
    ...body.matchAll(
      /<script\b[^>]*\stype\s*=\s*["']speculationrules["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  if (scripts.length !== 1) return 'esperado um script speculationrules';
  const expected = { prefetch: [{ where: { href_matches: paths }, eagerness: 'moderate' }] };
  try {
    if (!isDeepStrictEqual(JSON.parse(scripts[0][1]), expected))
      return 'speculationrules deve limitar o prefetch moderado às rotas do Lab';
  } catch {
    return 'JSON de speculationrules inválido';
  }
  return null;
}

/** Referências de uma página HTML: { kind, value }. */
export function htmlRefs(html) {
  const refs = [];
  const add = (kind, value) => {
    const v = decode(value.trim());
    if (v) refs.push({ kind, value: v });
  };
  const body = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const [, tag] of body.matchAll(/<([a-z][a-z0-9-]*\b[^>]*)>/gi)) {
    const name = tag.match(/^[a-z0-9-]+/i)[0].toLowerCase();
    const attrs = {};
    for (const [, key, , v1, v2] of tag.matchAll(/\s([a-z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi))
      attrs[key.toLowerCase()] = v1 ?? v2;
    if (name === 'meta') {
      const key = attrs.property ?? attrs.name;
      if (/^(og:image|og:url|twitter:image)$/.test(key ?? '') && attrs.content)
        add(key, attrs.content);
      continue;
    }
    if (name === 'link') {
      if (attrs.href) add(`link:${attrs.rel ?? ''}`, attrs.href);
      if (attrs.imagesrcset)
        for (const item of attrs.imagesrcset.split(','))
          add('imagesrcset', item.trim().split(/\s+/)[0]);
      continue;
    }
    for (const key of ['href', 'src', 'poster', 'action', 'data'])
      if (attrs[key] !== undefined) add(key, attrs[key]);
    if (attrs.srcset)
      for (const item of attrs.srcset.split(',')) add('srcset', item.trim().split(/\s+/)[0]);
    if (attrs.style) for (const url of cssUrls(attrs.style)) add('style', url);
  }
  for (const [, css] of body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi))
    for (const url of cssUrls(css)) add('style', url);
  for (const [, data] of body.matchAll(
    /<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi,
  )) {
    const visit = (node, key) => {
      if (typeof node === 'string') {
        if (/^https?:\/\//.test(node) && !node.includes('#') && ['url', 'image'].includes(key))
          add('json-ld', node);
      } else if (node && typeof node === 'object')
        for (const [k, v] of Object.entries(node)) visit(v, Array.isArray(node) ? key : k);
    };
    try {
      visit(JSON.parse(data));
    } catch {
      refs.push({ kind: 'json-ld', value: '', invalid: true });
    }
  }
  return refs;
}

/** URLs de url(...) e @import num CSS. */
export function cssUrls(css) {
  const urls = [];
  for (const [, dq, sq, bare] of css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]*))\s*\)/g)) {
    const value = (dq ?? sq ?? bare ?? '').trim();
    if (value && !value.startsWith('data:') && !value.startsWith('#')) urls.push(value);
  }
  for (const [, url] of css.matchAll(/@import\s+["']([^"']+)["']/g)) urls.push(url);
  return urls;
}

const ASSET_EXT =
  'js|mjs|css|wasm|glb|gltf|riv|webp|avif|jpg|jpeg|png|gif|svg|mp4|webm|json|woff2?';

/** Recursos carregados pelo JS: imports relativos, mapa de pré-carga do Vite e caminhos públicos. */
export function jsRefs(code) {
  const refs = new Set();
  const q = '["\'`]';
  for (const [, path] of code.matchAll(
    new RegExp(`${q}(\\/?assets\\/[A-Za-z0-9._~\\/-]+\\.(?:${ASSET_EXT}))${q}`, 'g'),
  ))
    refs.add(path.startsWith('/') ? path : `/${path}`);
  for (const [, path] of code.matchAll(
    new RegExp(`${q}(\\/brand\\/[A-Za-z0-9._~\\/-]+\\.(?:${ASSET_EXT}))${q}`, 'g'),
  ))
    refs.add(path);
  for (const [, path] of code.matchAll(
    new RegExp(`${q}(\\.{1,2}\\/[A-Za-z0-9._~\\/-]+\\.(?:${ASSET_EXT}))${q}`, 'g'),
  ))
    refs.add(path);
  return [...refs];
}

// ---------------------------------------------------------------------------------------------
// Cabeçalhos (_headers da Cloudflare)

/** Regras de _headers: [{ pattern, set: [[nome, valor]], detach: [nome] }]. */
export function parseHeaders(text) {
  const rules = [];
  let current = null;
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), set: [], detach: [] };
      rules.push(current);
    } else if (current) {
      const line = raw.trim();
      if (line.startsWith('!')) current.detach.push(line.slice(1).trim().toLowerCase());
      else {
        const index = line.indexOf(':');
        current.set.push([line.slice(0, index).trim().toLowerCase(), line.slice(index + 1).trim()]);
      }
    }
  }
  return rules;
}

const patternMatches = (pattern, path) =>
  new RegExp(
    `^${pattern
      .split('*')
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  ).test(path);

/** Cabeçalhos efetivos de um caminho: as regras que casam se somam, e `! Nome` remove o anterior. */
export function headersFor(rules, path) {
  const headers = new Map();
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, path)) continue;
    for (const name of rule.detach) headers.delete(name);
    for (const [name, value] of rule.set)
      headers.set(name, headers.has(name) ? `${headers.get(name)}, ${value}` : value);
  }
  return headers;
}

/** Arquivo com o conteúdo no nome: hash do Vite em /assets/ ou capa OG com SHA-256 conferido. */
export function hashedName(path, bytes) {
  if (/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/.test(path)) return true;
  const og = path.startsWith('/brand/og/') && OG_FILE.exec(path.slice('/brand/og/'.length));
  return Boolean(og && bytes && sha256(bytes).startsWith(og[2]));
}

// ---------------------------------------------------------------------------------------------
// Resolução

function loadSite(distRoot, site) {
  let dir = join(distRoot, site.dir);
  let prefix = '';
  let mounted = false;
  if (!existsSync(join(dir, 'index.html')) && site.fallback) {
    dir = join(distRoot, site.fallback.dir);
    prefix = site.fallback.prefix;
    mounted = true;
  }
  if (!existsSync(join(dir, 'index.html'))) return null;
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : '');
  return {
    ...site,
    root: dir,
    prefix,
    mounted,
    redirects: parseRedirects(read('_redirects')),
    headers: parseHeaders(read('_headers')),
    htmlCache: new Map(),
  };
}

/** Arquivo servido para um caminho, como a Pages/Workers com barra final forçada. */
function lookup(site, path) {
  const candidates = [];
  const local = site.prefix && !/^\/(assets|brand)\//.test(path) ? site.prefix + path : path;
  for (const p of site.prefix && local !== path ? [local, path] : [local]) {
    if (p.endsWith('/')) candidates.push({ file: `${p}index.html` });
    else {
      candidates.push({ file: p });
      candidates.push({ file: `${p}/index.html`, redirect: `${path}/` });
    }
  }
  for (const candidate of candidates) {
    const full = join(site.root, candidate.file);
    if (existsSync(full) && statSync(full).isFile())
      return { ...candidate, file: candidate.file.replace(/^\/+/, ''), full };
  }
  return null;
}

function idsOf(site, full) {
  if (!site.htmlCache.has(full)) {
    const html = readFileSync(full, 'utf8');
    site.htmlCache.set(
      full,
      new Set(Array.from(html.matchAll(/\s(?:id|name)="([^"]+)"/g), ([, id]) => decode(id))),
    );
  }
  return site.htmlCache.get(full);
}

/**
 * Resolve uma URL absoluta entre os sites conhecidos. Devolve { status, site, file, hops, detail }:
 * ok, missing, anchor, external ou unknown-site (domínio nosso sem build).
 */
export function resolveUrl(url, sites, { maxHops = 5 } = {}) {
  let current = new URL(url);
  const hops = [];
  for (let i = 0; i <= maxHops; i++) {
    const site = sites.find((s) => s.origin === current.origin);
    if (!site) {
      if (hops.length === 0) return { status: 'external', url: current.href, hops };
      return { status: 'external', url: current.href, hops };
    }
    if (!site.loaded) return { status: 'unknown-site', url: current.href, site, hops };
    const path = decodeURIComponent(current.pathname);
    const found = lookup(site.loaded, path);
    if (found && !found.redirect) {
      const fragment = decodeURIComponent(current.hash.slice(1));
      if (fragment && !fragment.startsWith(':~:') && found.file.endsWith('.html')) {
        if (!idsOf(site.loaded, found.full).has(fragment))
          return { status: 'anchor', url: current.href, site, file: found.file, hops };
      }
      return { status: 'ok', url: current.href, site, file: found.file, hops };
    }
    if (found?.redirect) {
      hops.push({ from: current.href, to: current.origin + found.redirect, status: 308 });
      current = new URL(found.redirect + current.search + current.hash, current.origin);
      continue;
    }
    const rule = resolveRedirect(site.loaded.redirects, path);
    if (!rule) return { status: 'missing', url: current.href, site, hops };
    const target = new URL(rule.location, current.origin);
    if (!target.hash) target.hash = current.hash;
    hops.push({ from: current.href, to: target.href, status: rule.status });
    current = target;
  }
  return { status: 'loop', url: current.href, hops };
}

// ---------------------------------------------------------------------------------------------
// Auditoria

export function loadConfig(root = ROOT) {
  const file = resolve(root, CONFIG_FILE);
  const config = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  return {
    exceptions: config.exceptions ?? [],
    orphans: config.orphans ?? [],
    dynamic: config.dynamic ?? [],
    requiredLinks: config.requiredLinks ?? [],
  };
}

/** Valida o formato do site-audit.json: toda exceção, órfão aceito e recurso dinâmico tem motivo. */
export function configErrors(config) {
  const errors = [];
  for (const [list, keys] of [
    ['exceptions', ['url']],
    ['orphans', ['path']],
    ['dynamic', ['site', 'path']],
    ['requiredLinks', ['site', 'page', 'href']],
  ])
    config[list].forEach((item, index) => {
      for (const key of [...keys, 'reason'])
        if (typeof item[key] !== 'string' || !item[key].trim())
          errors.push(`${CONFIG_FILE}: ${list}[${index}] sem "${key}".`);
    });
  return errors;
}

const globMatch = (pattern, value) => patternMatches(pattern, value);

/** Roda a auditoria e devolve o relatório por site e por rota. */
export function audit({ distRoot, root = ROOT, siteIds = null, config = loadConfig(root) } = {}) {
  const manifest = loadRoutes(root);
  const labPaths = manifest.apps['creative-lab'].routes.map(({ path }) => path);
  const sites = siteList(manifest).map((site) => ({
    ...site,
    loaded: loadSite(distRoot, site),
  }));
  const audited = sites.filter(
    (site) => site.loaded && !site.loaded.mounted && (siteIds ? siteIds.includes(site.id) : true),
  );
  const report = {
    generatedAt: new Date().toISOString(),
    config: CONFIG_FILE,
    sites: {},
    external: {},
    errors: configErrors(config),
    warnings: [],
    usedExceptions: new Set(),
  };
  const referenced = new Map(sites.map((site) => [site.id, new Set()]));
  const queue = [];
  const mark = (site, file) => referenced.get(site.id)?.add(file.replace(/^\//, ''));
  const excepted = (url, page) =>
    config.exceptions.findIndex(
      (item) => globMatch(item.url, url) && (!item.pages || item.pages.includes(page)),
    );

  for (const site of audited) {
    const { loaded } = site;
    const routes = {};
    const files = walk(loaded.root).map((file) => relative(loaded.root, file).split(sep).join('/'));
    const htmlFiles = files.filter((file) => file.endsWith('.html'));

    for (const file of htmlFiles) {
      const route = `/${file.replace(/index\.html$/, '')}`;
      const pageUrl = site.origin + route;
      const entry = { file, links: 0, errors: [], warnings: [], external: [], hops: [] };
      routes[route] = entry;
      mark(site, file);
      const html = readFileSync(join(loaded.root, file), 'utf8');
      if (site.id === 'creative-lab') {
        const error = labPrefetchError(html, labPaths);
        if (error) entry.errors.push(error);
      }
      const refs = htmlRefs(html);
      const ogImages = new Map();
      for (const ref of refs) {
        if (ref.invalid) {
          entry.errors.push('JSON-LD inválido');
          continue;
        }
        if (/^(mailto|tel|sms|javascript|data|blob):/i.test(ref.value)) continue;
        if (ref.kind === 'href' && ref.value === '#') continue;
        let url;
        try {
          url = new URL(ref.value, pageUrl);
        } catch {
          entry.errors.push(`${ref.kind} inválido: ${ref.value}`);
          continue;
        }
        if (!/^https?:$/.test(url.protocol)) continue;
        entry.links++;
        const result = resolveUrl(url.href, sites);
        const label = `${ref.kind} ${ref.value}`;
        if (result.status === 'external') {
          const index = excepted(url.href, route);
          if (index !== -1) report.usedExceptions.add(index);
          else {
            entry.external.push(url.href);
            (report.external[url.href] ??= []).push(`${site.id}:${route}`);
          }
          continue;
        }
        if (result.status === 'unknown-site') {
          entry.warnings.push(`${label}: build de ${result.site.id} ausente, não conferido`);
          continue;
        }
        const exception = excepted(url.href, route);
        if (result.status !== 'ok') {
          if (exception !== -1) {
            report.usedExceptions.add(exception);
            continue;
          }
          const what = {
            missing: 'arquivo ou página inexistente no build',
            anchor: `âncora #${decodeURIComponent(url.hash.slice(1))} inexistente em ${result.file}`,
            loop: 'redirecionamentos em laço',
          }[result.status];
          entry.errors.push(`${label}: ${what}`);
          continue;
        }
        mark(result.site, result.file);
        if (result.hops.length > 0 && ['href', 'og:url', 'link:canonical'].includes(ref.kind)) {
          if (exception !== -1) report.usedExceptions.add(exception);
          else
            entry.errors.push(
              `${label}: passa por ${result.hops.length} redirecionamento(s) (${result.hops.map((h) => `${h.status} → ${h.to}`).join(', ')}); aponte para o destino final`,
            );
        } else if (result.hops.length > 0) {
          entry.errors.push(`${label}: recurso atrás de redirecionamento (${result.hops[0].to})`);
        }
        if (['og:image', 'twitter:image'].includes(ref.kind)) ogImages.set(result.url, result);
        if (result.file.endsWith('.css') || result.file.endsWith('.js'))
          queue.push({ site: result.site, file: result.file, from: `${site.id}:${route}` });
      }
      for (const image of ogImages.values()) {
        const full = join(image.site.loaded.root, image.file);
        const path = `/${image.file}`;
        if (!hashedName(path, readFileSync(full)))
          entry.errors.push(
            `capa ${image.url}: o nome não traz o hash do conteúdo (troca de JPEG ou capa antiga em cache)`,
          );
      }
      if (ogImages.size === 0) entry.warnings.push('sem og:image');
    }

    // Declarações de recursos dinâmicos que o código monta em tempo de execução.
    for (const item of config.dynamic.filter((d) => d.site === site.id)) {
      const matches = files.filter((file) => globMatch(item.path.replace(/^\//, ''), file));
      if (matches.length === 0)
        report.errors.push(`${CONFIG_FILE}: recurso dinâmico ${item.path} ausente em ${site.id}`);
      for (const file of matches) {
        mark(site, file);
        if (/\.(css|js)$/.test(file)) queue.push({ site, file, from: CONFIG_FILE });
      }
    }

    report.sites[site.id] = { root: relative(distRoot, loaded.root) || '.', routes };
  }

  // CSS e JS alcançados: url() e imports, em largura, entre sites.
  const seen = new Set();
  while (queue.length > 0) {
    const { site, file, from } = queue.shift();
    const key = `${site.id}:${file}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const full = join(site.loaded.root, file);
    const code = readFileSync(full, 'utf8');
    const base = `${site.origin}/${file}`;
    const refs = file.endsWith('.css') ? cssUrls(code) : jsRefs(code);
    for (const ref of refs) {
      const url = new URL(ref, base);
      const result = resolveUrl(url.href, sites);
      if (result.status === 'external' || result.status === 'unknown-site') continue;
      if (result.status !== 'ok' || result.hops.length > 0) {
        report.errors.push(`${site.id}:/${file} (via ${from}): ${ref} ausente no build`);
        continue;
      }
      mark(result.site, result.file);
      if (/\.(css|js)$/.test(result.file))
        queue.push({ site: result.site, file: result.file, from: `${site.id}:/${file}` });
    }
  }

  // Destinos dos redirecionamentos de cada site.
  for (const site of audited) {
    for (const rule of site.loaded.redirects) {
      const target = new URL(rule.to.replace(':splat', ''), site.origin);
      const result = resolveUrl(target.href, sites);
      if (!['ok', 'external', 'unknown-site'].includes(result.status))
        report.errors.push(
          `${site.id}/_redirects: ${rule.from} → ${rule.to} leva a ${result.status}`,
        );
      else if (result.status === 'ok' && result.hops.length > 0)
        report.errors.push(
          `${site.id}/_redirects: ${rule.from} → ${rule.to} encadeia outro redirecionamento (${result.hops.map((h) => h.to).join(', ')})`,
        );
    }
  }

  // Caminhos diretos obrigatórios (por exemplo, da landing até o filme, sem parar no Hub).
  for (const item of config.requiredLinks) {
    const site = audited.find((s) => s.id === item.site);
    if (!site) continue;
    const page = report.sites[site.id].routes[item.page];
    const html = page ? readFileSync(join(site.loaded.root, page.file), 'utf8') : '';
    const found = htmlRefs(html).some(
      (ref) =>
        ref.kind === 'href' && new URL(ref.value, site.origin + item.page).href === item.href,
    );
    if (!found) {
      report.errors.push(
        `${site.id}:${item.page} não liga direto para ${item.href} (${item.reason})`,
      );
      continue;
    }
    const result = resolveUrl(item.href, sites);
    if (result.status === 'unknown-site')
      report.warnings.push(
        `${item.href}: build de ${result.site.id} ausente, caminho não conferido`,
      );
    else if (result.status !== 'ok' || result.hops.length > 0)
      report.errors.push(
        `${site.id}:${item.page} → ${item.href}: ${result.status}${result.hops.length ? ` com ${result.hops.length} redirecionamento(s)` : ''}`,
      );
  }

  // Cabeçalhos: cache imutável só em arquivo com o conteúdo no nome.
  for (const site of audited) {
    const files = walk(site.loaded.root).map((f) =>
      relative(site.loaded.root, f).split(sep).join('/'),
    );
    const immutable = [];
    for (const file of files) {
      const path = `/${file}`;
      const cache = headersFor(site.loaded.headers, path).get('cache-control') ?? '';
      if (!/\bimmutable\b/.test(cache)) continue;
      const bytes = path.startsWith('/brand/og/')
        ? readFileSync(join(site.loaded.root, file))
        : null;
      if (!hashedName(path, bytes)) immutable.push(path);
    }
    if (immutable.length > 0)
      report.errors.push(
        `${site.id}/_headers: cache imutável em arquivo sem hash no nome: ${immutable.slice(0, 8).join(', ')}${immutable.length > 8 ? ` e mais ${immutable.length - 8}` : ''}`,
      );
  }

  // Órfãos: publicados e não citados por nenhuma página, CSS, JS ou declaração de nenhum site
  // auditado. public/ é comum aos builds, então um arquivo usado por um site não é órfão no outro.
  const usedAnywhere = new Set([...referenced.values()].flatMap((set) => [...set]));
  const orphans = new Map();
  for (const site of audited) {
    const files = walk(site.loaded.root).map((f) =>
      relative(site.loaded.root, f).split(sep).join('/'),
    );
    for (const file of files) {
      if (usedAnywhere.has(file) || INFRA_FILES.some((re) => re.test(file))) continue;
      if (!orphans.has(file)) {
        const index = config.orphans.findIndex((item) =>
          globMatch(item.path.replace(/^\//, ''), file),
        );
        if (index !== -1) report.usedExceptions.add(`orphan:${index}`);
        orphans.set(file, {
          path: `/${file}`,
          sites: [],
          accepted: index !== -1 ? config.orphans[index].reason : null,
        });
      }
      orphans.get(file).sites.push(site.id);
    }
  }
  report.orphans = [...orphans.values()].sort((a, b) => (a.path < b.path ? -1 : 1));

  config.exceptions.forEach((item, index) => {
    if (!report.usedExceptions.has(index))
      report.warnings.push(
        `${CONFIG_FILE}: exceção ${item.url} não casou com nenhum link (obsoleta?)`,
      );
  });
  config.orphans.forEach((item, index) => {
    if (!report.usedExceptions.has(`orphan:${index}`))
      report.warnings.push(`${CONFIG_FILE}: órfão aceito ${item.path} não existe mais no build`);
  });
  delete report.usedExceptions;
  return report;
}

/** Erros locais (reproduzíveis no build) de um relatório, com a rota de origem. */
export function localErrors(report) {
  const errors = [...report.errors];
  for (const [id, site] of Object.entries(report.sites))
    for (const [route, entry] of Object.entries(site.routes))
      for (const error of entry.errors) errors.push(`${id}:${route}: ${error}`);
  return errors;
}

/**
 * Consulta links externos. 404/410 é quebra definitiva; rede, timeout, 429 e 5xx são
 * indisponibilidade transitória. Repete as transitórias antes de classificar.
 */
export async function checkExternal(
  urls,
  { fetchImpl = fetch, timeout = 10_000, attempts = 2, delay = 1_000, concurrency = 6 } = {},
) {
  const results = {};
  const queue = [...urls];
  const probe = async (url) => {
    let last;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        let response = await fetchImpl(url, {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(timeout),
        });
        if ([403, 405, 501].includes(response.status))
          response = await fetchImpl(url, {
            method: 'GET',
            redirect: 'follow',
            signal: AbortSignal.timeout(timeout),
          });
        last = { status: response.status };
        if (response.status < 400) return { class: 'ok', status: response.status };
        if ([404, 410].includes(response.status))
          return { class: 'broken', status: response.status };
        if (response.status !== 429 && response.status < 500)
          return { class: 'broken', status: response.status };
      } catch (error) {
        last = { error: error.cause?.code ?? error.name ?? String(error) };
      }
      if (attempt < attempts) await new Promise((done) => setTimeout(done, delay));
    }
    return { class: 'transient', ...last };
  };
  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
      while (queue.length > 0) {
        const url = queue.shift();
        results[url] = await probe(url);
      }
    }),
  );
  return results;
}

async function main(argv) {
  const option = (name, fallback) => {
    const index = argv.indexOf(name);
    return index === -1 ? fallback : argv[index + 1];
  };
  const distRoot = resolve(option('--dist', 'dist'));
  const siteIds = option('--sites', null)?.split(',');
  const report = audit({ distRoot, siteIds });
  const externalUrls = Object.keys(report.external).sort();
  let externalErrors = [];
  if (argv.includes('--external')) {
    const results = await checkExternal(externalUrls);
    report.external = Object.fromEntries(
      externalUrls.map((url) => [url, { pages: report.external[url], ...results[url] }]),
    );
    for (const [url, item] of Object.entries(report.external)) {
      if (item.class === 'broken')
        externalErrors.push(`${url} → ${item.status} (em ${item.pages.join(', ')})`);
      else if (item.class === 'transient')
        report.warnings.push(
          `externo indisponível agora: ${url} → ${item.status ?? item.error} (em ${item.pages.join(', ')})`,
        );
    }
  }
  const reportFile = option('--report', join(distRoot, 'site-audit.json'));
  writeFileSync(reportFile, `${JSON.stringify(report, null, 2)}\n`);

  const errors = localErrors(report);
  const quiet = argv.includes('--quiet');
  for (const [id, site] of Object.entries(report.sites)) {
    const routes = Object.entries(site.routes);
    const links = routes.reduce((sum, [, entry]) => sum + entry.links, 0);
    console.log(`${id}: ${routes.length} página(s), ${links} referência(s) conferidas`);
  }
  const orphans = report.orphans.filter((o) => !o.accepted);
  console.log(
    `possíveis órfãos para revisão (nada é apagado): ${orphans.length}${report.orphans.length > orphans.length ? ` (+${report.orphans.length - orphans.length} aceitos em ${CONFIG_FILE})` : ''}`,
  );
  if (!quiet) for (const orphan of orphans) console.log(`  ${orphan.path}`);
  console.log(
    argv.includes('--external')
      ? `externos: ${externalUrls.length} consultados`
      : `externos: ${externalUrls.length} listados no relatório (consulte com --external)`,
  );
  for (const warning of report.warnings) console.warn(`! ${warning}`);
  console.log(`relatório por rota: ${relative(process.cwd(), reportFile)}`);
  const failures = [...errors, ...externalErrors.map((e) => `externo quebrado: ${e}`)];
  if (failures.length > 0) {
    console.error(`✗ ${failures.length} problema(s):\n  - ${failures.join('\n  - ')}`);
    process.exit(1);
  }
  console.log('✓ Links, âncoras, recursos, redirecionamentos, cabeçalhos e capas OG conferidos.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main(process.argv.slice(2));
