import { mountNativeFrontier } from './native-frontier';
import { mountNativeGlass } from './native-glass';

/** Container width (px) from which the layout sample switches to two columns: 15rem. */
const LAYOUT_BREAKPOINT_REM = 15;

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/**
 * Shows a slider's value next to its label and gives assistive tech the same text,
 * instead of announcing a live summary on every step of a drag.
 */
const syncValue = (input: HTMLInputElement, text: string) => {
  input.setAttribute('aria-valuetext', text);
  const out = input.closest('label')?.querySelector<HTMLElement>('.native-value');
  if (out) out.textContent = text;
};

function mountPerspective(section: HTMLElement) {
  const perspective = section.querySelector<HTMLElement>('#native-perspective');
  const angleControls = section.querySelector<HTMLFieldSetElement>('#native-angle-controls');
  const yaw = section.querySelector<HTMLInputElement>('#native-yaw');
  const pitch = section.querySelector<HTMLInputElement>('#native-pitch');
  const depth = section.querySelector<HTMLInputElement>('#native-depth');
  const fov = section.querySelector<HTMLInputElement>('#native-fov');
  const angleReset = section.querySelector<HTMLButtonElement>('#native-angle-reset');
  const angleReadout = section.querySelector<HTMLElement>('#native-angle-readout');
  if (!perspective || !angleControls || !yaw || !pitch) return;

  const render = () => {
    perspective.style.setProperty('--native-yaw', `${yaw.value}deg`);
    perspective.style.setProperty('--native-pitch', `${pitch.value}deg`);
    syncValue(yaw, `${yaw.value}°`);
    syncValue(pitch, `${pitch.value}°`);
    if (depth) {
      perspective.style.setProperty('--native-depth', `${depth.value}px`);
      syncValue(depth, `${depth.value} px`);
    }
    if (fov) {
      perspective.style.setProperty('--native-fov', `${fov.value}rem`);
      syncValue(fov, `${fov.value} rem`);
    }
    if (angleReadout) {
      angleReadout.textContent = `rotateY(${yaw.value}deg) rotateX(${pitch.value}deg) · translateZ(±${depth?.value ?? '36'}px) · perspective: ${fov?.value ?? '38'}rem`;
    }
  };

  let drag: { id: number; x: number; y: number; yaw: number; pitch: number } | undefined;
  const setAngle = (input: HTMLInputElement, value: number) => {
    input.valueAsNumber = Math.max(
      Number(input.min),
      Math.min(Number(input.max), Math.round(value)),
    );
  };

  angleControls.disabled = false;
  angleControls.addEventListener('input', render);
  angleReset?.addEventListener('click', () => {
    yaw.value = '-18';
    pitch.value = '-14';
    if (depth) depth.value = '36';
    if (fov) fov.value = '38';
    render();
  });
  render();

  if ('PointerEvent' in window && 'setPointerCapture' in perspective) {
    perspective.dataset.interactive = '';
    perspective.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      perspective.setPointerCapture(event.pointerId);
      perspective.dataset.dragging = '';
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        yaw: yaw.valueAsNumber,
        pitch: pitch.valueAsNumber,
      };
    });
    perspective.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      setAngle(yaw, drag.yaw + (event.clientX - drag.x) / 3);
      setAngle(pitch, drag.pitch - (event.clientY - drag.y) / 3);
      render();
    });
    perspective.addEventListener('lostpointercapture', (event) => {
      if (drag?.id !== event.pointerId) return;
      drag = undefined;
      delete perspective.dataset.dragging;
    });
  }
}

function mountLayout(section: HTMLElement) {
  const layoutToggle = section.querySelector<HTMLButtonElement>('#native-layout-toggle');
  const frame = section.querySelector<HTMLElement>('.native-layout__frame');
  const widthEl = section.querySelector<HTMLElement>('#native-layout-width');
  const stateEl = section.querySelector<HTMLElement>('#native-layout-state');
  if (!layoutToggle) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let transition: ViewTransition | undefined;

  layoutToggle.disabled = !CSS.supports('selector(:has(*))');
  layoutToggle.addEventListener('click', () => {
    if (transition) return;
    const update = () => {
      const narrow = layoutToggle.getAttribute('aria-pressed') === 'true';
      layoutToggle.setAttribute('aria-pressed', String(!narrow));
    };

    if (reducedMotion.matches || typeof document.startViewTransition !== 'function') {
      update();
      return;
    }

    // Typed transition (when supported): CSS morphs only the frame for `native-layout`,
    // leaving the root crossfade to cross-document page transitions.
    transition =
      'types' in ViewTransition.prototype
        ? document.startViewTransition({ update, types: ['native-layout'] })
        : document.startViewTransition(update);
    // A skipped transition (hidden tab, another one starting) rejects `ready`; the DOM update
    // still runs, so there is nothing to recover.
    transition.ready.catch(() => {});
    void transition.finished.then(() => {
      transition = undefined;
    });
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) transition?.skipTransition();
  });

  // The anchored note explains the live container width against the breakpoint.
  if (frame && widthEl && 'ResizeObserver' in window) {
    const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    new ResizeObserver(([entry]) => {
      const width = Math.round(entry?.borderBoxSize?.[0]?.inlineSize ?? frame.clientWidth);
      const breakpoint = Math.round(LAYOUT_BREAKPOINT_REM * rem());
      widthEl.textContent = `${width} px`;
      if (stateEl) {
        stateEl.textContent =
          width >= breakpoint
            ? `acima de ${breakpoint} px (15rem): duas colunas`
            : `abaixo de ${breakpoint} px (15rem): uma coluna`;
      }
    }).observe(frame);
  }
}

function mountColor(section: HTMLElement) {
  const colorCard = section.querySelector<HTMLElement>('#native-color');
  const colorControls = section.querySelector<HTMLFieldSetElement>('#native-color-controls');
  const oklchL = section.querySelector<HTMLInputElement>('#native-oklch-l');
  const oklchC = section.querySelector<HTMLInputElement>('#native-oklch-c');
  const oklchH = section.querySelector<HTMLInputElement>('#native-oklch-h');
  const colorReadout = section.querySelector<HTMLElement>('#native-color-readout');
  if (!colorCard || !colorControls || !oklchL || !oklchC || !oklchH) return;

  const renderColor = () => {
    const l = Number(oklchL.value).toFixed(2);
    const c = Number(oklchC.value).toFixed(2);
    const hueOffset = Number(oklchH.value);
    const totalHue = (((99 + hueOffset) % 360) + 360) % 360;

    colorCard.style.setProperty('--native-oklch-l', l);
    colorCard.style.setProperty('--native-oklch-c', c);
    // Registered as <number>: relative colors read `h` as a number, so an angle would be invalid.
    colorCard.style.setProperty('--native-oklch-h', String(hueOffset));

    syncValue(oklchL, l);
    syncValue(oklchC, c);
    syncValue(oklchH, `${signed(hueOffset)}°`);

    if (colorReadout) {
      colorReadout.textContent = `oklch(${l} ${c} ${totalHue}deg) · deslocamento ${signed(hueOffset)}°`;
    }
  };

  colorControls.disabled = false;
  colorControls.addEventListener('input', renderColor);
  renderColor();
}

function mountStagger(section: HTMLElement) {
  const card = section.querySelector<HTMLElement>('#native-stagger');
  const playBtn = section.querySelector<HTMLButtonElement>('#native-stagger-play');
  const readout = section.querySelector<HTMLElement>('#native-stagger-readout');
  const letters = Array.from(
    section.querySelectorAll<HTMLElement>('#native-stagger .native-stagger__letters > span'),
  );
  if (!card || !playBtn || letters.length === 0) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const native = CSS.supports('animation-delay', 'calc(sibling-index() * 1ms)');
  // Fallback index for browsers without sibling-index(); the @supports rule overrides it.
  if (!native) letters.forEach((el, i) => el.style.setProperty('--native-i', String(i)));

  const describe = () => {
    if (!readout) return;
    readout.textContent = reducedMotion.matches
      ? 'Movimento reduzido ativo: a palavra aparece completa, sem escalonamento.'
      : native
        ? `sibling-index() nativo · ${letters.length} letras · 55 ms entre cada uma.`
        : `Sem sibling-index() neste navegador: índice --native-i definido por script · ${letters.length} letras.`;
  };

  const play = () => {
    delete card.dataset.playing;
    void card.offsetWidth; // restart the CSS animations
    card.dataset.playing = '';
  };

  playBtn.disabled = false;
  playBtn.addEventListener('click', play);
  reducedMotion.addEventListener('change', describe);
  describe();

  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        io.disconnect();
        play();
      },
      { threshold: 0.6 },
    );
    io.observe(card);
  } else {
    play();
  }
}

export function mountNativeCss(section: HTMLElement) {
  mountPerspective(section);
  mountLayout(section);
  mountColor(section);
  mountStagger(section);
  mountNativeGlass(section);
  mountNativeFrontier(section);
}
