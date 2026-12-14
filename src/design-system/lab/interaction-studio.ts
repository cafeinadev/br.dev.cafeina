interface DockTool {
  id: string;
  title: string;
  meta: string;
}

const DOCK_TOOLS: Record<string, DockTool> = {
  inspect: {
    id: 'inspect',
    title: 'Inspector · Espaçamento e Tokens',
    meta: 'Leia dimensões computadas, tokens CSS ativos e ancoragem sem alterar o layout ao redor.',
  },
  layers: {
    id: 'layers',
    title: 'Layers · Z-index & View Transitions',
    meta: 'Visualiza camadas compostas em GPU e nomes exclusivos de transição entre rotas.',
  },
  motion: {
    id: 'motion',
    title: 'Motion · Mola linear() & WAAPI',
    meta: 'Curvas amortecidas calibradas nos tokens --cd-motion-easing-* e --cd-motion-duration-*.',
  },
  tokens: {
    id: 'tokens',
    title: 'Tokens · Fonte única CSS -> DTCG',
    meta: 'Amarelo Energia (#fdda0d), Grafite (#333530) e escala modular propagada no build.',
  },
  audio: {
    id: 'audio',
    title: 'Sonic · Feedback Procedural Opt-In',
    meta: 'Micro-feedback em Web Audio API com 0 KB de arquivos binários e envelope visual 2D.',
  },
};

export function mountMagneticDock(section: HTMLElement): void {
  const dock = section.querySelector<HTMLElement>('#ix-dock');
  const pill = section.querySelector<HTMLElement>('#ix-dock-pill');
  const items = Array.from(section.querySelectorAll<HTMLButtonElement>('.ix-dock__item'));
  const engineSelect = section.querySelector<HTMLSelectElement>('#dock-engine');
  const supportBadge = section.querySelector<HTMLElement>('#dock-support-badge');
  const titleEl = section.querySelector<HTMLElement>('#dock-stage-title');
  const metaEl = section.querySelector<HTMLElement>('#dock-stage-meta');
  const statusEl = section.querySelector<HTMLElement>('#dock-status');
  if (!dock || !pill || items.length === 0) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const supportsAnchor =
    CSS.supports('anchor-name', '--ix-dock') && CSS.supports('left', 'anchor(left)');

  if (supportBadge) {
    supportBadge.textContent = supportsAnchor
      ? 'CSS Anchor Positioning suportado (com fallback WAAPI)'
      : 'Modo fallback WAAPI Spring ativo';
  }

  let activeIdx = 0;
  let lastPillRect = { x: 0, y: 0, w: 0, h: 0 };

  const syncEngine = () => {
    const mode = engineSelect?.value ?? 'auto';
    const useAnchor = mode === 'auto' && supportsAnchor;
    dock.dataset.engine = useAnchor ? 'anchor' : 'waapi';
    positionPill(items[activeIdx], false);
  };

  const positionPill = (target: HTMLButtonElement | undefined, animate: boolean) => {
    if (!target) return;
    const x = target.offsetLeft;
    const y = target.offsetTop;
    const w = target.offsetWidth;
    const h = target.offsetHeight;

    dock.style.setProperty('--pill-x', `${x}px`);
    dock.style.setProperty('--pill-y', `${y}px`);
    dock.style.setProperty('--pill-w', `${w}px`);
    dock.style.setProperty('--pill-h', `${h}px`);

    if (
      animate &&
      dock.dataset.engine === 'waapi' &&
      !reducedMotion.matches &&
      lastPillRect.w > 0
    ) {
      const dx = lastPillRect.x - x;
      const dy = lastPillRect.y - y;
      const sx = lastPillRect.w / Math.max(1, w);
      pill.style.transformOrigin = 'top left';
      pill.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, 1)` },
          { transform: 'translate(0, 0) scale(1, 1)' },
        ],
        { duration: 320, easing: 'cubic-bezier(0.22, 1.35, 0.36, 1)' },
      );
    }
    lastPillRect = { x, y, w, h };
  };

  const selectIndex = (index: number, focusItem = false) => {
    activeIdx = ((index % items.length) + items.length) % items.length;
    items.forEach((btn, i) => {
      const isSelected = i === activeIdx;
      btn.setAttribute('aria-pressed', String(isSelected));
      if (isSelected) btn.dataset.dockAnchor = 'true';
      else delete btn.dataset.dockAnchor;
    });

    const chosen = items[activeIdx];
    const tool = DOCK_TOOLS[chosen?.dataset.dockId ?? 'inspect'];
    if (tool) {
      if (titleEl) titleEl.textContent = tool.title;
      if (metaEl) metaEl.textContent = tool.meta;
      if (statusEl) {
        statusEl.textContent = `Ferramenta ${chosen.textContent?.trim()} selecionada (${dock.dataset.engine}).`;
      }
    }
    positionPill(chosen, true);
    if (focusItem) chosen?.focus();
  };

  dock.addEventListener('pointermove', (e) => {
    if (reducedMotion.matches || e.pointerType === 'touch') return;
    items.forEach((btn) => {
      const rect = btn.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const dist = e.clientX - cx;
      const influence = Math.max(0, 1 - Math.abs(dist) / 110);
      const shiftX = Math.max(-6, Math.min(6, (e.clientX - cx) * 0.08 * influence));
      const scale = 1 + 0.08 * influence;
      btn.style.transform =
        influence > 0.05
          ? `translate3d(${shiftX.toFixed(1)}px, ${(-3 * influence).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`
          : '';
    });
  });

  dock.addEventListener('pointerleave', () => {
    items.forEach((btn) => {
      btn.style.transform = '';
    });
  });

  items.forEach((btn, idx) => {
    btn.addEventListener('click', () => selectIndex(idx));
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        selectIndex(idx + 1, true);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        selectIndex(idx - 1, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        selectIndex(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        selectIndex(items.length - 1, true);
      }
    });
  });

  engineSelect?.addEventListener('change', syncEngine);
  window.addEventListener('resize', () => positionPill(items[activeIdx], false), { passive: true });
  syncEngine();
  selectIndex(0);
}

const SNAP_POINTS = [30, 55, 75] as const;

export function mountSplitInspector(section: HTMLElement): void {
  const shell = section.querySelector<HTMLElement>('#ix-split-shell');
  const splitter = section.querySelector<HTMLElement>('#ix-splitter');
  const status = section.querySelector<HTMLElement>('#split-status');
  const cssReadout = section.querySelector<HTMLElement>('#split-css-readout');
  const bpReadout = section.querySelector<HTMLElement>('#split-breakpoint-readout');
  const snapButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-ix-snap]'));
  if (!shell || !splitter) return;

  let splitPct = 58;
  let dragging = false;

  const isVerticalLayout = () => window.innerWidth < 720;

  const applySplit = (rawPct: number, magnetic = false) => {
    let clamped = Math.min(75, Math.max(25, Math.round(rawPct)));
    let snapped = false;
    if (magnetic) {
      for (const target of SNAP_POINTS) {
        if (Math.abs(clamped - target) <= 4) {
          clamped = target;
          snapped = true;
          break;
        }
      }
    }
    splitPct = clamped;
    const other = 100 - splitPct;
    shell.style.setProperty('--ix-split', `${splitPct}%`);
    splitter.setAttribute('aria-valuenow', String(splitPct));
    splitter.setAttribute('aria-valuetext', `Palco ${splitPct}% · Inspetor ${other}%`);
    splitter.setAttribute('aria-orientation', isVerticalLayout() ? 'horizontal' : 'vertical');

    if (status) {
      status.textContent = `Proporção atual: Palco ${splitPct}% · Inspetor ${other}%${snapped ? ' (snap magnético)' : ''}`;
    }
    if (cssReadout) {
      cssReadout.textContent = `--ix-split: ${splitPct}%; grid-template-columns: calc(${splitPct}% - 6px) 12px 1fr;`;
    }
    if (bpReadout) {
      bpReadout.textContent = isVerticalLayout()
        ? 'Modo mobile (< 720 px): gaveta vertical adaptativa'
        : 'Modo desktop: divisor horizontal (col-resize)';
    }
    snapButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(Number(btn.dataset.ixSnap) === splitPct));
    });
  };

  splitter.addEventListener('pointerdown', (e) => {
    dragging = true;
    splitter.setPointerCapture(e.pointerId);
  });

  splitter.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = shell.getBoundingClientRect();
    if (isVerticalLayout()) {
      const pct = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
      applySplit(pct, true);
    } else {
      const pct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      applySplit(pct, true);
    }
  });

  const endDrag = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    if (splitter.hasPointerCapture(e.pointerId)) splitter.releasePointerCapture(e.pointerId);
  };
  splitter.addEventListener('pointerup', endDrag);
  splitter.addEventListener('pointercancel', endDrag);

  splitter.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      applySplit(splitPct + 5, false);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      applySplit(splitPct - 5, false);
    } else if (e.key === 'Home') {
      e.preventDefault();
      applySplit(30, false);
    } else if (e.key === 'End') {
      e.preventDefault();
      applySplit(75, false);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const next = SNAP_POINTS.find((pt) => pt > splitPct) ?? SNAP_POINTS[0];
      applySplit(next, false);
    }
  });

  snapButtons.forEach((btn) => {
    btn.addEventListener('click', () => applySplit(Number(btn.dataset.ixSnap ?? 55), false));
  });

  window.addEventListener('resize', () => applySplit(splitPct, false), { passive: true });
  applySplit(58, false);
}
