import { readToken } from '../token-values';
import type {
  KineticDirection,
  KineticEasing,
  KineticEffect,
  KineticIntensity,
  KineticUnit,
} from './kinetic-snippets';
import luzPosterSrc from './media/luz-de-estudio-poster.webp';
import luzVideoSrc from './media/luz-de-estudio.mp4';
import cinematicSrc from './media/portraits/cinematic.webp';
import creativeDeveloperSrc from './media/portraits/creative-developer.webp';
import editorialSrc from './media/portraits/editorial.webp';
import experimental3dSrc from './media/portraits/experimental-3d.webp';

export type {
  KineticDirection,
  KineticEasing,
  KineticEffect,
  KineticIntensity,
  KineticUnit,
} from './kinetic-snippets';

type ImageFillKey =
  'cinematic' | 'creative-developer' | 'editorial' | 'experimental-3d' | 'studio-lamp';

const DEFAULT_TEXT = 'Código que ganha movimento.';
const SCRAMBLE_POOL = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*⚡+';

const DEFAULTS = {
  effect: 'split' as KineticEffect,
  unit: 'word' as KineticUnit,
  duration: 450,
  intensity: 'standard' as KineticIntensity,
  direction: 'up' as KineticDirection,
  stagger: 40,
  easing: 'entrance' as KineticEasing,
  imageFill: 'cinematic' as ImageFillKey,
  fluidWidth: 100,
  scrub: 50,
};

const IMAGE_FILLS: Record<ImageFillKey, { src: string; label: string }> = {
  cinematic: { src: cinematicSrc, label: 'Cinematic Portrait' },
  'creative-developer': { src: creativeDeveloperSrc, label: 'Creative Developer' },
  editorial: { src: editorialSrc, label: 'Editorial Outono Profundo' },
  'experimental-3d': { src: experimental3dSrc, label: 'Experimental 3D' },
  'studio-lamp': { src: luzPosterSrc, label: 'Luz de estúdio · Âmbar' },
};

const EFFECT_LABELS: Record<KineticEffect, string> = {
  split: 'Split Text',
  'mask-reveal': 'Mask Reveal',
  scramble: 'Text Scramble',
  marquee: 'Marquee',
  fluid: 'Fluid Typography',
  'image-mask': 'Image Mask',
  'video-mask': 'Video Mask',
  '3d': '3D Typography',
  scroll: 'Scroll Typography',
  interactive: 'Interactive Typography',
};

interface SegmentPart {
  text: string;
  isToken: boolean;
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' })
    : null;

const wordSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('pt-BR', { granularity: 'word' })
    : null;

function segmentGraphemes(text: string): SegmentPart[] {
  const units = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), (item) => item.segment)
    : Array.from(text);
  return units.map((unit) => ({ text: unit, isToken: !/^\s+$/.test(unit) }));
}

function segmentWords(text: string): SegmentPart[] {
  const rawSegments = wordSegmenter
    ? Array.from(wordSegmenter.segment(text), (item) => item.segment)
    : text.split(/(\s+)/).filter(Boolean);
  const merged: SegmentPart[] = [];
  let buffer = '';

  for (const part of rawSegments) {
    if (/^\s+$/.test(part)) {
      if (buffer) {
        merged.push({ text: buffer, isToken: true });
        buffer = '';
      }
      merged.push({ text: part, isToken: false });
    } else {
      buffer += part;
    }
  }
  if (buffer) merged.push({ text: buffer, isToken: true });
  return merged;
}

function getEasingValue(easing: KineticEasing): string {
  if (easing === 'linear') return 'linear';
  return readToken(`--cd-motion-easing-${easing}`) || 'cubic-bezier(0.16, 1, 0.3, 1)';
}

function getDisplacement(intensity: KineticIntensity): { distance: number; scale: number } {
  if (intensity === 'subtle') return { distance: 12, scale: 0.98 };
  if (intensity === 'expressive') return { distance: 44, scale: 0.88 };
  return { distance: 24, scale: 0.94 };
}

function getStartTransform(direction: KineticDirection, distance: number, scale: number): string {
  if (direction === 'down') return `translate3d(0, ${-distance}px, 0) scale(${scale})`;
  if (direction === 'left') return `translate3d(${distance}px, 0, 0) scale(${scale})`;
  if (direction === 'right') return `translate3d(${-distance}px, 0, 0) scale(${scale})`;
  return `translate3d(0, ${distance}px, 0) scale(${scale})`;
}

export function mountKineticTypography(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('[data-kt-stage]');
  const fallbackEl = section.querySelector<HTMLElement>('[data-kt-fallback]');
  const srEl = section.querySelector<HTMLElement>('[data-kt-sr]');
  const visualEl = section.querySelector<HTMLElement>('[data-kt-visual]');
  const effectButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-kt-effect]'));
  const videoEffectBtn = section.querySelector<HTMLButtonElement>('[data-kt-effect="video-mask"]');

  const textInput = section.querySelector<HTMLTextAreaElement>('#kt-text');
  const unitSelect = section.querySelector<HTMLSelectElement>('#kt-unit');
  const easingSelect = section.querySelector<HTMLSelectElement>('#kt-easing');
  const directionSelect = section.querySelector<HTMLSelectElement>('#kt-direction');
  const intensitySelect = section.querySelector<HTMLSelectElement>('#kt-intensity');
  const durationInput = section.querySelector<HTMLInputElement>('#kt-duration');
  const durationValueEl = section.querySelector<HTMLElement>('#kt-duration-value');
  const staggerInput = section.querySelector<HTMLInputElement>('#kt-stagger');
  const staggerValueEl = section.querySelector<HTMLElement>('#kt-stagger-value');

  const mediaRow = section.querySelector<HTMLElement>('#kt-media-row');
  const imageFillWrap = section.querySelector<HTMLElement>('#kt-image-fill-wrap');
  const imageFillSelect = section.querySelector<HTMLSelectElement>('#kt-image-fill');
  const videoNoteEl = section.querySelector<HTMLElement>('#kt-video-note');
  const fluidRow = section.querySelector<HTMLElement>('#kt-fluid-row');
  const fluidWidthInput = section.querySelector<HTMLInputElement>('#kt-fluid-width');
  const fluidWidthValueEl = section.querySelector<HTMLElement>('#kt-fluid-width-value');
  const scrubRow = section.querySelector<HTMLElement>('#kt-scrub-row');
  const scrubInput = section.querySelector<HTMLInputElement>('#kt-scrub');
  const scrubValueEl = section.querySelector<HTMLElement>('#kt-scrub-value');

  const countBadge = section.querySelector<HTMLElement>('#kt-count-badge');
  const statusEl = section.querySelector<HTMLElement>('#kt-status');
  const playBtn = section.querySelector<HTMLButtonElement>('#kt-play');
  const pauseBtn = section.querySelector<HTMLButtonElement>('#kt-pause');
  const restartBtn = section.querySelector<HTMLButtonElement>('#kt-restart');
  const resetBtn = section.querySelector<HTMLButtonElement>('#kt-reset');

  const codeDepsEl = section.querySelector<HTMLElement>('#kt-code-deps');
  const codeTokensEl = section.querySelector<HTMLElement>('#kt-code-tokens');
  const codeOutputEl = section.querySelector<HTMLElement>('#kt-code-output');
  const codePreEl = section.querySelector<HTMLElement>('#kt-code-pre');
  const copyCodeBtn = section.querySelector<HTMLButtonElement>('#kt-copy-code');
  const selectCodeBtn = section.querySelector<HTMLButtonElement>('#kt-select-code');
  const copyStatusEl = section.querySelector<HTMLElement>('#kt-copy-status');

  if (
    !stage ||
    !visualEl ||
    !textInput ||
    !unitSelect ||
    !easingSelect ||
    !directionSelect ||
    !intensitySelect ||
    !durationInput ||
    !staggerInput
  ) {
    return;
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let activeEffect: KineticEffect = DEFAULTS.effect;
  let activeAnimations: Animation[] = [];
  let effectAbort: AbortController | null = null;
  let effectObserver: IntersectionObserver | null = null;
  let effectResizeObserver: ResizeObserver | null = null;
  let activeVideo: HTMLVideoElement | null = null;
  let warmedVideo: HTMLVideoElement | null = null;
  let effectRaf = 0;
  let scrambleElapsedMs = 0;
  let isPaused = false;
  let userPausedVideo = false;
  let holdFluidAtSlider = false;
  let lastStageWidth = Math.round(stage.clientWidth);
  let latestSnippetCode = '';
  let snippetSeq = 0;

  const readParams = () => {
    const fillKey = ((imageFillSelect?.value as ImageFillKey) ||
      DEFAULTS.imageFill) as ImageFillKey;
    return {
      effect: activeEffect,
      rawText: textInput.value,
      unit: (unitSelect.value || DEFAULTS.unit) as KineticUnit,
      duration: Number(durationInput.value) || DEFAULTS.duration,
      intensity: (intensitySelect.value || DEFAULTS.intensity) as KineticIntensity,
      direction: (directionSelect.value || DEFAULTS.direction) as KineticDirection,
      stagger: Number(staggerInput.value) || 0,
      easing: (easingSelect.value || DEFAULTS.easing) as KineticEasing,
      imageFill: fillKey in IMAGE_FILLS ? fillKey : DEFAULTS.imageFill,
      fluidWidth: Number(fluidWidthInput?.value || DEFAULTS.fluidWidth),
      scrub: Number(scrubInput?.value ?? DEFAULTS.scrub),
    };
  };

  const cleanupEffect = (keepResting = false) => {
    for (const anim of activeAnimations) anim.cancel();
    activeAnimations = [];
    if (effectRaf) {
      cancelAnimationFrame(effectRaf);
      effectRaf = 0;
    }
    effectAbort?.abort();
    effectAbort = null;
    effectObserver?.disconnect();
    effectObserver = null;
    effectResizeObserver?.disconnect();
    effectResizeObserver = null;
    if (activeVideo) {
      activeVideo.pause();
      activeVideo = null;
    }
    isPaused = false;
    userPausedVideo = false;
    if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'false');
    if (keepResting) {
      visualEl.querySelectorAll<HTMLElement>('.kt-token').forEach((token) => {
        token.style.opacity = '1';
        token.style.transform = 'none';
        token.style.clipPath = 'none';
        token.style.filter = 'none';
      });
    }
  };

  const warmVideoMetadata = () => {
    if (reducedMotion.matches || warmedVideo) return;
    const vid = document.createElement('video');
    vid.id = 'kt-mask-video';
    vid.muted = true;
    vid.playsInline = true;
    vid.loop = true;
    vid.preload = 'metadata';
    vid.poster = luzPosterSrc;
    vid.src = luzVideoSrc;
    vid.load();
    warmedVideo = vid;
    if (videoEffectBtn) videoEffectBtn.dataset.warmed = 'true';
  };

  if (videoEffectBtn) {
    videoEffectBtn.addEventListener('pointerenter', warmVideoMetadata, { passive: true });
    videoEffectBtn.addEventListener('focus', warmVideoMetadata);
  }

  const measureWrappedLines = (rawText: string): string[] => {
    const paragraphs = rawText.split(/\r?\n/);
    const probeRoot = document.createDocumentFragment();
    const runs: Array<HTMLElement[]> = [];

    for (const pText of paragraphs) {
      const pEl = document.createElement('span');
      pEl.className = 'kt-paragraph';
      if (!pText.trim()) {
        pEl.textContent = '\u00a0';
        probeRoot.appendChild(pEl);
        continue;
      }
      const nodes: HTMLElement[] = [];
      for (const part of segmentWords(pText)) {
        const span = document.createElement('span');
        span.className = part.isToken ? 'kt-word-probe' : 'kt-space';
        span.textContent = part.text;
        pEl.appendChild(span);
        nodes.push(span);
      }
      probeRoot.appendChild(pEl);
      runs.push(nodes);
    }

    visualEl.replaceChildren(probeRoot);
    const lines: string[] = [];

    for (const nodes of runs) {
      let currentTop: number | null = null;
      let lineBuf = '';
      for (const node of nodes) {
        const txt = node.textContent ?? '';
        if (node.className === 'kt-space') {
          if (lineBuf) lineBuf += txt;
          continue;
        }
        const top = node.offsetTop;
        if (currentTop === null || Math.abs(top - currentTop) <= 6) {
          if (currentTop === null) currentTop = top;
          lineBuf += txt;
        } else {
          if (lineBuf.trimEnd()) lines.push(lineBuf.trimEnd());
          currentTop = top;
          lineBuf = txt;
        }
      }
      if (lineBuf.trimEnd()) lines.push(lineBuf.trimEnd());
    }
    return lines;
  };

  const buildSplitLikeTokens = (
    rawText: string,
    unit: KineticUnit,
    wrapperClass: 'kt-word-slot' | 'kt-mask-slot' | null,
    extraTokenClass = '',
  ): HTMLElement[] => {
    const tokens: HTMLElement[] = [];
    if (unit === 'line') {
      const lines = measureWrappedLines(rawText);
      const frag = document.createDocumentFragment();
      lines.forEach((lineText, idx) => {
        const lineWrap = document.createElement('span');
        lineWrap.className = wrapperClass ? 'kt-line' : 'kt-paragraph';
        const token = document.createElement('span');
        token.className = extraTokenClass ? `kt-token ${extraTokenClass}` : 'kt-token';
        if (
          idx === lines.length - 1 &&
          lines.length > 1 &&
          !extraTokenClass.includes('interactive') &&
          !extraTokenClass.includes('scroll')
        ) {
          token.classList.add('kt-token--accent');
        }
        token.textContent = lineText;
        lineWrap.appendChild(token);
        if (wrapperClass === 'kt-mask-slot') {
          const bar = document.createElement('span');
          bar.className = 'kt-mask-bar';
          bar.setAttribute('aria-hidden', 'true');
          lineWrap.appendChild(bar);
        }
        frag.appendChild(lineWrap);
        tokens.push(token);
      });
      visualEl.replaceChildren(frag);
      return tokens;
    }

    const paragraphs = rawText.split(/\r?\n/);
    const frag = document.createDocumentFragment();
    let lastWordEl: HTMLElement | null = null;

    paragraphs.forEach((paragraphText, pIndex) => {
      const pEl = document.createElement('span');
      pEl.className = 'kt-paragraph';
      if (!paragraphText.trim()) {
        pEl.textContent = pIndex < paragraphs.length - 1 ? '\u00a0' : '';
        frag.appendChild(pEl);
        return;
      }
      const parts =
        unit === 'grapheme' ? segmentGraphemes(paragraphText) : segmentWords(paragraphText);
      const pStart = tokens.length;
      const wordIndices = paragraphText.trim().split(/\s+/);
      const lastWordText = wordIndices[wordIndices.length - 1] ?? '';

      parts.forEach((part) => {
        if (!part.isToken) {
          const space = document.createElement('span');
          space.className = 'kt-space';
          space.textContent = part.text;
          pEl.appendChild(space);
          return;
        }
        const token = document.createElement('span');
        token.className = extraTokenClass ? `kt-token ${extraTokenClass}` : 'kt-token';
        token.textContent = part.text;
        if (wrapperClass) {
          const slot = document.createElement('span');
          slot.className = wrapperClass;
          slot.appendChild(token);
          if (wrapperClass === 'kt-mask-slot') {
            const bar = document.createElement('span');
            bar.className = 'kt-mask-bar';
            bar.setAttribute('aria-hidden', 'true');
            slot.appendChild(bar);
          }
          pEl.appendChild(slot);
        } else {
          pEl.appendChild(token);
        }
        tokens.push(token);
        lastWordEl = token;
      });

      if (extraTokenClass === '' || extraTokenClass === 'kt-split-token') {
        if (unit === 'word' && lastWordEl && tokens.length - pStart > 1) {
          (lastWordEl as HTMLElement).classList.add('kt-token--accent');
        } else if (
          unit === 'grapheme' &&
          paragraphs.length === 1 &&
          lastWordText &&
          tokens.length > lastWordText.length
        ) {
          const accentCount = segmentGraphemes(lastWordText).length;
          for (let i = Math.max(0, tokens.length - accentCount); i < tokens.length; i++) {
            tokens[i]?.classList.add('kt-token--accent');
          }
        }
      }

      frag.appendChild(pEl);
    });

    visualEl.replaceChildren(frag);
    return tokens;
  };

  const syncContextualUi = () => {
    const { effect, duration, stagger, fluidWidth, scrub } = readParams();
    stage.dataset.effect = effect;
    stage.dataset.reducedMotion = String(reducedMotion.matches);

    effectButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.ktEffect === effect));
    });

    if (durationValueEl) durationValueEl.textContent = `${duration} ms`;
    if (staggerValueEl) staggerValueEl.textContent = `${stagger} ms`;
    if (fluidWidthValueEl) fluidWidthValueEl.textContent = `${fluidWidth}%`;
    if (scrubValueEl) scrubValueEl.textContent = `${scrub}%`;

    const isMedia = effect === 'image-mask' || effect === 'video-mask';
    const isFluid = effect === 'fluid';
    const isScrub = effect === '3d' || effect === 'scroll' || effect === 'interactive';
    if (mediaRow) mediaRow.hidden = !isMedia;
    if (imageFillWrap) imageFillWrap.hidden = effect !== 'image-mask';
    if (videoNoteEl) videoNoteEl.hidden = effect !== 'video-mask';
    if (fluidRow) fluidRow.hidden = !isFluid;
    if (scrubRow) scrubRow.hidden = !isScrub;
  };

  const syncReadouts = (tokenCount: number, empty: boolean, customBadge?: string) => {
    const { effect, duration, stagger, unit, direction, easing } = readParams();
    if (countBadge) {
      if (customBadge) {
        countBadge.textContent = customBadge;
      } else {
        const unitLabel =
          unit === 'word' ? 'palavras' : unit === 'grapheme' ? 'grafemas' : 'linhas';
        countBadge.textContent = empty ? '0 unidades' : `${tokenCount} ${unitLabel}`;
      }
    }
    const pauseable =
      effect === 'split' ||
      effect === 'mask-reveal' ||
      effect === 'scramble' ||
      effect === 'marquee' ||
      effect === 'fluid' ||
      effect === 'image-mask' ||
      effect === 'video-mask';
    if (pauseBtn) {
      pauseBtn.disabled = reducedMotion.matches || empty || !pauseable;
    }

    if (statusEl) {
      if (empty) {
        statusEl.textContent = 'Texto vazio. Digite uma frase para animar ou restaure os padrões.';
      } else if (reducedMotion.matches) {
        statusEl.textContent =
          'Movimento reduzido ativo: tratamento exibido no estado estático/final.';
      } else if (isPaused) {
        statusEl.textContent = 'Tratamento pausado. Use Reproduzir ou Pausar para continuar.';
      } else {
        const unitLabel = unit === 'word' ? 'palavra' : unit === 'grapheme' ? 'grafema' : 'linha';
        statusEl.textContent = `${EFFECT_LABELS[effect]} · ${tokenCount} unidades (${unitLabel}) · ${duration} ms · stagger ${stagger} ms · ${direction} · ${easing}.`;
      }
    }
  };

  const refreshSnippet = () => {
    const p = readParams();
    const fill = IMAGE_FILLS[p.imageFill];
    const reqId = ++snippetSeq;
    const origin = window.location.origin;

    void import('./kinetic-snippets').then(({ buildKineticSnippet }) => {
      if (reqId !== snippetSeq) return;
      const out = buildKineticSnippet({
        effect: p.effect,
        rawText: p.rawText,
        unit: p.unit,
        duration: p.duration,
        stagger: p.stagger,
        direction: p.direction,
        intensity: p.intensity,
        easing: p.easing,
        easingCss: getEasingValue(p.easing),
        imageUrl: new URL(fill.src, origin).href,
        imageLabel: fill.label,
        videoUrl: new URL(luzVideoSrc, origin).href,
        posterUrl: new URL(luzPosterSrc, origin).href,
        fluidWidthPct: p.fluidWidth,
        scrubPct: p.scrub,
      });

      latestSnippetCode = out.code;
      if (codeDepsEl) codeDepsEl.textContent = out.dependencies;
      if (codeOutputEl) codeOutputEl.textContent = out.code;
      if (codeTokensEl) {
        codeTokensEl.replaceChildren(
          ...out.tokens.map((tok) => {
            const li = document.createElement('li');
            li.textContent = tok;
            return li;
          }),
        );
      }
    });
  };

  const mountMediaMask = (mode: 'image-mask' | 'video-mask', trimmed: string) => {
    if (mode === 'image-mask') {
      const { imageFill, duration } = readParams();
      const fillUrl = IMAGE_FILLS[imageFill].src;
      const knockout = document.createElement('p');
      knockout.className = 'kt-phrase kt-image-knockout';
      knockout.textContent = trimmed;
      knockout.style.backgroundImage = `linear-gradient(160deg, rgba(253, 218, 13, 0.14), rgba(17, 18, 9, 0.08)), url("${fillUrl}")`;

      const probe = new Image();
      probe.addEventListener('error', () => {
        knockout.dataset.fallback = 'true';
      });
      probe.src = fillUrl;

      visualEl.replaceChildren(knockout);

      if (!reducedMotion.matches) {
        const anim = knockout.animate(
          [{ backgroundPosition: '50% 14%' }, { backgroundPosition: '50% 58%' }],
          {
            duration: Math.max(2400, duration * 6),
            iterations: Infinity,
            direction: 'alternate',
            easing: 'ease-in-out',
          },
        );
        activeAnimations.push(anim);
      }
      syncReadouts(1, false, IMAGE_FILLS[imageFill].label);
      return;
    }

    // video-mask: stencil em mix-blend-mode + bg #111209 em lighten (alinhamento 1:1 sem camada SVG dupla)
    const stageWrap = document.createElement('div');
    stageWrap.className = 'kt-video-stage';
    const mediaBox = document.createElement('div');
    mediaBox.className = 'kt-video-stage__media';

    const video = warmedVideo ?? document.createElement('video');
    video.id = 'kt-mask-video';
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    video.preload = reducedMotion.matches ? 'none' : 'metadata';
    video.poster = luzPosterSrc;
    if (!reducedMotion.matches && video.src !== new URL(luzVideoSrc, window.location.origin).href) {
      video.src = luzVideoSrc;
    }
    video.addEventListener('error', () => {
      stageWrap.dataset.fallback = 'true';
    });

    activeVideo = video;
    mediaBox.appendChild(video);

    const stencil = document.createElement('p');
    stencil.className = 'kt-phrase kt-video-stage__stencil';
    stencil.textContent = trimmed;

    const bgMask = document.createElement('div');
    bgMask.className = 'kt-video-stage__bg';
    bgMask.setAttribute('aria-hidden', 'true');

    stageWrap.append(mediaBox, stencil, bgMask);
    visualEl.replaceChildren(stageWrap);

    if (reducedMotion.matches) {
      video.pause();
      syncReadouts(1, false, 'Video Mask · estático');
      return;
    }

    if ('IntersectionObserver' in window) {
      effectObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          if (!entry.isIntersecting) {
            video.pause();
          } else if (!userPausedVideo && !reducedMotion.matches) {
            void video.play().catch(() => {});
          }
        },
        { threshold: 0.15 },
      );
      effectObserver.observe(stage);
    }
    void video.play().catch(() => {});
    syncReadouts(1, false, 'Video Mask · Veo 3.1');
  };

  const renderEffect = (resumePaused = false) => {
    const p = readParams();
    const trimmed = p.rawText.trim();
    if (srEl) srEl.textContent = trimmed;
    if (fallbackEl) fallbackEl.hidden = true;
    visualEl.hidden = false;
    syncContextualUi();

    if (
      resumePaused &&
      isPaused &&
      !reducedMotion.matches &&
      (p.effect === 'split' ||
        p.effect === 'mask-reveal' ||
        p.effect === 'marquee' ||
        p.effect === 'fluid' ||
        p.effect === 'image-mask' ||
        p.effect === 'video-mask' ||
        p.effect === 'scramble')
    ) {
      isPaused = false;
      if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'false');
      if (p.effect === 'video-mask' && activeVideo) {
        userPausedVideo = false;
        void activeVideo.play().catch(() => {});
      } else if (p.effect === 'fluid' && holdFluidAtSlider) {
        holdFluidAtSlider = false;
        renderEffect(false);
        return;
      } else {
        activeAnimations.forEach((anim) => anim.play());
      }
      if (p.effect === 'scramble') {
        if (!effectRaf) renderEffect(false);
        return;
      }
      syncReadouts(visualEl.querySelectorAll('.kt-token').length || 1, false);
      return;
    }

    cleanupEffect(false);
    scrambleElapsedMs = 0;

    if (!trimmed) {
      const hint = document.createElement('p');
      hint.className = 'kt-empty-hint';
      hint.textContent = 'Campo vazio. Digite um texto acima para testar os tratamentos.';
      visualEl.replaceChildren(hint);
      syncReadouts(0, true);
      refreshSnippet();
      return;
    }

    const abort = new AbortController();
    effectAbort = abort;
    const cssEasing = getEasingValue(p.easing);
    const { distance, scale } = getDisplacement(p.intensity);

    if (p.effect === 'split') {
      // Split Text: entrada solta no espaço com rotação, escala e desfoque suave (sem recorte de máscara)
      const tokens = buildSplitLikeTokens(p.rawText, p.unit, null, 'kt-split-token');
      syncReadouts(tokens.length, false);
      if (reducedMotion.matches) {
        cleanupEffect(true);
        syncReadouts(tokens.length, false);
      } else {
        const tiltDeg = p.intensity === 'subtle' ? 4 : p.intensity === 'expressive' ? 14 : 8;
        const blurPx = p.intensity === 'subtle' ? 3 : p.intensity === 'expressive' ? 8 : 5;
        const offsetDist = Math.round(distance * 1.35);
        activeAnimations = tokens.map((token, idx) => {
          const rot = idx % 2 === 0 ? -tiltDeg : tiltDeg;
          const fromTransform = `${getStartTransform(p.direction, offsetDist, scale * 0.9)} rotate(${rot}deg)`;
          const anim = token.animate(
            [
              { transform: fromTransform, opacity: 0, filter: `blur(${blurPx}px)` },
              {
                transform: 'translate3d(0, 0, 0) scale(1) rotate(0deg)',
                opacity: 1,
                filter: 'blur(0px)',
              },
            ],
            {
              duration: p.duration,
              delay: idx * p.stagger,
              easing: cssEasing,
              fill: 'backwards',
            },
          );
          anim.finished
            .then(() => {
              token.style.filter = 'none';
            })
            .catch(() => {});
          return anim;
        });
      }
    } else if (p.effect === 'mask-reveal') {
      // Mask Reveal: emergência sólida atrás de borda cortada + barra amarela editorial
      const tokens = buildSplitLikeTokens(p.rawText, p.unit, 'kt-mask-slot');
      const bars = Array.from(visualEl.querySelectorAll<HTMLElement>('.kt-mask-bar'));
      syncReadouts(tokens.length, false);
      if (reducedMotion.matches) {
        cleanupEffect(true);
        syncReadouts(tokens.length, false);
      } else {
        const slideFrom =
          p.direction === 'down'
            ? 'translate3d(0, -112%, 0)'
            : p.direction === 'left'
              ? 'translate3d(112%, 0, 0)'
              : p.direction === 'right'
                ? 'translate3d(-112%, 0, 0)'
                : 'translate3d(0, 112%, 0)';
        const isVert = p.direction === 'up' || p.direction === 'down';
        const barFrames: Keyframe[] = isVert
          ? [
              {
                transform:
                  p.direction === 'down' ? 'translate3d(0, -105%, 0)' : 'translate3d(0, 105%, 0)',
              },
              { transform: 'translate3d(0, 0%, 0)', offset: 0.42 },
              {
                transform:
                  p.direction === 'down' ? 'translate3d(0, 105%, 0)' : 'translate3d(0, -105%, 0)',
              },
            ]
          : [
              {
                transform:
                  p.direction === 'left' ? 'translate3d(105%, 0, 0)' : 'translate3d(-105%, 0, 0)',
              },
              { transform: 'translate3d(0%, 0, 0)', offset: 0.42 },
              {
                transform:
                  p.direction === 'left' ? 'translate3d(-105%, 0, 0)' : 'translate3d(105%, 0, 0)',
              },
            ];

        tokens.forEach((token, idx) => {
          const delay = idx * p.stagger;
          const textAnim = token.animate(
            [
              { transform: slideFrom, opacity: 1 },
              { transform: 'translate3d(0, 0, 0)', opacity: 1 },
            ],
            {
              duration: p.duration,
              delay: delay + Math.round(p.duration * 0.18),
              easing: cssEasing,
              fill: 'backwards',
            },
          );
          textAnim.finished.catch(() => {});
          activeAnimations.push(textAnim);

          const bar = bars[idx];
          if (bar) {
            const barAnim = bar.animate(barFrames, {
              duration: Math.round(p.duration * 1.1),
              delay,
              easing: cssEasing,
              fill: 'both',
            });
            barAnim.finished.catch(() => {});
            activeAnimations.push(barAnim);
          }
        });
      }
    } else if (p.effect === 'scramble') {
      const parts = segmentGraphemes(p.rawText);
      const tokenSlots: Array<{ el: HTMLElement; target: string; order: number }> = [];
      const frag = document.createDocumentFragment();
      let tokenIdx = 0;

      parts.forEach((part) => {
        if (!part.isToken) {
          const space = document.createElement('span');
          space.className = 'kt-space';
          space.textContent = part.text;
          frag.appendChild(space);
          return;
        }
        const span = document.createElement('span');
        span.className = 'kt-token';
        span.textContent = part.text;
        frag.appendChild(span);
        tokenSlots.push({ el: span, target: part.text, order: tokenIdx++ });
      });

      visualEl.replaceChildren(frag);
      syncReadouts(tokenSlots.length, false, `${tokenSlots.length} grafemas`);

      if (!reducedMotion.matches && tokenSlots.length > 0) {
        const reverse = p.direction === 'down' || p.direction === 'left';
        const stepDelay = Math.max(12, Math.round(p.stagger * 0.65));
        let lastStart = performance.now() - scrambleElapsedMs;

        const tick = (now: number) => {
          if (abort.signal.aborted || isPaused) return;
          scrambleElapsedMs = now - lastStart;
          let remaining = false;
          tokenSlots.forEach((slot) => {
            const rank = reverse ? tokenSlots.length - 1 - slot.order : slot.order;
            const settleAt = p.duration + rank * stepDelay;
            if (scrambleElapsedMs >= settleAt) {
              slot.el.textContent = slot.target;
              slot.el.classList.remove('kt-token--scramble-pending');
            } else {
              remaining = true;
              const charIdx =
                Math.floor(scrambleElapsedMs / 42 + slot.order * 3) % SCRAMBLE_POOL.length;
              slot.el.textContent = SCRAMBLE_POOL[charIdx];
              slot.el.classList.add('kt-token--scramble-pending');
            }
          });
          if (remaining) {
            effectRaf = requestAnimationFrame(tick);
          } else {
            effectRaf = 0;
          }
        };
        effectRaf = requestAnimationFrame(tick);
      }
    } else if (p.effect === 'marquee') {
      const wrap = document.createElement('div');
      wrap.className = 'kt-marquee';
      const track = document.createElement('div');
      track.className = 'kt-marquee__track';

      const singlePhrase = p.rawText.replace(/\r?\n+/g, ' · ');
      const copies = reducedMotion.matches ? 1 : 2;
      for (let i = 0; i < copies; i++) {
        const item = document.createElement('span');
        item.className = i === 1 ? 'kt-marquee__item kt-token--accent' : 'kt-marquee__item';
        item.textContent = singlePhrase;
        track.appendChild(item);
      }
      wrap.appendChild(track);
      visualEl.replaceChildren(wrap);

      if (!reducedMotion.matches) {
        const toRight = p.direction === 'right' || p.direction === 'down';
        const anim = track.animate(
          toRight
            ? [{ transform: 'translate3d(-50%, 0, 0)' }, { transform: 'translate3d(0, 0, 0)' }]
            : [{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(-50%, 0, 0)' }],
          {
            duration: Math.max(3500, p.duration * 14),
            iterations: Infinity,
            easing: 'linear',
          },
        );
        activeAnimations.push(anim);
      }
      syncReadouts(1, false, reducedMotion.matches ? 'Estático' : 'Faixa contínua');
    } else if (p.effect === 'fluid') {
      const box = document.createElement('div');
      box.className = 'kt-fluid-box';
      box.style.setProperty('--kt-fluid-width', `${p.fluidWidth}%`);
      const hud = document.createElement('div');
      hud.className = 'kt-fluid-hud';
      hud.innerHTML =
        '<span>Contêiner: <strong data-kt-fluid-w>--</strong></span><span>clamp(): <strong data-kt-fluid-fs>--</strong></span>';
      const hudWidthEl = hud.querySelector<HTMLElement>('[data-kt-fluid-w]');
      const hudFontEl = hud.querySelector<HTMLElement>('[data-kt-fluid-fs]');

      const phrase = document.createElement('p');
      phrase.className = 'kt-fluid-phrase';
      phrase.textContent = trimmed;
      box.append(hud, phrase);
      visualEl.replaceChildren(box);

      const updateFluidMetrics = () => {
        const fs = Math.round(parseFloat(getComputedStyle(phrase).fontSize) || 28);
        const w = Math.round(box.getBoundingClientRect().width || stage.clientWidth);
        if (hudWidthEl) hudWidthEl.textContent = `${w} px`;
        if (hudFontEl) hudFontEl.textContent = `${fs} px`;
        if (countBadge) countBadge.textContent = `${fs} px · ${w} px`;
      };

      effectResizeObserver = new ResizeObserver(updateFluidMetrics);
      effectResizeObserver.observe(box);
      updateFluidMetrics();

      if (!reducedMotion.matches && !holdFluidAtSlider) {
        const minPct = p.intensity === 'subtle' ? 68 : p.intensity === 'expressive' ? 36 : 44;
        const anim = box.animate([{ width: '100%' }, { width: `${minPct}%` }], {
          duration: Math.max(2200, p.duration * 6),
          iterations: Infinity,
          direction: 'alternate',
          easing: 'ease-in-out',
        });
        activeAnimations.push(anim);
      }

      if (holdFluidAtSlider) {
        isPaused = true;
        if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'true');
        if (statusEl) {
          statusEl.textContent = `Contêiner fixo em ${p.fluidWidth}%. Use Reproduzir para retomar o ciclo fluido.`;
        }
      } else {
        const fs = Math.round(parseFloat(getComputedStyle(phrase).fontSize) || 28);
        const w = Math.round(box.getBoundingClientRect().width || stage.clientWidth);
        syncReadouts(1, false, `${fs} px · ${w} px`);
      }
    } else if (p.effect === 'image-mask' || p.effect === 'video-mask') {
      mountMediaMask(p.effect, trimmed);
    } else if (p.effect === '3d') {
      const wrap = document.createElement('div');
      wrap.className = 'kt-3d-wrap';
      const body = document.createElement('span');
      body.className = 'kt-3d-body kt-phrase';
      body.textContent = trimmed;
      wrap.appendChild(body);
      visualEl.replaceChildren(wrap);

      const applyTilt = (nx: number, ny: number) => {
        if (reducedMotion.matches) {
          body.style.setProperty('--kt-rx', '0deg');
          body.style.setProperty('--kt-ry', '0deg');
          return;
        }
        const limit = p.intensity === 'subtle' ? 10 : p.intensity === 'expressive' ? 24 : 16;
        body.style.setProperty('--kt-rx', `${(-ny * limit).toFixed(1)}deg`);
        body.style.setProperty('--kt-ry', `${(nx * limit * 1.25).toFixed(1)}deg`);
      };

      const initialRatio = (p.scrub - 50) / 50;
      applyTilt(initialRatio * 0.7, -initialRatio * 0.45);

      if (!reducedMotion.matches) {
        const anim = body.animate(
          [
            { transform: 'rotateX(22deg) rotateY(-18deg) scale(0.95)', opacity: 0.6 },
            {
              transform: `rotateX(var(--kt-rx, 8deg)) rotateY(var(--kt-ry, -12deg)) scale(1)`,
              opacity: 1,
            },
          ],
          { duration: p.duration, easing: cssEasing },
        );
        activeAnimations.push(anim);

        stage.addEventListener(
          'pointermove',
          (ev) => {
            if (ev.pointerType === 'touch') return;
            const r = stage.getBoundingClientRect();
            const nx = (ev.clientX - r.left) / Math.max(1, r.width) - 0.5;
            const ny = (ev.clientY - r.top) / Math.max(1, r.height) - 0.5;
            applyTilt(nx * 2, ny * 2);
          },
          { signal: abort.signal },
        );
        stage.addEventListener('pointerleave', () => applyTilt(0.3, -0.25), {
          signal: abort.signal,
        });
        stage.addEventListener(
          'keydown',
          (ev) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home'].includes(ev.key))
              return;
            ev.preventDefault();
            let val = Number(scrubInput?.value ?? 50);
            if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') val = Math.max(0, val - 10);
            if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') val = Math.min(100, val + 10);
            if (ev.key === 'Home') val = 50;
            if (scrubInput) scrubInput.value = String(val);
            if (scrubValueEl) scrubValueEl.textContent = `${val}%`;
            const ratio = (val - 50) / 50;
            applyTilt(ratio, -ratio * 0.6);
          },
          { signal: abort.signal },
        );
      }
      syncReadouts(1, false, 'CSS 3D perspective');
    } else if (p.effect === 'scroll' || p.effect === 'interactive') {
      const tokens = buildSplitLikeTokens(
        p.rawText,
        p.unit === 'line' ? 'word' : p.unit,
        null,
        p.effect === 'scroll' ? 'kt-token--scroll' : 'kt-token--interactive',
      );
      const liftMax = p.intensity === 'subtle' ? 8 : p.intensity === 'expressive' ? 24 : 16;

      const applyFocal = (ratio: number) => {
        const clamped = Math.min(1, Math.max(0, ratio));
        tokens.forEach((tk, idx) => {
          if (reducedMotion.matches) {
            tk.style.transform = 'none';
            tk.style.opacity = '1';
            tk.classList.remove('kt-token--accent');
            return;
          }
          const pos = tokens.length > 1 ? idx / (tokens.length - 1) : 0;
          if (p.effect === 'scroll') {
            const local = Math.min(1, Math.max(0, (clamped - pos * 0.55) / 0.45));
            const y = (1 - local) * liftMax;
            tk.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0) scale(${(0.92 + local * 0.08).toFixed(3)})`;
            tk.style.opacity = (0.35 + local * 0.65).toFixed(2);
            tk.classList.toggle('kt-token--accent', Math.abs(pos - clamped) < 0.22);
          } else {
            const proximity = Math.max(0, 1 - Math.abs(pos - clamped) * 3.1);
            tk.style.transform = `translate3d(0, ${(-proximity * liftMax).toFixed(1)}px, 0) scale(${(1 + proximity * 0.16).toFixed(3)})`;
            tk.style.opacity = '1';
            tk.classList.toggle('kt-token--accent', proximity > 0.35);
          }
        });
        if (countBadge) countBadge.textContent = `${Math.round(clamped * 100)}%`;
      };

      applyFocal(reducedMotion.matches ? 1 : p.scrub / 100);

      if (!reducedMotion.matches) {
        if (p.effect === 'interactive') {
          let pendingRatio: number | null = null;
          stage.addEventListener(
            'pointermove',
            (ev) => {
              if (ev.pointerType === 'touch') return;
              const r = stage.getBoundingClientRect();
              pendingRatio = (ev.clientX - r.left) / Math.max(1, r.width);
              if (!effectRaf) {
                effectRaf = requestAnimationFrame(() => {
                  effectRaf = 0;
                  if (pendingRatio !== null) applyFocal(pendingRatio);
                });
              }
            },
            { signal: abort.signal },
          );
          stage.addEventListener(
            'pointerleave',
            () => applyFocal((Number(scrubInput?.value ?? 50) || 50) / 100),
            { signal: abort.signal },
          );
        } else {
          let visible = true;
          const onScroll = () => {
            if (!visible || effectRaf) return;
            effectRaf = requestAnimationFrame(() => {
              effectRaf = 0;
              const r = stage.getBoundingClientRect();
              const ratio = Math.min(
                1,
                Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)),
              );
              if (scrubInput) scrubInput.value = String(Math.round(ratio * 100));
              if (scrubValueEl) scrubValueEl.textContent = `${Math.round(ratio * 100)}%`;
              applyFocal(ratio);
            });
          };
          window.addEventListener('scroll', onScroll, { passive: true, signal: abort.signal });
          if ('IntersectionObserver' in window) {
            effectObserver = new IntersectionObserver(
              ([entry]) => {
                visible = entry?.isIntersecting ?? true;
              },
              { threshold: 0 },
            );
            effectObserver.observe(stage);
          }
        }

        stage.addEventListener(
          'keydown',
          (ev) => {
            if (
              !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(ev.key)
            )
              return;
            ev.preventDefault();
            let val = Number(scrubInput?.value ?? 50);
            if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') val = Math.max(0, val - 10);
            if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') val = Math.min(100, val + 10);
            if (ev.key === 'Home') val = 0;
            if (ev.key === 'End') val = 100;
            if (scrubInput) scrubInput.value = String(val);
            if (scrubValueEl) scrubValueEl.textContent = `${val}%`;
            applyFocal(val / 100);
          },
          { signal: abort.signal },
        );
      }

      syncReadouts(tokens.length, false, reducedMotion.matches ? '100%' : `${p.scrub}%`);
    }

    refreshSnippet();
  };

  const togglePause = () => {
    if (reducedMotion.matches) return;
    if (activeEffect === 'video-mask' && activeVideo) {
      isPaused = !isPaused;
      userPausedVideo = isPaused;
      if (isPaused) activeVideo.pause();
      else void activeVideo.play().catch(() => {});
      if (pauseBtn) pauseBtn.setAttribute('aria-pressed', String(isPaused));
      syncReadouts(1, false);
      return;
    }

    if (activeEffect === 'scramble') {
      isPaused = !isPaused;
      if (pauseBtn) pauseBtn.setAttribute('aria-pressed', String(isPaused));
      if (!isPaused) renderEffect(true);
      else syncReadouts(visualEl.querySelectorAll('.kt-token').length, false);
      return;
    }

    if (activeAnimations.length === 0) {
      renderEffect(false);
      return;
    }

    if (isPaused) {
      renderEffect(true);
      return;
    }

    for (const anim of activeAnimations) anim.pause();
    isPaused = true;
    if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'true');
    syncReadouts(visualEl.querySelectorAll('.kt-token').length || 1, false);
  };

  const resetDefaults = () => {
    activeEffect = DEFAULTS.effect;
    holdFluidAtSlider = false;
    textInput.value = DEFAULT_TEXT;
    unitSelect.value = DEFAULTS.unit;
    durationInput.value = String(DEFAULTS.duration);
    intensitySelect.value = DEFAULTS.intensity;
    directionSelect.value = DEFAULTS.direction;
    staggerInput.value = String(DEFAULTS.stagger);
    easingSelect.value = DEFAULTS.easing;
    if (imageFillSelect) imageFillSelect.value = DEFAULTS.imageFill;
    if (fluidWidthInput) fluidWidthInput.value = String(DEFAULTS.fluidWidth);
    if (scrubInput) scrubInput.value = String(DEFAULTS.scrub);
    renderEffect(false);
  };

  effectButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.ktEffect as KineticEffect | undefined;
      if (!next || next === activeEffect) return;
      activeEffect = next;
      holdFluidAtSlider = false;
      renderEffect(false);
    });
  });

  playBtn?.addEventListener('click', () => renderEffect(true));
  pauseBtn?.addEventListener('click', togglePause);
  restartBtn?.addEventListener('click', () => {
    holdFluidAtSlider = false;
    renderEffect(false);
  });
  resetBtn?.addEventListener('click', resetDefaults);

  textInput.addEventListener('input', () => renderEffect(false));
  for (const input of [durationInput, staggerInput, scrubInput]) {
    input?.addEventListener('input', () => renderEffect(false));
  }
  fluidWidthInput?.addEventListener('input', () => {
    holdFluidAtSlider = true;
    renderEffect(false);
  });
  for (const select of [
    unitSelect,
    easingSelect,
    directionSelect,
    intensitySelect,
    imageFillSelect,
  ]) {
    select?.addEventListener('change', () => renderEffect(false));
  }

  const selectSnippetText = () => {
    if (!codeOutputEl) return;
    const range = document.createRange();
    range.selectNodeContents(codeOutputEl);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    codePreEl?.focus();
  };

  selectCodeBtn?.addEventListener('click', () => {
    selectSnippetText();
    if (copyStatusEl) {
      copyStatusEl.textContent = 'Código selecionado. Pressione Ctrl+C ou Cmd+C para copiar.';
    }
  });

  copyCodeBtn?.addEventListener('click', async () => {
    const code = latestSnippetCode || codeOutputEl?.textContent || '';
    if (!code) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API indisponível');
      await navigator.clipboard.writeText(code);
      if (copyStatusEl) {
        copyStatusEl.textContent = `Código de ${EFFECT_LABELS[activeEffect]} copiado.`;
      }
    } catch {
      selectSnippetText();
      if (copyStatusEl) {
        copyStatusEl.textContent =
          'Área de transferência indisponível: código selecionado manualmente para cópia.';
      }
    }
  });

  const resizeObserver = new ResizeObserver(() => {
    const nextWidth = Math.round(stage.clientWidth);
    if (Math.abs(nextWidth - lastStageWidth) < 2) return;
    lastStageWidth = nextWidth;
    if (
      readParams().unit === 'line' ||
      activeEffect === 'fluid' ||
      activeEffect === 'image-mask' ||
      activeEffect === 'video-mask'
    ) {
      renderEffect(false);
    }
  });
  resizeObserver.observe(stage);

  reducedMotion.addEventListener('change', () => {
    renderEffect(false);
  });

  if (document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (
        !isPaused &&
        (readParams().unit === 'line' ||
          activeEffect === 'image-mask' ||
          activeEffect === 'video-mask' ||
          activeEffect === 'fluid')
      ) {
        renderEffect(false);
      }
    });
  }

  renderEffect(false);
}
