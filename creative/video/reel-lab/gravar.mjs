// Grava, a partir do build do Lab, os planos em movimento do reel: Hero, caneca 3D e "Do grão ao raio".
// Uso: npm run build:creative-lab && npm run video -- gravar reel-lab [-- --so caneca]
//
// A página roda num relógio controlado: cada quadro do vídeo avança o tempo da cena em 1/30 s, por
// mais que a GPU demore. O resultado não perde quadros e não depende da velocidade do computador.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const ROOT = resolve(import.meta.dirname, '../../..');
const OUT = resolve(import.meta.dirname, 'assets/planos');
const FPS = 30;
const PORT = 4598;
// 720 × 1280 com densidade 1,5 dá 1080 × 1920 sem passar do teto de densidade das cenas do Lab.
const VIEW = { width: 720, height: 1280 };

const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => t * t * (3 - 2 * t);
const between = (t, a, b) => smooth(clamp((t - a) / (b - a)));

/** Relógio da página: corre normal enquanto a cena carrega e depois só anda com __passo(ms). */
function clock() {
  const raf = window.requestAnimationFrame.bind(window);
  const realNow = performance.now.bind(performance);
  const epoch = Date.now() - realNow();
  let queue = new Map();
  let id = 0;
  let manual = false;
  let waiting = false;
  let time = 0;
  const now = () => (manual ? time : realNow());
  const flush = () => {
    const batch = queue;
    queue = new Map();
    for (const callback of batch.values()) callback(now());
  };
  performance.now = now;
  Date.now = () => epoch + now();
  window.requestAnimationFrame = (callback) => {
    queue.set(++id, callback);
    // Um só pedido por quadro real: um por chamada repetiria a fila no mesmo quadro.
    if (!manual && !waiting) {
      waiting = true;
      raf(() => {
        waiting = false;
        if (!manual) flush();
      });
    }
    return id;
  };
  window.cancelAnimationFrame = (key) => queue.delete(key);
  window.__parar = () => {
    time = realNow();
    manual = true;
  };
  window.__passo = async (ms) => {
    // Dois passos por quadro: as cenas limitam o avanço por quadro e baixam a qualidade se ele for longo.
    for (let i = 0; i < 2; i++) {
      time += ms / 2;
      flush();
    }
    await new Promise((ok) => raf(() => raf(ok)));
  };
}

/** Deixa só o palco na tela, do tamanho do quadro. */
const isolate = (page, selector, style = {}) =>
  page.evaluate(
    ([target, extra]) => {
      const css = document.createElement('style');
      css.textContent = `body *{visibility:hidden!important}${target},${target} canvas{visibility:visible!important}
        ${target}{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;border:0!important;border-radius:0!important;outline:0!important;z-index:9999!important;aspect-ratio:auto!important}
        ${target} canvas{position:absolute!important;outline:0!important;inset:0!important;width:100%!important;height:100%!important}
        html{scroll-behavior:auto!important}`;
      document.head.append(css);
      const el = document.querySelector(target);
      for (const [name, value] of Object.entries(extra))
        el.style.setProperty(name, value, 'important');
      // Um ancestral com transform prenderia o position: fixed.
      for (let up = el.parentElement; up; up = up.parentElement) {
        up.style.setProperty('transform', 'none', 'important');
        up.style.setProperty('contain', 'none', 'important');
        up.style.setProperty('animation', 'none', 'important');
      }
    },
    [selector, style],
  );

const PLANOS = {
  hero: {
    path: '/',
    seconds: 3.6,
    async open(page) {
      await isolate(page, '.hub-hero__art', { width: '980px', left: '-130px' });
      await page.waitForTimeout(600);
    },
    // A entrada gira, a luz percorre os anéis e a escultura troca de forma duas vezes.
    async frame(page, t) {
      await page.evaluate(
        ([x, y, lit, group]) => {
          const hero = document.querySelector('#hub-hero');
          if (lit)
            hero.dispatchEvent(
              new PointerEvent('pointermove', { pointerType: 'mouse', clientX: x, clientY: y }),
            );
          const groups = [...document.querySelectorAll('.hub-index .experience-index__group')];
          if (group !== window.__grupo) {
            groups[window.__grupo]?.dispatchEvent(new PointerEvent('pointerleave'));
            groups[group]?.dispatchEvent(new PointerEvent('pointerenter'));
            window.__grupo = group;
          }
        },
        [
          140 + 460 * between(t, 0.3, 3.2),
          480 + 220 * Math.sin(t * 1.9),
          t > 0.3,
          t < 1.1 ? -1 : t < 2.2 ? 0 : 3,
        ],
      );
    },
  },
  caneca: {
    path: '/film/',
    seconds: 4.4,
    async open(page) {
      await page.evaluate(() => document.querySelector('#scroll-narrative').scrollIntoView());
      await page.waitForFunction(
        () => /WebG/.test(document.querySelector('#nv-stage').dataset.backend ?? ''),
        null,
        { timeout: 45_000, polling: 250 },
      );
      await isolate(page, '#nv-stage');
      // Mais largo que o quadro, para o palco reduzido não mostrar a borda lateral.
      await page.addStyleTag({
        content:
          '#nv-stage canvas{width:1300px!important;left:-290px!important;mask-image:linear-gradient(#000 88%,transparent)}',
      });
      await page.waitForTimeout(800);
      const [from, to] = await page.evaluate(() => {
        const list = [...document.querySelectorAll('.narrative__scene')];
        const center = (el) => {
          const box = el.getBoundingClientRect();
          return scrollY + box.top + box.height / 2 - innerHeight / 2;
        };
        return [center(list[0]), center(list.at(-1))];
      });
      Object.assign(this, { from, to });
      await page.evaluate((y) => scrollTo(0, y), from + (to - from) * 0.28);
      await page.waitForTimeout(1500);
    },
    // Da malha ao produto, com pausas desiguais. O palco encolhe no começo e no fim, para a caneca
    // caber inteira com a alça, e enche o quadro no amarelo, que é um plano mais fechado.
    async frame(page, t) {
      const p = 0.28 + 0.24 * between(t, 0.7, 2) + 0.48 * between(t, 2.4, 4);
      const scale = 0.6 + 0.18 * (between(t, 1.1, 1.9) - between(t, 2.7, 3.7));
      await page.evaluate(
        ([y, s]) => {
          scrollTo(0, y);
          document
            .querySelector('#nv-stage canvas')
            .style.setProperty('transform', `translateY(-17%) scale(${s})`, 'important');
        },
        [this.from + (this.to - this.from) * p, scale],
      );
    },
  },
  cafe: {
    path: '/vfx/',
    seconds: 5,
    async open(page) {
      // A seção liga quando aparece, e a página ainda muda de altura enquanto carrega.
      await page.waitForFunction(
        () => {
          document.querySelector('#ray-cafe').scrollIntoView();
          return !document.querySelector('#rc-load').hidden;
        },
        null,
        { timeout: 15_000, polling: 250 },
      );
      await page.evaluate(() => document.querySelector('#rc-load').click());
      await page.waitForFunction(
        () => /WebG/.test(document.querySelector('#rc-stage').dataset.backend ?? ''),
        null,
        { timeout: 45_000, polling: 250 },
      );
      await isolate(page, '#rc-stage');
      await page.evaluate(() => {
        for (let i = 0; i < 2; i++)
          document
            .querySelector('#rc-stage canvas')
            .dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
      });
      await page.waitForTimeout(1200);
    },
    // Grão, cafeteira, xícara e raio, cada passagem com a sua duração.
    async frame(page, t) {
      const course = between(t, 0.35, 1.5) + between(t, 1.75, 2.75) + between(t, 2.95, 4.2);
      await page.evaluate((value) => {
        const input = document.querySelector('#rc-course');
        input.step = 'any';
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }, course);
    },
  },
};

async function gravar(browser, name, plano) {
  const page = await browser.newPage({
    viewport: VIEW,
    deviceScaleFactor: 1.5,
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(clock);
  await page.goto(`http://127.0.0.1:${PORT}${plano.path}`);
  await page.evaluate(() => document.fonts.ready);
  console.log(`${name}: abrindo a cena`);
  await plano.open(page);
  console.log(`${name}: gravando`);
  await page.evaluate(() => window.__parar());

  const file = resolve(OUT, `${name}.mp4`);
  const ffmpeg = spawn(
    'ffmpeg',
    // prettier-ignore
    ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-c:v', 'libx264', '-crf', '12', '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', file],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const done = once(ffmpeg, 'close');
  const total = Math.round(plano.seconds * FPS);
  for (let i = 0; i < total; i++) {
    await plano.frame(page, i / FPS);
    await page.evaluate((ms) => window.__passo(ms), 1000 / FPS);
    const shot = await page.screenshot({ type: 'jpeg', quality: 97 });
    if (!ffmpeg.stdin.write(shot)) await once(ffmpeg.stdin, 'drain');
  }
  ffmpeg.stdin.end();
  const [code] = await done;
  await page.close();
  if (code !== 0) throw new Error(`ffmpeg saiu com ${code} em ${name}`);
  if (errors.length) throw new Error(`${name}: ${errors.join('; ')}`);
  console.log(`${name}.mp4: ${total} quadros`);
}

const only = process.argv.includes('--so') ? process.argv[process.argv.indexOf('--so') + 1] : null;
if (only && !PLANOS[only])
  throw new Error(`Plano desconhecido: ${only}. Use ${Object.keys(PLANOS).join(', ')}.`);
mkdirSync(OUT, { recursive: true });
const server = await preview({
  configFile: false,
  root: ROOT,
  build: { outDir: resolve(ROOT, 'dist/creative-lab') },
  preview: { host: '127.0.0.1', port: PORT, strictPort: true },
  logLevel: 'error',
});
const browser = await chromium.launch({
  channel: 'chromium',
  args: [
    '--enable-gpu',
    '--use-angle=metal',
    '--enable-unsafe-webgpu',
    '--force-color-profile=srgb',
  ],
});
try {
  for (const [name, plano] of Object.entries(PLANOS))
    if (!only || only === name) await gravar(browser, name, plano);
} finally {
  await browser.close();
  await server.close();
}
