// Manifesto de rotas e orçamentos (#116). `routes.json` é a fonte única: cada aplicativo declara
// origem, pasta de código e rotas, e cada rota traz os limites de HTML + CSS, de JS inicial e de
// Web Vitals. A chave de uma rota é `<app> <caminho>`, então as duas raízes `/` (landing e Design
// System) são rotas diferentes. Vite, doctor, budgets:check, sitemaps, registry, SPEC, og:export e os
// testes leem daqui, nunca do código-fonte de outro script.
//
// Rota com `"internal": true` é prévia: entra só na montagem de integração (`assembly`), que nunca é
// publicada, e no servidor local. `apps[].routes`, `routes` e `integration` não a trazem, então
// sitemap, menu, prefetch, registry, capas OG e o build do Lab ficam sem ela sem precisar filtrar.
// Para publicar, remova o campo e siga a skill cafeina-studio-scaffold.
//
//   node scripts/routes.mjs [--dist dist]   valida o manifesto e compara as rotas com as pastas
//                                           de código, as páginas geradas e os sitemaps do build
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MANIFEST = 'routes.json';

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isBytes = (value) => Number.isInteger(value) && value >= 0;
const VITALS = ['lcpMs', 'cls', 'inpMs'];

/** Lista os problemas do manifesto; vazio quando ele é válido. */
export function validateManifest(data) {
  const errors = [];
  if (!isObject(data)) return ['o manifesto precisa ser um objeto'];
  const ceiling = data.webVitalsCeiling;
  if (!isObject(ceiling) || VITALS.some((name) => !(ceiling[name] > 0)))
    errors.push('webVitalsCeiling precisa de lcpMs, cls e inpMs positivos');
  if (!isObject(data.apps) || Object.keys(data.apps).length === 0) {
    errors.push('apps precisa declarar ao menos um aplicativo');
    return errors;
  }
  const mounted = new Map();
  for (const [id, app] of Object.entries(data.apps)) {
    const where = `apps.${id}`;
    if (!isObject(app)) {
      errors.push(`${where} precisa ser um objeto`);
      continue;
    }
    if (typeof app.origin !== 'string' || !/^https:\/\/[^/]+$/.test(app.origin))
      errors.push(`${where}.origin precisa ser https://<domínio>, sem barra no fim`);
    if (typeof app.source !== 'string' || !app.source.startsWith('apps/'))
      errors.push(`${where}.source precisa ser uma pasta em apps/`);
    if (app.integrationPath !== undefined && !/^\/([a-z0-9-]+\/)*$/.test(app.integrationPath))
      errors.push(`${where}.integrationPath precisa começar e terminar com /`);
    if (!Array.isArray(app.routes) || app.routes.length === 0) {
      errors.push(`${where}.routes precisa listar ao menos uma rota`);
      continue;
    }
    const seen = new Set();
    for (const route of app.routes) {
      const path = route?.path;
      const label = `${id} ${path}`;
      if (typeof path !== 'string' || !/^\/([a-z0-9-]+\/)*$/.test(path)) {
        errors.push(`${where}: caminho inválido ${JSON.stringify(path)} (use /, /slug/ ou /a/b/)`);
        continue;
      }
      if (seen.has(path)) errors.push(`${label}: rota duplicada`);
      seen.add(path);
      const html = route.htmlCss;
      if (!isObject(html) || !(html.rawBytes > 0) || !(html.gzipBytes > 0))
        errors.push(`${label}: htmlCss precisa de rawBytes e gzipBytes positivos`);
      else if (
        !isBytes(html.rawBytes) ||
        !isBytes(html.gzipBytes) ||
        html.gzipBytes > html.rawBytes
      )
        errors.push(`${label}: htmlCss precisa de bytes inteiros, com gzip ≤ raw`);
      const js = route.initialJs;
      if (
        js !== undefined &&
        (!isObject(js) ||
          !isBytes(js.rawBytes) ||
          (js.gzipBytes !== undefined && !isBytes(js.gzipBytes)))
      )
        errors.push(`${label}: initialJs precisa de rawBytes (e gzipBytes opcional) inteiros`);
      const vitals = route.webVitals;
      if (!isObject(vitals) || VITALS.some((name) => typeof vitals[name] !== 'number'))
        errors.push(`${label}: webVitals precisa de lcpMs, cls e inpMs`);
      else if (isObject(ceiling) && VITALS.some((name) => vitals[name] > ceiling[name]))
        errors.push(`${label}: webVitals acima do padrão "bom" de webVitalsCeiling`);
      if (route.internal !== undefined) {
        if (route.internal !== true)
          errors.push(`${label}: internal só aceita true (remova o campo para publicar)`);
        if (path === '/') errors.push(`${label}: a raiz não pode ser interna`);
        if (app.integrationPath === undefined)
          errors.push(`${label}: rota interna precisa de um app com integrationPath`);
        if (typeof route.note !== 'string' || !route.note.trim())
          errors.push(`${label}: rota interna precisa de note com o motivo`);
      }
      if (app.integrationPath !== undefined) {
        const full = app.integrationPath + path.slice(1);
        if (mounted.has(full))
          errors.push(`${label}: ${full} já é ${mounted.get(full)} na montagem de integração`);
        else mounted.set(full, label);
      }
    }
    if (!seen.has('/')) errors.push(`${where}: falta a rota raiz /`);
  }
  return errors;
}

/** Rotas completas de um manifesto válido, na ordem declarada. */
export function normalizeManifest(data) {
  const errors = validateManifest(data);
  if (errors.length) throw new Error(`${MANIFEST} inválido:\n  - ${errors.join('\n  - ')}`);
  const internal = [];
  const apps = Object.fromEntries(
    Object.entries(data.apps).map(([id, app]) => {
      const all = app.routes.map((route) => {
        const entry = `${route.path.slice(1)}index.html`;
        const integrationPath =
          app.integrationPath === undefined ? null : app.integrationPath + route.path.slice(1);
        return {
          key: `${id} ${route.path}`,
          app: id,
          path: route.path,
          url: app.origin + route.path,
          entry,
          file: `${app.source}/${entry}`,
          integrationPath,
          integrationEntry: integrationPath && `${integrationPath.slice(1)}index.html`,
          internal: route.internal === true,
          htmlCss: { ...route.htmlCss },
          initialJs: route.initialJs ? { ...route.initialJs } : null,
          webVitals: {
            lcpMs: route.webVitals.lcpMs,
            cls: route.webVitals.cls,
            inpMs: route.webVitals.inpMs,
          },
        };
      });
      const routes = all.filter((route) => !route.internal);
      internal.push(...all.filter((route) => route.internal));
      return [
        id,
        {
          id,
          origin: app.origin,
          source: app.source,
          integrationPath: app.integrationPath ?? null,
          routes,
        },
      ];
    }),
  );
  const routes = Object.values(apps).flatMap((app) => app.routes);
  // Montagem conjunta (dist/integration) usada por doctor, budgets, E2E e regressão visual.
  // Ordem histórica do sitemap do DS (a posição escolhe o modelo da capa OG): a raiz, depois os
  // apps montados sob um prefixo (o Lab em /lab/) e por fim as demais páginas da raiz.
  const integration = routes
    .filter((route) => route.integrationPath !== null)
    .map((route, index) => ({ route, index, rank: integrationRank(route, apps) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ route }) => route);
  return {
    webVitalsCeiling: { ...data.webVitalsCeiling },
    bundles: data.bundles ?? {},
    apps,
    routes,
    integration,
    internal,
    // O que dist/integration contém de fato: as rotas publicadas e as prévias internas.
    assembly: [...integration, ...internal],
  };
}

function integrationRank(route, apps) {
  if (route.integrationPath === '/') return 0;
  return apps[route.app].integrationPath === '/' ? 2 : 1;
}

export function loadRoutes(root = process.cwd()) {
  return normalizeManifest(JSON.parse(readFileSync(resolve(root, MANIFEST), 'utf8')));
}

export function sitemapXml(urls) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${url}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}

/** Caminhos das URLs de um sitemap; URLs de outra origem voltam inteiras, para serem apontadas. */
export function sitemapPaths(xml, origin) {
  return Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g), ([, url]) =>
    url.startsWith(origin + '/') ? url.slice(origin.length) : url,
  );
}

const IGNORED_DIRS = new Set(['node_modules', 'assets', 'partials', 'media', 'brand']);

/** Rotas de uma árvore de páginas: cada index.html vira /, /slug/ ou /a/b/. */
export function htmlRoutes(dir, { ignore = [] } = {}) {
  const found = [];
  const walk = (current) => {
    for (const item of readdirSync(current, { withFileTypes: true })) {
      const full = join(current, item.name);
      if (item.isDirectory()) {
        if (!IGNORED_DIRS.has(item.name) && !ignore.includes(relative(dir, full))) walk(full);
      } else if (item.name === 'index.html') {
        const rel = relative(dir, current).split(sep).join('/');
        found.push(rel ? `/${rel}/` : '/');
      }
    }
  };
  walk(dir);
  return found.sort();
}

/** Compara o conjunto esperado com o encontrado: ausências, sobras e duplicatas. */
export function compareRoutes(expected, found) {
  const count = (list) =>
    list.reduce((map, item) => map.set(item, (map.get(item) ?? 0) + 1), new Map());
  const want = count(expected);
  const got = count(found);
  return {
    missing: [...want.keys()].filter((item) => !got.has(item)),
    extra: [...got.keys()].filter((item) => !want.has(item)),
    duplicates: [
      ...[...want].filter(([, n]) => n > 1).map(([item]) => `${item} (manifesto)`),
      ...[...got].filter(([, n]) => n > 1).map(([item]) => item),
    ],
  };
}

export function describeDiff(label, diff) {
  const lines = [];
  if (diff.missing.length) lines.push(`${label}: faltam ${diff.missing.join(', ')}`);
  if (diff.extra.length) lines.push(`${label}: sobram ${diff.extra.join(', ')}`);
  if (diff.duplicates.length) lines.push(`${label}: duplicadas ${diff.duplicates.join(', ')}`);
  return lines;
}

/**
 * Confere as URLs servidas: cada rota responde 200 com HTML, sem redirecionar. Devolve os
 * problemas como { url, expected, received }.
 */
export async function checkServed(base, paths, { fetchImpl = fetch, timeout = 10_000 } = {}) {
  const problems = [];
  for (const path of paths) {
    const url = base + path;
    let received;
    try {
      const response = await fetchImpl(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
      });
      const type = response.headers.get('content-type') ?? '';
      if (response.status === 200 && /text\/html/.test(type)) continue;
      const location = response.headers.get('location');
      received = `${response.status}${type ? ` ${type}` : ''}${location ? ` → ${location}` : ''}`;
    } catch (error) {
      received = `sem resposta (${error.cause?.code ?? error.name ?? error})`;
    }
    problems.push({ url, expected: '200 com HTML', received });
  }
  return problems;
}

/**
 * Arquivos de uma prévia interna dentro de um build publicado: módulos, modelos e imagens levam o
 * nome da rota, com ou sem hash.
 */
function leaks(internal, built, label) {
  const files = internal.length ? readdirSync(built, { recursive: true }).map(String) : [];
  return internal.flatMap(({ path }) => {
    const slug = path.split('/').filter(Boolean).at(-1);
    return files
      .filter((file) => file.split(/[\\/]/).some((part) => part.startsWith(slug)))
      .sort()
      .map((file) => `${label}: ${file} é da prévia interna ${path}`);
  });
}

/**
 * Compara o manifesto com as pastas de código e, quando existem, com as páginas e os sitemaps
 * de dist/<app> e dist/integration (ou só dos builds listados em `builds`, para não auditar um
 * dist antigo). Devolve as linhas de erro e um resumo por aplicativo.
 */
export function auditRoutes(root = process.cwd(), { dist = 'dist', builds = null } = {}) {
  const manifest = loadRoutes(root);
  const errors = [];
  const summary = [];
  for (const app of Object.values(manifest.apps)) {
    const paths = app.routes.map((route) => route.path);
    // O código do Design System fica em apps/design-system, mas apps/lab é outro aplicativo.
    errors.push(
      ...describeDiff(
        `${app.source}/`,
        compareRoutes(
          [
            ...paths,
            ...manifest.internal.filter((route) => route.app === app.id).map((r) => r.path),
          ],
          htmlRoutes(resolve(root, app.source)),
        ),
      ),
    );
    const built = resolve(root, dist, app.id);
    if ((builds?.includes(app.id) ?? true) && existsSync(join(built, 'index.html'))) {
      errors.push(...describeDiff(`${dist}/${app.id}/`, compareRoutes(paths, htmlRoutes(built))));
      errors.push(...leaks(manifest.internal, built, `${dist}/${app.id}`));
      const sitemap = join(built, 'sitemap.xml');
      if (!existsSync(sitemap)) errors.push(`${dist}/${app.id}/sitemap.xml ausente`);
      else
        errors.push(
          ...describeDiff(
            `${dist}/${app.id}/sitemap.xml`,
            compareRoutes(paths, sitemapPaths(readFileSync(sitemap, 'utf8'), app.origin)),
          ),
        );
    }
    summary.push(`${app.id} ${app.routes.length}`);
  }
  const integration = resolve(root, dist, 'integration');
  if ((builds?.includes('integration') ?? true) && existsSync(join(integration, 'index.html')))
    errors.push(
      ...describeDiff(
        `${dist}/integration/`,
        compareRoutes(
          manifest.assembly.map((route) => route.integrationPath),
          htmlRoutes(integration),
        ),
      ),
    );
  return { manifest, errors, summary };
}

function main(argv) {
  const index = argv.indexOf('--dist');
  const { errors, summary } = auditRoutes(process.cwd(), {
    dist: index === -1 ? 'dist' : argv[index + 1],
  });
  if (errors.length) {
    console.error(`✗ Rotas divergentes de ${MANIFEST}:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`✓ ${MANIFEST}: rotas conferidas (${summary.join(', ')})`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
