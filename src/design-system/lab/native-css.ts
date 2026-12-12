const perspective = document.querySelector<HTMLElement>('#native-perspective');
const angleControls = document.querySelector<HTMLFieldSetElement>('#native-angle-controls');
const yaw = document.querySelector<HTMLInputElement>('#native-yaw');
const pitch = document.querySelector<HTMLInputElement>('#native-pitch');
const depth = document.querySelector<HTMLInputElement>('#native-depth');
const fov = document.querySelector<HTMLInputElement>('#native-fov');
const angleReset = document.querySelector<HTMLButtonElement>('#native-angle-reset');
const angleReadout = document.querySelector<HTMLElement>('#native-angle-readout');

if (perspective && angleControls && yaw && pitch) {
  const render = () => {
    perspective.style.setProperty('--native-yaw', `${yaw.value}deg`);
    perspective.style.setProperty('--native-pitch', `${pitch.value}deg`);
    if (depth) perspective.style.setProperty('--native-depth', `${depth.value}px`);
    if (fov) perspective.style.setProperty('--native-fov', `${fov.value}rem`);
    if (angleReadout) {
      angleReadout.textContent = `Horizontal ${yaw.value}° · Vertical ${pitch.value}° · Profundidade ${depth?.value ?? '36'} px · Perspectiva ${fov?.value ?? '38'} rem`;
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

const layoutToggle = document.querySelector<HTMLButtonElement>('#native-layout-toggle');
if (layoutToggle) {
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
}

const colorCard = document.querySelector<HTMLElement>('#native-color');
const colorControls = document.querySelector<HTMLFieldSetElement>('#native-color-controls');
const oklchL = document.querySelector<HTMLInputElement>('#native-oklch-l');
const oklchC = document.querySelector<HTMLInputElement>('#native-oklch-c');
const oklchH = document.querySelector<HTMLInputElement>('#native-oklch-h');
const colorReadout = document.querySelector<HTMLElement>('#native-color-readout');

if (colorCard && colorControls && oklchL && oklchC && oklchH) {
  const renderColor = () => {
    const l = Number(oklchL.value).toFixed(2);
    const c = Number(oklchC.value).toFixed(2);
    const hueOffset = Number(oklchH.value);
    const totalHue = (((99 + hueOffset) % 360) + 360) % 360;

    colorCard.style.setProperty('--native-oklch-l', l);
    colorCard.style.setProperty('--native-oklch-c', c);
    colorCard.style.setProperty('--native-oklch-h', `${hueOffset}deg`);

    if (colorReadout) {
      colorReadout.textContent = `oklch(${l} ${c} ${totalHue}deg) · deslocamento ${hueOffset >= 0 ? `+${hueOffset}` : hueOffset}°`;
    }
  };

  colorControls.disabled = false;
  colorControls.addEventListener('input', renderColor);
  renderColor();
}
