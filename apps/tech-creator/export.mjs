import {
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';

const content = join(import.meta.dirname, 'content');
const dist = resolve(import.meta.dirname, '../../dist');
const output = join(dist, 'editorial');
const viewport = { width: 1080, height: 1350 };

async function exportPublication(page, slug, destination) {
  const { caption, order } = JSON.parse(
    readFileSync(join(content, slug, 'publication.json'), 'utf8'),
  );
  if (!caption?.trim() || !Array.isArray(order) || !order.length) {
    throw new Error(`${slug}: informe a legenda e a ordem dos cards.`);
  }
  await page.goto(`/?export=${encodeURIComponent(slug)}`);
  const slides = page.locator('main[data-export] [data-slide]');
  await page.locator('main[data-export], #error:not([hidden])').waitFor({ timeout: 15_000 });
  const failure = await page.evaluate(() => document.querySelector('#error')?.textContent);
  if (failure) throw new Error(slug + ' — ' + failure);
  if ((await slides.count()) !== order.length) {
    throw new Error(`${slug}: a quantidade de cards difere de publication.json.`);
  }
  mkdirSync(destination);
  const descriptions = [];
  for (const [index, id] of order.entries()) {
    const { alt, png } = await slides.nth(index).evaluate(
      (canvas, { width, height, id }) => {
        if (canvas.dataset.slide !== id || canvas.width !== width || canvas.height !== height) {
          throw new Error(`Confira a ordem e as dimensões do card “${id}”.`);
        }
        const alt = canvas.dataset.alt?.trim();
        if (!alt) throw new Error(`Texto alternativo ausente no card “${id}”.`);
        return { alt, png: canvas.toDataURL('image/png').split(',')[1] };
      },
      { ...viewport, id },
    );
    const file = String(index + 1).padStart(2, '0') + '.png';
    writeFileSync(join(destination, file), Buffer.from(png, 'base64'));
    descriptions.push(file + '\n' + alt);
  }
  writeFileSync(join(destination, 'legenda.txt'), caption.trim() + '\n');
  writeFileSync(join(destination, 'textos-alternativos.txt'), descriptions.join('\n\n') + '\n');
}

async function render(stage) {
  const publications = globSync('*/publication.json', { cwd: content }).sort();
  if (!publications.length) throw new Error('Nenhuma publicação em apps/tech-creator/content.');
  const server = await preview({
    configFile: false,
    appType: 'mpa',
    build: { outDir: join(dist, 'editorial-preview') },
    preview: { host: '127.0.0.1', port: 0 },
  });
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
    const page = await browser.newPage({
      baseURL: `http://127.0.0.1:${server.httpServer.address().port}`,
      viewport,
      reducedMotion: 'reduce',
      locale: 'pt-BR',
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('requestfailed', (request) => errors.push(request.url()));
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    for (const file of publications) {
      const slug = dirname(file);
      await exportPublication(page, slug, join(stage, slug));
      if (errors.length) throw new Error(`${slug}: ${errors.join('\n')}`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}

// O diretório temporário também impede duas exportações simultâneas no mesmo destino.
const staging = join(dist, '.editorial-tmp');
const next = join(staging, 'next');
const previous = join(staging, 'previous');
mkdirSync(staging);
try {
  mkdirSync(next);
  await render(next);
  if (existsSync(output)) renameSync(output, previous);
  try {
    renameSync(next, output);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, output);
    throw error;
  }
  rmSync(previous, { recursive: true, force: true });
  console.log('PNG, legendas e textos alternativos disponíveis em dist/editorial/.');
} finally {
  if (!existsSync(previous)) rmSync(staging, { recursive: true, force: true });
}
