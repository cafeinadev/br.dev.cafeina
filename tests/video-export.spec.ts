import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { demuxMp4 } from '../apps/lab/mp4-demux';

// Exportação de MP4 no navegador (#208). Os testes leem o arquivo baixado: a contagem de quadros e os
// tempos vêm do MP4, e a imagem, do vídeo decodificado pelo próprio Chromium.

async function open(page: Page, route: 'automation' | 'typography') {
  await page.goto(`/lab/${route}/`);
  const button = page.locator(route === 'automation' ? '#auto-download-mp4' : '#kt-export-mp4');
  await button.scrollIntoViewIfNeeded();
  // O estúdio monta quando a seção aparece; antes disso o clique não faz nada.
  if (route === 'automation')
    await expect(page.locator('#auto-status')).toContainText('Contraste 17.36:1');
  else await expect(page.locator('#kt-code-output')).not.toBeEmpty();
  return button;
}

async function download(page: Page, button: ReturnType<Page['locator']>) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) };
}

const demux = (bytes: Buffer) => demuxMp4(new Uint8Array(bytes).buffer as ArrayBuffer);

function expectSixtyFps(bytes: Buffer, frames: number) {
  const track = demux(bytes);
  expect(bytes.toString('latin1', 4, 8)).toBe('ftyp');
  expect(bytes.indexOf('moov')).toBeLessThan(bytes.indexOf('mdat'));
  expect(track.samples).toHaveLength(frames);
  track.samples.forEach(({ timestamp }, i) =>
    expect(Math.abs(timestamp - (i * 1e6) / 60)).toBeLessThanOrEqual(1),
  );
  return track;
}

/** A prévia em SVG como PNG (data URL), com as fontes da página. */
function renderPreview(page: Page) {
  return page.evaluate(async () => {
    const svg = document.querySelector('[data-auto-stage] svg')!.cloneNode(true) as SVGElement;
    // SVG aberto como imagem não enxerga as fontes da página: elas entram embutidas.
    const faces = await Promise.all(
      [
        ['Regular', 400],
        ['SemiBold', 600],
        ['UltraBold', 800],
      ].map(async ([file, weight]) => {
        const font = await (await fetch(`/brand/fonts/Friends-${file}.woff2`)).blob();
        const url = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(font);
        });
        return `@font-face{font-family:Friends;font-weight:${weight};src:url(${url})}`;
      }),
    );
    const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
    style.textContent = faces.join('');
    svg.prepend(style);
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Number(svg.getAttribute('width'));
    canvas.height = Number(svg.getAttribute('height'));
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    await new Promise((resolve) => setTimeout(resolve, 100));
    context.drawImage(image, 0, 0);
    return canvas.toDataURL();
  });
}

/** Diferença média (0–255) entre a prévia e cada instante do vídeo, ou o PNG. */
async function compareWithPreview(page: Page, bytes: Buffer, type: 'video/mp4' | 'image/png') {
  const preview = await renderPreview(page);
  return page.evaluate(
    async ({ base64, preview, type }) => {
      const pixels = (source: CanvasImageSource, width: number, height: number) => {
        const context = new OffscreenCanvas(width, height).getContext('2d')!;
        context.drawImage(source, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      };
      const open = async (src: string) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return pixels(image, image.naturalWidth, image.naturalHeight);
      };
      const still = await open(preview);
      const difference = (frame: Uint8ClampedArray) => {
        if (frame.length !== still.length) throw new Error('Tamanho diferente da prévia');
        return (
          frame.reduce((sum, value, i) => sum + Math.abs(value - (still[i] ?? 0)), 0) /
          (frame.length * 0.75)
        );
      };
      const url = `data:${type};base64,${base64}`;
      if (type === 'image/png') {
        const last = difference(await open(url));
        return { first: last, last };
      }

      const video = document.createElement('video');
      video.muted = true;
      video.src = URL.createObjectURL(await (await fetch(url)).blob());
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      const seek = async (time: number) => {
        const done = new Promise((resolve) => (video.onseeked = resolve));
        video.currentTime = time;
        await done;
        return pixels(video, video.videoWidth, video.videoHeight);
      };
      return {
        first: difference(await seek(0)),
        last: difference(await seek(video.duration - 1 / 120)),
      };
    },
    { base64: bytes.toString('base64'), preview, type },
  );
}

test.describe('Exportar MP4 (60 fps) (#208)', () => {
  test.describe.configure({ timeout: 90_000 });

  for (const [preset, format, name, width, height] of [
    ['release', 'og', 'cafeina-og-editorial.mp4', 1200, 630],
    ['lamp', 'thumb', 'cafeina-thumb-spotlight.mp4', 1280, 720],
    ['fde', 'square', 'cafeina-square-kinetic.mp4', 1080, 1080],
  ] as const)
    test(`Creative Automation: ${preset} em ${format} termina igual à prévia`, async ({ page }) => {
      const button = await open(page, 'automation');
      await page.locator(`[data-auto-preset="${preset}"]`).click();
      await page.selectOption('#auto-format', format);
      const file = await download(page, button);
      expect(file.name).toBe(name);
      const track = expectSixtyFps(file.bytes, 240);
      expect([track.width, track.height]).toEqual([width, height]);
      await expect(page.locator('#auto-status')).toContainText('Vídeo MP4 baixado');
      const { first, last } = await compareWithPreview(page, file.bytes, 'video/mp4');
      expect(last).toBeLessThan(2.5);
      expect(first).toBeGreaterThan(last * 1.5);
    });

  test('o exportador só chega no clique e o quadro não depende do relógio', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (request) => scripts.push(request.url()));
    // Cada quadro atrasa 5 ms e o relógio da página anda aos saltos: o arquivo continua com 240.
    await page.addInitScript(() => {
      const encode = VideoEncoder.prototype.encode;
      VideoEncoder.prototype.encode = function (...args) {
        const until = performance.now() + 5;
        while (performance.now() < until);
        return encode.apply(this, args);
      };
    });
    const button = await open(page, 'automation');
    const exporters = () => scripts.filter((url) => /video-export|automation-video/.test(url));
    expect(exporters()).toEqual([]);
    const file = await download(page, button);
    expect(exporters().length).toBeGreaterThan(0);
    expectSixtyFps(file.bytes, 240);
  });

  test('o manifesto cita o vídeo só enquanto a peça é a mesma', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const button = await open(page, 'automation');
    const manifest = async () => {
      await page.locator('#auto-copy-manifest').click();
      await expect(page.locator('#auto-status')).toContainText('Manifesto JSON copiado');
      return JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
    };
    expect((await manifest()).video).toBeUndefined();
    const file = await download(page, button);
    await expect(button).not.toHaveAttribute('aria-disabled');
    const kit = await manifest();
    expect(kit.video).toMatchObject({
      file: 'cafeina-og-editorial.mp4',
      container: 'mp4',
      width: 1200,
      height: 630,
      fps: 60,
      durationSeconds: 4,
      frames: 240,
      bytes: file.bytes.length,
    });
    expect(kit.video.codec).toMatch(/^avc1\./);
    expect(kit.seed).toBe(25);
    expect(kit.tokensUsed['--cd-color-brand-energy']).toMatch(/^#fdda0d$/i);
    expect(kit.contrast.wcagAA).toBe(true);
    await page.locator('#auto-headline').fill('Outra peça');
    expect((await manifest()).video).toBeUndefined();
  });

  test('sem VideoEncoder grava WebM; sem gravador, avisa', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'VideoEncoder');
    });
    let button = await open(page, 'automation');
    const file = await download(page, button);
    expect(file.name).toBe('cafeina-og-editorial.webm');
    expect(file.bytes.readUInt32BE(0)).toBe(0x1a45dfa3);
    await expect(page.locator('#auto-status')).toContainText('Vídeo WEBM baixado');

    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'MediaRecorder');
    });
    button = await open(page, 'automation');
    await button.click();
    await expect(page.locator('#auto-status')).toContainText('Este navegador não gera vídeo');
    await expect(button).not.toHaveAttribute('aria-disabled');
  });

  test('se o codificador falha no meio, cai para a gravação', async ({ page }) => {
    await page.addInitScript(() => {
      VideoEncoder.prototype.encode = () => {
        throw new DOMException('falha simulada', 'EncodingError');
      };
    });
    const button = await open(page, 'automation');
    expect((await download(page, button)).name).toBe('cafeina-og-editorial.webm');
  });

  test('Kinetic Typography: quatro tratamentos em 1080p, com movimento reduzido também', async ({
    page,
  }) => {
    const button = await open(page, 'typography');
    for (const [effect, frames] of [
      ['split', 119],
      ['blur-reveal', 124],
      ['mask-reveal', 124],
      ['scramble', 147],
    ] as const) {
      if (effect !== 'split') await page.locator(`[data-kt-effect="${effect}"]`).click();
      const file = await download(page, button);
      expect(file.name).toBe(`cafeina-${effect}.mp4`);
      const track = expectSixtyFps(file.bytes, frames);
      expect([track.width, track.height]).toEqual([1920, 1080]);
      await expect(button).not.toHaveAttribute('aria-disabled');
    }
    await page.locator('[data-kt-effect="marquee"]').click();
    await expect(button).toBeDisabled();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('[data-kt-effect="split"]').click();
    expectSixtyFps((await download(page, button)).bytes, 119);
  });

  for (const route of ['automation', 'typography'] as const)
    test(`${route}: axe zero e sem rolagem lateral em 320 px`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      const button = await open(page, route);
      await button.focus();
      await page.keyboard.press('Enter');
      await page.waitForEvent('download');
      await expect(button).toBeFocused();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });
});

test.describe('Exportar PNG do Creative Automation', () => {
  for (const [preset, format] of [
    ['release', 'og'],
    ['lamp', 'story'],
    ['fde', 'square'],
  ] as const)
    test(`${preset} em ${format} sai igual à prévia, com a fonte da marca`, async ({ page }) => {
      await open(page, 'automation');
      await page.locator(`[data-auto-preset="${preset}"]`).click();
      await page.selectOption('#auto-format', format);
      const file = await download(page, page.locator('#auto-download-png'));
      expect(file.name).toMatch(new RegExp(`^cafeina-${format}-.+\\.png$`));
      await expect(page.locator('#auto-status')).toContainText('exportado direto no navegador');
      const { last } = await compareWithPreview(page, file.bytes, 'image/png');
      expect(last).toBeLessThan(0.5);
    });
});
