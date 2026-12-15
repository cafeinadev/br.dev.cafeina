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
    lens.style.translate = `${px - size / 2}px ${py - size / 2}px`;
    lens.style.backgroundImage = `url("${img.currentSrc || img.src}")`;
    lens.style.backgroundSize = `${box.width * ZOOM}px ${box.height * ZOOM}px`;
    lens.style.backgroundPosition = `${size / 2 - px * ZOOM}px ${size / 2 - py * ZOOM}px`;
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
    schedule();
  });
  stage.addEventListener('keyup', (event) => {
    if (event.key.startsWith('Arrow') || event.key === 'Home') announce();
  });

  for (const b of buttons) b.addEventListener('click', () => load(b.dataset.aiSource ?? 'nano'));

  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(stage);
  load(current);
}
