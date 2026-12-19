import { execFileSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';

import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES, PHOTO_LIMIT, VIDEO_LIMIT } from './media-limits.mjs';
import { verifyManifest } from './media-ingest.mjs';
const skipBrowser = process.argv.includes('--skip-browser');

const MAX_SVG_BYTES = 32 * 1024;
const MAX_GLB_BYTES = 120 * 1024; // modelos glTF com meshopt (#71)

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
    execNode('node', ['scripts/spec-export.mjs', '--check']);
    execNode('node', ['scripts/rive/marca.mjs', '--check']);
    return 'sync:design + tokens:export + registry:export + og:export + vitals:report + spec:export + rive OK';
  }) && allOk;

allOk =
  runStep('TypeScript strict check (design-system)', () => {
    execNode('./node_modules/.bin/tsc', ['-p', 'tsconfig.design-system.json']);
    execNode('./node_modules/.bin/tsc', ['-p', 'apps/lab/tsconfig.json']);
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
        violations.push(`${file}: ${Math.round(size / 1024)} KiB (> 32 KiB)`);
      } else if (file.endsWith('.glb') && size > MAX_GLB_BYTES) {
        violations.push(`${file}: ${Math.round(size / 1024)} KiB (> 120 KiB)`);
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
    return files.length + ' lotes';
  }) && allOk;

allOk =
  runStep('Script tests (node --test scripts/*.test.mjs)', () => {
    const tests = readdirSync(resolve('scripts')).filter((f) => f.endsWith('.test.mjs'));
    execFileSync(
      process.execPath,
      ['--test', '--test-reporter=spec', ...tests.map((f) => join('scripts', f))],
      { stdio: 'inherit' },
    );
    return `${tests.length} arquivo(s) de teste, incluindo media:ingest`;
  }) && allOk;

let discoveredRoutes = ['/'];
allOk =
  runStep('Landing & DS builds, pacote de deploy, sitemap parity e budgets', () => {
    // Mesma rotina da CI: builds da landing e do DS e verificação do pacote de deploy (#112).
    execNode('npm', ['run', 'build:site']);
    execNode('npm', ['run', 'build:integration']);
    const budgetOut = execFileSync('node', ['scripts/check-budgets.mjs'], {
      encoding: 'utf8',
    });
    const budgetsSrc = readFileSync(resolve('scripts/check-budgets.mjs'), 'utf8');
    discoveredRoutes = [
      ...new Set(Array.from(budgetsSrc.matchAll(/route:\s*'([^']+)'/g), (m) => m[1])),
    ];
    const sitemap = readFileSync(resolve('apps/design-system/sitemap.xml'), 'utf8');
    const missing = discoveredRoutes.filter(
      (r) => !sitemap.includes(`https://design-system.cafeina.dev.br${r}<`),
    );
    if (missing.length > 0) {
      throw new Error(`Rotas ausentes em sitemap.xml: ${missing.join(', ')}`);
    }
    const summaryLine = budgetOut.split('\n')[0] ?? 'budgets OK';
    return `${discoveredRoutes.length} rotas no sitemap · ${summaryLine}`;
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
