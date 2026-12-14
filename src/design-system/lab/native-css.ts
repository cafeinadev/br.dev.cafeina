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

    transition = document.startViewTransition(update);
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

export function mountNativeCss(section: HTMLElement) {
  mountPerspective(section);
  mountLayout(section);
  mountColor(section);
}
