// model:compare — coloca o render do Blender e a cena ao vivo lado a lado, com a mesma câmera e a
// mesma luz, para conferir se o navegador entrega o que foi modelado.
// Uso: npm run build:creative-lab && npm run model:compare [-- --out <pasta>] [--so <cena>,<cena>]
// As câmeras do Cafeína Studio são prévia interna e vêm de dist/integration (npm run build:integration).
// Para cada cena grava <cena>.png (Blender, navegador e diferença ampliada 4×) em
// dist/model-compare/ e imprime a diferença média por canal. Com --baseline <pasta> também valida a mudança entre quadros.
import { execFileSync } from 'node:child_process';
import { compareRgba, loadLock } from './provenance.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const outIndex = process.argv.indexOf('--out');
const OUT = resolve(outIndex > 0 ? process.argv[outIndex + 1] : 'dist/model-compare');
const baselineIndex = process.argv.indexOf('--baseline');
const baseline = baselineIndex > 0 && resolve(process.argv[baselineIndex + 1]);
if (baseline === OUT) throw new Error('Escolha pastas diferentes para --baseline e --out.');
const onlyIndex = process.argv.indexOf('--so');
const chosen = onlyIndex > 0 && process.argv[onlyIndex + 1].split(',');
const SIZE = { width: 1280, height: 720 };
const { cameras } = JSON.parse(readFileSync('creative/3d/cafeina-studio/web.json', 'utf8'));

const SCENES = [
  {
    id: 'caneca',
    path: '/spatial/#product-3d',
    stage: '#p3d-stage',
    open: true,
  },
  {
    id: 'estudio',
    path: '/spatial/#studio-3d',
    stage: '#st-stage',
    open: true,
  },
  { id: 'predio', path: '/real-estate/#estudo-de-luz', stage: '[data-sun-stage]' },
  ...Object.keys(cameras).map((camera) => ({
    id: `cafeina-studio-${camera}`,
    app: 'integration',
    path: '/lab/cafeina-studio/',
    stage: '#cst-stage',
    open: '#cst-open',
    before: `[name="cst-camera"][value="${camera}"]`,
    size: camera === 'bancada' ? { width: 720, height: 1280 } : SIZE,
  })),
];

async function compare(browser, origin, scene) {
  const size = scene.size ?? SIZE;
  const page = await browser.newPage({
    viewport: { width: 1440, height: Math.max(900, size.height) },
    reducedMotion: 'reduce',
  });
  // Sem placa de vídeo as cenas baixam a resolução; a comparação quer sempre a qualidade cheia.
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (name) {
      return name === 'WEBGL_debug_renderer_info' ? null : original.call(this, name);
    };
  });
  await page.goto(origin + scene.path);
  const stage = page.locator(scene.stage);
  await stage.scrollIntoViewIfNeeded();
  // Palco do tamanho do pôster, sem recorte de borda, com o mesmo fundo atrás dos dois.
  await stage.evaluate((el, { width, height }) => {
    Object.assign(el.style, {
      position: 'fixed',
      inset: '0 auto auto 0',
      width: `${width}px`,
      height: `${height}px`,
      borderRadius: '0',
      zIndex: '9999',
    });
  }, size);
  const clip = { x: 0, y: 0, ...size };
  if (scene.before) {
    await page.locator(scene.before).waitFor({ state: 'visible' });
    await page.locator(scene.before).evaluate((input) => input.click());
  }
  await page.waitForFunction((selector) => {
    const image = document.querySelector(`${selector} img`);
    image.loading = 'eager';
    return image.complete && image.naturalWidth > 0;
  }, scene.stage);
  const only = (tag) =>
    stage.evaluate((el, show) => {
      for (const child of el.children) {
        const match = child.tagName === show;
        if (match) child.hidden = false;
        child.style.visibility = match ? 'visible' : 'hidden';
      }
    }, tag);
  await only('IMG');
  const poster = await page.screenshot({ clip });
  if (scene.open)
    await page
      .locator(scene.open === true ? scene.stage.replace(/stage$/, 'load') : scene.open)
      .evaluate((b) => b.click());
  await page.waitForFunction(
    (selector) => /WebG/.test(document.querySelector(selector).dataset.backend ?? ''),
    scene.stage,
    { timeout: 90_000 },
  );
  await page.waitForTimeout(1500);
  await only('CANVAS');
  await page.waitForTimeout(500);
  const live = await page.screenshot({ clip });

  const result = await page.evaluate(
    async ([a, b, { width, height }]) => {
      const load = async (data) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = document.createElement('canvas');
      canvas.width = width * 3;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(await load(a), 0, 0);
      ctx.drawImage(await load(b), width, 0);
      const one = ctx.getImageData(0, 0, width, height).data;
      const two = ctx.getImageData(width, 0, width, height).data;
      const diff = ctx.createImageData(width, height);
      let sum = 0;
      for (let i = 0; i < one.length; i += 4) {
        for (let c = 0; c < 3; c += 1) {
          const d = Math.abs(one[i + c] - two[i + c]);
          sum += d;
          diff.data[i + c] = Math.min(255, d * 4);
        }
        diff.data[i + 3] = 255;
      }
      ctx.putImageData(diff, width * 2, 0);
      return { png: canvas.toDataURL('image/png').split(',')[1], mean: sum / (width * height * 3) };
    },
    [poster.toString('base64'), live.toString('base64'), size],
  );
  const file = join(OUT, `${scene.id}.png`);
  writeFileSync(file, Buffer.from(result.png, 'base64'));
  await page.close();
  // O centro do tríptico é o primeiro quadro da cena. Compare versões dele
  // sob a mesma GPU, com o limite de pixels do pipeline, sem confundir com
  // a diferença de iluminação entre o Cycles e o navegador.
  if (baseline) {
    const frame = (path) =>
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          path,
          '-vf',
          `crop=${size.width}:${size.height}:${size.width}:0`,
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgba',
          '-',
        ],
        { maxBuffer: size.width * size.height * 4 },
      );
    const delta = compareRgba(
      frame(join(baseline, `${scene.id}.png`)),
      frame(file),
      loadLock().tolerance.webp,
    );
    console.log(scene.id, delta);
    if (!delta.ok) process.exitCode = 1;
  }
  return `${scene.id}: diferença média de ${result.mean.toFixed(1)}/255 por canal (${file})`;
}

mkdirSync(OUT, { recursive: true });
const scenes = SCENES.filter(({ id }) => !chosen || chosen.includes(id));
if (!scenes.length) throw new Error(`--so aceita: ${SCENES.map(({ id }) => id).join(', ')}.`);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  for (const app of ['creative-lab', 'integration']) {
    const batch = scenes.filter((scene) => (scene.app ?? 'creative-lab') === app);
    if (!batch.length) continue;
    process.env.APP = app;
    const server = await preview({
      configFile: resolve('vite.config.js'),
      root: resolve(app === 'integration' ? 'apps' : 'apps/lab'),
      preview: { port: 4599, host: '127.0.0.1' },
    });
    const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
    try {
      for (const scene of batch) console.log(await compare(browser, origin, scene));
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}
