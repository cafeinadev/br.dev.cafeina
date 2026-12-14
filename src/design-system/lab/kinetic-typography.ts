import { readToken } from '../token-values';

export type KineticUnit = 'word' | 'grapheme' | 'line';
export type KineticIntensity = 'subtle' | 'standard' | 'expressive';
export type KineticDirection = 'up' | 'down' | 'left' | 'right';
export type KineticEasing = 'entrance' | 'standard' | 'accelerate' | 'linear';

const DEFAULT_TEXT = 'Código que ganha movimento.';
const DEFAULTS = {
  unit: 'word' as KineticUnit,
  duration: 450,
  intensity: 'standard' as KineticIntensity,
  direction: 'up' as KineticDirection,
  stagger: 40,
  easing: 'entrance' as KineticEasing,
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

  return units.map((unit) => ({
    text: unit,
    isToken: !/^\s+$/.test(unit),
  }));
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
  if (buffer) {
    merged.push({ text: buffer, isToken: true });
  }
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
  const textInput = section.querySelector<HTMLTextAreaElement>('#kt-text');
  const unitSelect = section.querySelector<HTMLSelectElement>('#kt-unit');
  const easingSelect = section.querySelector<HTMLSelectElement>('#kt-easing');
  const directionSelect = section.querySelector<HTMLSelectElement>('#kt-direction');
  const intensitySelect = section.querySelector<HTMLSelectElement>('#kt-intensity');
  const durationInput = section.querySelector<HTMLInputElement>('#kt-duration');
  const durationValueEl = section.querySelector<HTMLElement>('#kt-duration-value');
  const staggerInput = section.querySelector<HTMLInputElement>('#kt-stagger');
  const staggerValueEl = section.querySelector<HTMLElement>('#kt-stagger-value');
  const countBadge = section.querySelector<HTMLElement>('#kt-count-badge');
  const statusEl = section.querySelector<HTMLElement>('#kt-status');

  const playBtn = section.querySelector<HTMLButtonElement>('#kt-play');
  const pauseBtn = section.querySelector<HTMLButtonElement>('#kt-pause');
  const restartBtn = section.querySelector<HTMLButtonElement>('#kt-restart');
  const resetBtn = section.querySelector<HTMLButtonElement>('#kt-reset');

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
  let activeAnimations: Animation[] = [];
  let isPaused = false;
  let lastStageWidth = Math.round(stage.clientWidth);

  const stopAnimations = (keepResting = false) => {
    for (const anim of activeAnimations) {
      anim.cancel();
    }
    activeAnimations = [];
    isPaused = false;
    if (pauseBtn) {
      pauseBtn.setAttribute('aria-pressed', 'false');
    }
    if (keepResting) {
      visualEl.querySelectorAll<HTMLElement>('.kt-token').forEach((token) => {
        token.style.opacity = '1';
        token.style.transform = 'none';
      });
    }
  };

  const readParams = () => ({
    rawText: textInput.value,
    unit: (unitSelect.value || DEFAULTS.unit) as KineticUnit,
    duration: Number(durationInput.value) || DEFAULTS.duration,
    intensity: (intensitySelect.value || DEFAULTS.intensity) as KineticIntensity,
    direction: (directionSelect.value || DEFAULTS.direction) as KineticDirection,
    stagger: Number(staggerInput.value) || 0,
    easing: (easingSelect.value || DEFAULTS.easing) as KineticEasing,
  });

  const buildTokensDom = (): { tokens: HTMLElement[]; empty: boolean } => {
    const { rawText, unit } = readParams();
    const trimmed = rawText.trim();
    if (srEl) srEl.textContent = trimmed;
    if (fallbackEl) fallbackEl.hidden = true;
    visualEl.hidden = false;

    if (!trimmed) {
      const hint = document.createElement('p');
      hint.className = 'kt-empty-hint';
      hint.textContent = 'Campo vazio. Digite um texto acima para testar os tratamentos.';
      visualEl.replaceChildren(hint);
      return { tokens: [], empty: true };
    }

    const paragraphs = rawText.split(/\r?\n/);
    const collectedTokens: HTMLElement[] = [];
    const fragment = document.createDocumentFragment();

    if (unit === 'line') {
      // Phase 1: render words temporarily inside each paragraph to measure true visual line wraps
      const paragraphWordRuns: Array<{ pEl: HTMLSpanElement; nodes: HTMLElement[] }> = [];

      for (const paragraphText of paragraphs) {
        const pEl = document.createElement('span');
        pEl.className = 'kt-paragraph';

        if (!paragraphText.trim()) {
          pEl.innerHTML = '&nbsp;';
          fragment.appendChild(pEl);
          continue;
        }

        const wordParts = segmentWords(paragraphText);
        const nodes: HTMLElement[] = [];

        for (const part of wordParts) {
          const span = document.createElement('span');
          span.className = part.isToken ? 'kt-word-probe' : 'kt-space';
          span.textContent = part.text;
          pEl.appendChild(span);
          nodes.push(span);
        }

        fragment.appendChild(pEl);
        paragraphWordRuns.push({ pEl, nodes });
      }

      visualEl.replaceChildren(fragment);

      // Phase 2: group consecutive nodes sharing the same offsetTop into .kt-line > .kt-token
      const lineFragment = document.createDocumentFragment();

      for (let pIndex = 0; pIndex < paragraphWordRuns.length; pIndex++) {
        const run = paragraphWordRuns[pIndex];
        const lines: string[] = [];
        let currentTop: number | null = null;
        let currentLineText = '';

        for (const node of run.nodes) {
          const text = node.textContent ?? '';
          if (node.className === 'kt-space') {
            if (currentLineText) currentLineText += text;
            continue;
          }

          const top = node.offsetTop;
          if (currentTop === null || Math.abs(top - currentTop) <= 6) {
            if (currentTop === null) currentTop = top;
            currentLineText += text;
          } else {
            if (currentLineText.trimEnd()) lines.push(currentLineText.trimEnd());
            currentTop = top;
            currentLineText = text;
          }
        }
        if (currentLineText.trimEnd()) lines.push(currentLineText.trimEnd());

        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          const lineWrap = document.createElement('span');
          lineWrap.className = 'kt-line';
          const tokenEl = document.createElement('span');
          tokenEl.className = 'kt-token';
          if (
            pIndex === paragraphWordRuns.length - 1 &&
            lIdx === lines.length - 1 &&
            lines.length > 1
          ) {
            tokenEl.classList.add('kt-token--accent');
          }
          tokenEl.textContent = lines[lIdx];
          lineWrap.appendChild(tokenEl);
          lineFragment.appendChild(lineWrap);
          collectedTokens.push(tokenEl);
        }
      }

      visualEl.replaceChildren(lineFragment);
      return { tokens: collectedTokens, empty: false };
    }

    // Word or grapheme segmentation
    let lastWordEl: HTMLElement | null = null;

    paragraphs.forEach((paragraphText, pIndex) => {
      const pEl = document.createElement('span');
      pEl.className = 'kt-paragraph';

      if (!paragraphText.trim()) {
        pEl.textContent = pIndex < paragraphs.length - 1 ? '\u00a0' : '';
        fragment.appendChild(pEl);
        return;
      }

      const parts =
        unit === 'grapheme' ? segmentGraphemes(paragraphText) : segmentWords(paragraphText);

      let lastWordStartIdx = collectedTokens.length;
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

        const slot = document.createElement('span');
        slot.className = 'kt-word-slot';
        const token = document.createElement('span');
        token.className = 'kt-token';
        token.textContent = part.text;
        slot.appendChild(token);
        pEl.appendChild(slot);
        collectedTokens.push(token);
        lastWordEl = token;
      });

      // Highlight final word group if single-paragraph multi-word text
      if (unit === 'word' && lastWordEl && collectedTokens.length - lastWordStartIdx > 1) {
        (lastWordEl as HTMLElement).classList.add('kt-token--accent');
      } else if (
        unit === 'grapheme' &&
        paragraphs.length === 1 &&
        lastWordText &&
        collectedTokens.length > lastWordText.length
      ) {
        const accentCount = segmentGraphemes(lastWordText).length;
        for (
          let i = Math.max(0, collectedTokens.length - accentCount);
          i < collectedTokens.length;
          i++
        ) {
          collectedTokens[i]?.classList.add('kt-token--accent');
        }
      }

      fragment.appendChild(pEl);
    });

    visualEl.replaceChildren(fragment);
    return { tokens: collectedTokens, empty: false };
  };

  const syncReadouts = (tokenCount: number, empty: boolean) => {
    const { duration, stagger, unit, direction, easing } = readParams();
    if (durationValueEl) durationValueEl.textContent = `${duration} ms`;
    if (staggerValueEl) staggerValueEl.textContent = `${stagger} ms`;
    if (countBadge) {
      const unitLabel = unit === 'word' ? 'palavras' : unit === 'grapheme' ? 'grafemas' : 'linhas';
      countBadge.textContent = empty ? '0 unidades' : `${tokenCount} ${unitLabel}`;
    }

    if (pauseBtn) {
      pauseBtn.disabled = reducedMotion.matches || empty;
    }

    if (statusEl) {
      if (empty) {
        statusEl.textContent = 'Texto vazio. Digite uma frase para animar ou restaure os padrões.';
      } else if (reducedMotion.matches) {
        statusEl.textContent =
          'Movimento reduzido ativo: texto exibido diretamente no estado final.';
      } else if (isPaused) {
        statusEl.textContent = 'Animação pausada. Use Reproduzir ou Pausar para continuar.';
      } else {
        const unitLabel = unit === 'word' ? 'palavra' : unit === 'grapheme' ? 'grafema' : 'linha';
        statusEl.textContent = `${tokenCount} unidades por ${unitLabel} · ${duration} ms · stagger ${stagger} ms · direção ${direction} · curva ${easing}.`;
      }
    }
  };

  const play = (resumeIfPaused = false) => {
    if (resumeIfPaused && isPaused && activeAnimations.length > 0 && !reducedMotion.matches) {
      for (const anim of activeAnimations) {
        anim.play();
      }
      isPaused = false;
      if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'false');
      const count = visualEl.querySelectorAll('.kt-token').length;
      syncReadouts(count, count === 0);
      return;
    }

    stopAnimations(false);
    const { tokens, empty } = buildTokensDom();
    syncReadouts(tokens.length, empty);

    if (empty || reducedMotion.matches) {
      stopAnimations(true);
      syncReadouts(tokens.length, empty);
      return;
    }

    const { duration, stagger, intensity, direction, easing } = readParams();
    const { distance, scale } = getDisplacement(intensity);
    const startTransform = getStartTransform(direction, distance, scale);
    const cssEasing = getEasingValue(easing);

    activeAnimations = tokens.map((token, index) => {
      const anim = token.animate(
        [
          { transform: startTransform, opacity: 0 },
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
        ],
        {
          duration,
          delay: index * stagger,
          easing: cssEasing,
          fill: 'backwards',
        },
      );
      anim.finished.catch(() => {
        /* Ignore abort when user edits or restarts mid-flight */
      });
      return anim;
    });

    const lastAnim = activeAnimations[activeAnimations.length - 1];
    lastAnim?.finished
      .then(() => {
        activeAnimations = [];
        isPaused = false;
        if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'false');
      })
      .catch(() => {});
  };

  const togglePause = () => {
    if (reducedMotion.matches) return;
    if (activeAnimations.length === 0) {
      play(false);
      return;
    }

    if (isPaused) {
      play(true);
      return;
    }

    for (const anim of activeAnimations) {
      anim.pause();
    }
    isPaused = true;
    if (pauseBtn) pauseBtn.setAttribute('aria-pressed', 'true');
    const count = visualEl.querySelectorAll('.kt-token').length;
    syncReadouts(count, count === 0);
  };

  const resetDefaults = () => {
    textInput.value = DEFAULT_TEXT;
    unitSelect.value = DEFAULTS.unit;
    durationInput.value = String(DEFAULTS.duration);
    intensitySelect.value = DEFAULTS.intensity;
    directionSelect.value = DEFAULTS.direction;
    staggerInput.value = String(DEFAULTS.stagger);
    easingSelect.value = DEFAULTS.easing;
    play(false);
  };

  playBtn?.addEventListener('click', () => play(true));
  pauseBtn?.addEventListener('click', togglePause);
  restartBtn?.addEventListener('click', () => play(false));
  resetBtn?.addEventListener('click', resetDefaults);

  textInput.addEventListener('input', () => play(false));
  for (const input of [durationInput, staggerInput]) {
    input.addEventListener('input', () => play(false));
  }
  for (const select of [unitSelect, easingSelect, directionSelect, intensitySelect]) {
    select.addEventListener('change', () => play(false));
  }

  const resizeObserver = new ResizeObserver(() => {
    const nextWidth = Math.round(stage.clientWidth);
    if (Math.abs(nextWidth - lastStageWidth) < 2) return;
    lastStageWidth = nextWidth;
    if (readParams().unit === 'line') {
      play(false);
    }
  });
  resizeObserver.observe(stage);

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      const count = visualEl.querySelectorAll('.kt-token').length;
      stopAnimations(true);
      syncReadouts(count, count === 0);
    } else {
      play(false);
    }
  });

  if (document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      if (readParams().unit === 'line' && !isPaused) {
        const { tokens, empty } = buildTokensDom();
        syncReadouts(tokens.length, empty);
      }
    });
  }

  play(false);
}
