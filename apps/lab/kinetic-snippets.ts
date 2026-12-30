export type KineticUnit = 'word' | 'grapheme' | 'line';
export type KineticIntensity = 'subtle' | 'standard' | 'expressive';
export type KineticDirection = 'up' | 'down' | 'left' | 'right';
export type KineticEasing = 'entrance' | 'standard' | 'accelerate' | 'linear';
export type KineticEffect =
  | 'split'
  | 'blur-reveal'
  | 'mask-reveal'
  | 'scramble'
  | 'marquee'
  | 'fluid'
  | 'image-mask'
  | 'video-mask'
  | '3d'
  | 'scroll'
  | 'interactive';

export interface KineticSnippetParams {
  effect: KineticEffect;
  rawText: string;
  unit: KineticUnit;
  duration: number;
  stagger: number;
  direction: KineticDirection;
  intensity: KineticIntensity;
  easing: KineticEasing;
  easingCss: string;
  imageUrl: string;
  imageLabel: string;
  videoUrl: string;
  posterUrl: string;
  fluidWidthPct: number;
  scrubPct: number;
}

export interface KineticSnippetOutput {
  title: string;
  dependencies: string;
  tokens: string[];
  code: string;
}

const EFFECT_META: Record<KineticEffect, { title: string; tokens: string[] }> = {
  split: {
    title: 'Split Text',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-motion-duration-entrance',
      '--cd-motion-easing-entrance',
    ],
  },
  'blur-reveal': {
    title: 'Blur Reveal (Optical Focus)',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-motion-duration-entrance',
      '--cd-motion-easing-entrance',
    ],
  },
  'mask-reveal': {
    title: 'Mask Reveal',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-motion-easing-entrance',
    ],
  },
  scramble: {
    title: 'Text Scramble',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
    ],
  },
  marquee: {
    title: 'Marquee',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-space-32',
    ],
  },
  fluid: {
    title: 'Fluid Typography',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-color-border-on-dark-strong',
    ],
  },
  'image-mask': {
    title: 'Image Mask (background-clip: text)',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-brand-energy',
      '--cd-motion-easing-entrance',
    ],
  },
  'video-mask': {
    title: 'Video Mask (Knockout Stencil + Lazy Video)',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-brand-energy',
      '--cd-color-text-primary',
    ],
  },
  '3d': {
    title: '3D Typography (CSS Perspective)',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-color-brand-graphite',
    ],
  },
  scroll: {
    title: 'Scroll Typography',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-motion-easing-standard',
    ],
  },
  interactive: {
    title: 'Interactive Typography (Pointer & Keyboard)',
    tokens: [
      '--cd-font-family-brand',
      '--cd-color-background-deep',
      '--cd-color-text-primary',
      '--cd-color-brand-energy',
      '--cd-motion-duration-feedback',
    ],
  },
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeJsString(value: string): string {
  return JSON.stringify(value)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003C')
    .replace(/>/g, '\\u003E')
    .replace(/'/g, '\\u0027')
    .replace(/`/g, '\\u0060')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildEffectScript(p: KineticSnippetParams, textLit: string): string {
  const displacement = p.intensity === 'subtle' ? 12 : p.intensity === 'expressive' ? 44 : 24;
  const startTransform =
    p.direction === 'down'
      ? `translate3d(0,${-displacement}px,0)`
      : p.direction === 'left'
        ? `translate3d(${displacement}px,0,0)`
        : p.direction === 'right'
          ? `translate3d(${-displacement}px,0,0)`
          : `translate3d(0,${displacement}px,0)`;

  if (p.effect === 'fluid') {
    return `
      const box = document.createElement('div');
      box.className = 'cd-kt__fluid';
      box.style.width = '${p.fluidWidthPct}%';
      box.textContent = TEXT;
      visual.replaceChildren(box);
      if (!reduced) {
        box.animate(
          [{ width: '100%' }, { width: '44%' }],
          { duration: ${Math.max(2200, p.duration * 6)}, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }
        );
      }
    `;
  }

  if (p.effect === 'marquee') {
    const rev = p.direction === 'right' || p.direction === 'down';
    return `
      const wrap = document.createElement('div');
      wrap.className = 'cd-kt__marquee';
      const track = document.createElement('div');
      track.className = 'cd-kt__track';
      for (let i = 0; i < (reduced ? 1 : 2); i++) {
        const item = document.createElement('span');
        item.textContent = TEXT;
        track.appendChild(item);
      }
      wrap.appendChild(track);
      visual.replaceChildren(wrap);
      if (!reduced) {
        const frames = ${rev}
          ? [{ transform: 'translate3d(-50%,0,0)' }, { transform: 'translate3d(0,0,0)' }]
          : [{ transform: 'translate3d(0,0,0)' }, { transform: 'translate3d(-50%,0,0)' }];
        track.animate(frames, { duration: ${Math.max(4000, p.duration * 14)}, iterations: Infinity, easing: 'linear' });
      }
    `;
  }

  if (p.effect === 'scramble') {
    return `
      const seg = typeof Intl !== 'undefined' && Intl.Segmenter
        ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null;
      const chars = seg ? Array.from(seg.segment(TEXT), (s) => s.segment) : Array.from(TEXT);
      const spans = chars.map((ch) => {
        const s = document.createElement('span');
        s.textContent = ch;
        visual.appendChild(s);
        return { s, ch, ws: /^\\s+$/.test(ch) };
      });
      if (!reduced) {
        const pool = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+';
        const t0 = performance.now();
        const step = (now) => {
          const dt = now - t0;
          let active = false;
          spans.forEach((item, idx) => {
            if (item.ws) return;
            const endAt = ${p.duration} + idx * ${Math.max(12, p.stagger)};
            if (dt >= endAt) {
              item.s.textContent = item.ch;
              item.s.style.color = '';
            } else {
              active = true;
              const k = Math.floor(dt / 45 + idx * 3) % pool.length;
              item.s.textContent = pool[k];
              item.s.style.color = 'var(--cd-color-brand-energy)';
            }
          });
          if (active) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    `;
  }

  if (p.effect === 'image-mask') {
    const safeImg = escapeJsString(p.imageUrl);
    return `
      const knockout = document.createElement('p');
      knockout.className = 'cd-kt__img-clip';
      knockout.textContent = TEXT;
      knockout.style.backgroundImage = 'url(' + ${safeImg} + ')';
      visual.replaceChildren(knockout);
      if (!reduced) {
        knockout.animate(
          [{ backgroundPosition: '50% 15%' }, { backgroundPosition: '50% 60%' }],
          { duration: ${Math.max(2400, p.duration * 6)}, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }
        );
      }
    `;
  }

  if (p.effect === 'video-mask') {
    const safePoster = escapeJsString(p.posterUrl);
    const safeVideo = escapeJsString(p.videoUrl);
    return `
      const stageWrap = document.createElement('div');
      stageWrap.className = 'cd-kt__video-wrap';
      const mediaLayer = document.createElement('div');
      mediaLayer.className = 'cd-kt__video-media';
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.loop = true;
      vid.preload = 'none';
      vid.poster = ${safePoster};
      vid.src = ${safeVideo};
      vid.addEventListener('error', () => { stageWrap.dataset.fallback = 'true'; });
      mediaLayer.appendChild(vid);
      const stencil = document.createElement('p');
      stencil.className = 'cd-kt__video-stencil';
      stencil.textContent = TEXT;
      const bg = document.createElement('div');
      bg.className = 'cd-kt__video-bg';
      bg.setAttribute('aria-hidden', 'true');
      stageWrap.append(mediaLayer, stencil, bg);
      visual.replaceChildren(stageWrap);
      if (!reduced) {
        void vid.play().catch(() => {});
        new IntersectionObserver(([e]) => { if (!e.isIntersecting) vid.pause(); }).observe(stageWrap);
      }
    `;
  }

  if (p.effect === '3d') {
    const rx = ((p.scrubPct - 50) / 50) * -12;
    const ry = ((p.scrubPct - 50) / 50) * 20;
    return `
      const scene = document.createElement('div');
      scene.className = 'cd-kt__scene';
      const rig = document.createElement('div');
      rig.className = 'cd-kt__3d-rig';
      for (let i = 6; i >= 1; i--) {
        const s = document.createElement('span');
        s.className = i <= 2 ? 'cd-kt__3d-slice cd-kt__3d-bevel' : 'cd-kt__3d-slice';
        s.setAttribute('aria-hidden', 'true');
        s.style.transform = 'translateZ(' + (-i * 3.5) + 'px)';
        s.textContent = TEXT;
        rig.appendChild(s);
      }
      const face = document.createElement('span');
      face.className = 'cd-kt__3d-face';
      face.textContent = TEXT;
      rig.appendChild(face);
      scene.appendChild(rig);
      visual.replaceChildren(scene);
      if (!reduced) {
        rig.style.transform = 'rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg)';
        stage.addEventListener('pointermove', (ev) => {
          if (ev.pointerType === 'touch') return;
          const r = stage.getBoundingClientRect();
          const nx = (ev.clientX - r.left) / r.width - 0.5;
          const ny = (ev.clientY - r.top) / r.height - 0.5;
          rig.style.transform = 'rotateX(' + (-ny * 24).toFixed(1) + 'deg) rotateY(' + (nx * 30).toFixed(1) + 'deg)';
        });
      }
    `;
  }

  if (p.effect === 'scroll' || p.effect === 'interactive') {
    const unitGran = p.effect === 'interactive' || p.unit === 'grapheme' ? 'grapheme' : 'word';
    return `
      const seg = typeof Intl !== 'undefined' && Intl.Segmenter
        ? new Intl.Segmenter('pt-BR', { granularity: '${unitGran}' }) : null;
      const tokens = [];
      const parts = seg ? Array.from(seg.segment(TEXT), (s) => s.segment) : TEXT.split(/(\\s+)/);
      parts.forEach((part) => {
        const span = document.createElement('span');
        span.textContent = part;
        if (!/^\\s+$/.test(part)) { span.className = 'cd-kt__token'; tokens.push(span); }
        visual.appendChild(span);
      });
      const applyAt = (ratio) => {
        tokens.forEach((tk, i) => {
          const pos = tokens.length > 1 ? i / (tokens.length - 1) : 0;
          ${
            p.effect === 'interactive'
              ? `const f = Math.max(0, 1 - Math.abs(pos - ratio) * 3.4);
                 tk.style.transform = 'translate3d(0,' + (-f * 20).toFixed(1) + 'px,0) scale(' + (1 + f * 0.28).toFixed(3) + ')';
                 tk.style.color = f > 0.3 ? 'var(--cd-color-brand-energy)' : '';`
              : `const l = Math.min(1, Math.max(0, (ratio * 1.35 - pos * 0.55) / 0.45));
                 tk.style.transform = 'perspective(500px) translate3d(0,' + ((1 - l) * 24).toFixed(1) + 'px,0) rotateX(' + ((1 - l) * -32).toFixed(1) + 'deg)';
                 tk.style.color = l < 0.25 ? 'transparent' : l < 0.88 ? 'var(--cd-color-brand-energy)' : '';
                 tk.style.webkitTextStroke = l < 0.25 ? '1.2px rgba(255,255,255,0.42)' : '0px';`
          }
        });
      };
      if (!reduced) {
        applyAt(${(p.scrubPct / 100).toFixed(2)});
        ${
          p.effect === 'interactive'
            ? `stage.addEventListener('pointermove', (ev) => {
                 if (ev.pointerType === 'touch') return;
                 const r = stage.getBoundingClientRect();
                 applyAt(Math.min(1, Math.max(0, (ev.clientX - r.left) / Math.max(1, r.width))));
               });`
            : `const sync = () => {
                 const r = stage.getBoundingClientRect();
                 const c = r.top + r.height * 0.5;
                 applyAt(Math.min(1, Math.max(0, (innerHeight * 0.84 - c) / Math.max(1, innerHeight * 0.66))));
               };
               window.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });`
        }
      }
    `;
  }

  if (p.effect === 'blur-reveal') {
    const blurPx = p.intensity === 'subtle' ? 4 : p.intensity === 'expressive' ? 12 : 7;
    const drift = p.intensity === 'subtle' ? 10 : p.intensity === 'expressive' ? 22 : 14;
    const driftTransform =
      p.direction === 'down'
        ? `translate3d(0,${-drift}px,0)`
        : p.direction === 'left'
          ? `translate3d(${drift}px,0,0)`
          : p.direction === 'right'
            ? `translate3d(${-drift}px,0,0)`
            : `translate3d(0,${drift}px,0)`;
    const travelMs = Math.round(p.duration * 1.2);
    return `
      const tokens = [];
      if (${escapeJsString(p.unit)} === 'line') {
        TEXT.split(/\\r?\\n/).forEach((line) => {
          const wrap = document.createElement('span');
          wrap.style.display = 'block';
          const tk = document.createElement('span');
          tk.className = 'cd-kt__token';
          tk.textContent = line || '\\u00a0';
          wrap.appendChild(tk);
          visual.appendChild(wrap);
          tokens.push(tk);
        });
      } else {
        const seg = typeof Intl !== 'undefined' && Intl.Segmenter
          ? new Intl.Segmenter('pt-BR', { granularity: '${p.unit === 'grapheme' ? 'grapheme' : 'word'}' }) : null;
        const parts = seg ? Array.from(seg.segment(TEXT), (s) => s.segment) : TEXT.split(/(\\s+)/);
        parts.forEach((part) => {
          if (/^\\s+$/.test(part)) { visual.appendChild(document.createTextNode(part)); return; }
          const tk = document.createElement('span');
          tk.className = 'cd-kt__token';
          tk.textContent = part;
          visual.appendChild(tk);
          tokens.push(tk);
        });
      }
      if (!reduced) {
        tokens.forEach((tk, i) => {
          const anim = tk.animate(
            [
              { transform: ${escapeJsString(driftTransform)}, opacity: 0, filter: 'blur(${blurPx}px)' },
              { opacity: 1, filter: 'blur(0px)', offset: 0.78 },
              { transform: 'translate3d(0,0,0)', opacity: 1, filter: 'blur(0px)' }
            ],
            { duration: ${travelMs}, delay: i * ${p.stagger}, easing: ${escapeJsString(p.easingCss)}, fill: 'backwards' }
          );
          anim.finished.then(() => { tk.style.filter = 'none'; }).catch(() => {});
        });
      }
    `;
  }

  // split or mask-reveal
  const isMask = p.effect === 'mask-reveal';
  return `
    const seg = typeof Intl !== 'undefined' && Intl.Segmenter
      ? new Intl.Segmenter('pt-BR', { granularity: '${p.unit === 'grapheme' ? 'grapheme' : 'word'}' }) : null;
    const parts = seg ? Array.from(seg.segment(TEXT), (s) => s.segment) : TEXT.split(/(\\s+)/);
    const tokens = [];
    const bars = [];
    parts.forEach((part) => {
      if (/^\\s+$/.test(part)) { visual.appendChild(document.createTextNode(part)); return; }
      const slot = document.createElement('span');
      slot.className = ${isMask ? "'cd-kt__slot'" : "'cd-kt__free'"};
      const tk = document.createElement('span');
      tk.className = 'cd-kt__token';
      tk.textContent = part;
      slot.appendChild(tk);
      if (${isMask}) {
        const bar = document.createElement('span');
        bar.className = 'cd-kt__shutter';
        bar.setAttribute('aria-hidden', 'true');
        slot.appendChild(bar);
        bars.push(bar);
      }
      visual.appendChild(slot);
      tokens.push(tk);
    });
    if (!reduced) {
      tokens.forEach((tk, i) => {
        if (${isMask}) {
          tk.animate(
            [{ transform: 'translate3d(0,112%,0)', opacity: 1 }, { transform: 'translate3d(0,0,0)', opacity: 1 }],
            { duration: ${p.duration}, delay: i * ${p.stagger} + ${Math.round(p.duration * 0.18)}, easing: ${escapeJsString(p.easingCss)}, fill: 'backwards' }
          );
          if (bars[i]) {
            bars[i].animate(
              [{ transform: 'translate3d(-105%,0,0)' }, { transform: 'translate3d(0%,0,0)', offset: 0.42 }, { transform: 'translate3d(105%,0,0)' }],
              { duration: ${Math.round(p.duration * 1.1)}, delay: i * ${p.stagger}, easing: ${escapeJsString(p.easingCss)}, fill: 'both' }
            );
          }
        } else {
          const rot = i % 2 === 0 ? -8 : 8;
          tk.animate(
            [{ transform: ${escapeJsString(startTransform)} + ' rotate(' + rot + 'deg) scale(0.86)', opacity: 0, filter: 'blur(5px)' }, { transform: 'translate3d(0,0,0) rotate(0deg) scale(1)', opacity: 1, filter: 'blur(0px)' }],
            { duration: ${p.duration}, delay: i * ${p.stagger}, easing: ${escapeJsString(p.easingCss)}, fill: 'backwards' }
          );
        }
      });
    }
    void ${textLit};
  `;
}

export function buildKineticSnippet(params: KineticSnippetParams): KineticSnippetOutput {
  const meta = EFFECT_META[params.effect];
  const trimmed = params.rawText.trim() || 'Código que ganha movimento.';
  const htmlSafe = escapeHtml(trimmed);
  const textLit = escapeJsString(trimmed);
  const scriptBody = buildEffectScript(params, textLit).trim();

  const code = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Cafeína Dev · ${meta.title}</title>
  <!-- Tratamento: ${meta.title} | Dependências: 0 (APIs nativas) -->
  <!-- Tokens necessários: ${meta.tokens.join(', ')} -->
  <style>
    :root {
      --cd-font-family-brand: 'Friends', Arial, sans-serif;
      --cd-color-background-deep: #111209;
      --cd-color-text-primary: #ffffff;
      --cd-color-brand-energy: #fdda0d;
      --cd-color-brand-graphite: #333530;
      --cd-color-border-on-dark-strong: rgba(255, 255, 255, 0.32);
      --cd-space-32: 2rem;
      --cd-motion-duration-feedback: 160ms;
      --cd-motion-duration-entrance: 450ms;
      --cd-motion-easing-standard: cubic-bezier(0.4, 0, 0.2, 1);
      --cd-motion-easing-entrance: cubic-bezier(0.16, 1, 0.3, 1);
    }
    .cd-kt {
      position: relative;
      padding: 2rem;
      border-radius: 1rem;
      background: var(--cd-color-background-deep);
      color: var(--cd-color-text-primary);
      font-family: var(--cd-font-family-brand);
      font-size: clamp(1.75rem, 4.6vw, 3.35rem);
      font-weight: 800;
      line-height: 1.08;
      touch-action: pan-y;
    }
    .cd-kt__sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .cd-kt__free { display: inline-block; overflow: visible; }
    .cd-kt__slot { position: relative; display: inline-block; overflow: hidden; vertical-align: bottom; }
    .cd-kt__shutter { position: absolute; inset: 0; background: var(--cd-color-brand-energy); transform: translate3d(-105%,0,0); pointer-events: none; }
    .cd-kt__token { display: inline-block; will-change: transform, opacity; }
    .cd-kt__fluid { margin-inline: auto; padding-inline: 0.75rem; border-inline: 2px solid var(--cd-color-brand-energy); font-size: clamp(1.1rem, 0.55rem + 7.4cqi, 4.25rem); container-type: inline-size; }
    .cd-kt__marquee { overflow: hidden; white-space: nowrap; }
    .cd-kt__track { display: flex; width: max-content; gap: var(--cd-space-32); }
    .cd-kt__img-clip { margin: 0; background: var(--cd-color-brand-energy) 50% 25% / cover no-repeat; -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-stroke: 1px rgba(253,218,13,0.28); }
    .cd-kt__video-wrap { position: relative; overflow: hidden; isolation: isolate; background: #000; }
    .cd-kt__video-media { position: absolute; inset: 0; }
    .cd-kt__video-media video { display: block; width: 100%; height: 100%; object-fit: cover; transform: scale(1.36); filter: brightness(1.35); }
    .cd-kt__video-stencil { position: relative; z-index: 1; margin: 0; padding: 0.5rem 0.25rem; background: #000; color: #fff; mix-blend-mode: multiply; }
    .cd-kt__video-bg { position: absolute; inset: 0; z-index: 2; background: var(--cd-color-background-deep); mix-blend-mode: lighten; pointer-events: none; }
    .cd-kt__scene { perspective: 950px; }
    .cd-kt__3d-rig { display: grid; transform-style: preserve-3d; }
    .cd-kt__3d-face, .cd-kt__3d-slice { grid-area: 1 / 1; }
    .cd-kt__3d-slice { color: #7d6b10; pointer-events: none; }
    .cd-kt__3d-bevel { color: var(--cd-color-brand-energy); }
    @media (prefers-reduced-motion: reduce) {
      .cd-kt__token, .cd-kt__3d-rig { transform: none !important; filter: none !important; opacity: 1 !important; animation: none !important; }
    }
  </style>
</head>
<body>
  <section class="cd-kt" data-kt-stage>
    <p class="cd-kt__sr">${htmlSafe}</p>
    <p class="cd-kt__fallback">${htmlSafe}</p>
    <div class="cd-kt__visual" aria-hidden="true" hidden></div>
  </section>
  <script>
    (() => {
      const TEXT = ${textLit};
      const stage = document.querySelector('[data-kt-stage]');
      const visual = stage.querySelector('.cd-kt__visual');
      stage.querySelector('.cd-kt__fallback').hidden = true;
      visual.hidden = false;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      ${scriptBody}
    })();
  </script>
</body>
</html>`;

  return {
    title: meta.title,
    dependencies: '0 dependências · HTML + CSS + Web APIs nativas',
    tokens: meta.tokens,
    code,
  };
}
