import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { htmlRoutes, loadRoutes } from '../scripts/routes.mjs';
import { applyWideFallback, measureOverflow } from './fixtures/fonts/wide-fallback.mjs';

// As seções do /lab/spatial/ montam por IntersectionObserver, na mesma thread que o Spatial
// Design usa para abrir o Three.js no topo da página. Na CI (SwiftShader, vários workers) essa
// abertura segura a thread por vários segundos, então a montagem do Estúdio 3D pode passar dos
// 5 s padrão do expect sem nada errado no código.
const SPATIAL_MOUNT_TIMEOUT = 20_000;

async function scrollLazyLabSections(page: Page) {
  const sectionIds = ['#movimento', '#creative-coding', '#scroll-experiences', '#css-nativo'];

  for (const id of sectionIds) {
    await page.locator(id).evaluate((el) => {
      el.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await page.waitForTimeout(220);
  }
}

/**
 * Espera dois quadros de renderização no thread principal. O Chromium só entrega eventos
 * `change` de `MediaQueryList` e callbacks de `IntersectionObserver` na etapa "update the
 * rendering"; sem um quadro pendente (loops parados, vídeo desenhado só pelo compositor,
 * CPU disputada por outros workers) esses eventos podem atrasar além do timeout.
 */
async function nextRenderingUpdate(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

/** Emula `prefers-reduced-motion` e garante um quadro para entregar o evento `change`. */
async function setReducedMotion(page: Page, reducedMotion: 'reduce' | 'no-preference') {
  await page.emulateMedia({ reducedMotion });
  await nextRenderingUpdate(page);
}

async function assertNoHorizontalOverflow(page: Page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth);
}

/**
 * Sem overflow horizontal e com o título inteiro (#114): `scrollWidth <= clientWidth`, nenhum
 * elemento passa da borda sem um ancestral que o recorte, o h1 não é cortado e nenhuma palavra
 * dele quebra fora de um `&shy;` (o `overflow-wrap: anywhere` do hero não conta como solução).
 */
async function assertTitleFits(page: Page, label: string) {
  const report = await measureOverflow(page);
  expect(report.scrollWidth, `${label}: ${report.offenders.join(', ')}`).toBeLessThanOrEqual(
    report.clientWidth,
  );
  expect(report.offenders, `${label}: elementos além da borda`).toEqual([]);
  expect(report.h1Clipped, `${label}: h1 recortado`).toBe(false);
  expect(report.brokenWords, `${label}: palavras do h1 quebradas no meio`).toEqual([]);
}

test.describe('Foundations (#21) + Engineering', () => {
  test('renders sequential section numbers 01-08 and interactive native components', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/');

    const kickers = await page.locator('.ds__main section .ds__kicker').allTextContents();
    expect(kickers.map((text) => text.slice(0, 2))).toEqual([
      '01',
      '02',
      '03',
      '04',
      '05',
      '06',
      '07',
      '08',
    ]);
    expect(kickers[6]).toContain('07 — Componentes');
    expect(kickers[7]).toContain('08 — Aplicações');

    // Dialog open, Escape close, close button
    const dialog = page.locator('#ds-briefing-dialog');
    await page.locator('#ds-open-dialog').click();
    await expect(dialog).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await page.locator('#ds-open-dialog').click();
    await expect(dialog).toHaveJSProperty('open', true);
    await page.locator('[data-dialog-close]').click();
    await expect(dialog).toHaveJSProperty('open', false);

    // Popover API
    await page.locator('[popovertarget="ds-sla-popover"]').click();
    await expect(page.locator('#ds-sla-popover:popover-open')).toBeVisible();
    await page.keyboard.press('Escape');

    // Exclusive <details name="ds-faq">
    const faqItems = page.locator('.ds-accordion__item');
    await expect(faqItems.nth(0)).toHaveAttribute('open', '');
    await expect(faqItems.nth(1)).not.toHaveAttribute('open', '');
    await faqItems.nth(1).locator('summary').click();
    await expect(faqItems.nth(1)).toHaveAttribute('open', '');
    await expect(faqItems.nth(0)).not.toHaveAttribute('open', '');

    // Scope chips + native form submission
    const secondChip = page.locator('[data-scope-chip]').nth(1);
    await secondChip.click();
    await expect(secondChip).toHaveAttribute('aria-pressed', 'true');
    await page.fill('#ds-field-name', 'Dot7 Tecnologia');
    await page.fill('#ds-field-email', 'contato@dot7.com.br');
    await page.fill('#ds-field-notes', 'Nova landing B2B com foco em conversão e performance.');
    await page.locator('#ds-briefing-form button[type="submit"]').click();
    await expect(page.locator('#ds-form-status')).toContainText(
      'Briefing validado para Dot7 Tecnologia',
    );
    await expect(page.locator('#ds-form-status')).toContainText('AI Imaging & 3D');

    await assertNoHorizontalOverflow(page);
    const desktopAxe = await new AxeBuilder({ page }).analyze();
    expect(desktopAxe.violations).toEqual([]);

    // 320px mobile check
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(100);
    await assertNoHorizontalOverflow(page);
    const mobileAxe = await new AxeBuilder({ page }).analyze();
    expect(mobileAxe.violations).toEqual([]);
  });

  test('engineering page passes axe-core and 320px overflow check', async ({ page }) => {
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/engineering/');
      await assertNoHorizontalOverflow(page);
      const result = await new AxeBuilder({ page }).analyze();
      expect(result.violations).toEqual([]);
    }
  });
});

test.describe('Creative Lab & Accessibility (#17)', () => {
  test('zero initial MP4 load, independent video playback, and offscreen pause', async ({
    page,
  }) => {
    const mp4Requests: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('.mp4')) mp4Requests.push(req.url());
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');
    await page.waitForTimeout(200);
    expect(mp4Requests).toHaveLength(0);

    // Play #film independently on /lab/
    const filmVideo = page.locator('#film');
    await filmVideo.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await filmVideo.evaluate(async (v: HTMLVideoElement) => {
      await v.play();
    });
    await page.waitForTimeout(450);
    const filmState = await filmVideo.evaluate((v: HTMLVideoElement) => ({
      paused: v.paused,
      currentTime: v.currentTime,
    }));
    expect(filmState.paused).toBe(false);
    expect(filmState.currentTime).toBeGreaterThan(0);
    await filmVideo.evaluate((v: HTMLVideoElement) => v.pause());

    // Verify #lamp-default-video, offscreen pause, and opt-in scroll video on /lab/film/
    await page.goto('/lab/film/#cinematography-studio');
    await page.waitForTimeout(200);
    expect(mp4Requests).toHaveLength(1);
    await expect(page.locator('#lamp-scroll-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#lamp-scroll-stage')).toBeHidden();

    const lampVideo = page.locator('#lamp-default-video');
    await lampVideo.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await lampVideo.evaluate(async (v: HTMLVideoElement) => {
      await v.play();
    });
    await page.waitForTimeout(450);
    const lampState = await lampVideo.evaluate((v: HTMLVideoElement) => ({
      paused: v.paused,
      muted: v.muted,
      currentTime: v.currentTime,
    }));
    expect(lampState.paused).toBe(false);
    expect(lampState.muted).toBe(true);
    expect(lampState.currentTime).toBeGreaterThan(0);

    // Offscreen IntersectionObserver pauses playing video
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(250);
    await expect(lampVideo).toHaveJSProperty('paused', true);

    // Opt-in scroll video entry, chapter jump, and exit back to manual player
    const lampScrollToggle = page.locator('#lamp-scroll-toggle');
    await lampScrollToggle.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
    await lampScrollToggle.click();
    await expect(lampScrollToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#lamp-scroll-stage')).toBeVisible();

    await page.locator('[data-lamp-chapter="1"]').click();
    await expect(page.locator('#lamp-scroll-caption-title')).toHaveText('Vidro âmbar');

    await page.locator('#lamp-scroll-exit').click();
    await expect(page.locator('#lamp-scroll-stage')).toBeHidden();
    await expect(lampScrollToggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('portrait comparator drag in both directions aligns handle, plus DS 2.4-2.6 sanity', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/imaging/');

    // Portrait Studio bi-directional drag & divider alignment
    const compareStage = page.locator('#portrait-compare-stage');
    const range = page.locator('#portrait-compare-range');
    const divider = page.locator('.portrait-compare__divider');
    await compareStage.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
    await expect(compareStage).toHaveClass(/is-interactive/);

    const box = await compareStage.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;

    const dragToPct = async (pct: number) => {
      const targetX = box.x + box.width * pct;
      const targetY = box.y + box.height * 0.5;
      await page.mouse.move(box.x + box.width * 0.5, targetY);
      await page.mouse.down();
      await page.mouse.move(targetX, targetY, { steps: 6 });
      await page.mouse.up();
      const rangeVal = Number(await range.inputValue());
      expect(Math.abs(rangeVal - Math.round(pct * 100))).toBeLessThanOrEqual(4);
      const divBox = await divider.boundingBox();
      expect(divBox).not.toBeNull();
      if (divBox) {
        const divCenter = divBox.x + divBox.width / 2;
        const expectedCenter = box.x + box.width * (rangeVal / 100);
        expect(Math.abs(divCenter - expectedCenter)).toBeLessThanOrEqual(3);
      }
    };

    await dragToPct(0.24);
    await dragToPct(0.76);

    // Creative Automation contrast fix & Motion Branding modes on dedicated routes
    await page.goto('/lab/automation/');
    const contrastBadge = page.locator('#auto-contrast-badge');
    await expect(contrastBadge).toContainText('17.36:1 (AAA)');
    await page.selectOption('#auto-theme', 'energy');
    await expect(contrastBadge).toContainText('15.21:1 (AAA)');

    await page.goto('/lab/branding/');
    await page.locator('[data-mb-mode="spatial"]').click();
    await expect(page.locator('[data-mb-stage]')).toHaveAttribute('data-mode', 'spatial');
  });

  test('maintains a centered 2x crop and respects reduced motion (#24)', async ({ page }) => {
    await page.goto('/lab/#cinematography');
    const film = page.locator('#film');
    const loop = page.locator('#film-loop');
    await loop.check();
    await expect(film).toHaveJSProperty('loop', true);
    await page.selectOption('#film-frame', 'detail');
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(film).toHaveCSS('object-fit', 'cover');
      await expect(film).toHaveCSS('object-position', '50% 50%');
      const crop = await film.evaluate((video) => {
        const css = getComputedStyle(video);
        return css.getPropertyValue('object-view-box') === 'inset(25%)'
          ? 2
          : new DOMMatrixReadOnly(css.transform).a;
      });
      expect(crop).toBe(2);
      await expect(page.locator('.film-frames figure')).toHaveCount(2);
      expect((await loop.locator('..').boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await assertNoHorizontalOverflow(page);
      const audit = await new AxeBuilder({ page }).include('#cinematography').analyze();
      expect(audit.violations).toEqual([]);
    }
    await setReducedMotion(page, 'reduce');
    await expect(loop).toBeDisabled();
    await expect(loop).not.toBeChecked();
    await expect(film).toHaveJSProperty('loop', false);
  });

  test('passes axe-core and 320px/1280px overflow checks on /lab/ and dedicated MPA studio routes', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');
    await scrollLazyLabSections(page);
    await expect(page.locator('#cinematography-studio')).not.toContainText(/DS 2\./);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(150);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    // Dedicated Spatial route (#spatial-design sliders + aria-valuetext + axe)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/spatial/');
    await page.locator('#spatial-reset').click();
    for (const [id, initial, updated] of [
      ['angle', '28 graus', '29 graus'],
      ['pitch', '14 graus', '15 graus'],
      ['lens', '420, campo vertical de 46 graus', '421, campo vertical de 46 graus'],
      ['light', '55% à esquerda', '54% à esquerda'],
    ]) {
      const slider = page.locator('#spatial-' + id);
      await expect(slider).toHaveAttribute('aria-valuetext', initial);
      await slider.press('ArrowRight');
      await expect(slider).toHaveAttribute('aria-valuetext', updated);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page);

    // Dedicated Automation route (#21 / batch grid + axe)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/automation/');
    await page.locator('#auto-grid-toggle').click();
    await expect(page.locator('#auto-batch')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(page);

    // Dedicated Imaging, Film & Branding full-page a11y + 320px checks
    for (const route of ['/lab/imaging/', '/lab/film/', '/lab/branding/']) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(route);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.setViewportSize({ width: 320, height: 568 });
      await assertNoHorizontalOverflow(page);
    }
  });
});

test.describe('Kinetic Typography Studio (#8) & Reduced Motion', () => {
  test('supports editable unicode text, split modes, pause/play/reset, and live reduced-motion change', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/typography/');

    const kineticSection = page.locator('#kinetic-typography');
    await kineticSection.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );

    const srPhrase = page.locator('[data-kt-sr]');
    const visualPhrase = page.locator('[data-kt-visual]');
    await expect(srPhrase).toHaveText('Código que ganha movimento.');
    await expect(visualPhrase).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('#kt-count-badge')).toHaveText('4 palavras');

    // Editable text with accents, emoji, and multiline break
    await page.fill('#kt-text', 'Café & Código ⚡\nRecife — PE');
    await expect(srPhrase).toHaveText('Café & Código ⚡\nRecife — PE');

    // Switch split units (grapheme, line, word)
    await page.selectOption('#kt-unit', 'grapheme');
    await expect(page.locator('#kt-count-badge')).toContainText('grafemas');
    await page.selectOption('#kt-unit', 'line');
    await expect(page.locator('#kt-count-badge')).toContainText('linhas');
    await page.selectOption('#kt-unit', 'word');
    await expect(page.locator('#kt-count-badge')).toContainText('palavras');

    // Empty text safety + pause/restart/reset controls
    await page.fill('#kt-text', '   ');
    await expect(page.locator('#kt-count-badge')).toHaveText('0 unidades');
    await page.locator('#kt-reset').click();
    await expect(page.locator('#kt-text')).toHaveValue('Código que ganha movimento.');
    await expect(srPhrase).toHaveText('Código que ganha movimento.');

    await page.locator('#kt-restart').click();
    await page.locator('#kt-pause').click();
    await expect(page.locator('#kt-pause')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#kt-play').click();
    await expect(page.locator('#kt-pause')).toHaveAttribute('aria-pressed', 'false');

    // Keyboard Tab navigation
    await page.keyboard.press('Tab');
    await expect(page.locator('#kt-pause')).toBeFocused();
    const pauseFocusState = await page.locator('#kt-pause').evaluate((el) => ({
      focusVisible: el.matches(':focus-visible'),
      outlineStyle: getComputedStyle(el).outlineStyle,
    }));
    expect(pauseFocusState.focusVisible).toBe(true);
    expect(pauseFocusState.outlineStyle).not.toBe('none');

    // Dynamic prefers-reduced-motion switch mid-session
    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#kt-pause')).toBeDisabled();
    await expect(page.locator('#kt-status')).toContainText('Movimento reduzido ativo');

    await page.goto('/lab/');
    await scrollLazyLabSections(page);
    await expect(page.locator('#film-loop')).toBeDisabled();
    await expect(page.locator('#scroll-sticky')).toBeDisabled();

    await page.goto('/lab/spatial/');
    await expect(page.locator('#spatial-orbit')).toBeDisabled();
  });

  test('switches all 11 treatments (#9-#11, #239), keeps 320px/axe clean, and validates escaped snippets (#12)', async ({
    page,
    context,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/typography/');

    const kineticSection = page.locator('#kinetic-typography');
    await kineticSection.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
    await expect(page.locator('[data-kt-stage]')).toHaveCSS('touch-action', 'pan-y');

    const hostileText = 'Teste "Cafeína" & <tag> \'2.7\' `crase` </script> ⚡';
    const srPhrase = page.locator('[data-kt-sr]');
    await expect(srPhrase).toHaveCount(1);
    // O módulo chega quando a seção aparece: texto digitado antes disso não teria quem o lesse. O
    // aviso depende de um quadro novo, que na CI espera a GPU de software terminar a página 3D do
    // teste anterior, no mesmo navegador.
    await expect(page.locator('[data-kt-visual]')).toBeVisible({ timeout: 20_000 });
    await page.fill('#kt-text', hostileText);
    await expect(srPhrase).toHaveText(hostileText);
    await expect(page.locator('[data-kt-visual]')).toHaveAttribute('aria-hidden', 'true');

    // Split Text uses unclipped .kt-split-token without shutter bars
    await expect(page.locator('.kt-split-token').first()).toBeVisible();
    await expect(page.locator('.kt-mask-bar')).toHaveCount(0);

    // Blur Reveal (#239): optical focus lock without rotation, settles to filter: none
    await page.locator('[data-kt-effect="blur-reveal"]').click();
    await expect(page.locator('.kt-blur-token').first()).toBeVisible();
    await expect(page.locator('#kt-status')).toContainText('foco óptico');
    await expect
      .poll(() =>
        page
          .locator('.kt-blur-token')
          .first()
          .evaluate((el) => getComputedStyle(el).filter),
      )
      .toBe('none');

    // Text Scramble keeps single SR node and settles back to exact original text
    await page.locator('[data-kt-effect="scramble"]').click();
    await expect(srPhrase).toHaveText(hostileText);
    await page.waitForTimeout(1100);
    await expect(page.locator('[data-kt-visual]')).toHaveText(hostileText);

    // Mask Reveal mounts editorial shutter bars (.kt-mask-bar) + Marquee (bidirectional)
    await page.locator('[data-kt-effect="mask-reveal"]').click();
    await expect(page.locator('#kt-pause')).toBeEnabled();
    expect(await page.locator('.kt-mask-bar').count()).toBeGreaterThan(0);
    await page.locator('[data-kt-effect="marquee"]').click();
    await expect(page.locator('.kt-marquee__track')).toBeVisible();

    // Fluid Typography runs live container animation + scales cleanly on manual width change
    await page.fill('#kt-text', 'Engenharia B2B que se nota.');
    await page.locator('[data-kt-effect="fluid"]').click();
    const wideSize = await page
      .locator('.kt-fluid-phrase')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const fluidAnimCount = await page
      .locator('.kt-fluid-box')
      .evaluate((el) => el.getAnimations().length);
    expect(fluidAnimCount).toBeGreaterThan(0);
    await page.locator('#kt-fluid-width').fill('45');
    await page.locator('#kt-fluid-width').dispatchEvent('input');
    const narrowSize = await page
      .locator('.kt-fluid-phrase')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(wideSize).toBeGreaterThan(narrowSize);

    // Image Mask (background-clip: text) + seletor de preenchimento sem retratos
    await page.locator('[data-kt-effect="image-mask"]').click();
    const imgMask = page.locator('.kt-image-knockout');
    await expect(imgMask).toBeVisible();
    await page.selectOption('#kt-image-fill', 'aneis');
    await expect(page.locator('#kt-count-badge')).toHaveText('Anéis · Linhas âmbar');
    const maskBg = await imgMask.evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(maskBg).toContain('aneis');
    expect(maskBg).not.toContain('portraits');

    // Video Mask: warm-up on intent, stencil cutout + #kt-mask-video, offscreen pause, reduced motion
    const videoBtn = page.locator('[data-kt-effect="video-mask"]');
    await videoBtn.focus();
    await expect(videoBtn).toHaveAttribute('data-warmed', 'true');
    await videoBtn.click();
    await expect(page.locator('.kt-video-stage__stencil')).toBeVisible();
    const maskVideo = page.locator('#kt-mask-video');
    await expect(maskVideo).toBeAttached();
    await expect(maskVideo).toHaveJSProperty('muted', true);
    await expect(maskVideo).toHaveJSProperty('playsInline', true);
    await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(250);
    await expect(maskVideo).toHaveJSProperty('paused', true);

    await kineticSection.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
    await setReducedMotion(page, 'reduce');
    await expect(maskVideo).toHaveJSProperty('paused', true);
    await setReducedMotion(page, 'no-preference');

    // 3D (volumetric extrusion slices), Scroll (HUD + wavefront), Interactive (grapheme springs)
    await page.locator('[data-kt-effect="3d"]').click();
    await expect(page.locator('#kt-pause')).toBeEnabled();
    await expect(page.locator('.kt-3d-slice').first()).toBeAttached();
    expect(await page.locator('.kt-3d-slice').count()).toBeGreaterThanOrEqual(6);
    await page.locator('[data-kt-stage]').focus();
    await page.keyboard.press('ArrowRight');

    await page.locator('[data-kt-effect="scroll"]').click();
    await expect(page.locator('.kt-scroll-hud')).toBeVisible();
    await expect(page.locator('[data-kt-scroll-fill]')).toBeAttached();
    await page.locator('#kt-scrub').fill('80');
    await page.locator('#kt-scrub').dispatchEvent('input');
    await expect(page.locator('[data-kt-scroll-pct]')).toHaveText('80%');

    await page.locator('[data-kt-effect="interactive"]').click();
    await expect(page.locator('.kt-token--interactive').first()).toBeVisible();
    expect(await page.locator('.kt-token--interactive').count()).toBeGreaterThanOrEqual(10);
    await page.locator('[data-kt-stage]').focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(100);

    // Escape + isolated execution test across ALL 11 treatments with hostile input (#12, #239)
    await page.fill('#kt-text', hostileText);
    const effects = [
      'split',
      'blur-reveal',
      'mask-reveal',
      'scramble',
      'marquee',
      'fluid',
      'image-mask',
      'video-mask',
      '3d',
      'scroll',
      'interactive',
    ] as const;

    const isoPage = await context.newPage();
    const isoErrors: string[] = [];
    isoPage.on('pageerror', (err) => isoErrors.push(err.message));

    for (const eff of effects) {
      await page.locator(`[data-kt-effect="${eff}"]`).click();
      await expect(page.locator('#kt-code-deps')).toContainText('0 dependências');
      await expect(page.locator('#kt-code-tokens li').first()).toBeVisible();
      await expect(page.locator('#kt-code-output')).toContainText(
        'Teste &quot;Cafeína&quot; &amp;',
      );
      const snippetCode = await page.locator('#kt-code-output').textContent();
      expect(snippetCode).toBeTruthy();
      expect(snippetCode).not.toContain('`crase` </script>');

      await isoPage.setContent(snippetCode ?? '');
      await expect(isoPage.locator('.cd-kt__sr')).toHaveText(hostileText);
    }
    expect(isoErrors).toEqual([]);
    await isoPage.close();

    // Clipboard fallback to manual selection when clipboard fails (#12)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('denied')) },
      });
    });
    await page.locator('#kt-copy-code').click();
    await expect(page.locator('#kt-copy-status')).toContainText('código selecionado manualmente');
    const selectedLen = await page.evaluate(() => window.getSelection()?.toString().length ?? 0);
    expect(selectedLen).toBeGreaterThan(200);

    // 320px + axe-core verification on #kinetic-typography
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(150);
    await assertNoHorizontalOverflow(page);
    const kineticAxe = await new AxeBuilder({ page }).include('#kinetic-typography').analyze();
    expect(kineticAxe.violations).toEqual([]);
  });
});

test.describe('Art Direction Studio (#13) + JS Budgets & Visual Refs (#18)', () => {
  test('renders static hero LCP without JS and supports typographic directions, modal, and reduced motion (#13)', async ({
    browser,
    page,
  }) => {
    // No-JS static LCP check at 1440px and 390px
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/branding/#art-direction');
    await noJsPage
      .locator('#art-direction')
      .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await expect(noJsPage.locator('#ad-hero-headline')).toContainText(
      'Código que ganha movimento.',
    );
    // Pôster só tipográfico, sem fotografia (pedido do Thiago): pronto em HTML/CSS.
    await expect(noJsPage.locator('#ad-poster')).toBeVisible();
    await expect(noJsPage.locator('#ad-poster')).toContainText('Cd.');
    await expect(noJsPage.locator('#art-direction img')).toHaveCount(0);
    await expect(noJsPage.locator('#ad-brand-svg')).toBeVisible();
    await noJsPage.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(noJsPage);
    await noJsContext.close();

    // Interactive JS check on dedicated /lab/branding/
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/branding/#art-direction');
    await page
      .locator('#art-direction')
      .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));

    await page.locator('button[data-ad-direction="manifesto"]').click();
    await expect(page.locator('#ad-poster-caption')).toContainText('Manifesto · Hero');
    await expect(page.locator('#ad-poster')).toHaveAttribute('data-ad-direction', 'manifesto');
    await expect(page.locator('button[data-ad-direction="manifesto"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.locator('#ad-open-briefing').click();
    await expect(page.locator('#ad-briefing-dialog')).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#ad-briefing-dialog')).toHaveJSProperty('open', false);

    await page.locator('#ad-replay-hero').click();
    await expect(page.locator('#ad-status')).toContainText('Entrada tipográfica');

    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#ad-parallax-toggle')).toBeDisabled();

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    const artAxe = await new AxeBuilder({ page }).include('#art-direction').analyze();
    expect(artAxe.violations).toEqual([]);
  });

  test('keeps optional JS/video out of initial /lab/ load, preserves visible focus, and saves 390px/1440px visual references (#18)', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/');
    await page.waitForTimeout(250);

    const forbiddenInitial = [
      'gsap',
      'ScrollTrigger',
      'portrait-studio',
      'spatial-studio',
      'automation-studio',
      'motion-branding',
      'kinetic-typography',
      'kinetic-snippets',
      'kinetic-spatial',
      'art-direction',
      'product-studio',
      'industrial-pilot',
      'graphics',
      'scroll-video',
      'product-3d',
      'scroll-narrative',
      '.glb',
      '.mp4',
    ];
    for (const url of requestedUrls) {
      for (const token of forbiddenInitial) {
        expect(url).not.toContain(token);
      }
    }

    // Visible focus check on /lab/ via keyboard Tab
    await page.keyboard.press('Tab');
    const firstFocusedOutline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? getComputedStyle(el).outlineStyle : 'none';
    });
    expect(firstFocusedOutline).not.toBe('none');

    // Stabilized visual references in 390px and 1440px with reduced-motion + fonts.ready
    const refDir = 'test-results/visual-references';
    mkdirSync(refDir, { recursive: true });
    await setReducedMotion(page, 'reduce');

    const captureRef = async (
      route: string,
      width: number,
      height: number,
      fileName: string,
      anchor?: string,
    ) => {
      await page.setViewportSize({ width, height });
      await page.goto(route);
      if (anchor) {
        await page
          .locator(anchor)
          .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
        await page.waitForTimeout(220);
      }
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.waitForTimeout(150);
      await assertNoHorizontalOverflow(page);
      const outPath = `${refDir}/${fileName}`;
      await page.screenshot({ path: outPath });
      expect(statSync(outPath).size).toBeGreaterThan(5_000);
    };

    await captureRef('/', 1440, 900, 'foundations-1440.png');
    await captureRef('/', 390, 844, 'foundations-390.png');
    await captureRef('/lab/', 1440, 900, 'lab-hub-1440.png');
    await captureRef('/lab/film/', 1440, 900, 'lab-product-1440.png', '#cinematography-studio');
    await captureRef('/lab/film/', 390, 844, 'lab-product-390.png', '#cinematography-studio');
    await captureRef('/lab/branding/', 1440, 900, 'lab-art-direction-1440.png', '#art-direction');
    await captureRef('/lab/branding/', 390, 844, 'lab-art-direction-390.png', '#art-direction');
    await captureRef('/lab/branding/', 1440, 900, 'lab-industrial-1440.png', '#industrial-pilot');
    await captureRef('/lab/branding/', 390, 844, 'lab-industrial-390.png', '#industrial-pilot');
    await captureRef('/lab/spatial/', 1440, 900, 'lab-spatial-1440.png');
    await captureRef('/lab/automation/', 1440, 900, 'lab-automation-1440.png');
    await captureRef('/lab/typography/', 1440, 900, 'lab-typography-1440.png');
    await captureRef('/lab/typography/', 390, 844, 'lab-typography-390.png');
    await captureRef('/engineering/', 1440, 900, 'engineering-1440.png', '#orcamentos');
    await captureRef('/engineering/', 390, 844, 'engineering-390.png', '#orcamentos');
  });
});

test.describe('Product Composition Luz de estúdio (#14) & Specialty Nav (#16)', () => {
  test('renders static product composition without JS and handles video mask, chapter jumps, dialog, and reduced motion (#14)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/film/#cinematography-studio');
    await expect(noJsPage.locator('#lamp-mask-stage')).toHaveAttribute(
      'data-video-active',
      'false',
    );
    await expect(noJsPage.locator('.lamp-mask-visual__stencil')).toContainText('Luz de estúdio.');
    await expect(noJsPage.locator('#lamp-webgl-link')).toHaveAttribute(
      'href',
      '/lab/spatial/#spatial-design',
    );
    await expect(noJsPage.locator('#cinematography-studio')).not.toContainText(/DS 2\./);
    await noJsPage.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(noJsPage);
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/film/#cinematography-studio');
    const studioSection = page.locator('#cinematography-studio');
    const maskStage = page.locator('#lamp-mask-stage');
    await maskStage.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));

    const maskToggle = page.locator('#lamp-mask-toggle');
    await expect(maskToggle).toBeEnabled();
    await maskToggle.focus();
    await expect(maskToggle).toHaveAttribute('data-warmed', 'true');
    // Seções lazy acima podem mudar de altura depois da primeira rolagem; o palco precisa estar
    // visível no clique, senão o IntersectionObserver pausa a máscara (comportamento correto).
    await maskStage.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await nextRenderingUpdate(page);
    await maskToggle.click();
    await expect(maskToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(maskStage).toHaveAttribute('data-video-active', 'true');
    await expect(page.locator('#lamp-mask-video')).toHaveJSProperty('paused', false);

    // Offscreen IntersectionObserver pauses mask video and resets toggle
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await nextRenderingUpdate(page);
    await expect(page.locator('#lamp-mask-video')).toHaveJSProperty('paused', true);
    await expect(maskToggle).toHaveAttribute('aria-pressed', 'false');

    // Return to section, jump directly to chapter 2 in manual player, test dialog & pipeline <details>
    await studioSection.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );
    const chapter2Btn = page.locator('[data-lamp-jump="1"]');
    await chapter2Btn.click();
    await expect(chapter2Btn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#lamp-chapter-readout')).toContainText('02 · Vidro âmbar');
    await expect
      .poll(async () =>
        page.locator('#lamp-default-video').evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeGreaterThan(3.5);

    const pipelineItems = page.locator('#cinematography-studio .ad-offers__item');
    await expect(pipelineItems.nth(0)).toHaveAttribute('open', '');
    await pipelineItems.nth(1).locator('summary').click();
    await expect(pipelineItems.nth(1)).toHaveAttribute('open', '');
    await expect(pipelineItems.nth(0)).not.toHaveAttribute('open', '');

    await page.locator('#lamp-open-dialog').click();
    await expect(page.locator('#lamp-product-dialog')).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#lamp-product-dialog')).toHaveJSProperty('open', false);

    // Reduced motion disables video mask and scroll-video triggers
    await setReducedMotion(page, 'reduce');
    await expect(maskToggle).toBeDisabled();
    await expect(page.locator('#lamp-scroll-toggle')).toBeDisabled();

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    const productAxe = await new AxeBuilder({ page }).include('#cinematography-studio').analyze();
    expect(productAxe.violations).toEqual([]);
  });

  test('lists every studio once in 4 groups on the Lab hub and validates standalone /lab/typography/ route (#16)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');

    const groups = page.locator('.experience-index__group');
    await expect(groups).toHaveCount(4);
    const groupNames = ['Para negócios', 'Imagem e filme', '3D e código', 'Marca e interação'];
    await expect(page.locator('.experience-index__label')).toHaveText(groupNames);
    await expect(page.locator('.hub-group h3')).toHaveText(groupNames);

    // Menu e grade: um link por estúdio do routes.json, na mesma ordem
    const manifest = JSON.parse(readFileSync('routes.json', 'utf8')) as {
      apps: Record<string, { routes: { path: string; internal?: boolean }[] }>;
    };
    const studios = manifest.apps['creative-lab'].routes
      .filter((route) => route.path !== '/' && !route.internal)
      .map((route) => '/lab' + route.path);
    const hrefs = (selector: string) =>
      page.locator(selector).evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
    const menu = await hrefs('.experience-index a');
    expect([...menu].sort()).toEqual([...studios].sort());
    expect(await hrefs('.hub-card a')).toEqual(menu);
    await expect(page.locator('.lab-hero .experience-kicker')).toContainText(
      `${studios.length} estúdios`,
    );
    await expect(page.locator('.hub-feature')).toHaveCount(3);

    // Hero: escultura ao vivo com movimento, foto com movimento reduzido
    const art = page.locator('.hub-hero__art');
    await setReducedMotion(page, 'no-preference');
    await page.reload();
    await expect(art.locator('canvas')).toBeVisible();
    await expect(art.locator('img')).toBeHidden();
    await setReducedMotion(page, 'reduce');
    await expect(art.locator('img')).toBeVisible();
    await expect(art.locator('canvas')).toBeHidden();
    await setReducedMotion(page, 'no-preference');

    // As âncoras antigas da home continuam levando ao card ou à demo certa
    for (const id of [
      'movimento',
      'cinematography',
      'cinematography-studio',
      'cinema',
      'creative-coding',
      'spatial-design',
      'scroll-experiences',
      'css-nativo',
      'portrait-studio',
      'creative-automation',
      'motion-branding',
      'kinetic-typography',
      'art-direction',
      'industrial-pilot',
      'showcase',
      'interaction-studio',
      'vfx-bench',
      'ai-studio',
      'commerce-studio',
      'real-estate-route',
    ]) {
      await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
    }

    // Os títulos dos cards têm view-transition-name único
    const vtNames = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-vt]')).map((el) =>
        getComputedStyle(el).getPropertyValue('view-transition-name'),
      ),
    );
    expect(vtNames.length).toBeGreaterThanOrEqual(8);
    expect(new Set(vtNames).size).toBe(vtNames.length);

    await setReducedMotion(page, 'reduce');
    const reducedVt = await page
      .locator('[data-vt]')
      .first()
      .evaluate((el) => getComputedStyle(el).getPropertyValue('view-transition-name'));
    expect(reducedVt).toBe('none');
    await setReducedMotion(page, 'no-preference');

    // Check standalone route /lab/typography/
    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));
    await page.goto('/lab/typography/');
    await expect(page.locator('[data-kt-sr]')).toHaveText('Código que ganha movimento.');
    await expect(page.locator('.kt-split-token').first()).toBeVisible();

    for (const unrelated of [
      'portrait-studio',
      'spatial-studio',
      'automation-studio',
      'motion-branding',
      'art-direction',
      'product-studio',
      'industrial-pilot',
      'gsap',
      'ScrollTrigger',
      '.mp4',
    ]) {
      expect(requestedUrls.some((url) => url.includes(unrelated))).toBe(false);
    }

    await page.locator('[data-kt-effect="mask-reveal"]').click();
    await expect(page.locator('.kt-mask-bar').first()).toBeVisible();

    await assertNoHorizontalOverflow(page);
    const desktopAxe = await new AxeBuilder({ page }).analyze();
    expect(desktopAxe.violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    const mobileAxe = await new AxeBuilder({ page }).analyze();
    expect(mobileAxe.violations).toEqual([]);
  });

  test('serves the experimental CSS gallery on its own /lab/css/ route (#22)', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');
    await expect(page.locator('#native-frontier')).toHaveCount(0);
    await expect(page.locator('.hub-card a[href="/lab/css/"]')).toBeVisible();

    const requestedUrls: string[] = [];
    page.on('request', (req) => requestedUrls.push(req.url()));
    await page.goto('/lab/css/');
    await expect(page.locator('#native-frontier [data-nx]')).toHaveCount(22);
    // The module mounts on the route and stamps every support badge.
    await expect(page.locator('#native-frontier [data-nx-badge]:not([data-state])')).toHaveCount(0);
    await expect(page.locator('#nx-summary')).toContainText('neste navegador');
    for (const unrelated of [
      'portrait-studio',
      'kinetic-typography',
      'motion-branding',
      'industrial-pilot',
      'gsap',
    ]) {
      expect(requestedUrls.some((url) => url.includes(unrelated))).toBe(false);
    }

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Motion (#movimento)', () => {
  test('compares curves with spring, graph, slow motion, frame trail, live code and reduced motion', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/#movimento');
    const section = page.locator('#movimento');
    await expect(section.locator('#motion-controls')).toBeEnabled();

    // The spring token is selectable and updates graph, title and code.
    const initialPath = await page.locator('#motion-graph-curve').getAttribute('d');
    await page.selectOption('#motion-easing', 'spring');
    await expect(page.locator('#motion-graph-curve')).not.toHaveAttribute('d', initialPath ?? '');
    await expect(page.locator('#motion-graph-title')).toContainText('passa do ponto de chegada');
    await expect(page.locator('#motion-code-output')).toContainText(
      "token('--cd-motion-easing-spring')",
    );
    await page.selectOption('#motion-duration', 'emphasis');
    await expect(page.locator('#motion-code-output')).toContainText('{ duration: 700 }');

    // Frame trail: 11 ghosts per track, and the spring overshoots the arrival point.
    await page.check('#motion-trail');
    await expect(section.locator('[data-trail="chosen"] b')).toHaveCount(11);
    const peak = await section
      .locator('[data-trail="chosen"] b')
      .evaluateAll((ghosts) =>
        Math.max(...ghosts.map((b) => Number((b as HTMLElement).style.getPropertyValue('--p')))),
      );
    expect(peak).toBeGreaterThan(1);

    // Slow motion plays every animation at a quarter of the speed.
    await page.check('#motion-slow');
    await page.click('#motion-play');
    await expect(page.locator('#motion-status')).toContainText('câmera lenta: 2800 ms');
    const rates = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#movimento [data-motion], #movimento svg *'), (el) =>
        el.getAnimations().map((animation) => animation.playbackRate),
      ).flat(),
    );
    expect(rates.length).toBeGreaterThanOrEqual(5);
    expect(new Set(rates)).toEqual(new Set([0.25]));

    // Reduced motion: final frame and trail, no running animation.
    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#motion-status')).toContainText('Movimento reduzido');
    await expect(page.locator('#motion-slow')).toBeDisabled();
    const running = await page.evaluate(
      () => document.querySelector('#movimento')!.getAnimations({ subtree: true }).length,
    );
    expect(running).toBe(0);
    await page.uncheck('#motion-trail');
    await expect(section.locator('[data-trail="chosen"]')).not.toHaveAttribute('hidden');
    await expect(section.locator('[data-trail="chosen"] b').last()).toBeVisible();
    await setReducedMotion(page, 'no-preference');

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).include('#movimento').analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).include('#movimento').analyze()).violations).toEqual([]);
  });
});

test.describe('Scroll Experiences (#scroll-experiences)', () => {
  test('drives parallax and progress in CSS, tracks chapters, jumps by link and honors reduced motion', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/#scroll-experiences');
    const section = page.locator('#scroll-experiences');
    // The module mounts lazily once the section scrolls into view.
    await section.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    await expect(section).toHaveAttribute('data-engine', 'css');
    await expect(page.locator('#scroll-status')).toContainText('CSS nativo');

    const storyTop = await page
      .locator('#scroll-story')
      .evaluate((el) => el.getBoundingClientRect().top + scrollY);
    const offsets = async () =>
      page
        .locator('.scroll-frame')
        .evaluateAll((frames) =>
          frames.map((frame) => Number(getComputedStyle(frame).getPropertyValue('--frame-offset'))),
        );
    await page.evaluate((y) => scrollTo({ top: y - 300, behavior: 'instant' }), storyTop);
    await page.waitForTimeout(150);
    const before = await offsets();
    await page.evaluate((y) => scrollTo({ top: y + 400, behavior: 'instant' }), storyTop);
    await page.waitForTimeout(150);
    const after = await offsets();
    expect(after[0]).toBeGreaterThan(before[0]! + 10);
    await expect(page.locator('#scroll-chapters [aria-current="step"]')).toHaveAttribute(
      'data-chapter',
      '1',
    );

    // Chapter links jump to where each frame settles and move focus to it.
    await setReducedMotion(page, 'no-preference');
    await page.locator('#scroll-chapters a[data-chapter="2"]').click();
    await expect(page.locator('#scroll-step-2')).toBeFocused();
    await expect(page.locator('#scroll-step-2')).toHaveAttribute('data-active', 'true');
    await expect(page.locator('#scroll-chapters a[data-chapter="2"]')).toHaveAttribute(
      'aria-current',
      'step',
    );

    // Every frame layer is covered by the image (no visible edge during the parallax).
    const covered = await page
      .locator('.scroll-frame')
      .evaluateAll((frames) =>
        frames.every((frame) => getComputedStyle(frame, '::after').backgroundSize === 'cover'),
      );
    expect(covered).toBe(true);

    // Pausing stops the CSS parallax.
    await page.locator('#scroll-toggle').click();
    await expect(page.locator('#scroll-toggle')).toHaveAttribute('aria-pressed', 'false');
    expect(await offsets()).toEqual([0, 0, 0]);
    await page.locator('#scroll-toggle').click();

    // Reduced motion: controls disabled, no parallax, chapters still navigate.
    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#scroll-toggle')).toBeDisabled();
    await expect(page.locator('#scroll-sticky')).toBeDisabled();
    await expect(page.locator('#scroll-status')).toContainText('Movimento reduzido');
    expect(await offsets()).toEqual([0, 0, 0]);
    await page.locator('#scroll-chapters a[data-chapter="0"]').click();
    await expect(page.locator('#scroll-step-0')).toBeFocused();
    await expect(page.locator('#scroll-step-0')).toBeInViewport();
    await setReducedMotion(page, 'no-preference');

    await assertNoHorizontalOverflow(page);
    expect(
      (await new AxeBuilder({ page }).include('#scroll-experiences').analyze()).violations,
    ).toEqual([]);

    // Single column: the chapter meter stays pinned above the stacked frames.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(120);
    await page.locator('#scroll-story').evaluate((el) => {
      scrollTo({ top: el.getBoundingClientRect().top + scrollY + 500, behavior: 'instant' });
    });
    await page.waitForTimeout(200);
    await expect(page.locator('.scroll-meter')).toBeInViewport();
    await assertNoHorizontalOverflow(page);
    expect(
      (await new AxeBuilder({ page }).include('#scroll-experiences').analyze()).violations,
    ).toEqual([]);
  });
});

test.describe('Creative Coding (#23)', () => {
  test('renders a sharp, reproducible seeded field with motion, sharing and exports', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/?seed=42&density=140&medium=canvas');
    const section = page.locator('#creative-coding');
    await section.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await expect(page.locator('#particles-controls')).toBeEnabled();

    // The shared URL restores the composition.
    await expect(page.locator('#particles-seed-input')).toHaveValue('42');
    await expect(page.locator('#particles-status')).toHaveText(
      'Semente 42 · 140 partículas · Canvas',
    );

    // Canvas buffer follows the displayed size × devicePixelRatio (no upscaling).
    const canvas = await page.locator('#particles-canvas').evaluate((el) => {
      const c = el as HTMLCanvasElement;
      return { width: c.width, css: c.clientWidth, dpr: Math.min(devicePixelRatio, 2) };
    });
    expect(canvas.width).toBe(Math.round(canvas.css * canvas.dpr));

    // Same seed, same field: switch to SVG, change seed and come back.
    await page.selectOption('#particles-medium', 'svg');
    const snapshot = () =>
      page
        .locator('#particles-svg circle')
        .evaluateAll((dots) =>
          dots.map((dot) => `${dot.getAttribute('cx')},${dot.getAttribute('cy')}`).join(' '),
        );
    const first = await snapshot();
    await page.fill('#particles-seed-input', '43');
    await page.locator('#particles-seed-input').dispatchEvent('change');
    expect(await snapshot()).not.toBe(first);
    await page.fill('#particles-seed-input', '42');
    await page.locator('#particles-seed-input').dispatchEvent('change');
    expect(await snapshot()).toBe(first);
    await expect(page.locator('#particles-svg circle')).toHaveCount(140);
    expect(page.url()).toContain('seed=42');
    expect(page.url()).toContain('medium=svg');

    // Optional motion moves the field; reduced motion stops and disables it.
    await page.check('#particles-animate');
    await expect(page.locator('#particles-status')).toContainText('em movimento');
    await expect.poll(snapshot).not.toBe(first);
    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#particles-animate')).toBeDisabled();
    await expect(page.locator('#particles-animate')).not.toBeChecked();
    await setReducedMotion(page, 'no-preference');

    // Exports.
    const svgDownload = page.waitForEvent('download');
    await page.click('#particles-svg-download');
    expect((await svgDownload).suggestedFilename()).toBe('cafeina-particulas-semente-42.svg');
    const pngDownload = page.waitForEvent('download');
    await page.click('#particles-png');
    expect((await pngDownload).suggestedFilename()).toBe('cafeina-particulas-semente-42.png');

    await assertNoHorizontalOverflow(page);
    expect(
      (await new AxeBuilder({ page }).include('#creative-coding').analyze()).violations,
    ).toEqual([]);

    // Small screens: every dot keeps a visible radius (≥ 1.25 CSS px).
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(200);
    const smallest = await page.locator('#particles-svg').evaluate((svg) => {
      const scale = svg.getBoundingClientRect().width / 640;
      const radii = Array.from(svg.querySelectorAll('circle'), (c) => Number(c.getAttribute('r')));
      return Math.min(...radii) * scale;
    });
    expect(smallest).toBeGreaterThanOrEqual(1.25);
    await assertNoHorizontalOverflow(page);
    expect(
      (await new AxeBuilder({ page }).include('#creative-coding').analyze()).violations,
    ).toEqual([]);
  });
});

test.describe('Industrial Direction Pilot (#15)', () => {
  test('renders static Bravo composition without JS and switches Bravo/Mega, views, motion, dialog, and reduced motion (#15)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/branding/#industrial-pilot');
    await noJsPage
      .locator('#industrial-pilot')
      .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await expect(noJsPage.locator('#ind-headline')).toContainText('Módulo habitacional');
    await expect(noJsPage.locator('#ind-wide-img')).toBeVisible();
    await expect(noJsPage.locator('#ind-detail-img')).toBeVisible();
    await expect(noJsPage.locator('#ind-client-cta')).toHaveAttribute(
      'href',
      'https://bravoequipamentos.com/',
    );
    await expect(
      noJsPage.locator('#industrial-pilot a[href="/brand/fonts/BarlowCondensed-OFL.txt"]').first(),
    ).toBeVisible();
    await noJsPage.setViewportSize({ width: 390, height: 844 });
    await assertNoHorizontalOverflow(noJsPage);
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/branding/#industrial-pilot');
    const pilotSection = page.locator('#industrial-pilot');
    await pilotSection.evaluate((el) =>
      el.scrollIntoView({ behavior: 'instant', block: 'center' }),
    );

    const fontFamily = await page
      .locator('#ind-headline')
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(fontFamily).toContain('Barlow Condensed');

    await page.locator('[data-ind-brand="mega"]').click();
    await expect(page.locator('#ind-stage')).toHaveAttribute('data-brand', 'mega');
    await expect(page.locator('#ind-headline')).toContainText('Energia contínua');
    await expect(page.locator('#ind-client-cta')).toHaveAttribute(
      'href',
      'https://megaequip.com.br/',
    );

    await page.locator('[data-ind-view="detail"]').click();
    await expect(page.locator('#ind-frames')).toHaveAttribute('data-view', 'detail');
    await expect(page.locator('[data-ind-frame="wide"]')).toBeHidden();
    await page.locator('[data-ind-view="both"]').click();
    await expect(page.locator('#ind-frames')).toHaveAttribute('data-view', 'both');

    await page.locator('#ind-replay-motion').click();
    await expect(page.locator('#ind-status')).toContainText('pulso mecânico');

    await page.locator('#ind-open-dialog').click();
    await expect(page.locator('#ind-spec-dialog')).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#ind-spec-dialog')).toHaveJSProperty('open', false);

    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#ind-replay-motion')).toBeDisabled();

    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    const indAxe = await new AxeBuilder({ page }).include('#industrial-pilot').analyze();
    expect(indAxe.violations).toEqual([]);
  });
});

test.describe('Showcase (/lab/showcase/) (#28, #29)', () => {
  test('renders static LCP and 4 case cards without JS, drives pinned reel, FLIP/VT expansion and reduced motion', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/showcase/');
    await expect(noJsPage.locator('#sr-hero-title')).toContainText('Direção criativa');
    await expect(noJsPage.locator('#sr-hero-img')).toBeVisible();
    await expect(noJsPage.locator('.reel-card')).toHaveCount(8);
    await expect(noJsPage.locator('[data-case-id="personal-branding"]')).toHaveCount(0);
    await expect(noJsPage.locator('[data-reel-jump]')).toHaveCount(8);
    for (const width of [1440, 320]) {
      await noJsPage.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(noJsPage);
    }
    await noJsContext.close();

    // Interactive desktop verification
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/showcase/');
    await page.evaluate(() => document.fonts.ready);

    // #28 Showreel Hero: Barlow Condensed + @property spotlight + WAAPI curtain + static grain
    const condensedFont = await page
      .locator('.sr-hero__condensed')
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(condensedFont).toContain('Barlow Condensed');
    await expect(page.locator('#sr-optical-grain feTurbulence')).toHaveCount(1);

    await page.selectOption('#sr-curtain-mode', 'iris');
    await page.locator('#sr-replay').click();
    await expect(page.locator('#sr-status')).toContainText('iris');

    await page.locator('#sr-spot-angle').fill('210');
    await page.locator('#sr-spot-angle').dispatchEvent('input');
    await expect(page.locator('#sr-spot-angle')).toHaveAttribute('aria-valuetext', '210 graus');
    await page.waitForTimeout(720);

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-showcase-1440.png',
      fullPage: false,
    });

    // #29 Pinned horizontal reel & View Transitions / FLIP expansion
    const shell = page.locator('#reel-shell');
    await expect(shell).toHaveAttribute('data-pinned', 'true');
    const shellTop = await shell.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await page.evaluate((y) => window.scrollTo({ top: y + 420, behavior: 'instant' }), shellTop);
    await page.waitForTimeout(160);
    const progress = await shell.evaluate((el) =>
      Number(
        getComputedStyle(el).getPropertyValue('--reel-progress') ||
          el.style.getPropertyValue('--reel-progress'),
      ),
    );
    expect(progress).toBeGreaterThan(0);

    // Open case card via View Transitions API, then close with Escape and confirm focus returns
    const firstOpenBtn = page.locator('[data-case-open="luz-de-estudio"]');
    await page.locator('[data-reel-jump="0"]').click();
    await page.waitForTimeout(350);
    await firstOpenBtn.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('#case-theater');
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(page.locator('#case-theater-title')).toHaveText('Luz de estúdio');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(firstOpenBtn).toBeFocused();

    // Test FLIP fallback mode on a second case card
    await page.selectOption('#reel-transition-mode', 'flip');
    await page.locator('[data-reel-jump="1"]').click();
    await page.waitForTimeout(350);
    const bravoBtn = page.locator('[data-case-open="bravo-equipamentos"]');
    await bravoBtn.click();
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(dialog).toHaveAttribute('data-transition-engine', 'flip');
    await expect(page.locator('#case-theater-title')).toHaveText('Bravo Equipamentos');
    await page.locator('#case-theater-close').click();
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(bravoBtn).toBeFocused();

    // Gallery grows past the original four cases: later cards jump and open too
    await page.locator('[data-reel-jump="4"]').click();
    await expect(page.locator('#reel-status')).toContainText('05 / 08');
    await page.locator('[data-case-open="vfx-bench"]').click();
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(page.locator('#case-theater-title')).toHaveText('VFX Bench');
    await page.locator('#case-theater-close').click();
    await expect(dialog).toHaveJSProperty('open', false);

    // Reduced motion turns pinned rail into static grid and disables curtain replay
    await setReducedMotion(page, 'reduce');
    await expect(shell).toHaveAttribute('data-pinned', 'false');
    await expect(page.locator('#sr-replay')).toBeDisabled();
    await setReducedMotion(page, 'no-preference');

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Interaction & Sonic Lab (/lab/interaction/) (#30, #31)', () => {
  test('supports universal ⌘K Command Palette, Magnetic Dock, Split Inspector, and opt-in Sonic Lab', async ({
    page,
  }) => {
    const audioRequests: string[] = [];
    page.on('request', (req) => {
      if (/\.(mp3|wav|ogg)(\?|$)/i.test(req.url())) audioRequests.push(req.url());
    });

    // #30 Universal Command Palette invoked from /lab/ via keyboard shortcut
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');
    const hubCmdBtn = page.locator('[data-cmd-open]');
    await hubCmdBtn.focus();
    await page.keyboard.press('Control+k');
    const cmdDialog = page.locator('#cd-cmd-dialog');
    await expect(cmdDialog).toHaveJSProperty('open', true);
    await page.fill('#cd-cmd-input', '--cd-color-brand-energy');
    await expect(page.locator('#cd-cmd-list [role="option"]')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator('#cd-cmd-live')).toContainText('--cd-color-brand-energy');

    // Empty search preserves aria-expanded="false" and passes axe-core
    await page.fill('#cd-cmd-input', 'zzznonexistentquery');
    await expect(page.locator('#cd-cmd-input')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#cd-cmd-empty')).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(cmdDialog).toHaveJSProperty('open', false);
    await expect(hubCmdBtn).toBeFocused();

    // Navigate to /lab/interaction/
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/interaction/');
    await page.evaluate(() => document.fonts.ready);

    // #30 Magnetic Dock (auto + WAAPI fallback + keyboard arrow navigation)
    const layersBtn = page.locator('[data-dock-id="layers"]');
    await layersBtn.click();
    await expect(layersBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#dock-stage-title')).toContainText('Layers');
    await page.selectOption('#dock-engine', 'waapi');
    await expect(page.locator('#ix-dock')).toHaveAttribute('data-engine', 'waapi');
    await layersBtn.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('[data-dock-id="motion"]')).toHaveAttribute('aria-pressed', 'true');

    // #30 Split Inspector snap points + keyboard resize
    const splitter = page.locator('#ix-splitter');
    // O módulo do divisor chega quando a seção aparece: a primeira tecla pode vir antes dele.
    await expect(async () => {
      await splitter.focus();
      await page.keyboard.press('Home');
      await expect(splitter).toHaveAttribute('aria-valuenow', '30', { timeout: 500 });
    }).toPass({ timeout: 20_000 });
    await page.keyboard.press('Enter');
    await expect(splitter).toHaveAttribute('aria-valuenow', '55');
    await page.locator('[data-ix-snap="75"]').click();
    await expect(splitter).toHaveAttribute('aria-valuenow', '75');
    await expect(page.locator('#split-status')).toContainText('Palco 75%');

    // #31 Sonic Lab: 0 KB audio files, muted by default, 4 timbres, Canvas 2D, <30 line snippets
    const audioToggle = page.locator('#sonic-audio-toggle');
    await expect(audioToggle).not.toBeChecked();
    expect(audioRequests).toHaveLength(0);

    for (const timbre of ['detent', 'snap', 'validation-ok', 'validation-err', 'chime'] as const) {
      await page.locator(`[data-sonic-timbre="${timbre}"]`).click();
      const lines = await page
        .locator('#sonic-code-output')
        .evaluate((el) => (el.textContent ?? '').trim().split('\n').length);
      expect(lines).toBeLessThan(30);
    }

    await audioToggle.check();
    await expect(audioToggle).toBeChecked();
    await page.locator('[data-sonic-timbre="chime"]').click();
    await expect(page.locator('#sonic-status')).toContainText('Electric Brand Chime');
    expect(audioRequests).toHaveLength(0);
    await page.waitForTimeout(720);

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-interaction-1440.png',
      fullPage: false,
    });

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Mapa corporal de sintomas (/lab/interaction/#symptom-map) (#92)', () => {
  test('works without JS via :has(), mirrors clicks on the body and announces the selection', async ({
    browser,
    page,
  }) => {
    // Sem JavaScript: as caixas nativas e o :has() bastam para o resultado.
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/interaction/#symptom-map');
    const noJsSpecs = noJsPage.locator('#symptom-map .sm-specs li');
    await expect(noJsPage.locator('#symptom-map .sm-empty')).toBeVisible();
    await expect(noJsSpecs.filter({ visible: true })).toHaveCount(0);
    await noJsPage.getByLabel('Ouvidos e equilíbrio').check();
    await expect(noJsPage.locator('[data-spec="vestibular"]')).toBeVisible();
    await expect(noJsPage.locator('[data-spec="zumbido"]')).toBeVisible();
    await expect(noJsSpecs.filter({ visible: true })).toHaveCount(2);
    await expect(noJsPage.locator('#symptom-map .sm-empty')).toBeHidden();
    await expect(noJsPage.locator('[data-region="ouvidos"]').first()).toHaveCSS(
      'fill',
      'rgb(246, 140, 27)',
    );
    await noJsPage.getByRole('button', { name: 'Limpar seleção' }).click();
    await expect(noJsSpecs.filter({ visible: true })).toHaveCount(0);
    await assertNoHorizontalOverflow(noJsPage);
    await noJsPage.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(noJsPage);
    await noJsContext.close();

    // Com JavaScript: teclado, clique no corpo e status anunciado.
    await page.setViewportSize({ width: 1440, height: 900 });
    await setReducedMotion(page, 'reduce');
    await page.goto('/lab/interaction/#symptom-map');
    const section = page.locator('#symptom-map');
    await expect(section).toHaveAttribute('data-ready', 'true');

    const joelhos = page.getByLabel('Joelhos');
    await joelhos.focus();
    await page.keyboard.press('Space');
    await expect(joelhos).toBeChecked();
    await expect(page.locator('#sm-status')).toContainText('Joelhos');
    await expect(page.locator('#sm-status')).toContainText('Traumato-ortopedia');

    await page.locator('[data-region="cabeca"]').first().click();
    await expect(page.getByLabel('Cabeça')).toBeChecked();
    await expect(page.locator('[data-spec="cefaleia"]')).toBeVisible();
    await expect(page.locator('#sm-status')).toContainText('Regiões marcadas: Cabeça e Joelhos');

    // A coluna só existe na vista de costas, e cada especialidade mostra as regiões que a trouxeram.
    await expect(page.locator('[data-region="coluna"]')).toHaveCount(1);
    await page.locator('[data-region="coluna"]').click();
    await expect(page.getByLabel('Coluna e lombar')).toBeChecked();
    await expect(page.locator('[data-spec="ortopedia"] span').filter({ visible: true })).toHaveText(
      ['Coluna e lombar', 'Joelhos'],
    );

    // Ponteiro no corpo destaca a opção equivalente da lista.
    await page.locator('[data-region="quadril"]').first().hover();
    await expect(page.locator('.sm-option', { has: page.locator('#sm-quadril') })).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );

    // Mensagem pronta para copiar, sem envio.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Copiar mensagem' }).click();
    await expect(page.locator('#sm-status')).toHaveText('Mensagem copiada.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      'marquei: Cabeça, Coluna e lombar e Joelhos.',
    );

    expect((await new AxeBuilder({ page }).include('#symptom-map').analyze()).violations).toEqual(
      [],
    );

    await page.getByRole('button', { name: 'Limpar seleção' }).click();
    await expect(page.locator('#sm-status')).toHaveText('Nenhuma região marcada.');
    await expect(page.locator('#sm-message')).toBeHidden();
    await expect(joelhos).not.toBeChecked();
  });
});

test.describe('Símbolo interativo em Rive (/lab/interaction/#rive-mark) (#66)', () => {
  test('pôster sem JS, runtime só perto da tela, hover/foco/clique/teclado, sem CDN, movimento reduzido e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/interaction/#rive-mark');
    await expect(noJsPage.locator('#rive-poster')).toBeVisible();
    await expect(noJsPage.locator('#rive-canvas')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await setReducedMotion(page, 'no-preference');
    await page.goto('/lab/interaction/');
    await nextRenderingUpdate(page);
    // Longe da seção: nada do runtime nem do WASM.
    expect(requested.filter((url) => /rive-runtime|\.wasm|\.riv/.test(url))).toEqual([]);

    const stage = page.locator('#rive-stage');
    await stage.scrollIntoViewIfNeeded();
    const status = page.locator('#rive-status');
    await expect(status).toContainText('Rive ativo', { timeout: 15_000 });
    await expect(page.locator('#rive-canvas')).toBeVisible();
    await expect(page.locator('#rive-poster')).toBeHidden();
    expect(requested.some((url) => /rive-runtime-.*\.js/.test(url))).toBe(true);
    expect(requested.some((url) => /rive-.*\.wasm/.test(url))).toBe(true);
    // Runtime e arquivo vêm do próprio site, sem CDN.
    const origin = new URL(page.url()).origin;
    expect(requested.filter((url) => /rive|\.wasm/.test(url) && !url.startsWith(origin))).toEqual(
      [],
    );

    await stage.hover();
    await expect(status).toHaveText('Destaque: logo aberto, com a luz no ponteiro.');
    await stage.click();
    await expect(status).toHaveText('Pulso: anel de energia.');
    // O clique também foca o botão: sem ponteiro e sem foco, o símbolo volta ao repouso.
    await page.mouse.move(0, 0);
    await stage.evaluate((el) => (el as HTMLElement).blur());
    await expect(status).toHaveText('Repouso.');
    await stage.focus();
    await expect(status).toHaveText('Destaque: logo aberto, com a luz no ponteiro.');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Pulso: anel de energia.');

    // Segurar completa a carga, e soltar dispara a descarga: teclado e ponteiro.
    await page.keyboard.down('Space');
    await expect(status).toHaveText('Carga completa: solte para descarregar.');
    await page.keyboard.up('Space');
    await expect(status).toContainText('Descarga');
    await stage.hover();
    await page.mouse.down();
    await expect(status).toHaveText('Carga completa: solte para descarregar.');
    await page.mouse.up();
    await expect(status).toContainText('Descarga');
    // Sair do palco com o botão apertado cancela a carga.
    await page.mouse.down();
    await page.mouse.move(0, 0);
    await page.mouse.up();
    await expect(status).not.toContainText(/Descarga|Pulso/);
    // Clique sem ponteiro nem tecla (leitor de tela) também solta o pulso.
    await page.waitForTimeout(600);
    await stage.evaluate((el) => (el as HTMLElement).click());
    await expect(status).toHaveText('Pulso: anel de energia.');

    const idle = page.locator('#rive-idle');
    await idle.click();
    await expect(idle).toHaveText('Retomar flutuação');
    await idle.click();
    await expect(idle).toHaveText('Pausar flutuação');

    expect((await new AxeBuilder({ page }).include('#rive-mark').analyze()).violations).toEqual([]);

    // Movimento reduzido: volta ao pôster com o estado final.
    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#rive-poster')).toBeVisible();
    await expect(page.locator('#rive-canvas')).toBeHidden();
    await expect(page.locator('#rive-idle')).toBeHidden();
    await expect(status).toContainText('Movimento reduzido');
  });
});

test.describe('Brand motion em Rive (/lab/branding/#rive-motion)', () => {
  test('pôster sem JS, abertura uma vez, repetição por teclado e clique, movimento reduzido e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/branding/#rive-motion');
    await expect(noJsPage.locator('#rm-poster')).toBeVisible();
    await expect(noJsPage.locator('#rm-canvas')).toBeHidden();
    await expect(noJsPage.locator('#rm-play')).toBeDisabled();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await setReducedMotion(page, 'no-preference');
    await page.goto('/lab/branding/');
    await nextRenderingUpdate(page);
    expect(requested.filter((url) => /rive-runtime|\.wasm|\.riv/.test(url))).toEqual([]);

    const stage = page.locator('#rm-stage');
    const status = page.locator('#rm-status');
    const play = page.locator('#rm-play');
    await stage.scrollIntoViewIfNeeded();
    // Toca sozinha na primeira vez e termina no logotipo.
    await expect(status).toContainText('Abertura', { timeout: 15_000 });
    await expect(page.locator('#rm-canvas')).toBeVisible();
    await expect(page.locator('#rm-poster')).toBeHidden();
    await expect(status).toContainText('Logotipo pronto', { timeout: 15_000 });

    await play.focus();
    await page.keyboard.press('Enter');
    await expect(status).toContainText('Abertura');
    await expect(status).toContainText('Logotipo pronto', { timeout: 15_000 });
    await stage.click();
    await expect(status).toContainText('Abertura');

    expect((await new AxeBuilder({ page }).include('#rive-motion').analyze()).violations).toEqual(
      [],
    );

    await setReducedMotion(page, 'reduce');
    await expect(page.locator('#rm-poster')).toBeVisible();
    await expect(page.locator('#rm-canvas')).toBeHidden();
    await expect(play).toBeDisabled();
    await expect(status).toContainText('Movimento reduzido');
  });
});

test.describe('Menu do Lab em Rive', () => {
  test('link sem JS, Rive só no uso, teclado, foco, celular, movimento reduzido e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/branding/');
    await noJsPage.locator('[data-lab-menu-open]').click();
    await expect(noJsPage).toHaveURL(/\/lab\/#estudios$/);
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await setReducedMotion(page, 'no-preference');
    await page.goto('/lab/typography/');
    await nextRenderingUpdate(page);
    expect(requested.filter((url) => /rive-runtime|lab-menu|\.wasm|\.riv/.test(url))).toEqual([]);

    const button = page.locator('[data-lab-menu-open]');
    const menu = page.locator('.lab-menu');
    const comb = page.locator('.lab-menu__comb');
    const studio = (name: string) => menu.getByRole('link', { name, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect(comb).toHaveAttribute('data-live', '', { timeout: 15_000 });
    await expect(comb.locator('img')).toBeHidden();
    const studios = loadRoutes().apps['creative-lab'].routes.filter(({ path }) => path !== '/');
    await expect(menu.locator('.lab-menu__studio')).toHaveCount(studios.length);
    await expect(studio('Solar 3D')).toBeInViewport({ ratio: 1 });

    // Começa no estúdio da página e anda pela colmeia com as setas.
    await expect(studio('Typography')).toBeFocused();
    await expect(studio('Typography')).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('ArrowRight');
    await expect(studio('Interaction')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(studio('HTML vivo')).toBeFocused();
    // No fim da linha, a seta não anda.
    await page.keyboard.press('ArrowRight');
    await expect(studio('HTML vivo')).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(studio('HTML vivo')).not.toBeFocused();
    await studio('Film').hover();
    await expect(studio('Film')).toHaveAttribute('data-active', '');
    await expect(menu.locator('[data-active]')).toHaveCount(1);
    expect((await new AxeBuilder({ page }).include('.lab-menu').analyze()).violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();

    // Celular: outra colmeia, sem rolagem lateral.
    await page.setViewportSize({ width: 320, height: 640 });
    await button.click();
    await expect(comb).toHaveAttribute('data-live', '', { timeout: 15_000 });
    await expect(comb.locator('.lab-menu__canvas--tall')).toBeVisible();
    await expect(comb.locator('.lab-menu__canvas--wide')).toBeHidden();
    await assertNoHorizontalOverflow(page);

    await setReducedMotion(page, 'reduce');
    await expect(comb.locator('img')).toBeVisible();
    await expect(comb.locator('.lab-menu__canvas--tall')).toBeHidden();
    await studio('Film').click();
    await expect(page).toHaveURL(/\/lab\/film\/$/);
  });
});

test.describe('Produto 3D: Blender + Three.js (/lab/spatial/) (#71)', () => {
  test('pôster sem JS, Three.js só após o clique, teclado, acabamentos, movimento reduzido e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/spatial/#product-3d');
    await expect(noJsPage.locator('#p3d-poster')).toBeVisible();
    await expect(noJsPage.locator('#p3d-canvas')).toBeHidden();
    await expect(noJsPage.locator('#p3d-load')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lab/spatial/');
    await page.locator('#product-3d').scrollIntoViewIfNeeded();
    const load = page.locator('#p3d-load');
    await expect(load).toBeVisible();
    // Nada da cena da caneca nem do modelo antes do clique. O three-runtime pode já ter vindo
    // com o Spatial Design (motor Three.js padrão, baixado quando aquela seção aparece).
    expect(requested.filter((url) => /product-3d-scene|\.glb/.test(url))).toEqual([]);
    expect((await new AxeBuilder({ page }).include('#product-3d').analyze()).violations).toEqual(
      [],
    );

    await load.click();
    const stage = page.locator('#p3d-stage');
    await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, { timeout: 30_000 });
    expect(requested.some((url) => /three-runtime-.*\.js/.test(url))).toBe(true);
    expect(requested.some((url) => /caneca-.*\.glb/.test(url))).toBe(true);
    await expect(page.locator('#p3d-poster')).toBeHidden();
    await expect(page.locator('#p3d-canvas')).toBeVisible();
    await expect(page.locator('#p3d-canvas')).toBeFocused();
    await expect(page.locator('#p3d-status')).toContainText('Cena 3D ativa em');
    // Movimento reduzido: sem giro automático.
    await expect(page.locator('#p3d-spin')).toHaveAttribute('aria-pressed', 'false');

    await expect(stage).toHaveAttribute('data-azimuth', '342');
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-azimuth', '357');
    await page.keyboard.press('+');
    await expect(stage).toHaveAttribute('data-zoom', '1.15');
    await page.keyboard.press('2');
    await expect(stage).toHaveAttribute('data-finish', 'amarelo');
    await expect(page.locator('#p3d-status')).toContainText('acabamento Esmalte amarelo');
    await expect(page.locator('input[name="p3d-finish"][value="amarelo"]')).toBeChecked();
    await page.locator('input[name="p3d-finish"][value="branco"]').check();
    await expect(stage).toHaveAttribute('data-finish', 'branco');
    // A caneca cônica só é baixada quando um acabamento dela é escolhido.
    const conicaRequested = () => requested.some((url) => /caneca-conica-.*\.glb/.test(url));
    expect(conicaRequested()).toBe(false);
    await page.locator('input[name="p3d-finish"][value="conica-preta-mono"]').check();
    await expect(stage).toHaveAttribute('data-finish', 'conica-preta-mono', { timeout: 30_000 });
    expect(conicaRequested()).toBe(true);
    await expect(page.locator('#p3d-status')).toContainText('acabamento Cônica preta, logo preto');
    // O copo térmico também só chega quando escolhido, aqui pela tecla 9.
    const termicoRequested = () => requested.some((url) => /copo-termico-.*\.glb/.test(url));
    expect(termicoRequested()).toBe(false);
    await page.locator('#p3d-canvas').focus();
    await page.keyboard.press('9');
    await expect(stage).toHaveAttribute('data-finish', 'termico-amarelo', { timeout: 30_000 });
    expect(termicoRequested()).toBe(true);
    await expect(page.locator('#p3d-status')).toContainText(
      'acabamento Copo térmico amarelo, gravação a laser',
    );
    await expect(page.locator('input[name="p3d-finish"][value="termico-amarelo"]')).toBeChecked();
    await page.keyboard.press('1');
    await expect(stage).toHaveAttribute('data-finish', 'grafite');
    await page.locator('#p3d-reset').click();
    await expect(stage).toHaveAttribute('data-azimuth', '342');
    await expect(stage).toHaveAttribute('data-zoom', '1.00');

    expect((await new AxeBuilder({ page }).include('#product-3d').analyze()).violations).toEqual(
      [],
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('falha ao baixar o Three.js mantém o pôster com o motivo (#71)', async ({ page }) => {
    await page.route(/product-3d-scene-.*\.js$/, (route) => route.abort());
    await page.goto('/lab/spatial/');
    await page.locator('#product-3d').scrollIntoViewIfNeeded();
    await page.locator('#p3d-load').click();
    await expect(page.locator('#p3d-status')).toContainText('Pôster estático:');
    await expect(page.locator('#p3d-poster')).toBeVisible();
    await expect(page.locator('#p3d-canvas')).toBeHidden();
    await expect(page.locator('#p3d-stage')).toHaveAttribute('data-backend', 'poster');
  });
});

test.describe('Do grão ao raio: ray marching com Blender (/lab/vfx/#ray-cafe)', () => {
  test('pôster sem JS, cena só após o clique, formas, teclado, movimento reduzido e axe', async ({
    browser,
    page,
  }) => {
    test.setTimeout(90_000);
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/#ray-cafe');
    await expect(noJsPage.locator('#rc-poster')).toBeVisible();
    await expect(noJsPage.locator('#rc-canvas')).toBeHidden();
    await expect(noJsPage.locator('#rc-load')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lab/vfx/');
    const section = page.locator('#ray-cafe');
    await section.scrollIntoViewIfNeeded();
    const load = page.locator('#rc-load');
    await expect(load).toBeVisible();
    // A rota segue sem Three.js até o clique.
    expect(requested.filter((url) => /ray-cafe-scene|three-runtime|\.glb|\.sdf/.test(url))).toEqual(
      [],
    );
    expect((await new AxeBuilder({ page }).include('#ray-cafe').analyze()).violations).toEqual([]);

    await load.click();
    const stage = page.locator('#rc-stage');
    await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, { timeout: 45_000 });
    expect(requested.some((url) => /redoma-.*\.glb/.test(url))).toBe(true);
    expect(requested.some((url) => /cafe-formas-.*\.sdf/.test(url))).toBe(true);
    const canvas = page.locator('#rc-canvas');
    const status = page.locator('#rc-status');
    await expect(page.locator('#rc-poster')).toBeHidden();
    await expect(canvas).toBeFocused();
    await expect(status).toContainText('movimento reduzido');
    await expect(page.locator('#rc-toggle')).toBeDisabled();
    await expect(page.locator('#rc-tour')).toBeDisabled();

    // Teclado: forma, giro, zoom e volta ao início. Com movimento reduzido a troca é direta.
    await page.keyboard.press('3');
    await expect(stage).toHaveAttribute('data-form', '2');
    await expect(status).toContainText('Forma: Xícara');
    await expect(section.getByLabel('Xícara')).toBeChecked();
    const course = page.locator('#rc-course');
    await expect(course).toHaveValue('2');
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-azimuth', '-9');
    await page.keyboard.press('+');
    await expect(stage).toHaveAttribute('data-zoom', '1.15');
    await page.keyboard.press('0');
    await expect(stage).toHaveAttribute('data-azimuth', '-24');
    await expect(stage).toHaveAttribute('data-form', '0');

    await section.getByLabel('Raio').check();
    await expect(stage).toHaveAttribute('data-form', '3');
    await course.fill('0.5');
    await expect(course).toHaveAttribute('aria-valuetext', '50% de Grão para Cafeteira');
    await page.selectOption('#rc-view', 'campo');
    await expect(status).toContainText('Ver: Campo de distância');

    expect((await new AxeBuilder({ page }).include('#ray-cafe').analyze()).violations).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('com movimento, o percurso anda, para na forma escolhida e pausa no botão', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/lab/vfx/');
    await page.locator('#ray-cafe').scrollIntoViewIfNeeded();
    await page.locator('#rc-load').click();
    await expect(page.locator('#rc-stage')).toHaveAttribute('data-backend', /^WebG/, {
      timeout: 45_000,
    });
    const course = page.locator('#rc-course');
    await expect(course).not.toHaveValue('0', { timeout: 30_000 });
    await page.locator('#ray-cafe').getByLabel('Cafeteira').check();
    await expect(page.locator('#rc-tour')).not.toBeChecked();
    await expect(course).toHaveValue('1', { timeout: 30_000 });
    const toggle = page.locator('#rc-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#rc-status')).toContainText('Animação pausada');
  });

  test('espera o WebGL2 voltar depois de uma queda da GPU; se não voltar, diz o motivo', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    // Quando o processo da GPU cai, o navegador recusa o WebGL2 até reabri-lo.
    await page.addInitScript(() => {
      const scope = window as unknown as { gpuBackAt: number };
      scope.gpuBackAt = 0;
      const original = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
      HTMLCanvasElement.prototype.getContext = function (this: unknown, ...args: unknown[]) {
        if (args[0] === 'webgl2' && performance.now() < scope.gpuBackAt) return null;
        return original.apply(this, args);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const scene = /ray-cafe-scene-.*\.js/;
    const open = async (offline: number) => {
      await page.goto('/lab/vfx/');
      await page.locator('#ray-cafe').scrollIntoViewIfNeeded();
      await expect(page.locator('#rc-load')).toBeVisible();
      // A queda começa quando o módulo da cena é pedido, logo antes de ela abrir o WebGL2.
      await page.route(scene, async (route) => {
        await page.evaluate((ms) => {
          (window as unknown as { gpuBackAt: number }).gpuBackAt = performance.now() + ms;
        }, offline);
        await route.continue();
      });
      await page.locator('#rc-load').click();
      await expect(page.locator('#rc-stage')).toHaveAttribute('data-backend', /./, {
        timeout: 25_000,
      });
      await page.unroute(scene);
    };
    await open(900);
    await expect(page.locator('#rc-stage')).toHaveAttribute('data-backend', 'WebGL2');
    await open(60_000);
    await expect(page.locator('#rc-stage')).toHaveAttribute('data-backend', 'poster');
    await expect(page.locator('#rc-status')).toContainText('este navegador não abriu WebGL2');
  });

  test('sem o campo de distância, fica o pôster com o motivo', async ({ page }) => {
    await page.route(/cafe-formas-.*\.sdf$/, (route) => route.abort());
    await page.goto('/lab/vfx/');
    await page.locator('#ray-cafe').scrollIntoViewIfNeeded();
    await page.locator('#rc-load').click();
    await expect(page.locator('#rc-status')).toContainText('Pôster estático:', { timeout: 30_000 });
    await expect(page.locator('#rc-poster')).toBeVisible();
    await expect(page.locator('#rc-canvas')).toBeHidden();
    await expect(page.locator('#rc-stage')).toHaveAttribute('data-backend', 'poster');
  });
});

test.describe('Vitrine: antes e depois dos cases (/lab/spatial/#before-after) (#72)', () => {
  test('par lado a lado sem JS, range com clip-path, teclado com valor anunciado, axe e 320 px', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.setViewportSize({ width: 1280, height: 800 });
    await noJsPage.goto('/lab/spatial/#before-after');
    const staticPair = noJsPage.locator('#before-after .ba').first();
    await expect(staticPair.locator('.ba__range')).toBeHidden();
    const before = await staticPair.locator('.ba__side--before img').boundingBox();
    const after = await staticPair.locator('.ba__side--after img').boundingBox();
    // Lado a lado: as duas imagens inteiras, a de depois à direita da de antes.
    expect(after!.x).toBeGreaterThan(before!.x + before!.width - 1);
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/spatial/');
    const section = page.locator('#before-after');
    await section.scrollIntoViewIfNeeded();
    const pair = section.locator('.ba').first();
    await expect(pair).toHaveClass(/is-live/);
    await expect(section.locator('.ba__range')).toHaveCount(2);
    const range = pair.locator('.ba__range');
    await range.focus();
    await page.keyboard.press('ArrowRight');
    await expect(range).toHaveValue('51');
    await page.keyboard.press('PageDown');
    await expect(range).toHaveValue('41');
    await expect(range).toHaveAttribute('aria-valuetext', '41% antes, 59% depois');
    await page.keyboard.press('End');
    await expect(range).toHaveAttribute('aria-valuetext', '100% antes, 0% depois');
    expect(
      await pair.locator('.ba__side--after').evaluate((el) => getComputedStyle(el).clipPath),
    ).toBe('inset(0px 0px 0px 100%)');

    expect((await new AxeBuilder({ page }).include('#before-after').analyze()).violations).toEqual(
      [],
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });
});

test.describe('Estúdio 3D navegável (/lab/spatial/) (#74)', () => {
  test('lista de projetos sem JS, Three.js só após o clique, Tab pelos objetos, dialog e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/spatial/#studio-3d');
    await expect(noJsPage.locator('#st-poster')).toBeVisible();
    await expect(noJsPage.locator('#st-projects li')).toHaveCount(6);
    await expect(noJsPage.locator('#st-projects a').first()).toHaveAttribute('href', /^https:/);
    await expect(noJsPage.locator('#st-load')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lab/spatial/');
    await page.locator('#studio-3d').scrollIntoViewIfNeeded();
    await expect(page.locator('#st-load')).toBeVisible({ timeout: SPATIAL_MOUNT_TIMEOUT });
    // A cena e o modelo do estúdio só depois do clique; o three-runtime pode já ter vindo com
    // o Spatial Design, que usa o Three.js como motor padrão.
    expect(
      requested.filter((url) => /studio-3d-scene|basis_transcoder|estudio-.*\.glb/.test(url)),
    ).toEqual([]);
    expect((await new AxeBuilder({ page }).include('#studio-3d').analyze()).violations).toEqual([]);

    await page.locator('#st-load').click();
    const stage = page.locator('#st-stage');
    await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, { timeout: 30_000 });
    expect(requested.some((url) => /estudio-.*\.glb/.test(url))).toBe(true);
    const basis = requested
      .filter((url) => url.includes('basis_transcoder-'))
      .map((url) => new URL(url));
    expect(basis.every((url) => url.origin === new URL(page.url()).origin)).toBe(true);
    for (const extension of ['.js', '.wasm']) {
      expect(basis.some((url) => url.pathname.endsWith(extension))).toBe(true);
    }
    await expect(page.locator('#st-poster')).toBeHidden();
    const hotspots = page.locator('.st-hotspot');
    await expect(hotspots).toHaveCount(6);
    await expect(page.locator('#st-hotspots')).toBeFocused();

    // Tab percorre os objetos na ordem da cena, com nome anunciado e o card da lista marcado.
    await page.keyboard.press('Tab');
    await expect(hotspots.nth(0)).toBeFocused();
    await expect(hotspots.nth(0)).toHaveAttribute('aria-label', /Jairo Rocha Imóveis/);
    await expect(page.locator('#st-status')).toContainText('Jairo Rocha Imóveis');
    await expect(page.locator('.st-project[data-object="casa"]')).toHaveAttribute(
      'data-active',
      '',
    );
    await page.keyboard.press('Tab');
    await expect(hotspots.nth(1)).toBeFocused();
    await expect(stage).toHaveAttribute('data-focused', 'bandeja');
    await page.keyboard.press('ArrowRight');
    await expect(hotspots.nth(2)).toBeFocused();
    const box = await hotspots.nth(2).boundingBox();
    expect(box && box.width > 20 && box.height > 20).toBe(true);

    await page.keyboard.press('Enter');
    const dialog = page.locator('#st-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#st-dialog-title')).toHaveText('Mega Equipamentos');
    await expect(page.locator('#st-dialog-link')).toHaveAttribute(
      'href',
      'https://megaequip.com.br/',
    );
    expect((await new AxeBuilder({ page }).include('#st-dialog').analyze()).violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(hotspots.nth(2)).toBeFocused();
    // Esc no objeto volta ao enquadramento do estúdio; com a câmera na Mega, a caneca fica
    // fora do palco (o palco corta com overflow: clip, sem rolar por dentro). O evento close
    // do dialog chega numa tarefa depois de ele sumir e reenquadra a Mega: espere por ele antes
    // do Esc, senão o reenquadramento atropela o reset.
    await nextRenderingUpdate(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#st-status')).toHaveText('Enquadramento do estúdio.');

    // Clique (mouse/toque) num objeto também abre o projeto. O foco do clique não mexe na
    // câmera, então o botão fica parado entre o pointerdown e o pointerup.
    await hotspots.nth(5).click();
    await expect(dialog).toBeVisible();
    await expect(page.locator('#st-dialog-title')).toHaveText('Caneca Cafeína Dev');
    await page.locator('[data-st-close]').click();

    expect((await new AxeBuilder({ page }).include('#studio-3d').analyze()).violations).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });
});

test.describe('Narrativa de rolagem com câmera 3D (/lab/film/) (#73)', () => {
  test('storyboard sem JS e com movimento reduzido; câmera guiada pela rolagem, índice por teclado e axe', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/film/#scroll-narrative');
    await expect(noJsPage.locator('.narrative__frame img')).toHaveCount(5);
    await expect(noJsPage.locator('#nv-stage')).toBeHidden();
    await expect(noJsPage.locator('.narrative__index a')).toHaveCount(5);
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/lab/film/');
    const section = page.locator('#scroll-narrative');
    await section.scrollIntoViewIfNeeded();
    await expect(page.locator('#nv-status')).toContainText('Movimento reduzido');
    await expect(section).not.toHaveAttribute('data-mode', 'film');
    await expect(page.locator('#nv-stage')).toBeHidden();
    await expect(page.locator('#cena-material .narrative__frame img')).toBeVisible();
    expect(requested.filter((url) => /product-3d-scene|three-runtime|\.glb/.test(url))).toEqual([]);
    expect(
      (await new AxeBuilder({ page }).include('#scroll-narrative').analyze()).violations,
    ).toEqual([]);

    // Índice: âncora nativa leva o foco para a cena.
    await page.locator('.narrative__index a[href="#cena-luz"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#cena-luz')).toBeFocused();

    // Movimento permitido: palco fixo, a rolagem troca as cenas.
    await setReducedMotion(page, 'no-preference');
    await expect(section).toHaveAttribute('data-mode', 'film');
    await expect(page.locator('#nv-stage')).toBeVisible();
    await expect(page.locator('#nv-stage')).toHaveAttribute(
      'data-backend',
      /^(WebGPU|WebGL2|storyboard)$/,
      { timeout: 30_000 },
    );
    // Com a cena 3D ativa, só o canvas aparece no palco (o quadro do storyboard sai de trás).
    if (
      /WebGPU|WebGL2/.test((await page.locator('#nv-stage').getAttribute('data-backend')) ?? '')
    ) {
      await expect(page.locator('#nv-frame')).toBeHidden();
      await expect(page.locator('#nv-stage canvas')).toBeVisible();
    } else {
      await expect(page.locator('#nv-frame')).toBeVisible();
    }
    for (const id of ['material', 'produto']) {
      await page.locator(`#cena-${id}`).evaluate((el) => {
        const rect = el.getBoundingClientRect();
        window.scrollBy(0, rect.top + rect.height / 2 - window.innerHeight / 2);
      });
      await expect(section).toHaveAttribute('data-scene', id);
      await expect(page.locator(`.narrative__index a[href="#cena-${id}"]`)).toHaveAttribute(
        'aria-current',
        'step',
      );
    }
    await expect(page.locator('#nv-word')).toHaveText('Produto');
    expect(
      (await new AxeBuilder({ page }).include('#scroll-narrative').analyze()).violations,
    ).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }

    // Celular em pé: o texto da cena fica abaixo do palco e, ao sair, passa por trás dele.
    for (const [width, height] of [
      [390, 844],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      const copy = page.locator('#cena-material .narrative__copy');
      const stage = page.locator('#nv-stage');
      const centerScene = (offset: number) =>
        page.locator('#cena-material').evaluate((el, shift) => {
          const rect = el.getBoundingClientRect();
          window.scrollBy({
            top: rect.top + rect.height / 2 - window.innerHeight / 2 + shift,
            behavior: 'instant',
          });
        }, offset);
      await centerScene(0);
      const below = async () =>
        (await copy.boundingBox())!.y -
        ((await stage.boundingBox())!.y + (await stage.boundingBox())!.height);
      expect(await below()).toBeGreaterThan(0);
      await centerScene(height * 0.45);
      expect(await below()).toBeLessThan(0);
      const covered = await copy.evaluate((el) => {
        const palco = document.querySelector('#nv-stage')!;
        const text = el.getBoundingClientRect();
        const box = palco.getBoundingClientRect();
        const y = Math.min(text.bottom, box.bottom) - 4;
        return palco.contains(document.elementFromPoint(box.left + box.width / 2, y));
      });
      expect(covered).toBe(true);
    }

    // Voltar a reduzir o movimento devolve o storyboard.
    await setReducedMotion(page, 'reduce');
    await expect(section).not.toHaveAttribute('data-mode', 'film');
    await expect(page.locator('#nv-stage')).toBeHidden();
  });
});

test.describe('Jornada guiada pela rolagem (/lab/css/#jornada-scroll) (#93)', () => {
  test('scroll-driven em CSS sem JS, estático com movimento reduzido, axe e 320 px', async ({
    browser,
    page,
  }) => {
    // Sem JavaScript a jornada já anima: é só CSS.
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 844 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/css/#jornada-scroll');
    const steps = noJsPage.locator('#jornada-scroll .jr-steps > li');
    await expect(steps).toHaveCount(4);
    await expect(steps.first()).toContainText('Conversa inicial');
    const scrollDriven = await noJsPage.evaluate(
      () =>
        document
          .getAnimations()
          .filter(
            (a) =>
              a instanceof CSSAnimation &&
              a.animationName.startsWith('jr-') &&
              a.timeline !== null &&
              a.timeline !== document.timeline,
          ).length,
    );
    expect(scrollDriven).toBeGreaterThanOrEqual(9);
    await noJsPage.setViewportSize({ width: 320, height: 568 });
    await assertNoHorizontalOverflow(noJsPage);
    await noJsContext.close();

    // Movimento reduzido: nenhuma animação, estado final visível.
    await page.setViewportSize({ width: 1440, height: 900 });
    await setReducedMotion(page, 'reduce');
    await page.goto('/lab/css/#jornada-scroll');
    await nextRenderingUpdate(page);
    const reduced = await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) => a instanceof CSSAnimation && a.animationName.startsWith('jr-')).length,
    );
    expect(reduced).toBe(0);
    await expect(page.locator('#jornada-scroll .jr-steps > li').last()).toHaveCSS('opacity', '1');
    expect(
      (await new AxeBuilder({ page }).include('#jornada-scroll').analyze()).violations,
    ).toEqual([]);
  });
});

test.describe('GLSL Shader & VFX Bench (/lab/vfx/) (#32, #33)', () => {
  test('som espacial: desligado por padrão, liga só com gesto, legenda visual e preferência entre rotas (#76)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/#sdf-field');
    await expect(noJsPage.locator('#sdf-field .audio-control')).toBeHidden();
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/vfx/');
    await page.locator('#sdf-field').scrollIntoViewIfNeeded();
    const control = page.locator('#sdf-field .audio-control');
    const toggle = control.locator('.audio-control__toggle');
    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute('data-audio', 'off');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => localStorage.getItem('cafeina-audio'))).toBeNull();

    await toggle.click();
    await expect(control).toHaveAttribute('data-audio', 'on');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#sdf-field .sdf-bg').click({ position: { x: 600, y: 60 } });
    await expect(control.locator('.audio-control__caption')).toContainText('Pulso à direita');
    await control.locator('.audio-control__volume').fill('30');
    expect(
      JSON.parse((await page.evaluate(() => localStorage.getItem('cafeina-audio'))) ?? '{}'),
    ).toEqual({ enabled: true, volume: 0.3 });
    expect((await new AxeBuilder({ page }).include('#sdf-field').analyze()).violations).toEqual([]);

    // Outra rota: a preferência vale, mas o som espera um gesto do usuário para tocar.
    await page.goto('/lab/spatial/');
    await page.locator('#studio-3d').scrollIntoViewIfNeeded();
    const studio = page.locator('#studio-3d .audio-control');
    await expect(studio).toHaveAttribute('data-audio', 'waiting', {
      timeout: SPATIAL_MOUNT_TIMEOUT,
    });
    await expect(studio.locator('.audio-control__toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect(studio.locator('.audio-control__volume')).toHaveValue('30');
    await page.locator('#st-projects').click({ position: { x: 4, y: 4 } });
    await expect(studio).toHaveAttribute('data-audio', 'on');
    await studio.locator('.audio-control__toggle').click();
    await expect(studio).toHaveAttribute('data-audio', 'off');
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('fundo SDF reativo: gradiente sem JS, WebGL2 sem adaptador, pausa, movimento reduzido e axe (#75)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/#sdf-field');
    const noJsHost = noJsPage.locator('#sdf-field .sdf-bg');
    await expect(noJsHost).toBeVisible();
    expect(await noJsHost.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain(
      'radial-gradient',
    );
    await expect(noJsPage.locator('#sdf-field .sdf-bg__canvas')).toBeHidden();
    await expect(noJsPage.locator('#sdf-toggle')).toBeHidden();
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/vfx/');
    const section = page.locator('#sdf-field');
    await section.scrollIntoViewIfNeeded();
    const host = section.locator('.sdf-bg');
    // O projeto chromium não tem adaptador WebGPU: o mesmo campo roda em GLSL no WebGL2.
    await expect(host).toHaveAttribute('data-sdf-backend', 'WebGL2');
    await expect(host).toHaveAttribute('data-sdf-quality', /^[0-2]$/);
    await expect(section.locator('.sdf-bg__canvas')).toBeVisible();
    await expect(page.locator('#sdf-status')).toContainText('WebGL2 ativo');
    await expect(page.locator('#sdf-readout')).toContainText('passos');
    const toggle = page.locator('#sdf-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#sdf-status')).toContainText('fundo pausado');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');

    expect((await new AxeBuilder({ page }).include('#sdf-field').analyze()).violations).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }

    const reducedContext = await browser.newContext({ reducedMotion: 'reduce' });
    const reducedPage = await reducedContext.newPage();
    await reducedPage.goto('/lab/vfx/');
    await reducedPage.locator('#sdf-field').scrollIntoViewIfNeeded();
    await expect(reducedPage.locator('#sdf-status')).toContainText('quadro estático');
    await expect(reducedPage.locator('#sdf-toggle')).toBeDisabled();
    await expect(reducedPage.locator('#sdf-toggle')).toHaveAttribute('aria-pressed', 'false');
    await reducedContext.close();
  });

  test('texto SDF e ray marching: pôsteres sem JS, WebGL2, teclado, pausa, movimento reduzido e axe (#67)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/#sdf-studio');
    await expect(noJsPage.locator('[data-sdfs-poster="text"]')).toBeVisible();
    await expect(noJsPage.locator('[data-sdfs-poster="march"]')).toBeHidden();
    await expect(noJsPage.locator('#sdfs-canvas')).toBeHidden();
    await expect(noJsPage.locator('#sdfs-controls')).toBeHidden();
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/vfx/');
    const section = page.locator('#sdf-studio');
    await section.scrollIntoViewIfNeeded();
    const stage = page.locator('#sdfs-stage');
    // O projeto chromium não tem adaptador WebGPU: o mesmo shader roda em GLSL no WebGL2.
    await expect(stage).toHaveAttribute('data-sdfs-backend', 'WebGL2');
    await expect(stage).toHaveAttribute('data-sdfs-quality', /^[0-2]$/);
    await expect(page.locator('#sdfs-canvas')).toBeVisible();
    await expect(section.locator('[data-sdfs-poster]:visible')).toHaveCount(0);
    await expect(page.locator('#sdfs-status')).toContainText('WebGL2 ativo');
    await expect(page.locator('#sdfs-zoom')).toBeVisible();
    await expect(page.locator('#sdfs-yaw')).toBeHidden();

    // Teclado no palco: + amplia o texto.
    await stage.focus();
    await page.keyboard.press('+');
    await page.keyboard.press('+');
    await expect(page.locator('#sdfs-zoom')).toHaveValue('3');
    await expect(page.locator('#sdfs-zoom')).toHaveAttribute('aria-valuetext', '3×');

    // O texto desenhado tem pixels amarelos: o campo de distância chegou ao shader.
    const yellow = () =>
      page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('#sdfs-canvas')!;
        const copy = document.createElement('canvas');
        copy.width = 160;
        copy.height = 90;
        const ctx = copy.getContext('2d')!;
        ctx.drawImage(canvas, 0, 0, 160, 90);
        const data = ctx.getImageData(0, 0, 160, 90).data;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i] > 200 && data[i + 1] > 170 && data[i + 2] < 90) lit++;
        }
        return lit;
      });
    await expect.poll(yellow).toBeGreaterThan(300);

    // Modo ray marching: setas giram a câmera.
    await page.selectOption('#sdfs-mode', 'march');
    await expect(page.locator('#sdfs-yaw')).toBeVisible();
    await expect(page.locator('#sdfs-zoom')).toBeHidden();
    await expect(page.locator('#sdfs-readout')).toContainText('passos');
    await stage.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#sdfs-yaw')).toHaveValue('30');
    await expect.poll(yellow).toBeGreaterThan(100);

    const toggle = page.locator('#sdfs-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#sdfs-status')).toContainText('animação pausada');

    expect((await new AxeBuilder({ page }).include('#sdf-studio').analyze()).violations).toEqual(
      [],
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }

    const reducedContext = await browser.newContext({ reducedMotion: 'reduce' });
    const reducedPage = await reducedContext.newPage();
    await reducedPage.goto('/lab/vfx/');
    await reducedPage.locator('#sdf-studio').scrollIntoViewIfNeeded();
    await expect(reducedPage.locator('#sdfs-status')).toContainText('quadros parados');
    await expect(reducedPage.locator('#sdfs-toggle')).toBeDisabled();
    await expect(reducedPage.locator('#sdfs-stage')).toHaveAttribute('data-sdfs-quality', '2');
    await reducedContext.close();
  });

  test('partículas em compute WGSL: quadro estático sem JS ou sem WebGPU, teclado e axe (#58)', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/#vfx-particles');
    await expect(noJsPage.locator('#vp-static img')).toBeVisible();
    await expect(noJsPage.locator('#vp-canvas')).toBeHidden();
    await expect(noJsPage.locator('#vp-controls')).toBeHidden();
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/vfx/');
    const section = page.locator('#vfx-particles');
    await section.scrollIntoViewIfNeeded();
    await expect(page.locator('#vp-controls')).toBeVisible();
    // O projeto chromium não tem adaptador WebGPU: fica o quadro estático com o motivo no status.
    await expect(page.locator('#vp-status')).toContainText('Quadro estático:');
    await expect(page.locator('#vp-static img')).toBeVisible();
    await expect(page.locator('#vp-canvas')).toBeHidden();
    await expect(page.locator('#vp-play')).toBeDisabled();
    await expect(page.locator('#vp-play')).toHaveAttribute('aria-pressed', 'false');

    expect((await new AxeBuilder({ page }).include('#vfx-particles').analyze()).violations).toEqual(
      [],
    );
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('renders static fallbacks without JS, switches 4 shaders, exports 1920x1080 PNG, drives Depth Parallax 2.5D and honors reduced motion', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/vfx/');
    await expect(noJsPage.locator('#vfx-bench .experiment__fallback')).toBeVisible();
    await expect(noJsPage.locator('#dp-fallback-img')).toBeVisible();
    for (const width of [1440, 320]) {
      await noJsPage.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(noJsPage);
    }
    await noJsContext.close();

    // Interactive desktop run
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/vfx/');
    await page.evaluate(() => document.fonts.ready);

    // #57: sem GPU no Chromium do E2E, a cadeia cai de WebGPU para WebGL2 e diz o motivo.
    await expect(page.locator('#vfx-backend-reason')).toContainText('WebGPU indisponível');
    await expect(page.locator('#vfx-backend-reason')).toContainText('como fallback');
    await expect(page.locator('input[name="vfx-backend"][value="webgpu"]')).toBeDisabled();
    await expect(page.locator('input[name="vfx-backend"][value="compare"]')).toBeDisabled();
    await expect(page.locator('input[name="vfx-backend"][value="webgl"]')).toBeChecked();
    await expect(page.locator('#vfx-canvas')).toBeVisible();
    await expect(page.locator('#vfx-canvas-gpu')).toBeHidden();
    await expect(page.locator('#vfx-wgsl-output')).toContainText('fn fs_main');

    for (const [id, snippet] of [
      ['ribbed', 'flutes'],
      ['bayer', 'bayer8'],
      ['bloom', 'ringLum'],
    ] as const) {
      await page.locator(`[data-vfx-shader="${id}"]`).click();
      await expect(page.locator(`[data-vfx-shader="${id}"]`)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.locator('#vfx-glsl-output')).toContainText(snippet);
      await expect(page.locator('#vfx-wgsl-output')).toContainText(snippet);
    }

    await page.locator('#vfx-seed').fill('77');
    await page.locator('#vfx-seed').dispatchEvent('input');
    await expect(page.locator('#vfx-seed')).toHaveAttribute('aria-valuetext', '77');

    const pngDownload = page.waitForEvent('download');
    await page.locator('#vfx-export-png').click();
    expect((await pngDownload).suggestedFilename()).toBe('cafeina-vfx-bloom-seed-77-1920x1080.png');
    await expect(page.locator('#vfx-status')).toContainText('PNG 1920×1080 exportado');

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-vfx-1440.png',
      fullPage: false,
    });

    // #33 Depth Parallax 2.5D controls + depth inspector
    const dpSection = page.locator('#depth-parallax');
    await dpSection.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await page.selectOption('#dp-photo', 'bravo');
    await page.locator('#dp-tilt-x').fill('40');
    await page.locator('#dp-tilt-x').dispatchEvent('input');
    await expect(page.locator('#dp-status')).toContainText('Bravo Equipamentos');
    // The aria-live status only speaks when an adjustment ends, not on every input
    await expect(page.locator('#dp-status')).toContainText('Luz e câmera 40% / 0%');
    await page.mouse.move(0, 0);
    await page.locator('#dp-tilt-y').evaluate((el: HTMLInputElement) => {
      el.value = '-30';
      el.dispatchEvent(new Event('input'));
    });
    await expect(page.locator('#dp-status')).not.toContainText('/ -30%');
    await page.locator('#dp-tilt-y').dispatchEvent('change');
    await expect(page.locator('#dp-status')).toContainText('/ -30%');
    await page.selectOption('#dp-view', 'normals');
    await expect(page.locator('#dp-status')).toContainText('Inspetor: normais');
    await page.selectOption('#dp-photo', 'retrato');
    await expect(page.locator('#dp-status')).toContainText('Environmental Portrait');

    // Reduced motion freezes shader playback and switches Depth Parallax back to static image
    await setReducedMotion(page, 'reduce');
    // O bench volta à viewport: o IntersectionObserver ressincroniza o estado mesmo que o
    // evento change de prefers-reduced-motion ainda não tenha sido entregue.
    await page
      .locator('#vfx-bench')
      .evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await expect(page.locator('#vfx-play')).toBeDisabled();
    await dpSection.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
    await expect(page.locator('#dp-fallback-img')).toBeVisible();
    await setReducedMotion(page, 'no-preference');

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Spatial 3D Studio Pro (/lab/spatial/) (#33)', () => {
  test('switches lighting presets, wireframe & normals inspector and exports PNG frame', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/spatial/');
    await page.evaluate(() => document.fonts.ready);

    await page.selectOption('#spatial-lighting', 'cool-rim');
    await page.selectOption('#spatial-shading', 'wireframe');
    await page.selectOption('#spatial-lighting', 'backlight');
    await page.selectOption('#spatial-shading', 'normals');

    const spatialPng = page.waitForEvent('download');
    await page.locator('#spatial-export-png').click();
    expect((await spatialPng).suggestedFilename()).toBe(
      'cafeina-spatial-rings-backlight-normals.png',
    );
    await expect(page.locator('#spatial-status')).toContainText('Frame PNG capturado');

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-spatial-pro-1440.png',
      fullPage: false,
    });

    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Commerce Studio B2B (/lab/commerce/) (#36)', () => {
  test('renders static price tables without JS, quotes both presets, syncs ROI chart with table and runs the case theater dialog', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/commerce/');
    await expect(noJsPage.locator('[data-cm-preset="software"]')).toBeVisible();
    await expect(noJsPage.locator('[data-cm-preset="industrial"]')).toBeVisible();
    await expect(noJsPage.locator('#roi-table')).toContainText('LCP');
    await expect(noJsPage.locator('#case-theater .cm-steps > li')).toHaveCount(15);
    for (const width of [1440, 320]) {
      await noJsPage.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(noJsPage);
    }
    await noJsContext.close();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/commerce/');
    await page.evaluate(() => document.fonts.ready);

    // Configurador: software preset defaults (1 landing + 1 imaging) = R$ 7.200
    await expect(page.locator('#cm-total')).toHaveText(/7\.200/);
    await expect(page.locator('[data-cm-preset="industrial"]')).toBeHidden();
    await page.locator('input[name="item"][value="care"]').check();
    // + 690 × 6 meses
    await expect(page.locator('#cm-total')).toHaveText(/11\.340/);
    await page.selectOption('#cm-urgency', 'priority');
    await expect(page.locator('#cm-total')).toHaveText(/13\.608/);
    await expect(page.locator('#cm-breakdown')).toContainText('prioritário');

    // Validation blocks empty contact
    await page.locator('#cm-generate').click();
    await expect(page.locator('#cm-status')).toContainText('Revise os campos');
    await expect(page.locator('#cm-payload')).toBeHidden();

    await page.fill('#cm-name', 'Dot7 Tecnologia');
    await page.fill('#cm-email', 'contato@dot7.com.br');
    await page.locator('#cm-generate').click();
    await expect(page.locator('#cm-payload')).toBeVisible();
    await expect(page.locator('#cm-send')).toHaveAttribute('href', /^https:\/\/wa\.me\//);
    await expect(page.locator('#cm-payload-text')).toHaveValue(/Total estimado: R\$\s?13\.608/);

    // Industrial preset: 2 × 1.450 × 6 + 890 × 6 + 3 × 1.200 = 26.340
    await page.locator('input[name="preset"][value="industrial"]').check();
    await page.selectOption('#cm-urgency', 'standard');
    await expect(page.locator('[data-cm-preset="software"]')).toBeHidden();
    await expect(page.locator('#cm-total')).toHaveText(/26\.340/);
    await page.locator('input[name="channel"][value="crm"]').check();
    await page.locator('#cm-generate').click();
    const json = JSON.parse(await page.locator('#cm-payload-text').inputValue());
    expect(json.schema).toBe('cafeina.quote/v1');
    expect(json.preset).toBe('industrial');
    expect(json.total).toBe(26340);
    await expect(page.locator('#cm-send')).toHaveAttribute('download', /\.json$/);

    // ROI: table mirrors inputs and drives chart highlight
    const roi = page.locator('#roi-simulator');
    await roi.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    await expect(page.locator('#roi-chart g[data-roi-metric]')).toHaveCount(4);
    await page.locator('#roi-lcp-cur').fill('6');
    await page.locator('#roi-lcp-cur').dispatchEvent('change');
    await expect(page.locator('[data-roi-metric="lcp"] td').first()).toHaveText('6,0 s');
    await expect(page.locator('[data-roi-metric="bounce"] td').first()).toHaveText('+106%');
    await expect(page.locator('#roi-status')).toContainText('LCP de 6,0 s');
    await page.locator('tr[data-roi-metric="transfer"]').focus();
    await expect(page.locator('#roi-chart')).toHaveAttribute('data-focus', 'transfer');

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-commerce-1440.png',
      fullPage: false,
    });

    // Case Theater: stepper, live audit and native dialog
    const theater = page.locator('#case-theater');
    await theater.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    await expect(page.locator('[data-cm-case-panel="ds"] .cm-steps > li:visible')).toHaveCount(1);
    for (let i = 0; i < 4; i += 1) await page.locator('#cm-step-next').click();
    await expect(page.locator('#cm-step-next')).toBeDisabled();
    await expect(page.locator('#cm-step-status')).toContainText('Etapa 5 de 5');
    await page.locator('[data-cm-case-panel="ds"] [data-cm-measure]').click();
    await expect(page.locator('[data-cm-case-panel="ds"] [data-cm-measure-out]')).toContainText(
      'arquivos JS',
    );

    const dialog = page.locator('#cm-dialog');
    await page.locator('[data-cm-case-panel="ds"] [data-cm-dialog-open]').click();
    await expect(dialog).toHaveJSProperty('open', true);
    await expect(page.locator('#cm-dialog-case')).toContainText('Design System');
    await expect(page.locator('#cm-dialog-name')).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await expect(page.locator('[data-cm-case-panel="ds"] [data-cm-dialog-open]')).toBeFocused();

    await page.locator('[data-cm-case="industrial"]').click();
    await expect(page.locator('[data-cm-case="industrial"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#cm-step-status')).toContainText('Etapa 1 de 5');

    await setReducedMotion(page, 'reduce');
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('AI Studio (/lab/ai-studio/) (#34)', () => {
  test('renders the static matrix without JS, rebuilds it per direction and model, and drives the 2.5x lens and luminance scope', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 1440, height: 900 },
    });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/ai-studio/');
    await expect(noJsPage.locator('#ai-out-json')).toContainText('cafeina.art-direction/v1');
    await expect(noJsPage.locator('#ai-checklist li')).toHaveCount(8);
    await expect(noJsPage.locator('#ai-image')).toBeVisible();
    await expect(noJsPage.locator('tr[data-ai-stat="mean"] td').first()).not.toHaveText('—');
    for (const width of [1440, 320]) {
      await noJsPage.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(noJsPage);
    }
    await noJsContext.close();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/lab/ai-studio/');
    await page.evaluate(() => document.fonts.ready);

    // Matrix: Produto Âmbar on Veo 3.1 forces a video ratio and adds motion
    await page.locator('input[name="direction"][value="ambar"]').check();
    await expect(page.locator('#ai-shot option')).toHaveCount(3);
    await expect(page.locator('#ai-shot')).toHaveValue('hero');
    await page.locator('input[name="model"][value="veo-3-1"]').check();
    await expect(page.locator('#ai-matrix-status')).toContainText('16:9 ou 9:16');
    const spec = JSON.parse((await page.locator('#ai-out-json').textContent()) ?? '{}');
    expect(spec.aspect_ratio).toBe('16:9');
    expect(spec.motion.duration_s).toBe(8);
    expect(spec.camera.lens_mm).toBe(100);
    await expect(page.locator('#ai-out-prompt')).toContainText('2700 K');
    await expect(page.locator('#ai-out-negative')).toContainText('fingerprints');

    await page.locator('input[name="direction"][value="industrial"]').check();
    await page.locator('input[name="model"][value="imagegen"]').check();
    await page.selectOption('#ai-ratio', '1:1');
    await page.selectOption('#ai-shot', 'operacao');
    await page.fill('#ai-subject', 'a yellow 5 kVA generator beside a drainage trench');
    await expect(page.locator('#ai-out-prompt')).toContainText(
      'Documentary shot of an operator using full PPE next to the equipment of a yellow 5 kVA generator',
    );
    const industrial = JSON.parse((await page.locator('#ai-out-json').textContent()) ?? '{}');
    expect(industrial.aspect_ratio).toBe('1:1');
    expect(industrial.motion).toBeUndefined();
    await page.locator('#ai-checklist input').nth(0).check();
    await page.locator('#ai-checklist input').nth(2).check();
    await expect(page.locator('#ai-score')).toHaveText('2 de 8 critérios aprovados');
    await expect(page.locator('[data-ai-copy="ai-out-prompt"]')).toBeVisible();

    // Inspector: keyboard lens, source switch and live stats
    const inspector = page.locator('#model-inspector');
    await inspector.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
    await expect(page.locator('#ai-lens')).toBeVisible();
    await expect(page.locator('#ai-histogram')).toBeVisible();
    // Liquid glass: SVG refraction map sized to the lens, settling back to rest
    await expect(page.locator('#ai-lens')).toHaveAttribute('data-liquid', 'on');
    await expect(page.locator('#ai-liquid feImage')).toHaveAttribute('href', /^data:image\/png/);
    await page.locator('#ai-stage').focus();
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator('#ai-inspector-status')).toContainText('Lupa 2,5× em 40% × 38%');
    await page.locator('[data-ai-source="lamp"]').click();
    await expect(page.locator('[data-ai-source="lamp"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#ai-caption')).toContainText('vidro');
    await expect(page.locator('#ai-inspector-status')).toContainText('Vidro');
    await expect(page.locator('tr[data-ai-stat="mean"] td').nth(1)).not.toHaveText('—');
    // Seções lazy podem deslocar o palco depois de medido; o clique por locator recalcula a
    // posição no momento da ação e garante pointermove + pointerup, que anuncia a posição.
    const stage = await page.locator('#ai-stage').boundingBox();
    expect(stage).not.toBeNull();
    await page.locator('#ai-stage').click({
      position: { x: stage!.width * 0.25, y: stage!.height * 0.4 },
    });
    await expect(page.locator('#ai-inspector-status')).toContainText('em 25%');
    await page.mouse.move(0, 0);
    await expect(page.locator('#ai-inspector-status')).toContainText('em 25%');

    mkdirSync('test-results/visual-references', { recursive: true });
    await page.screenshot({
      path: 'test-results/visual-references/lab-ai-studio-1440.png',
      fullPage: false,
    });

    await setReducedMotion(page, 'reduce');
    const glass = page.locator('#ai-liquid feDisplacementMap').first();
    await expect(glass).toHaveAttribute('scale', /^34(\.0)?$/);
    if (stage) {
      await page.mouse.move(stage.x + stage.width * 0.1, stage.y + stage.height * 0.5);
      await page.mouse.move(stage.x + stage.width * 0.9, stage.y + stage.height * 0.5, {
        steps: 2,
      });
    }
    await expect(glass).toHaveAttribute('scale', /^34(\.0)?$/);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(120);
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
});

test.describe('Release 2.9 · matriz multi-rota (#38, #59)', () => {
  // Rotas da montagem de integração, do routes.json (#116): DS na raiz e Lab em /lab/.
  const manifest = loadRoutes();
  // As prévias internas passam pela mesma matriz, menos o SEO: elas não têm capa nem JSON-LD.
  const published = manifest.integration.map((route) => route.integrationPath as string);
  const routes = manifest.assembly.map((route) => route.integrationPath as string);
  const slugOf = (route: string) =>
    route.replace(/^\/|\/$/g, '').replace(/\//g, '-') || 'foundations';

  test('a matriz cobre cada página gerada em dist/integration, uma única vez', () => {
    expect(new Set(routes).size).toBe(routes.length);
    expect([...routes].sort()).toEqual(htmlRoutes('dist/integration'));
    expect(routes).toContain('/lab/cinema/');
  });

  async function revealAllSections(page: Page) {
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    const step = Math.max(400, Math.floor((await page.evaluate(() => window.innerHeight)) * 0.8));
    for (let y = 0; y <= total; y += step) {
      await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
      await page.waitForTimeout(60);
    }
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await page.waitForTimeout(150);
  }

  test('SEO: JSON-LD válido e imagem OG 1200 × 630 em todas as rotas (#52)', async ({
    request,
  }) => {
    for (const route of published) {
      const html = await (await request.get(route)).text();
      const blocks = [
        ...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g),
      ];
      expect(blocks.length, `${route} sem JSON-LD`).toBeGreaterThan(0);
      for (const [, json] of blocks) {
        const data = JSON.parse(json);
        expect(data['@context']).toBe('https://schema.org');
        expect(data.url).toBe(`https://design-system.cafeina.dev.br${route}`);
      }
      const ogImage = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
      expect(ogImage, `${route} sem og:image`).toMatch(
        // Nome com o hash do conteúdo (#123).
        /^https:\/\/design-system\.cafeina\.dev\.br\/brand\/og\/[a-z-]+\.[0-9a-f]{10}\.jpg$/,
      );
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
      expect(html).toContain('<meta property="og:image:width" content="1200" />');
      expect(html).toContain('<meta property="og:image:height" content="630" />');
      const image = await request.get(new URL(ogImage!).pathname);
      expect(image.status(), `${ogImage} indisponível`).toBe(200);
      expect(image.headers()['content-type']).toContain('image/jpeg');
    }
  });

  for (const route of routes) {
    test(`${route}: axe, 320 px (marca e fonte larga), sem JS, movimento reduzido e capturas 390/1440`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      const slug = slugOf(route);
      const refDir = 'test-results/visual-references';
      mkdirSync(refDir, { recursive: true });

      const context = await browser.newContext({
        reducedMotion: 'reduce',
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));

      await page.goto(route);
      await expect(page.locator('h1').first()).toBeVisible();
      await revealAllSections(page);
      await assertTitleFits(page, `${route} 1440 px`);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      await page.screenshot({ path: `${refDir}/release-2.9-${slug}-1440.png` });

      // Mesma página redimensionada, sem recarregar: a carga direta em 320 px, com a fonte da
      // marca e a fonte larga, já é conferida rota a rota pelo `npm run doctor`.
      await page.setViewportSize({ width: 390, height: 844 });
      await revealAllSections(page);
      await assertTitleFits(page, `${route} 390 px`);
      await page.screenshot({ path: `${refDir}/release-2.9-${slug}-390.png` });

      await page.setViewportSize({ width: 320, height: 720 });
      await revealAllSections(page);
      await assertTitleFits(page, `${route} 320 px (marca)`);

      // Fonte larga reproduzível no lugar da Verdana, que o Linux troca por outra família (#114).
      const fonts = await applyWideFallback(page);
      testInfo.annotations.push({ type: 'fonte 320 px', description: fonts.join(', ') });
      await revealAllSections(page);
      await assertTitleFits(page, `${route} 320 px (${fonts.join(', ')})`);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      expect(errors).toEqual([]);
      await context.close();

      const noJsContext = await browser.newContext({
        javaScriptEnabled: false,
        viewport: { width: 320, height: 720 },
      });
      const noJsPage = await noJsContext.newPage();
      await noJsPage.goto(route);
      await expect(noJsPage.locator('h1').first()).toBeVisible();
      await assertNoHorizontalOverflow(noJsPage);
      await noJsContext.close();
    });
  }
});

test.describe('CSS nativo em rota própria (/lab/native/) (#54)', () => {
  test('demos sem JS, controles por teclado, movimento reduzido, axe e 320 px; o Hub não carrega o CSS delas', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/native/');
    await expect(noJsPage.locator('#css-nativo .css-native__card').first()).toBeVisible();
    await expect(noJsPage.locator('#native-yaw')).toBeDisabled();
    await noJsContext.close();

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/lab/');
    // O Hub só tem o card com link: nem as demos nem o CSS delas.
    await expect(page.locator('#css-nativo a[href="/lab/native/"]')).toBeVisible();
    await expect(page.locator('#native-angle-controls')).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        Array.from(document.styleSheets).some((sheet) =>
          Array.from(sheet.cssRules).some((rule) => rule.cssText.includes('.native-glass')),
        ),
      ),
    ).toBe(false);

    await page.goto('/lab/native/');
    const section = page.locator('#css-nativo');
    await section.scrollIntoViewIfNeeded();
    await expect(page.locator('#native-yaw')).toBeEnabled();
    const yaw = page.locator('#native-yaw');
    await yaw.focus();
    await page.keyboard.press('ArrowRight');
    await expect(yaw).toHaveValue('-17');
    await expect(page.locator('#native-angle-readout')).toContainText('rotateY(-17deg)');

    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }

    const reducedContext = await browser.newContext({ reducedMotion: 'reduce' });
    const reducedPage = await reducedContext.newPage();
    await reducedPage.goto('/lab/native/');
    await reducedPage.locator('#native-stagger').scrollIntoViewIfNeeded();
    await expect(reducedPage.locator('#native-stagger-play')).toBeEnabled();
    expect((await new AxeBuilder({ page: reducedPage }).analyze()).violations).toEqual([]);
    await reducedContext.close();
  });
});

test.describe('Cinema Studio (/lab/cinema/)', () => {
  // O R2 só libera CORS para os domínios publicados; o preview local precisa do cabeçalho.
  test.beforeEach(async ({ context }) => {
    await context.route('https://media.cafeina.dev.br/**', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'access-control-allow-origin': '*' },
      });
    });
  });

  test.afterEach(async ({ context }) => {
    await context.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('reprodução opcional por teclado e pausa ao reduzir movimento', async ({ page }) => {
    await page.goto('/lab/cinema/');
    const video = page.locator('#cinema video');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(video).toHaveJSProperty('muted', true);
    await expect(video.locator('track[kind=captions]')).toHaveCount(1);
    const button = page.locator('#cinema button');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(video).toHaveJSProperty('paused', false);
    await expect(video).toHaveJSProperty('muted', false);
    await expect(button).toHaveText('Pausar');
    await setReducedMotion(page, 'reduce');
    await expect(video).toHaveJSProperty('paused', true);
    await setReducedMotion(page, 'no-preference');
    await expect(video).toHaveJSProperty('paused', true);
  });

  test('as duas versões do Expresso Noturno têm controle próprio e não tocam juntas', async ({
    page,
  }) => {
    await page.goto('/lab/cinema/');
    const versions = page.locator('#expresso-noturno figure');
    await expect(versions).toHaveCount(2);
    const flow = versions.nth(0);
    const muse = versions.nth(1);
    await flow.locator('button').click();
    await expect(flow.locator('video')).toHaveJSProperty('paused', false);
    await expect(muse.locator('video')).toHaveJSProperty('paused', true);
    // O vídeo vem da rede: espere o primeiro quadro antes de trocar de versão.
    await expect
      .poll(() => flow.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
    await muse.locator('button').click();
    await expect(muse.locator('video')).toHaveJSProperty('paused', false);
    await expect(muse.locator('button')).toHaveText('Pausar');
    await expect(flow.locator('video')).toHaveJSProperty('paused', true);
    await expect(flow.locator('button')).toHaveText('Continuar com som');
  });

  test('Refil de Natal toca do R2 com som, legenda e pausa', async ({ page }) => {
    await page.goto('/lab/cinema/');
    const figure = page.locator('#refil-de-natal figure');
    const video = figure.locator('video');
    const button = figure.locator('button');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(video.locator('track[kind=captions]')).toHaveCount(1);
    await button.click();
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
    await expect(button).toHaveText('Pausar');
    await button.click();
    await expect(video).toHaveJSProperty('paused', true);
    await expect(button).toHaveText('Continuar com som');
  });

  test('Ela É Indie toca do R2 sem som e pausa quando outro filme começa', async ({ page }) => {
    await page.goto('/lab/cinema/');
    const video = page.locator('#ela-e-indie video');
    await expect(video).toHaveJSProperty('paused', true);
    await expect(video).toHaveAttribute('preload', 'none');
    await expect(page.locator('#ela-e-indie button')).toHaveCount(0);
    await video.scrollIntoViewIfNeeded();
    await video.evaluate((v: HTMLVideoElement) => v.play());
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
    await page.locator('#refil-de-natal button').evaluate((b: HTMLButtonElement) => b.click());
    await expect(video).toHaveJSProperty('paused', true);
  });

  test('mantém o filme e a descrição acessíveis sem JavaScript', async ({ browser }) => {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.goto('/lab/cinema/');
    await expect(page.locator('#cinema video[controls][poster]')).toBeVisible();
    await expect(page.locator('#cinema button')).toBeHidden();
    await page.locator('#cinema summary').press('Enter');
    await expect(page.locator('#cinema details p')).toBeVisible();
    await page.close();
  });

  test('layout responsivo sem violações do axe-core', async ({ page }) => {
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/lab/cinema/');
      await expect(page.locator('#cinema')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
  });
});

test.describe('Real Estate (/lab/real-estate/)', () => {
  test('busca com mapa: filtros e contagem sem JavaScript (#170)', async ({ browser }) => {
    const ctx = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 800 },
    });
    try {
      const page = await ctx.newPage();
      await page.goto('/lab/real-estate/');
      const search = page.locator('#real-estate-search');
      const visible = search.locator('.estate-card:visible');
      const count = () =>
        search.locator('.search__count').evaluate((el) => getComputedStyle(el, '::after').content);
      await expect(visible).toHaveCount(12);
      await search.getByRole('radio', { name: 'Alugar' }).check();
      await expect(visible).toHaveCount(5);
      await search.getByRole('radio', { name: /Recife e litoral norte/ }).check();
      await expect(visible).toHaveCount(2);
      await search.getByRole('radio', { name: '2 ou mais' }).check();
      await expect(visible).toHaveCount(1);
      await search.getByRole('radio', { name: 'Terreno' }).check();
      await expect(visible).toHaveCount(0);
      await assertNoHorizontalOverflow(page);
    } finally {
      await ctx.close();
    }
  });

  test('busca com mapa: mapa, contagem por região, status, teclado e axe (#170)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/lab/real-estate/');
      const search = page.locator('#real-estate-search');
      const visible = search.locator('.estate-card:visible');
      const status = search.locator('[data-search-status]');
      await search.getByRole('radio', { name: 'Todas' }).focus();
      await page.keyboard.press('ArrowRight');
      await expect(search.getByRole('radio', { name: 'Comprar' })).toBeChecked();
      await expect(status).toHaveText('7 imóveis encontrados');
      await expect(search.locator('[data-count="agreste"]')).toHaveText('(2)');
      await expect(search.locator('[data-map-count="sertao"]')).toHaveText('1');
      await search.locator('[data-map-region="agreste"] path').click();
      await expect(search.getByRole('radio', { name: /Agreste/ })).toBeChecked();
      await expect(visible).toHaveCount(2);
      await expect(status).toHaveText('2 imóveis encontrados');
      await search.getByRole('radio', { name: '4 ou mais' }).check();
      await expect(status).toHaveText('1 imóvel encontrado');
      await search.getByRole('radio', { name: 'Terreno' }).check();
      await expect(
        search.getByText('Nenhum imóvel com esses filtros.', { exact: false }),
      ).toBeVisible();
      await search.locator('[data-map-region="agreste"] path').click();
      await expect(search.getByRole('radio', { name: 'Todo o estado' })).toBeChecked();
      await assertNoHorizontalOverflow(page);
      expect(
        (await new AxeBuilder({ page }).include('#real-estate-search').analyze()).violations,
      ).toEqual([]);
    }
  });

  test('maquete 3D sob demanda: cômodos, teclado, troca de planta e axe (#171)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 900 });
    const requested: string[] = [];
    page.on('request', (request) => requested.push(request.url()));
    await page.goto('/lab/real-estate/#ficha-plantas');
    const root = page.locator('[data-plan3d]');
    const status = root.locator('[data-plan3d-status]');
    await expect(root.locator('canvas')).toBeHidden();
    // Os móveis e os atlas em KTX2 só chegam depois do clique (#203).
    expect(requested.filter((url) => /estate-3d-scene|moveis-.*\.glb/.test(url))).toEqual([]);
    await root.getByRole('button', { name: 'Ver maquete 3D' }).click();
    await expect(root).toHaveAttribute('data-backend', /WebGPU|WebGL2/, { timeout: 30_000 });
    expect(requested.some((url) => /moveis-.*\.glb/.test(url))).toBe(true);
    expect(requested.some((url) => /basis_transcoder-.*\.wasm/.test(url))).toBe(true);
    await expect(root.locator('canvas')).toBeFocused();
    const rooms = root.locator('.plan3d__rooms button');
    await expect(rooms).toHaveCount(9);
    await root.getByRole('button', { name: /^Suíte, / }).click();
    await expect(status).toHaveText(/^Suíte, \d+,\d m²\.$/);
    await root.locator('canvas').focus();
    await page.keyboard.press('ArrowRight');
    await expect(root).toHaveAttribute('data-azimuth', '350');
    await page.keyboard.press('0');
    await expect(root).toHaveAttribute('data-azimuth', '335');
    await page.locator('#real-estate').getByRole('radio', { name: 'Opção 3' }).check();
    await expect(root).toHaveAttribute('data-plan', '3');
    await expect(rooms).toHaveCount(10);
    await root.getByLabel('Altura das paredes').fill('100');
    await expect(status).toHaveText('Paredes em 100% do pé-direito.');
    expect((await new AxeBuilder({ page }).include('[data-plan3d]').analyze()).violations).toEqual(
      [],
    );
  });

  test('narrativa de lançamento: câmera na rolagem, quadros estáticos e axe (#172)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // Sem a âncora na URL: ela dispara uma rolagem suave, e o Chrome soma o resto dela ao scrollTo
    // abaixo quando a máquina está lenta.
    await page.goto('/lab/real-estate/');
    const section = page.locator('#lancamento');
    await expect(section.locator('.launch__scene h3')).toHaveText([
      'A praia',
      'O caminho',
      'O prédio',
      'A varanda',
    ]);
    // Com animação por rolagem, o palco fixo troca os quadros e a câmera anda com a rolagem.
    const stage = section.locator('.launch__stage');
    await expect(stage).toBeVisible();
    await expect(section.locator('.launch__frame').first()).toBeHidden();
    const camera = section.locator('.launch__camera');
    const story = section.locator('.launch__story');
    const at = async (fraction: number) => {
      // Medida e rolagem no mesmo passo, sem a rolagem suave da página.
      await story.evaluate((el, f) => {
        const { top, height } = el.getBoundingClientRect();
        window.scrollTo({
          top: window.scrollY + top + f * (height - innerHeight),
          behavior: 'instant',
        });
      }, fraction);
      await page.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))),
      );
      return camera.evaluate((el) => getComputedStyle(el).transform);
    };
    const start = await at(0.05);
    const end = await at(0.95);
    expect(start).toMatch(/matrix\(1, 0, 0, 1, -1200, 0\)/);
    expect(end).not.toBe(start);
    expect((await new AxeBuilder({ page }).include('#lancamento').analyze()).violations).toEqual(
      [],
    );

    // Movimento reduzido: cada cena mostra o próprio quadro e o palco some.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(stage).toBeHidden();
    await expect(section.locator('.launch__frame')).toHaveCount(4);
    for (const frame of await section.locator('.launch__frame').all()) {
      await expect(frame).toBeVisible();
    }
  });

  test('estudo de luz: pôster e tabela sem JS, shader com hora e data e axe (#172)', async ({
    page,
    browser,
  }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const noJs = await ctx.newPage();
    await noJs.goto('/lab/real-estate/#estudo-de-luz');
    const off = noJs.locator('#estudo-de-luz');
    await expect(off.locator('img')).toBeVisible();
    await expect(off.locator('[data-sun-canvas]')).toBeHidden();
    await expect(off.locator('[data-sun-controls]')).toBeHidden();
    await expect(off.locator('tbody tr')).toHaveCount(3);
    await expect(off.locator('tbody tr').first()).toContainText('6h15 às 12h00');
    await ctx.close();

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/lab/real-estate/#estudo-de-luz');
    const section = page.locator('#estudo-de-luz');
    await section.scrollIntoViewIfNeeded();
    await expect(section.locator('[data-sun-stage]')).toHaveAttribute(
      'data-backend',
      /WebGPU|WebGL2/,
      { timeout: 30_000 },
    );
    await expect(section.locator('[data-sun-canvas]')).toBeVisible();
    const readout = section.locator('[data-sun-readout]');
    await expect(readout).toHaveText(
      '8h00: sol a 23° de altura, a nordeste. As varandas do leste recebem sol direto.',
    );
    // Com o prédio aberto, o amarelo do piso só aparece onde o sol bate direto.
    const hour = section.getByRole('slider', { name: 'Hora solar' });
    const yellow = async () => {
      const shot = (await section.locator('[data-sun-canvas]').screenshot()).toString('base64');
      return page.evaluate(async (data) => {
        const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
        const bitmap = await createImageBitmap(blob);
        const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        const { data: px } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        let count = 0;
        for (let i = 0; i < px.length; i += 4) {
          if (px[i]! > 200 && px[i + 1]! > 160 && px[i + 2]! < 90) count += 1;
        }
        return count;
      }, shot);
    };
    await section.getByLabel('Abrir o prédio').selectOption({ label: '4º andar' });
    await expect(section.locator('[data-sun-stage]')).toHaveAttribute('data-floor', '4');
    await expect(section.locator('[data-sun-status]')).toContainText('4º andar aberto.');
    await expect.poll(yellow).toBeGreaterThan(300);
    const morning = await yellow();
    await hour.fill('15');
    await expect(hour).toHaveAttribute('aria-valuetext', '15h00');
    await expect(readout).toContainText('As varandas do leste estão na sombra.');
    await expect.poll(yellow).toBeLessThan(morning / 4);
    await section.getByRole('radio', { name: '21 de dezembro' }).check();
    await hour.fill('5.5');
    await expect(readout).toHaveText('5h30: o sol está abaixo do horizonte.');
    expect((await new AxeBuilder({ page }).include('#estudo-de-luz').analyze()).violations).toEqual(
      [],
    );
  });

  test('ficha completa sem JavaScript, com troca de plantas por CSS', async ({ browser }) => {
    const ctx = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 320, height: 800 },
    });
    try {
      const page = await ctx.newPage();
      await page.goto('/lab/real-estate/');
      const section = page.locator('#real-estate');
      await expect(section.locator('.listing__gallery img')).toHaveCount(3);
      await expect(section.locator('.plan:visible')).toHaveCount(1);
      await expect(section.locator('[data-plan="1"]')).toBeVisible();
      await expect(section.locator('[data-plan3d]')).toBeHidden();
      await section.getByRole('radio', { name: 'Opção 4' }).check();
      await expect(section.locator('[data-plan="4"]')).toBeVisible();
      await expect(section.locator('[data-plan="1"]')).toBeHidden();
      await expect(section.locator('[data-map-open]')).toHaveAttribute(
        'href',
        /openstreetmap\.org/,
      );
      await assertNoHorizontalOverflow(page);
    } finally {
      await ctx.close();
    }
  });

  test('teclado, movimento reduzido, mapa sob demanda e axe', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // O teste não depende da rede: o mapa externo é respondido localmente.
    await page.route('https://www.openstreetmap.org/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Mapa</title><p>Mapa</p>' }),
    );
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/lab/real-estate/');
      const section = page.locator('#real-estate');
      const cta = section.locator('[data-cta]');
      await section.scrollIntoViewIfNeeded();
      await expect(cta).toContainText('Opção 1');
      await section.getByRole('radio', { name: 'Opção 1' }).focus();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(section.getByRole('radio', { name: 'Opção 3' })).toBeChecked();
      await expect(section.locator('[data-plan="3"]')).toBeVisible();
      await expect(section.locator('[data-plan-status]')).toHaveText(/Opção 3 · 92 m²/);
      await expect(cta).toContainText('Opção 3');
      expect(decodeURIComponent((await cta.getAttribute('href')) ?? '')).toContain('Opção 3');
      await expect(section.locator('.listing__map iframe')).toHaveCount(0);
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).include('#real-estate').analyze()).violations).toEqual(
        [],
      );
      await section.locator('[data-map-open]').click();
      await expect(section.locator('.listing__map iframe')).toHaveAttribute(
        'title',
        /Mapa interativo/,
      );
      await expect(section.locator('.listing__map')).toBeFocused();
    }
  });
});

test.describe('HTML vivo (/lab/html-vivo/)', () => {
  const open = async (page: Page) => {
    await page.goto('/lab/html-vivo/');
    await page.locator('#html-vivo').scrollIntoViewIfNeeded();
    await page.locator('#hv-load').click();
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, {
      timeout: 45_000,
    });
  };

  test('sem JavaScript ficam o pôster e o formulário, sem sobra lateral e com axe zero', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/html-vivo/');
    await expect(noJsPage.locator('#hv-poster')).toBeVisible();
    await expect(noJsPage.locator('#hv-name')).toBeVisible();
    await expect(noJsPage.locator('#hv-canvas')).toBeHidden();
    await expect(noJsPage.locator('#hv-load')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/lab/html-vivo/');
      await expect(page.locator('#hv-load')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
    // A rota segue sem Three.js até o clique.
    expect(requested.filter((url) => /html-canvas-scene|three-runtime|\.glb/.test(url))).toEqual(
      [],
    );
  });

  test('o formulário entra na tela, recebe mouse e teclado e muda a caneca', async ({ page }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page);
    await expect(page.locator('#hv-layout')).toHaveAttribute('data-live', 'true');
    await expect(page.locator('#hv-canvas #hv-page')).toHaveCount(1);
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-shot', 'mesa');

    // O navegador acerta o campo pela posição dele na tela inclinada do computador.
    const target = () =>
      page.locator('#hv-name').evaluate((input) => {
        const { x, y, width, height } = input.getBoundingClientRect();
        const point = { x: x + width / 2, y: y + height / 2, width };
        return { ...point, hit: document.elementFromPoint(point.x, point.y)?.id };
      });
    await expect.poll(async () => (await target()).hit).toBe('hv-name');
    const { x, y } = await target();
    await page.mouse.click(x, y, { clickCount: 3 });
    await page.keyboard.type('Ana');
    await expect(page.locator('#hv-name')).toHaveValue('Ana');
    await expect(page.locator('#hv-label')).toHaveText('Ana');

    // Pelo teclado, a câmera chega perto do que está em foco e o Esc volta à mesa.
    const before = (await target()).width;
    await page.keyboard.press('Tab');
    await expect(page.locator('#hv-page input[value="grafite"]')).toBeFocused();
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-shot', 'tela');
    await expect.poll(async () => (await target()).width).toBeGreaterThan(before * 1.3);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#hv-label')).toHaveAttribute('data-finish', 'amarelo');
    await page.keyboard.press('Escape');
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-shot', 'mesa');

    await page.locator('#hv-canvas').focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#hv-stage')).toHaveAttribute('data-yaw', /\d/);
    await page.getByLabel('Tubo').check();
    expect((await new AxeBuilder({ page }).include('#html-vivo').analyze()).violations).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('sem a API, o formulário fica fora do canvas e controla a mesma cena', async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      delete (HTMLCanvasElement.prototype as { updateElementGeometry?: unknown })
        .updateElementGeometry;
    });
    await open(page);
    await expect(page.locator('#hv-layout')).toHaveAttribute('data-live', 'false');
    await expect(page.locator('#hv-canvas #hv-page')).toHaveCount(0);
    await expect(page.locator('#hv-status')).toContainText('ainda não tem HTML-in-Canvas');
    await page.locator('#hv-name').fill('Ana');
    await page.locator('#hv-page').getByLabel('Amarelo').check();
    await expect(page.locator('#hv-page')).toHaveAttribute('data-finish', 'amarelo');
    expect((await new AxeBuilder({ page }).include('#html-vivo').analyze()).violations).toEqual([]);
  });

  test('sem o modelo, ficam o pôster, o formulário e o motivo', async ({ page }) => {
    await page.route(/computador-.*\.glb$/, (route) => route.abort());
    await page.goto('/lab/html-vivo/');
    await page.locator('#hv-load').click();
    await expect(page.locator('#hv-status')).toContainText('Imagem estática:', { timeout: 30_000 });
    await expect(page.locator('#hv-poster')).toBeVisible();
    await expect(page.locator('#hv-name')).toBeVisible();
    await expect(page.locator('#hv-canvas')).toBeHidden();
  });
});

test.describe('Laje em camadas (/lab/laje/)', () => {
  const cell = (page: Page, id: string) => page.locator(`#lj-list [data-item="${id}"] dd`).first();

  test('sem o 3D, as medidas mudam a lista, que sai inteira na cópia, com axe zero', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/laje/');
    await expect(noJsPage.locator('#lj-poster')).toBeVisible();
    await expect(cell(noJsPage, 'vigotas')).toHaveText('7 peças');
    await expect(noJsPage.locator('#lj-span')).toBeDisabled();
    await expect(noJsPage.locator('#lj-load')).toBeHidden();
    await noJsContext.close();

    const requested: string[] = [];
    page.on('request', (req) => requested.push(req.url()));
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/lab/laje/');
      await expect(page.locator('#lj-load')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }

    await page.locator('#lj-span').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await expect(page.locator('output[for="lj-span"]')).toHaveText('5,0 m');
    await expect(page.locator('#lj-span')).toHaveAttribute('aria-valuetext', '5,0 metros');
    await expect(page.locator('#lj-hint')).toContainText('16 cm');
    await expect(page.locator('#lj-status')).toContainText('Lajotas cerâmicas:');
    await page.getByLabel('16 cm').check();
    await expect(page.locator('#lj-hint')).toBeEmpty();
    await page.getByLabel('EPS').check();
    await expect(page.locator('#lj-list [data-item="enchimento"] dt')).toHaveText('Blocos de EPS');

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (text: string) => void (document.title = text) },
      });
    });
    await page.locator('#lj-copy').click();
    await expect(page.locator('#lj-status')).toHaveText('Lista copiada.');
    await expect(page).toHaveTitle(/5,0 × 3,0 m, 16 cm.*Blocos de EPS.*engenheiro/s);
    // A rota segue sem Three.js até o clique.
    expect(requested.filter((url) => /laje-scene|three-runtime|\.glb/.test(url))).toEqual([]);
  });

  test('a cena abre no clique, monta por etapas e responde às medidas e ao teclado', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/lab/laje/');
    await page.locator('#lj-load').click();
    const stage = page.locator('#lj-stage');
    await expect(stage).toHaveAttribute('data-backend', /^(WebGPU|WebGL2)$/, { timeout: 45_000 });
    await expect(page.locator('#lj-poster')).toBeHidden();
    const tag = (layer: string) => page.locator(`[data-layer="${layer}"]`);
    for (const layer of ['vigota', 'enchimento', 'malha', 'capa'])
      await expect(tag(layer)).toBeVisible();

    await page.getByRole('radio', { name: 'Vigotas' }).check();
    await expect(stage).toHaveAttribute('data-settled', '2');
    await expect(tag('capa')).toBeHidden();
    await expect(tag('enchimento')).toBeHidden();
    await expect(tag('vigota')).toBeVisible();
    await expect(page.locator('#lj-status')).toHaveText('Etapa 2 de 5: Vigotas.');

    await page.locator('#lj-canvas').focus();
    await page.keyboard.press('5');
    await expect(page.getByRole('radio', { name: 'Concreto' })).toBeChecked();
    await expect(tag('capa')).toBeVisible();
    // Girar move os nomes junto com a laje.
    const before = await tag('vigota').getAttribute('style');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => tag('vigota').getAttribute('style')).not.toBe(before);
    await page.keyboard.press('0');
    await expect.poll(() => tag('vigota').getAttribute('style')).toBe(before);

    // Fechada, só o concreto aparece.
    await page.locator('#lj-cut').click();
    await expect(page.locator('#lj-cut')).toHaveAttribute('aria-pressed', 'false');
    await expect(tag('enchimento')).toBeHidden();
    await page.locator('#lj-cut').click();
    await page.getByLabel('EPS').check();
    await expect(tag('enchimento')).toHaveText('EPS');
    await expect(tag('enchimento')).toBeVisible();
    expect((await new AxeBuilder({ page }).include('#laje').analyze()).violations).toEqual([]);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
  });

  test('sem o modelo, ficam a imagem, o motivo e a lista', async ({ page }) => {
    await page.route(/laje-.*\.glb$/, (route) => route.abort());
    await page.goto('/lab/laje/');
    await page.locator('#lj-load').click();
    await expect(page.locator('#lj-status')).toContainText('Imagem estática:', { timeout: 30_000 });
    await expect(page.locator('#lj-poster')).toBeVisible();
    await expect(page.locator('#lj-canvas')).toBeHidden();
    await page.getByLabel('20 cm').check();
    await expect(page.locator('#lj-list')).toContainText('treliça de 16 cm');
  });

  test('URL compartilhável, multi-cômodo, WebMCP e proposta em PDF 0-dep pronta para assinar (#247, #250)', async ({
    page,
  }) => {
    const panel = await page.context().newPage();
    await panel.goto('/lab/commerce/#plantao');
    await expect(panel.locator('#pl-controls')).toBeVisible();
    await page.goto('/lab/laje/?vao=5.6&largura=4.0&altura=16&enchimento=eps');
    await expect(page.locator('#lj-form')).toHaveAttribute('toolname', 'calcular-laje');
    await expect(page.locator('output[for="lj-span"]')).toHaveText('5,6 m');
    await expect(page.locator('output[for="lj-width"]')).toHaveText('4,0 m');
    await expect(page.locator('#lj-hint')).toContainText('20 cm');
    await expect(page.locator('#lj-preview-badge')).toBeVisible();

    await page.locator('#lj-room-name').fill('Sala de estar');
    await page.locator('#lj-add-room').click();
    await expect(page.locator('#lj-room-list')).toContainText('Sala de estar');

    await page.locator('#lj-lead-name').fill('Construtora Horizonte');
    await page.locator('#lj-lead-city').fill('Recife / PE');
    await page.locator('#lj-lead-contact').fill('(81) 99999-0000');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#lj-pdf-btn').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^proposta-laje-.*\.pdf$/);
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const pdfText = Buffer.concat(chunks).toString('latin1');
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('%%EOF');
    expect(pdfText).toContain('Construtora Horizonte');
    const feed = panel.locator('#pl-feed .pl-item');
    await expect(feed).toHaveCount(1);
    await expect(feed).toContainText('Construtora Horizonte');
    await panel.close();
    await expect(page.locator('#lj-post-actions')).toBeVisible();
    expect((await new AxeBuilder({ page }).include('#proposta').analyze()).violations).toEqual([]);
  });
});

test.describe('Energia Solar 3D (/lab/solar/)', () => {
  test('renders cleanly across viewports with zero axe-core violations, no-JS parity, WebMCP and PDF', async ({
    browser,
    page,
  }) => {
    const noJsContext = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJsContext.newPage();
    await noJsPage.goto('/lab/solar/');
    await expect(noJsPage.locator('#sl-kpis')).toContainText('5,50 kWp');
    await expect(noJsPage.locator('#sl-bill')).toBeDisabled();
    await noJsContext.close();

    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/lab/solar/');
      await expect(page.locator('#solar')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }

    await expect(page.locator('#sl-form')).toHaveAttribute('toolname', 'calcular-solar');
    await page.locator('#sl-lead-name').fill('Residência Solar PE');
    await page.locator('#sl-lead-city').fill('Recife / PE');
    await page.locator('#sl-lead-contact').fill('(81) 98888-0000');
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#sl-pdf-btn').click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/^proposta-solar-.*\.pdf$/);
    const stream = await dl.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const pdf = Buffer.concat(chunks).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('%%EOF');
  });
});

test.describe('Sprint 3.6 · Vitrine por Setor, Ventos, Depth+3D e Fluido WebGPU', () => {
  test('home /lab/ filtra estúdios por setor sem JS e via ?setor= (#254)', async ({
    browser,
    page,
  }) => {
    const noJs = await browser.newContext({ javaScriptEnabled: false });
    const noJsPage = await noJs.newPage();
    await noJsPage.goto('/lab/');
    await noJsPage.locator('.hub-sector-pill', { hasText: 'Construção' }).click();
    await expect(noJsPage.locator('#laje')).toBeVisible();
    await expect(noJsPage.locator('#solar')).toBeVisible();
    await expect(noJsPage.locator('#cinema')).toBeHidden();
    await noJs.close();

    await page.goto('/lab/?setor=construcao');
    await expect(page.locator('#hub-sector-note')).toContainText('construtoras');
    await expect(page.locator('#solar')).toBeVisible();
    await expect(page.locator('#cinema')).toBeHidden();
    await assertNoHorizontalOverflow(page);
    expect((await new AxeBuilder({ page }).include('#estudios').analyze()).violations).toEqual([]);
  });

  test('/lab/real-estate/ ventos predominantes, ventilação cruzada e PDF (#252, #253)', async ({
    page,
  }) => {
    await page.goto('/lab/real-estate/');
    await page.locator('#planta-vent').check();
    await expect(page.locator('[data-wind-summary]')).toContainText('SE');
    await page.locator('#re-lead-name').fill('Comprador Teste');
    await page.locator('#re-lead-contact').fill('teste@exemplo.com');
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#re-pdf-btn').click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.pdf$/);
    expect((await new AxeBuilder({ page }).include('#estudo-de-luz').analyze()).violations).toEqual(
      [],
    );
  });

  test('/lab/ai-studio/ #teste-no-ambiente oclusão por profundidade (#256)', async ({ page }) => {
    await page.goto('/lab/ai-studio/#teste-no-ambiente');
    await expect(page.locator('#dc-canvas')).toBeVisible({ timeout: 15_000 });
    await page.locator('#dc-depth-toggle').click();
    await expect(page.locator('#dc-depth-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(
      (await new AxeBuilder({ page }).include('#teste-no-ambiente').analyze()).violations,
    ).toEqual([]);
  });

  test('/lab/vfx/ #fluid-sim simula fluido com fallback seguro e axe zero (#257)', async ({
    page,
  }) => {
    await page.goto('/lab/vfx/#fluid-sim');
    await page.locator('#fluid-sim').scrollIntoViewIfNeeded();
    await expect(page.locator('#fl-controls')).toBeVisible({ timeout: 15_000 });
    await page.locator('#fl-pulse').click();
    await expect(page.locator('#fl-backend')).toHaveAttribute(
      'data-backend',
      /^(webgpu|canvas2d|static)$/,
    );
    expect((await new AxeBuilder({ page }).include('#fluid-sim').analyze()).violations).toEqual([]);
  });
});

test.describe('Sprint 3.7', () => {
  test('entrada por voz pt-BR (#260) fica oculta sem suporte e preenche a laje com mock', async ({
    page,
  }) => {
    for (const [route, btn] of [
      ['/lab/laje/', '#lj-voice'],
      ['/lab/solar/', '#sl-voice'],
      ['/lab/real-estate/', '#re-voice'],
    ] as const) {
      await page.addInitScript(() => {
        delete (window as unknown as Record<string, unknown>).SpeechRecognition;
        delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
      });
      await page.goto(route);
      await expect(page.locator(btn)).toBeHidden();
    }

    await page.addInitScript(() => {
      class MockSpeechRecognition {
        lang = '';
        interimResults = false;
        maxAlternatives = 1;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onresult: ((e: unknown) => void) | null = null;
        onerror: ((e: unknown) => void) | null = null;
        start() {
          this.onstart?.();
          setTimeout(() => {
            this.onresult?.({
              results: [[{ transcript: 'laje cinco por três em isopor' }]],
            });
            this.onend?.();
          }, 10);
        }
        stop() {
          this.onend?.();
        }
      }
      (window as unknown as Record<string, unknown>).SpeechRecognition = MockSpeechRecognition;
    });

    await page.goto('/lab/laje/');
    await expect(page.locator('#lj-voice')).toBeVisible();
    await page.locator('#lj-voice').click();
    await expect(page.locator('output[for="lj-span"]')).toHaveText('5,0 m');
    await expect(page.locator('#lj-list [data-item="enchimento"] dt')).toHaveText('Blocos de EPS');
    await expect(page.locator('#lj-status')).toContainText('isopor');
    expect((await new AxeBuilder({ page }).include('#lj-form').analyze()).violations).toEqual([]);
  });

  test('/lab/commerce/#plantao alerta instantâneo 0-DB via BroadcastChannel (#261)', async ({
    page,
  }) => {
    await page.goto('/lab/commerce/#plantao');
    await expect(page.locator('#pl-controls')).toBeVisible({ timeout: 15_000 });
    await page.locator('#pl-test-btn').click();
    await expect(page.locator('#pl-feed .pl-item')).toHaveCount(1);

    await page.evaluate(() => {
      const ch = new BroadcastChannel('cafeina-leads');
      ch.postMessage({
        id: 'ext-e2e-261',
        source: 'laje',
        code: 'LJ-261',
        client: 'Teste E2E',
        contact: 'e2e@cafeina.dev.br',
        summary: 'Proposta de teste via BroadcastChannel',
        total: 'R$ 6.800',
        url: 'https://lab.cafeina.dev.br/lab/laje/',
        issuedAt: new Date().toISOString(),
      });
      ch.close();
    });

    await expect(page.locator('#pl-feed .pl-item')).toHaveCount(2);
    await expect(page.locator('#pl-feed')).toContainText('LJ-261');
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await assertNoHorizontalOverflow(page);
    }
    expect((await new AxeBuilder({ page }).include('#plantao').analyze()).violations).toEqual([]);
  });
});
