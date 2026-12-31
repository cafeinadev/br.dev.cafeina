import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';

import {
  MAX_PHOTO_BYTES,
  MAX_SVG_BYTES,
  MAX_VIDEO_BYTES,
  PHOTO_LIMIT,
  VIDEO_LIMIT,
} from './media-limits.mjs';
import { auditRoutes, checkServed, loadRoutes } from './routes.mjs';
import { verifyManifest } from './media-ingest.mjs';
const skipBrowser = process.argv.includes('--skip-browser');

// Modelos glTF com meshopt (#71): o mesmo teto do budgets:check, do routes.json.
const MAX_GLB_BYTES = loadRoutes().bundles.modelBytes;

function runStep(label, fn) {
  const start = performance.now();
  try {
    const detail = fn();
    const ms = Math.round(performance.now() - start);
    console.log(`[PASS] ${label} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
    return true;
  } catch (err) {
    const ms = Math.round(performance.now() - start);
    console.error(
      `[FAIL] ${label} (${ms} ms): ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}

async function runAsyncStep(label, fn) {
  const start = performance.now();
  try {
    const detail = await fn();
    const ms = Math.round(performance.now() - start);
    console.log(`[PASS] ${label} (${ms} ms)${detail ? ` — ${detail}` : ''}`);
    return true;
  } catch (err) {
    const ms = Math.round(performance.now() - start);
    console.error(
      `[FAIL] ${label} (${ms} ms): ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function execNode(cmd, args, extraEnv = {}) {
  execFileSync(cmd, args, {
    stdio: 'pipe',
    env: { ...process.env, ...extraEnv },
  });
}

function waitForHttp(url, timeoutMs = 15_000) {
  const start = Date.now();
  return new Promise((resolveReady, rejectReady) => {
    const attempt = () => {
      const req = httpGet(url, (res) => {
        res.resume();
        resolveReady();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          rejectReady(new Error(`Timeout aguardando ${url}`));
          return;
        }
        setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

let allOk = true;

allOk =
  runStep('Tokens DTCG, DESIGN.md, registry, OG, Web Vitals, SPEC & Rive sync', () => {
    execNode('node', ['scripts/sync-design.mjs', '--check']);
    execNode('node', ['scripts/export-tokens.mjs', '--check']);
    execNode('node', ['scripts/export-registry.mjs', '--check']);
    execNode('node', ['scripts/og-export.mjs', '--check']);
    execNode('node', ['scripts/web-vitals-report.mjs', '--check']);
    execNode('node', ['scripts/vitals-rum.mjs', '--check']);
    execNode('node', ['scripts/spec-export.mjs', '--check']);
    execNode('node', ['scripts/engineering-routes.mjs', '--check']);
    execNode('node', ['scripts/rive/marca.mjs', '--check']);
    execNode('node', ['scripts/rive/marca-motion.mjs', '--check']);
    execNode('node', ['scripts/rive/menu.mjs', '--check']);
    return 'sync:design + tokens:export + registry:export + og:export + vitals:report + spec:export + routes:engineering + rive OK';
  }) && allOk;

allOk =
  runStep('TypeScript strict check (design-system)', () => {
    execNode('./node_modules/.bin/tsc', ['-p', 'tsconfig.design-system.json']);
    execNode('./node_modules/.bin/tsc', ['-p', 'apps/lab/tsconfig.json']);
    execNode('./node_modules/.bin/tsc', ['-p', 'apps/landing/tsconfig.json']);
    return '0 erros';
  }) && allOk;

allOk =
  runStep('Media weight audit (Creative Lab)', () => {
    const files = [...walkFiles(resolve('apps/lab/media')), resolve('public/brand/aneis.webp')];
    const violations = [];
    for (const file of files) {
      const size = statSync(file).size;
      if (file.endsWith('.webp') && size > MAX_PHOTO_BYTES) {
        violations.push(`${file}: ${Math.round(size / 1024)} KiB (> ${PHOTO_LIMIT})`);
      } else if (file.endsWith('.mp4') && size > MAX_VIDEO_BYTES) {
        violations.push(`${file}: ${(size / (1024 * 1024)).toFixed(2)} MiB (> ${VIDEO_LIMIT})`);
      } else if (file.endsWith('.svg') && size > MAX_SVG_BYTES) {
        violations.push(`${file}: ${Math.round(size / 1024)} KiB (> ${MAX_SVG_BYTES / 1024} KiB)`);
      } else if (/\.(glb|sdf)$/.test(file) && size > MAX_GLB_BYTES) {
        violations.push(`${file}: ${Math.round(size / 1024)} KiB (> ${MAX_GLB_BYTES / 1024} KiB)`);
      }
    }
    if (violations.length > 0) throw new Error(violations.join('; '));
    return `${files.length} arquivos dentro do limite`;
  }) && allOk;

allOk =
  runStep('Integridade dos manifestos de mídia', () => {
    const files = walkFiles(resolve('public')).filter((f) => basename(f) === 'media-manifest.json');
    for (const dir of ['ingest', 'real-estate']) {
      if (!files.includes(resolve('public/brand', dir, 'media-manifest.json')))
        throw Error('Manifesto ausente em ' + dir);
    }
    for (const file of files) verifyManifest(dirname(file));
    execNode('node', ['scripts/media-upload.mjs', '--check']);
    execNode('node', ['scripts/ar-build.mjs', '--check']);
    execNode('node', ['scripts/splat-build.mjs', '--check']);
    return files.length + ' lotes + manifestos R2 de vídeos, modelos e capturas';
  }) && allOk;

allOk =
  runStep('Procedência dos pipelines de IA e Blender (#120)', () => {
    execNode('node', ['scripts/provenance.mjs', 'check']);
    return 'manifestos, hashes, versões e pesos fora do Git OK';
  }) && allOk;

allOk =
  runStep('Script tests (node --test scripts/*.test.mjs)', () => {
    const tests = readdirSync(resolve('scripts')).filter((f) => f.endsWith('.test.mjs'));
    execFileSync(
      process.execPath,
      ['--test', '--test-reporter=spec', ...tests.map((f) => join('scripts', f))],
      { stdio: 'inherit' },
    );
    return `${tests.length} arquivo(s) de teste, incluindo media:ingest e provenance`;
  }) && allOk;

let discoveredRoutes = ['/'];
allOk =
  runStep('Landing & DS builds, pacote de deploy, rotas do manifesto e budgets', () => {
    // Mesma rotina da CI: builds da landing e do DS e verificação do pacote de deploy (#112).
    execNode('npm', ['run', 'build:site']);
    execNode('npm', ['run', 'build:integration']);
    // routes.json contra as pastas de código, as páginas geradas e os sitemaps (#116).
    const { manifest, errors, summary } = auditRoutes(process.cwd(), {
      builds: ['landing', 'design-system', 'integration'],
    });
    if (errors.length > 0)
      throw new Error(`Rotas divergentes de routes.json:\n  ${errors.join('\n  ')}`);
    const budgetOut = execFileSync('node', ['scripts/check-budgets.mjs'], {
      encoding: 'utf8',
    });
    discoveredRoutes = manifest.integration.map((route) => route.integrationPath);
    const summaryLine = budgetOut.split('\n')[0] ?? 'budgets OK';
    return `rotas por app: ${summary.join(', ')} · ${summaryLine}`;
  }) && allOk;

allOk =
  runStep('Auditoria do build: links, âncoras, recursos, redirects, cabeçalhos e capas OG', () => {
    // O Lab publicado entra na auditoria para conferir os links da landing e do DS até ele (#123).
    execNode('npm', ['run', 'build:creative-lab']);
    const out = execFileSync('node', ['scripts/site-audit.mjs', '--quiet'], { encoding: 'utf8' });
    const orphans = out.match(/possíveis órfãos[^\n]*/)?.[0] ?? '';
    return `${
      out
        .trim()
        .split('\n')
        .filter((l) => /: \d+ página/.test(l)).length
    } sites · ${orphans} · relatório em dist/site-audit.json`;
  }) && allOk;

if (!skipBrowser) {
  allOk =
    (await runAsyncStep('Chromium 320px overflow check (marca + fonte larga)', async () => {
      const { chromium } = await import('playwright');
      const cleanEnv = { ...process.env, APP: 'integration' };
      delete cleanEnv.http_proxy;
      delete cleanEnv.https_proxy;
      delete cleanEnv.HTTP_PROXY;
      delete cleanEnv.HTTPS_PROXY;

      const srv = spawn(
        './node_modules/.bin/vite',
        ['preview', '--bypass-lock', '--host', '127.0.0.1', '--port', '4399', '--strictPort'],
        { env: cleanEnv, stdio: 'ignore' },
      );

      let browser;
      try {
        await waitForHttp('http://127.0.0.1:4399/');
        // URLs servidas (#116): toda rota responde 200 com HTML e uma rota removida não responde 200.
        const served = await checkServed('http://127.0.0.1:4399', discoveredRoutes);
        if (served.length > 0)
          throw new Error(served.map((p) => `${p.url}: ${p.received}`).join('; '));
        if ((await checkServed('http://127.0.0.1:4399', ['/rota-removida/'])).length === 0)
          throw new Error('O preview respondeu 200 para uma rota fora do routes.json.');
        browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: 320, height: 568 } });
        const { applyWideFallback, measureOverflow } =
          await import('../tests/fixtures/fonts/wide-fallback.mjs');
        const failed = [];
        const rendered = new Set();
        const check = (route, label, report) => {
          const problems = [];
          if (report.scrollWidth > report.clientWidth) {
            problems.push(
              `scrollWidth=${report.scrollWidth}px ${report.offenders.join(' ')}`.trim(),
            );
          }
          if (report.h1Clipped) problems.push('h1 recortado');
          if (report.brokenWords.length)
            problems.push(`h1 quebrado em ${report.brokenWords.join(', ')}`);
          if (problems.length) failed.push(`${route} (${label}): ${problems.join('; ')}`);
        };
        for (const route of discoveredRoutes) {
          await page.goto(`http://127.0.0.1:4399${route}`);
          await page.evaluate(() => document.fonts.ready);
          check(route, 'marca', await measureOverflow(page));
          // Fonte larga versionada no repo no lugar da Verdana, que o Linux troca por outra (#114).
          const fonts = await applyWideFallback(page);
          fonts.forEach((font) => rendered.add(font));
          await page.waitForTimeout(80);
          check(route, fonts.join(', '), await measureOverflow(page));
        }
        if (failed.length > 0) throw new Error(`Overflow em 320px:\n  ${failed.join('\n  ')}`);
        return `${discoveredRoutes.length}/${discoveredRoutes.length} rotas sem overflow e com o h1 inteiro em 320 px (marca e ${[...rendered].join(', ')})`;
      } finally {
        await browser?.close();
        srv.kill();
      }
    })) && allOk;
}

if (!allOk) process.exit(1);
console.log('✓ Doctor aprovado: workspace pronto para commit/deploy.');
