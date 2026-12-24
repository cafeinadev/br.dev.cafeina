// lab:new (#117): recusa sem efeitos colaterais, dry-run sem gravação e o ciclo completo numa
// cópia temporária do repositório (criação, derivados, build, navegação e axe).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { after, test } from 'node:test';
import { planRoute, slugErrors } from './lab-new.mjs';
import { loadRoutes } from './routes.mjs';
import { addPendingRows } from './web-vitals-report.mjs';

const repo = resolve(import.meta.dirname, '..');
const temp = mkdtempSync(join(tmpdir(), 'lab-new-'));
after(() => rmSync(temp, { recursive: true, force: true }));

/** Impressão digital de uma árvore: caminho e SHA-256 de cada arquivo. */
function snapshot(dir) {
  const files = [];
  const walk = (current) => {
    for (const item of readdirSync(current, { withFileTypes: true })) {
      if (item.name === 'node_modules' || item.name === 'dist') continue;
      const full = join(current, item.name);
      if (item.isDirectory()) walk(full);
      else
        files.push(
          `${relative(dir, full)} ${createHash('sha256').update(readFileSync(full)).digest('hex')}`,
        );
    }
  };
  walk(dir);
  return files.sort().join('\n');
}

/** Cópia dos arquivos versionados (sem HUB, baselines visuais e pilotos), com o node_modules ligado. */
function copyRepo(name) {
  const root = join(temp, name);
  // creative/3d fica: as cenas do Lab importam as medidas do blueprint.
  const skip = [
    'apps/hub/',
    'tests/visual/',
    'creative/cinema/',
    'creative/real-estate/',
    '.claude/',
  ];
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: repo, encoding: 'utf8' },
  )
    .split('\0')
    .filter((file) => file && !skip.some((prefix) => file.startsWith(prefix)))
    // Repositórios embutidos (worktrees) aparecem como diretório no ls-files --others.
    .filter((file) => !statSync(join(repo, file), { throwIfNoEntry: false })?.isDirectory());
  for (const file of files) {
    try {
      cpSync(join(repo, file), join(root, file));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error; // arquivo apagado na árvore de trabalho
    }
  }
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'));
  return root;
}

const cli = (root, args) =>
  spawnSync(process.execPath, ['scripts/lab-new.mjs', ...args], { cwd: root, encoding: 'utf8' });

function minimalRoot(name) {
  const root = join(temp, name);
  for (const file of ['routes.json', 'tests/design-system.spec.ts']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repo, file), join(root, file));
  }
  mkdirSync(join(root, 'apps/lab/cinema'), { recursive: true });
  mkdirSync(join(root, 'scripts'), { recursive: true });
  for (const file of ['lab-new.mjs', 'routes.mjs'])
    cpSync(join(repo, 'scripts', file), join(root, 'scripts', file));
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'));
  return root;
}

test('recusa slug inválido, reservado ou repetido sem alterar nenhum arquivo', async () => {
  const root = minimalRoot('recusa');
  const before = snapshot(root);
  for (const [slug, reason] of [
    ['1estudio', /slug inválido/],
    ['Estudio', /slug inválido/],
    ['a', /slug inválido/],
    ['duplo--hifen', /slug inválido/],
    ['media', /reservado/],
    ['partials', /reservado/],
    ['cinema', /apps\/lab\/cinema\/ já existe/],
  ]) {
    assert.match(slugErrors(root, slug).join('\n'), reason, slug);
    const result = cli(root, [slug]);
    assert.equal(result.status, 1, slug);
    assert.match(result.stderr, /nenhum arquivo foi alterado/, slug);
  }
  // Rota já registrada no manifesto, mesmo sem a pasta.
  rmSync(join(root, 'apps/lab/cinema'), { recursive: true });
  assert.match(slugErrors(root, 'cinema').join('\n'), /\/cinema\/ já está em routes\.json/);
  assert.equal((await planRoute(root, { slug: 'cinema' })).writes.length, 0);
  mkdirSync(join(root, 'apps/lab/cinema'), { recursive: true });
  assert.equal(snapshot(root), before);
});

test('o --dry-run lista o plano e não grava nada', () => {
  const root = minimalRoot('dry-run');
  const before = snapshot(root);
  const result = cli(root, ['estudio-novo', '--dry-run']);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /\[dry-run\] Rota \/lab\/estudio-novo\//);
  assert.match(result.stdout, /cria apps\/lab\/estudio-novo\/index\.html/);
  assert.match(result.stdout, /og-export\.mjs --route \/lab\/estudio-novo\//);
  assert.equal(snapshot(root), before);
});

test('o plano registra a rota uma vez, com limites completos e texto escapado', async () => {
  const root = minimalRoot('plano');
  const plan = await planRoute(root, { slug: 'luz-nova', title: 'Luz "nova" <beta>' });
  assert.deepEqual(plan.errors, []);
  const manifest = JSON.parse(plan.writes.find((w) => w.path === 'routes.json').content);
  const routes = manifest.apps['creative-lab'].routes.filter((r) => r.path === '/luz-nova/');
  assert.equal(routes.length, 1);
  assert.deepEqual(Object.keys(routes[0].webVitals), ['lcpMs', 'cls', 'inpMs']);
  assert.ok(routes[0].htmlCss.rawBytes > 0 && routes[0].initialJs.rawBytes > 0);
  const html = plan.writes.find((w) => w.path.endsWith('index.html')).content;
  assert.match(html, /<title>Luz &quot;nova&quot; &lt;beta&gt; \| Cafeína Dev Design System/);
  assert.doesNotMatch(html, /<beta>/);
});

test('a tabela de Web Vitals ganha a linha nova sem perder as medições', () => {
  const html = readFileSync(join(repo, 'apps/design-system/engineering/index.html'), 'utf8');
  const { routes, default: defaults } = {
    routes: [
      { app: 'landing', route: '/' },
      { app: 'design-system', route: '/lab/' },
      { app: 'design-system', route: '/lab/novo/' },
      { app: 'design-system', route: '/lab/imaging/' },
    ].map((r) => ({ ...r, lcpMs: 2500, cls: 0.1, inpMs: 200 })),
    default: { lcpMs: 2500, cls: 0.1, inpMs: 200 },
  };
  const { html: next, added } = addPendingRows(html, routes, defaults);
  assert.deepEqual(added, ['/lab/novo/']);
  const block = next.slice(next.indexOf('vitals:start'), next.indexOf('vitals:end'));
  const order = ['<code>/lab/</code>', '<code>/lab/novo/</code>', '<code>/lab/imaging/</code>'].map(
    (label) => block.indexOf(label),
  );
  assert.ok(order[0] < order[1] && order[1] < order[2], 'linha nova logo depois de /lab/');
  assert.match(block, /<code>\/lab\/novo\/<\/code><\/th><td>—<\/td><td>—<\/td><td>—<\/td>/);
  // As outras linhas continuam idênticas.
  assert.equal(next.replace(/\n[^\n]*<code>\/lab\/novo\/<\/code>[^\n]*/, ''), html);
  assert.deepEqual(addPendingRows(next, routes, defaults).added, []);
});

test('ciclo completo: criação, derivados, build, navegação e axe numa cópia do repositório', async (t) => {
  const root = copyRepo('ciclo');
  const created = cli(root, ['estudio-ciclo', '--title', 'Estúdio Ciclo']);
  assert.equal(created.status, 0, created.stderr + created.stdout);
  assert.match(created.stdout, /Curadoria que fica com você/);

  // Os derivados ficam sincronizados: os mesmos --check do doctor passam.
  for (const args of [
    ['scripts/export-registry.mjs', '--check'],
    ['scripts/og-export.mjs', '--check'],
    ['scripts/web-vitals-report.mjs', '--check'],
    ['scripts/spec-export.mjs', '--check'],
    ['scripts/engineering-routes.mjs', '--check'],
    ['scripts/routes.mjs'],
  ])
    execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' });
  const manifest = loadRoutes(root);
  assert.equal(manifest.routes.filter((r) => r.path === '/estudio-ciclo/').length, 1);

  execFileSync(
    process.execPath,
    [
      join(repo, 'node_modules/vite/bin/vite.js'),
      'build',
      '--config',
      'vite.config.js',
      '--logLevel',
      'error',
    ],
    { cwd: root, env: { ...process.env, APP: 'creative-lab' }, stdio: 'pipe' },
  );
  execFileSync(process.execPath, ['scripts/routes.mjs'], { cwd: root, stdio: 'pipe' });
  const sitemap = readFileSync(join(root, 'dist/creative-lab/sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/lab\.cafeina\.dev\.br\/estudio-ciclo\/<\/loc>/);

  const { preview } = await import('vite');
  const { chromium } = await import('playwright');
  const { default: AxeBuilder } = await import('@axe-core/playwright');
  const server = await preview({
    configFile: false,
    appType: 'mpa',
    logLevel: 'error',
    build: { outDir: join(root, 'dist/creative-lab') },
    preview: { host: '127.0.0.1', port: 0 },
  });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const response = await page.goto(`${origin}/estudio-ciclo/`);
  assert.equal(response.status(), 200);
  await page.getByRole('button', { name: 'Alternar estado' }).click();
  assert.equal(await page.locator('#estudio-ciclo-status').textContent(), 'Modo interativo ativo.');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  assert.deepEqual(
    axe.violations.map((v) => v.id),
    [],
  );
  assert.deepEqual(errors, []);
});
