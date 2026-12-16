// Vidro líquido: builds the displacement map for the lens, and handles drag, keyboard,
// the specular highlight and the rendering mode. All visuals live in native-glass.css.

type GlassMode = 'liquid' | 'blur' | 'solid';

/** Signed distance from (px, py) to a rounded rectangle centred at the origin. */
function roundedRectSdf(px: number, py: number, hw: number, hh: number, r: number) {
  const qx = Math.abs(px) - hw + r;
  const qy = Math.abs(py) - hh + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Encodes a convex-lens bezel as an RGB displacement map: red is the x offset, green the
 * y offset, 128 is neutral. Pixels near the rim sample inward, bending the backdrop.
 */
function displacementMap(width: number, height: number, radius: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(width, height);
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(radius, hw, hh);
  const bezel = Math.min(hw, hh) * 0.55;
  const sdf = (x: number, y: number) => roundedRectSdf(x - hw, y - hh, hw, hh, r);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const d = sdf(x + 0.5, y + 0.5);
      const depth = Math.min(Math.max(-d / bezel, 0), 1);
      // Strong bend at the rim, none in the flat centre.
      const strength = (1 - depth) ** 2.2;
      const nx = sdf(x + 1.5, y + 0.5) - sdf(x - 0.5, y + 0.5);
      const ny = sdf(x + 0.5, y + 1.5) - sdf(x + 0.5, y - 0.5);
      const len = Math.hypot(nx, ny) || 1;
      const i = (y * width + x) * 4;
      image.data[i] = 128 - (nx / len) * strength * 127;
      image.data[i + 1] = 128 - (ny / len) * strength * 127;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** SVG filters inside backdrop-filter only render in Chromium; elsewhere they parse but do nothing. */
function supportsRefraction() {
  return CSS.supports('backdrop-filter', 'url(#a)') && 'userAgentData' in navigator;
}

export function mountNativeGlass(section: HTMLElement) {
  const card = section.querySelector<HTMLElement>('#native-glass');
  const stage = card?.querySelector<HTMLElement>('.native-glass__stage');
  const lens = card?.querySelector<HTMLElement>('#native-glass-lens');
  const map = card?.querySelector<SVGFEImageElement>('#native-glass-map');
  const readout = card?.querySelector<HTMLElement>('#native-glass-readout');
  const radios = Array.from(
    card?.querySelectorAll<HTMLInputElement>('input[name="native-glass-mode"]') ?? [],
  );
  if (!card || !stage || !lens || !map || !readout) return;

  const refraction = supportsRefraction();
  const blur =
    CSS.supports('backdrop-filter', 'blur(1px)') ||
    CSS.supports('-webkit-backdrop-filter', 'blur(1px)');
  const forceSolid = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');

  const liquidRadio = radios.find((radio) => radio.value === 'liquid');
  const blurRadio = radios.find((radio) => radio.value === 'blur');
  if (liquidRadio) liquidRadio.disabled = !refraction;
  if (blurRadio) blurRadio.disabled = !blur;

  const describe = (mode: GlassMode) => {
    if (forceSolid.matches) {
      readout.textContent =
        'Sua preferência por menos transparência ou mais contraste ativou a versão sólida.';
    } else if (mode === 'liquid') {
      readout.textContent = 'Refração SVG ativa: feDisplacementMap dentro do backdrop-filter.';
    } else if (mode === 'blur') {
      readout.textContent = refraction
        ? 'Desfoque simples: o que Safari e Firefox mostram hoje.'
        : 'Desfoque simples. A refração SVG só funciona em navegadores Chromium.';
    } else {
      readout.textContent =
        'Versão sólida: a mesma usada com menos transparência ou mais contraste.';
    }
  };

  const setMode = (mode: GlassMode) => {
    card.dataset.glassMode = mode;
    for (const radio of radios) radio.checked = radio.value === mode;
    describe(mode);
  };

  // ---------- Displacement map, rebuilt whenever the lens changes size ----------
  let mapKey = '';
  const buildMap = () => {
    const { width, height } = lens.getBoundingClientRect();
    const w = Math.round(width);
    const h = Math.round(height);
    const radius = parseFloat(getComputedStyle(lens).borderTopLeftRadius) || 0;
    const key = `${w}x${h}x${radius}`;
    if (!w || !h || key === mapKey) return;
    mapKey = key;
    map.setAttribute('width', String(w));
    map.setAttribute('height', String(h));
    map.setAttribute('href', displacementMap(w, h, radius));
  };

  // ---------- Position ----------
  let x = 24;
  let y = 24;
  const place = (nextX: number, nextY: number) => {
    const maxX = stage.clientWidth - lens.offsetWidth;
    const maxY = stage.clientHeight - lens.offsetHeight;
    x = Math.min(Math.max(nextX, 0), Math.max(maxX, 0));
    y = Math.min(Math.max(nextY, 0), Math.max(maxY, 0));
    lens.style.setProperty('--glass-x', `${x}px`);
    lens.style.setProperty('--glass-y', `${y}px`);
  };

  const spec = (clientX: number, clientY: number) => {
    const rect = lens.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * 100;
    const sy = ((clientY - rect.top) / rect.height) * 100;
    lens.style.setProperty('--spec-x', `${Math.min(Math.max(sx, -20), 120)}%`);
    lens.style.setProperty('--spec-y', `${Math.min(Math.max(sy, -20), 120)}%`);
  };

  let drag: { dx: number; dy: number } | null = null;
  lens.addEventListener('pointerdown', (event) => {
    lens.setPointerCapture(event.pointerId);
    drag = { dx: event.clientX - x, dy: event.clientY - y };
    lens.focus({ preventScroll: true });
  });
  lens.addEventListener('pointermove', (event) => {
    if (drag) place(event.clientX - drag.dx, event.clientY - drag.dy);
  });
  const endDrag = () => (drag = null);
  lens.addEventListener('pointerup', endDrag);
  lens.addEventListener('pointercancel', endDrag);
  stage.addEventListener('pointermove', (event) => spec(event.clientX, event.clientY));

  lens.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 48 : 16;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    place(x + move[0], y + move[1]);
    // Keyboard users still get a highlight: light comes from the direction of travel.
    lens.style.setProperty('--spec-x', `${50 + Math.sign(move[0]) * 50}%`);
    lens.style.setProperty('--spec-y', `${move[1] ? 50 + Math.sign(move[1]) * 50 : 0}%`);
  });

  new ResizeObserver(() => {
    buildMap();
    place(x, y);
  }).observe(stage);

  for (const radio of radios) {
    radio.addEventListener('change', () => {
      if (radio.checked) setMode(radio.value as GlassMode);
    });
  }
  forceSolid.addEventListener('change', () => describe(card.dataset.glassMode as GlassMode));

  buildMap();
  // Start on the lens over the wordmark, then pick the richest rendering available.
  place(stage.clientWidth * 0.12, stage.clientHeight * 0.18);
  setMode(refraction ? 'liquid' : blur ? 'blur' : 'solid');
}
