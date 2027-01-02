// Manifesto de rotas e orçamentos (#116). Os testes de auditoria montam um repositório mínimo numa
// pasta temporária, então não dependem de um build anterior.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import {
  auditRoutes,
  checkServed,
  compareRoutes,
  loadRoutes,
  normalizeManifest,
  sitemapXml,
  validateManifest,
} from './routes.mjs';

const root = resolve(import.meta.dirname, '..');
const real = JSON.parse(readFileSync(resolve(root, 'routes.json'), 'utf8'));
const temp = mkdtempSync(join(tmpdir(), 'routes-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const clone = () => structuredClone(real);

test('o routes.json do repositório é válido e cada site tem a própria raiz', () => {
  assert.deepEqual(validateManifest(real), []);
  const manifest = loadRoutes(root);
  for (const app of Object.values(manifest.apps))
    assert.ok(
      app.routes.some((route) => route.path === '/'),
      `${app.id} sem raiz`,
    );
  // As duas raízes `/` são rotas diferentes, com chaves e limites próprios.
  const roots = manifest.routes.filter((route) => route.path === '/');
  assert.deepEqual(
    roots.map((route) => route.key),
    ['landing /', 'design-system /', 'creative-lab /'],
  );
  assert.notDeepEqual(roots[0].htmlCss, roots[1].htmlCss);
  assert.equal(roots[0].integrationPath, null);
  assert.equal(roots[1].integrationPath, '/');
  assert.equal(roots[2].integrationPath, '/lab/');
});

test('toda rota sai do manifesto com limites completos de página e de Web Vitals', () => {
  const manifest = loadRoutes(root);
  for (const route of manifest.routes) {
    assert.ok(route.htmlCss.rawBytes > 0 && route.htmlCss.gzipBytes > 0, route.key);
    for (const name of ['lcpMs', 'cls', 'inpMs'])
      assert.ok(route.webVitals[name] <= manifest.webVitalsCeiling[name], `${route.key} ${name}`);
  }
  const landingJs = manifest.apps.landing.routes[0].initialJs;
  assert.ok(
    landingJs.rawBytes > 0 && landingJs.rawBytes <= 3500,
    'landing micro-bootstrapper <= 3,5 kB',
  );
});

test('recusa rota duplicada, rota sem raiz, limite ausente e Web Vitals acima do padrão', () => {
  const duplicated = clone();
  duplicated.apps['creative-lab'].routes.push(clone().apps['creative-lab'].routes[2]);
  assert.match(validateManifest(duplicated).join('\n'), /creative-lab \/spatial\/: rota duplicada/);

  const rootless = clone();
  rootless.apps['design-system'].routes.shift();
  assert.match(validateManifest(rootless).join('\n'), /apps\.design-system: falta a rota raiz/);

  const incomplete = clone();
  incomplete.apps['creative-lab'].routes[1].webVitals = null;
  delete incomplete.apps['creative-lab'].routes[2].htmlCss.gzipBytes;
  const errors = validateManifest(incomplete).join('\n');
  assert.match(errors, /creative-lab \/imaging\/: webVitals precisa de lcpMs, cls e inpMs/);
  assert.match(errors, /creative-lab \/spatial\/: htmlCss precisa de rawBytes e gzipBytes/);

  const slow = clone();
  slow.apps.landing.routes[0].webVitals.lcpMs = 4_000;
  assert.match(validateManifest(slow).join('\n'), /landing \/: webVitals acima do padrão/);

  assert.throws(() => normalizeManifest(duplicated), /routes\.json inválido/);
});

test('recusa duas rotas que ocupariam o mesmo caminho na montagem de integração', () => {
  const clash = clone();
  clash.apps['design-system'].routes.push({
    ...clone().apps['design-system'].routes[1],
    path: '/lab/vfx/',
  });
  assert.match(
    validateManifest(clash).join('\n'),
    /creative-lab \/vfx\/: \/lab\/vfx\/ já é design-system \/lab\/vfx\//,
  );
});

test('a comparação aponta rota removida, sobra e duplicata', () => {
  assert.deepEqual(compareRoutes(['/', '/a/', '/b/'], ['/', '/b/', '/b/', '/c/']), {
    missing: ['/a/'],
    extra: ['/c/'],
    duplicates: ['/b/'],
  });
  assert.deepEqual(compareRoutes(['/', '/a/'], ['/a/', '/']), {
    missing: [],
    extra: [],
    duplicates: [],
  });
});

test('as pastas de código do repositório batem com o routes.json', () => {
  const { errors, summary, manifest } = auditRoutes(root, { builds: [] });
  assert.deepEqual(errors, []);
  // Sem fixar totais: o resumo conta o que o manifesto declara.
  assert.deepEqual(
    summary,
    Object.values(manifest.apps).map((app) => `${app.id} ${app.routes.length}`),
  );
});

function write(base, path, content = '<!doctype html>') {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), content);
}

/** Repositório mínimo: manifesto, código e dist de cada app, mais a montagem de integração. */
function fixture(name) {
  const base = join(temp, name);
  const manifest = clone();
  manifest.apps = {
    landing: { ...real.apps.landing },
    'design-system': {
      ...real.apps['design-system'],
      routes: real.apps['design-system'].routes.slice(0, 2),
    },
  };
  write(base, 'routes.json', JSON.stringify(manifest));
  const { apps, integration } = normalizeManifest(manifest);
  for (const app of Object.values(apps)) {
    for (const route of app.routes) {
      write(base, route.file);
      write(base, `dist/${app.id}/${route.entry}`);
    }
    write(base, `dist/${app.id}/sitemap.xml`, sitemapXml(app.routes.map((route) => route.url)));
  }
  for (const route of integration) write(base, `dist/integration/${route.integrationEntry}`);
  return base;
}

test('a auditoria aprova um build igual ao manifesto', () => {
  const { errors } = auditRoutes(fixture('ok'));
  assert.deepEqual(errors, []);
});

test('a auditoria aponta página ausente, página a mais e URL duplicada no sitemap', () => {
  const base = fixture('quebrado');
  rmSync(join(base, 'dist/design-system/engineering'), { recursive: true });
  write(base, 'dist/integration/rascunho/index.html');
  write(base, 'apps/design-system/rascunho/index.html');
  write(
    base,
    'dist/landing/sitemap.xml',
    sitemapXml(['https://cafeina.dev.br/', 'https://cafeina.dev.br/']),
  );
  const { errors } = auditRoutes(base);
  assert.deepEqual(errors, [
    'dist/landing/sitemap.xml: duplicadas /',
    'apps/design-system/: sobram /rascunho/',
    'dist/design-system/: faltam /engineering/',
    'dist/integration/: sobram /rascunho/',
  ]);
});

test('a auditoria ignora o dist de um app fora de `builds`', () => {
  const base = fixture('parcial');
  rmSync(join(base, 'dist/design-system/engineering'), { recursive: true });
  assert.deepEqual(auditRoutes(base, { builds: ['landing', 'integration'] }).errors, []);
});

test('as URLs servidas precisam responder 200 com HTML, sem redirecionar', async () => {
  const responses = {
    '/': [200, 'text/html; charset=utf-8'],
    '/removida/': [404, 'text/html'],
    '/movida/': [301, null, '/nova/'],
    '/texto/': [200, 'text/plain'],
  };
  const fetchImpl = async (url) => {
    const [status, type, location] = responses[new URL(url).pathname];
    const headers = new Headers();
    if (type) headers.set('content-type', type);
    if (location) headers.set('location', location);
    return { status, headers };
  };
  const problems = await checkServed('http://site', Object.keys(responses), { fetchImpl });
  assert.deepEqual(
    problems.map((p) => `${p.url} | ${p.received}`),
    [
      'http://site/removida/ | 404 text/html',
      'http://site/movida/ | 301 → /nova/',
      'http://site/texto/ | 200 text/plain',
    ],
  );
});

test('rota interna exige true, motivo, app montado em prefixo e nunca é a raiz', () => {
  const change = (edit, app = 'creative-lab', index = 1) => {
    const data = clone();
    Object.assign(data.apps[app].routes[index], edit);
    return validateManifest(data).join('\n');
  };
  assert.equal(change({ internal: true, note: 'prévia' }), '');
  assert.match(change({ internal: false, note: 'prévia' }), /internal só aceita true/);
  assert.match(change({ internal: true }), /precisa de note/);
  assert.match(change({ internal: true, note: 'x' }, 'creative-lab', 0), /raiz não pode ser/);
  assert.match(change({ internal: true, note: 'x' }, 'landing', 0), /app com integrationPath/);
});

test('rota interna só entra na montagem de integração', () => {
  const data = clone();
  Object.assign(data.apps['creative-lab'].routes[1], { internal: true, note: 'prévia' });
  const { path } = data.apps['creative-lab'].routes[1];
  const manifest = normalizeManifest(data);
  for (const list of [manifest.routes, manifest.integration, manifest.apps['creative-lab'].routes])
    assert.ok(!list.some((route) => route.app === 'creative-lab' && route.path === path));
  assert.ok(manifest.internal.some((route) => route.path === path));
  assert.ok(manifest.assembly.some((route) => route.integrationPath === `/lab${path}`));
});

test('a auditoria recusa página e arquivos de prévia interna num build publicado', () => {
  const base = fixture('previa');
  const data = JSON.parse(readFileSync(join(base, 'routes.json'), 'utf8'));
  Object.assign(data.apps['design-system'].routes[1], { internal: true, note: 'prévia' });
  const { path } = data.apps['design-system'].routes[1];
  const slug = path.replaceAll('/', '');
  write(base, 'routes.json', JSON.stringify(data));
  const origin = data.apps['design-system'].origin;
  write(base, 'dist/design-system/sitemap.xml', sitemapXml([`${origin}/`]));
  write(base, `dist/design-system/assets/${slug}-scene-Ab12.js`, '');
  assert.deepEqual(auditRoutes(base).errors, [
    `dist/design-system/: sobram ${path}`,
    `dist/design-system: assets/${slug}-scene-Ab12.js é da prévia interna ${path}`,
    `dist/design-system: ${slug} é da prévia interna ${path}`,
    `dist/design-system: ${slug}/index.html é da prévia interna ${path}`,
  ]);
  rmSync(join(base, `dist/design-system/${slug}`), { recursive: true });
  rmSync(join(base, `dist/design-system/assets`), { recursive: true });
  assert.deepEqual(auditRoutes(base).errors, []);
});

// Em ordem alfabética, dois PRs paralelos raramente inserem na mesma linha. No fim da lista, sempre.
test('as listas de bundles que crescem a cada entrega ficam em ordem alfabética e sem repetição', () => {
  const { forbiddenInitialModules, scene3d, workers } = real.bundles;
  for (const [name, list] of Object.entries({
    forbiddenInitialModules,
    'scene3d.chunkPrefixes': scene3d.chunkPrefixes,
    workers: workers.map(({ chunkPrefix }) => chunkPrefix),
  })) {
    const key = (item) => item.toLowerCase();
    const sorted = [...new Set(list)].sort((a, b) => (key(a) < key(b) ? -1 : 1));
    assert.deepEqual(list, sorted, `bundles.${name} fora de ordem`);
  }
});
