// Verifica o pacote que vai para a Cloudflare Pages (#112): os arquivos obrigatórios de cada
// domínio, o XML dos sitemaps, o robots.txt e os redirecionamentos da landing. Também grava e
// compara o inventário (caminho, bytes e SHA-256), para que o deploy publique exatamente o build
// aprovado no Verify.
//
//   node scripts/site-dist.mjs                          verifica dist/landing e dist/design-system
//   node scripts/site-dist.mjs --write-inventory <arq>  verifica e grava o inventário
//   node scripts/site-dist.mjs --compare <arq>          verifica e compara com um inventário
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadRoutes } from './routes.mjs';

// Origens do manifesto de rotas (#116).
const { apps } = loadRoutes(resolve(import.meta.dirname, '..'));
export const LANDING_ORIGIN = apps.landing.origin;
export const DESIGN_SYSTEM_ORIGIN = apps['design-system'].origin;
export const LAB_ORIGIN = apps['creative-lab'].origin;

export const SITES = [
  {
    id: 'landing',
    dir: 'landing',
    origin: LANDING_ORIGIN,
    redirects: [
      { from: '/design-system', to: LANDING_ORIGIN + '/' },
      { from: '/design-system/lab/', to: LANDING_ORIGIN + '/' },
    ],
  },
  {
    id: 'design-system',
    dir: 'design-system',
    origin: DESIGN_SYSTEM_ORIGIN,
    redirects: [
      { from: '/lab', to: LAB_ORIGIN + '/' },
      { from: '/lab/vfx/', to: LAB_ORIGIN + '/vfx/' },
    ],
  },
];

/** Confere se o XML está bem formado (tags equilibradas) e devolve as URLs de <loc>. */
export function parseSitemap(xml) {
  const text = xml.replace(/^\uFEFF/, '');
  if (!text.startsWith('<?xml')) throw new Error('não começa com a declaração <?xml');
  if (/<(!doctype\s+html|html)\b/i.test(text)) throw new Error('é HTML, não XML');
  const body = text.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  let root;
  for (const [, closing, name, selfClosing] of body.matchAll(
    /<(\/?)([A-Za-z_][\w.:-]*)(?:\s[^<>]*?)?(\/?)>/g,
  )) {
    if (closing) {
      if (stack.pop() !== name) throw new Error(`tag </${name}> sem abertura correspondente`);
    } else if (!selfClosing) {
      if (stack.length === 0 && root) throw new Error('mais de um elemento raiz');
      root ??= name;
      stack.push(name);
    }
  }
  if (stack.length > 0) throw new Error(`tag <${stack.at(-1)}> sem fechamento`);
  if (body.replace(/<[^>]*>/g, '').includes('<')) throw new Error('marcação inválida');
  if (
    root !== 'urlset' ||
    !/<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(body)
  )
    throw new Error('o elemento raiz não é <urlset> do protocolo sitemaps.org');
  const urls = Array.from(body.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g), ([, url]) => url);
  if (urls.length === 0) throw new Error('nenhuma URL em <loc>');
  return urls;
}

/** Erros do sitemap de um domínio: XML, URLs de outro domínio e ausência da raiz. */
export function sitemapErrors(xml, origin) {
  let urls;
  try {
    urls = parseSitemap(xml);
  } catch (error) {
    return [`sitemap.xml inválido: ${error.message}`];
  }
  const errors = urls
    .filter((url) => !url.startsWith(origin + '/'))
    .map((url) => `sitemap.xml lista ${url}, fora de ${origin}`);
  if (!urls.includes(origin + '/')) errors.push(`sitemap.xml não lista ${origin}/`);
  return errors;
}

/** Erros do robots.txt: precisa apontar só para o sitemap do próprio domínio. */
export function robotsErrors(text, origin) {
  if (/<(!doctype\s+html|html)\b/i.test(text)) return ['robots.txt é HTML'];
  const sitemaps = Array.from(text.matchAll(/^\s*sitemap:\s*(\S+)\s*$/gim), ([, url]) => url);
  const expected = origin + '/sitemap.xml';
  if (sitemaps.length === 1 && sitemaps[0] === expected) return [];
  return [
    `robots.txt deve indicar só "Sitemap: ${expected}" (recebido: ${sitemaps.join(', ') || 'nenhum'})`,
  ];
}

/** Interpreta as regras de _redirects da Cloudflare Pages (origem, destino, status). */
export function parseRedirects(text) {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const [from, to, status = '302'] = line.split(/\s+/);
      return { from, to, status: Number(status) };
    });
}

/** Aplica as regras como a Pages: a primeira que casa vence; `*` vira `:splat`. */
export function resolveRedirect(rules, path) {
  for (const rule of rules) {
    if (rule.from.endsWith('/*')) {
      const base = rule.from.slice(0, -1);
      if (path.startsWith(base))
        return {
          status: rule.status,
          location: rule.to.replace(':splat', path.slice(base.length)),
        };
    } else if (rule.from === path || rule.from + '/' === path) {
      return { status: rule.status, location: rule.to };
    }
  }
  return null;
}

/** Assets com hash que o index.html carrega (CSS, JS e pré-carregamentos). */
export function htmlAssets(html) {
  return [...new Set(Array.from(html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g), ([, p]) => p))];
}

/** Verifica um diretório dist/ e devolve a lista de erros (vazia quando o pacote está pronto). */
export function checkDist(distRoot) {
  const errors = [];
  for (const site of SITES) {
    const dir = join(distRoot, site.dir);
    const read = (name) => {
      const file = join(dir, name);
      if (!existsSync(file)) {
        errors.push(`${site.dir}/${name} ausente`);
        return null;
      }
      return readFileSync(file, 'utf8');
    };
    const html = read('index.html');
    if (html !== null) {
      if (!/^<!doctype html>/i.test(html.trimStart()))
        errors.push(`${site.dir}/index.html não é HTML`);
      for (const asset of htmlAssets(html)) {
        if (!existsSync(join(dir, asset)))
          errors.push(`${site.dir}${asset} citado no index.html e ausente`);
      }
    }
    // Sem 404.html a Pages devolve a página inicial com 200 para qualquer caminho ausente.
    const notFound = read('404.html');
    if (notFound !== null && !/<meta name="robots" content="noindex"/.test(notFound))
      errors.push(`${site.dir}/404.html sem noindex`);
    const sitemap = read('sitemap.xml');
    if (sitemap !== null)
      errors.push(...sitemapErrors(sitemap, site.origin).map((e) => `${site.dir}/${e}`));
    const robots = read('robots.txt');
    if (robots !== null)
      errors.push(...robotsErrors(robots, site.origin).map((e) => `${site.dir}/${e}`));
    const redirects = read('_redirects');
    if (redirects !== null) {
      const rules = parseRedirects(redirects);
      for (const { from, to } of site.redirects) {
        const got = resolveRedirect(rules, from);
        if (got?.status !== 301 || got.location !== to)
          errors.push(
            `${site.dir}/_redirects: ${from} deve dar 301 para ${to} (recebido: ${got ? `${got.status} ${got.location}` : 'nenhuma regra'})`,
          );
      }
    }
  }
  return errors;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** Inventário de todos os arquivos publicados: caminho relativo a dist/, bytes e SHA-256. */
export function inventory(distRoot) {
  const files = SITES.flatMap((site) => {
    const dir = join(distRoot, site.dir);
    return existsSync(dir) ? walk(dir) : [];
  });
  return files
    .map((file) => ({
      path: relative(distRoot, file).split(sep).join('/'),
      bytes: statSync(file).size,
      sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
    }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Diferenças entre dois inventários: arquivos ausentes, extras e alterados. */
export function compareInventories(expected, actual) {
  const byPath = new Map(actual.map((file) => [file.path, file]));
  const diffs = [];
  for (const file of expected) {
    const other = byPath.get(file.path);
    if (!other) diffs.push(`ausente: ${file.path}`);
    else if (other.sha256 !== file.sha256 || other.bytes !== file.bytes)
      diffs.push(`alterado: ${file.path} (${file.bytes} B → ${other.bytes} B)`);
    byPath.delete(file.path);
  }
  for (const path of byPath.keys()) diffs.push(`extra: ${path}`);
  return diffs;
}

function main(argv) {
  const option = (name) => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  const distRoot = resolve(option('--dist') ?? 'dist');
  const errors = checkDist(distRoot);
  if (errors.length > 0) {
    console.error('✗ Pacote de deploy incompleto:\n' + errors.map((e) => '  - ' + e).join('\n'));
    process.exit(1);
  }
  const files = inventory(distRoot);
  const totalBytes = files.reduce((sum, file) => sum + file.bytes, 0);
  const write = option('--write-inventory');
  if (write) writeFileSync(write, JSON.stringify(files, null, 2) + '\n');
  const compare = option('--compare');
  if (compare) {
    const diffs = compareInventories(JSON.parse(readFileSync(compare, 'utf8')), files);
    if (diffs.length > 0) {
      console.error(
        `✗ O pacote difere do inventário aprovado (${compare}):\n` +
          diffs.map((d) => '  - ' + d).join('\n'),
      );
      process.exit(1);
    }
  }
  console.log(
    `✓ Pacote de deploy completo: ${files.length} arquivos, ${(totalBytes / 1024).toFixed(1)} KiB` +
      (compare ? ', idêntico ao inventário aprovado' : '') +
      (write ? `, inventário em ${write}` : ''),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
