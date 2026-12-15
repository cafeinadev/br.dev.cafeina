export const ZOOM = 2.5;
const BINS = 64;

interface Source {
  src: string;
  width: number;
  height: number;
  alt: string;
  origin: string;
  material: string;
}

// As URLs vêm do HTML (processado pelo Vite) para não criar chunks de imagem
// compartilhados com outras rotas, o que aumentaria o JS inicial delas.
const SOURCES: Record<string, Source> = {
  baseline: {
    src: '',
    width: 800,
    height: 1000,
    alt: 'Retrato base de Thiago Prazeres em luz neutra sobre fundo claro',
    origin: 'Fotografia real · referência base',
    material: 'Pele',
  },
  nano: {
    src: '',
    width: 800,
    height: 1000,
    alt: 'Retrato Creative Developer gerado com Nano Banana, sobrecamisa Deep Olive e recorte âmbar',
    origin: 'Nano Banana · direção Outono Profundo',
    material: 'Pele',
  },
  lamp: {
    src: '',
    width: 1280,
    height: 720,
    alt: 'Luminária âmbar Luz de estúdio sobre mesa texturizada escura',
    origin: 'Veo 3.1 · quadro do filme Luz de estúdio',
    material: 'Vidro',
  },
  generator: {
    src: '',
    width: 960,
    height: 640,
    alt: 'Gerador 5 kVA da Mega Equipamentos com chassi preto e carenagem amarela',
    origin: 'Mega Equipamentos · foto de catálogo',
    material: 'Metal',
  },
};

export interface LumaStats {
  histogram: number[];
  mean: number;
  shadows: number;
  highlights: number;
  spread: number;
}

// Luminância relativa Rec. 709 sobre valores sRGB (0–255), suficiente para auditoria tonal.
export function lumaStats(data: Uint8ClampedArray): LumaStats {
  const counts = new Array<number>(256).fill(0);
  let total = 0;
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    const y = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    counts[y] += 1;
    sum += y;
    total += 1;
  }
  const histogram = new Array<number>(BINS).fill(0);
  counts.forEach((c, y) => {
    histogram[Math.floor((y * BINS) / 256)] += total ? c / total : 0;
  });
  const percentile = (p: number) => {
    let acc = 0;
    for (let y = 0; y < 256; y += 1) {
      acc += counts[y];
      if (acc >= total * p) return y;
    }
    return 255;
  };
  const share = (from: number, to: number) =>
    total ? counts.slice(from, to + 1).reduce((a, b) => a + b, 0) / total : 0;
  return {
    histogram,
    mean: total ? sum / total : 0,
    shadows: share(0, 5),
    highlights: share(250, 255),
    spread: percentile(0.95) - percentile(0.05),
  };
}

/**
 * Mapa de deslocamento de uma lente circular de vidro líquido: vermelho é o desvio em x,
 * verde em y, 128 é neutro. A borda curva a imagem com força e o centro fica plano.
 */
export function liquidLensMap(size: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(size, size);
  const c = size / 2;
  const bezel = c * 0.6;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = x + 0.5 - c;
      const dy = y + 0.5 - c;
      const dist = Math.hypot(dx, dy) || 1;
      const depth = Math.min(Math.max((c - dist) / bezel, 0), 1);
      const strength = (1 - depth) ** 2.4;
      const i = (y * size + x) * 4;
      image.data[i] = 128 - (dx / dist) * strength * 127;
      image.data[i + 1] = 128 - (dy / dist) * strength * 127;
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

// Escala de deslocamento por canal: a diferença cria a aberração cromática na borda.
const CHANNEL_SCALE = { r: 34, g: 30, b: 26 };

const pct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

export function mountInspector(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#ai-stage');
  const img = section.querySelector<HTMLImageElement>('#ai-image');
  const lens = section.querySelector<HTMLElement>('#ai-lens');
  const canvas = section.querySelector<HTMLCanvasElement>('#ai-histogram');
  const caption = section.querySelector<HTMLElement>('#ai-caption');
  const status = section.querySelector<HTMLElement>('#ai-inspector-status');
  const table = section.querySelector<HTMLTableElement>('#ai-stats');
  const buttons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-ai-source]'));
  if (!stage || !img || !lens || !canvas) return;

  const sample = document.createElement('canvas');
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
  let whole: LumaStats | null = null;
  let pos = { x: 0.5, y: 0.4 };
  let current = 'nano';
  let frame = 0;
  const optic = lens.querySelector<HTMLElement>('.ai-lens__optic') ?? lens;
  const filter = section.querySelector<SVGFilterElement>('#ai-liquid');
  const mapImage = filter?.querySelector<SVGFEImageElement>('feImage');
  const channels = Array.from(
    filter?.querySelectorAll<SVGFEDisplacementMapElement>('feDisplacementMap') ?? [],
  );
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let mapSize = 0;
  let slosh = 0;
  let sloshFrame = 0;
  let last = { x: 0.5, y: 0.4, t: 0 };

  const setScale = (boost: number) => {
    const factor = 1 + boost;
    const scales = [CHANNEL_SCALE.r, CHANNEL_SCALE.g, CHANNEL_SCALE.b];
    channels.forEach((ch, i) => ch.setAttribute('scale', (scales[i] * factor).toFixed(1)));
  };

  const syncFilter = (size: number) => {
    if (!filter || !mapImage || size === mapSize) return;
    mapSize = size;
    for (const el of [filter, mapImage]) {
      el.setAttribute('width', String(size));
      el.setAttribute('height', String(size));
    }
    mapImage.setAttribute('href', liquidLensMap(size));
    lens.dataset.liquid = 'on';
  };

  // O vidro "balança" com a velocidade do ponteiro e se acomoda sozinho.
  const settle = () => {
    slosh *= 0.86;
    if (slosh < 0.01) {
      slosh = 0;
      sloshFrame = 0;
      setScale(0);
      return;
    }
    setScale(slosh);
    sloshFrame = requestAnimationFrame(settle);
  };

  const agitate = () => {
    const now = performance.now();
    const dt = Math.max(16, now - last.t);
    const speed = Math.hypot(pos.x - last.x, pos.y - last.y) / (dt / 1000);
    last = { x: pos.x, y: pos.y, t: now };
    if (reduced.matches || !channels.length) return;
    slosh = Math.min(0.9, Math.max(slosh, speed * 0.6));
    if (!sloshFrame) sloshFrame = requestAnimationFrame(settle);
  };

  SOURCES.nano.src ||= img.getAttribute('src') ?? '';
  const media = section.querySelector<HTMLTemplateElement>('#ai-source-media')?.content;
  for (const el of media?.querySelectorAll<HTMLImageElement>('[data-ai-media]') ?? []) {
    const id = el.dataset.aiMedia ?? '';
    if (SOURCES[id]) SOURCES[id].src ||= el.getAttribute('src') ?? '';
  }
  stage.hidden = false;
  lens.hidden = false;
  canvas.hidden = false;
  for (const b of buttons) b.hidden = false;

  const drawHistogram = (region: LumaStats | null) => {
    const ctx = canvas.getContext('2d');
    if (!ctx || !whole) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const w = canvas.clientWidth || 600;
    const h = canvas.clientHeight || 160;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(...whole.histogram, ...(region?.histogram ?? [0]), 0.0001);
    const step = w / BINS;
    ctx.fillStyle = '#8a8d84';
    whole.histogram.forEach((v, i) => {
      const bh = (v / max) * (h - 4);
      ctx.fillRect(i * step + 1, h - bh, Math.max(1, step - 2), bh);
    });
    if (region) {
      ctx.strokeStyle = '#fdda0d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      region.histogram.forEach((v, i) => {
        const y = h - (v / max) * (h - 4);
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(i * step, y);
        ctx.lineTo((i + 1) * step, y);
      });
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(0, h - 1, w, 1);
  };

  const fillTable = (region: LumaStats | null) => {
    if (!table || !whole) return;
    const rows: Array<[string, (s: LumaStats) => string]> = [
      ['mean', (s) => `${Math.round((s.mean / 255) * 100)}%`],
      ['shadows', (s) => pct(s.shadows)],
      ['highlights', (s) => pct(s.highlights)],
      ['spread', (s) => `${s.spread} níveis`],
    ];
    for (const [key, fmt] of rows) {
      const cells = table.querySelectorAll(`tr[data-ai-stat="${key}"] td`);
      if (cells.length < 2) continue;
      cells[0].textContent = fmt(whole);
      cells[1].textContent = region ? fmt(region) : '—';
    }
  };

  const regionStats = (): LumaStats | null => {
    if (!sampleCtx || !sample.width) return null;
    const lensSize = lens.offsetWidth || 160;
    const shown = img.getBoundingClientRect();
    const half = (lensSize / ZOOM / 2 / shown.width) * sample.width;
    const cx = pos.x * sample.width;
    const cy = pos.y * sample.height;
    const x = Math.max(0, Math.floor(cx - half));
    const y = Math.max(0, Math.floor(cy - half));
    const size = Math.max(2, Math.floor(half * 2));
    const wpx = Math.min(size, sample.width - x);
    const hpx = Math.min(size, sample.height - y);
    if (wpx < 1 || hpx < 1) return null;
    return lumaStats(sampleCtx.getImageData(x, y, wpx, hpx).data);
  };

  const place = () => {
    frame = 0;
    const box = img.getBoundingClientRect();
    const size = lens.offsetWidth || 160;
    const px = pos.x * box.width;
    const py = pos.y * box.height;
    syncFilter(Math.round(size));
    lens.style.translate = `${px - size / 2}px ${py - size / 2}px`;
    lens.style.setProperty('--ai-glint-x', `${30 + (0.5 - pos.x) * 24}%`);
    lens.style.setProperty('--ai-glint-y', `${24 + (0.5 - pos.y) * 20}%`);
    optic.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    optic.style.backgroundSize = `${box.width * ZOOM}px ${box.height * ZOOM}px`;
    optic.style.backgroundPosition = `${size / 2 - px * ZOOM}px ${size / 2 - py * ZOOM}px`;
    const region = regionStats();
    drawHistogram(region);
    fillTable(region);
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(place);
  };

  const announce = () => {
    if (!status) return;
    const s = SOURCES[current];
    status.textContent = `Lupa ${String(ZOOM).replace('.', ',')}× em ${Math.round(
      pos.x * 100,
    )}% × ${Math.round(pos.y * 100)}% · ${s.material} · ${s.origin}.`;
  };

  const load = (id: string) => {
    const s = SOURCES[id];
    if (!s) return;
    current = id;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.aiSource === id));
    img.width = s.width;
    img.height = s.height;
    img.alt = s.alt;
    if (caption) caption.textContent = `${s.origin} · auditoria de ${s.material.toLowerCase()}`;
    const ready = () => {
      const scale = Math.min(1, 480 / Math.max(img.naturalWidth, img.naturalHeight));
      sample.width = Math.round(img.naturalWidth * scale);
      sample.height = Math.round(img.naturalHeight * scale);
      sampleCtx?.drawImage(img, 0, 0, sample.width, sample.height);
      whole = sampleCtx
        ? lumaStats(sampleCtx.getImageData(0, 0, sample.width, sample.height).data)
        : null;
      place();
      announce();
    };
    if (img.getAttribute('src') !== s.src) {
      img.addEventListener('load', ready, { once: true });
      img.src = s.src;
    } else if (img.complete) ready();
    else img.addEventListener('load', ready, { once: true });
  };

  stage.addEventListener('pointermove', (event) => {
    const box = img.getBoundingClientRect();
    pos = {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / box.height)),
    };
    agitate();
    schedule();
  });
  stage.addEventListener('pointerup', announce);
  stage.addEventListener('pointerleave', announce);

  stage.addEventListener('keydown', (event) => {
    const delta = event.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-delta, 0],
      ArrowRight: [delta, 0],
      ArrowUp: [0, -delta],
      ArrowDown: [0, delta],
    };
    if (event.key === 'Home') pos = { x: 0.5, y: 0.5 };
    else if (moves[event.key]) {
      const [dx, dy] = moves[event.key];
      pos = { x: Math.min(1, Math.max(0, pos.x + dx)), y: Math.min(1, Math.max(0, pos.y + dy)) };
    } else return;
    event.preventDefault();
    agitate();
    schedule();
  });
  stage.addEventListener('keyup', (event) => {
    if (event.key.startsWith('Arrow') || event.key === 'Home') announce();
  });

  reduced.addEventListener('change', () => {
    if (!reduced.matches) return;
    cancelAnimationFrame(sloshFrame);
    sloshFrame = 0;
    slosh = 0;
    setScale(0);
  });

  for (const b of buttons) b.addEventListener('click', () => load(b.dataset.aiSource ?? 'nano'));

  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(stage);
  load(current);
}
