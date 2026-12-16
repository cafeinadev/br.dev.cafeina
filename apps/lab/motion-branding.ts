import { readToken } from '../../src/shared/token-values';

export type SymbolMode = 'electric' | 'assembly' | 'signature' | 'precision' | 'liquid' | 'spatial';

interface ModeInfo {
  label: string;
  technique: string;
  description: string;
}

const MODE_INFO: Record<SymbolMode, ModeInfo> = {
  electric: {
    label: 'Electric',
    technique: 'getTotalLength() + stroke-dashoffset + feGaussianBlur',
    description:
      'Pulso de energia percorre os quatro contornos antes de estabilizar o preenchimento.',
  },
  assembly: {
    label: 'Assembly',
    technique: 'WAAPI transform + fill-box + stagger 95 ms',
    description:
      'As quatro lâminas entram pelos eixos diagonais de 60° e se encaixam com leve overshoot.',
  },
  signature: {
    label: 'Signature',
    technique: 'Path Drawing progressivo + fade-in de preenchimento',
    description:
      'Traçado vetorial desenhado por comprimento real em SVG antes de revelar a cor sólida.',
  },
  precision: {
    label: 'Precision',
    technique: 'Blueprint geométrico + wireframe → geometria oficial',
    description:
      'A malha hexagonal e as linhas de construção aparecem primeiro para validar os ângulos.',
  },
  liquid: {
    label: 'Liquid',
    technique: 'SVG <filter> feGaussianBlur + feColorMatrix alpha threshold',
    description: 'Gotas convergem sob filtro gooey nativo e retornam à nitidez vetorial ao final.',
  },
  spatial: {
    label: 'Spatial',
    technique: 'Extrusão vetorial em 5 camadas + Pointer Events',
    description: 'Profundidade em 5 planos responsiva ao ponteiro ou exibida em relevo estático.',
  },
};

const ASSEMBLY_VECTORS: Array<[number, number]> = [
  [-20, -12],
  [20, 12],
  [14, -20],
  [-14, 20],
];

const LIQUID_VECTORS: Array<[number, number]> = [
  [-30, -18],
  [30, 18],
  [20, -30],
  [-20, 30],
];

const GOOEY_MAX_BLUR = 3.6;

/** Goo strength over normalized progress: full while drops travel, then dissolves. */
function liquidBlurAt(p: number) {
  const settleStart = 0.32;
  const settleEnd = 0.86;
  if (p <= settleStart) return GOOEY_MAX_BLUR;
  const t = Math.min(1, (p - settleStart) / (settleEnd - settleStart));
  const eased = 1 - (1 - t) ** 2;
  return GOOEY_MAX_BLUR * (1 - eased);
}

export function mountMotionBranding(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('[data-mb-stage]');
  const bladesGroup = section.querySelector<SVGGElement>('.mb-blades-group');
  const blades = Array.from(section.querySelectorAll<SVGPathElement>('.mb-blades-group .mb-blade'));
  const electricGroup = section.querySelector<SVGGElement>('.mb-electric-overlay');
  const electricPaths = Array.from(
    section.querySelectorAll<SVGPathElement>('.mb-electric-overlay path'),
  );
  const blueprintGroup = section.querySelector<SVGGElement>('.mb-blueprint');
  const gooeyBlur = section.querySelector<SVGFEGaussianBlurElement>(
    '#mb-gooey-filter feGaussianBlur',
  );
  const extrudeLayers = Array.from(section.querySelectorAll<SVGGElement>('.mb-extrude-layer'));
  const speedSelect = section.querySelector<HTMLSelectElement>('#mb-symbol-speed');
  const gridCheckbox = section.querySelector<HTMLInputElement>('#mb-symbol-grid');
  const playBtn = section.querySelector<HTMLButtonElement>('#mb-symbol-play');
  const statusEl = section.querySelector<HTMLElement>('#mb-symbol-status');
  const techEl = section.querySelector<HTMLElement>('#mb-symbol-tech');
  const modeButtons = Array.from(section.querySelectorAll<HTMLButtonElement>('[data-mb-mode]'));

  const inlineSvg = section.querySelector<SVGSVGElement>('#mb-inline-svg');
  const bravoWrap = section.querySelector<HTMLElement>('#mb-bravo');
  const bravoMask = section.querySelector<HTMLElement>('.mb-bravo__mask');
  const bravoShimmer = section.querySelector<HTMLElement>('.mb-bravo__shimmer');
  const bravoLine = section.querySelector<HTMLElement>('.mb-bravo__line');
  const playStructuredBtn = section.querySelector<HTMLButtonElement>('#mb-play-structured');
  const playCinematicBtn = section.querySelector<HTMLButtonElement>('#mb-play-cinematic');
  const patternsStatusEl = section.querySelector<HTMLElement>('#mb-patterns-status');
  const standaloneImg = section.querySelector<HTMLImageElement>('#mb-standalone-img');
  const playStandaloneBtn = section.querySelector<HTMLButtonElement>('#mb-play-standalone');
  const playAllBtn = section.querySelector<HTMLButtonElement>('#mb-play-all');
  const scrubInput = section.querySelector<HTMLInputElement>('#mb-patterns-scrub');

  if (!stage || !bladesGroup || blades.length === 0) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const entranceEasing =
    readToken('--cd-motion-easing-entrance') || 'cubic-bezier(0.16, 1, 0.3, 1)';
  const standardEasing = readToken('--cd-motion-easing-standard') || 'cubic-bezier(0.4, 0, 0.2, 1)';

  let currentMode: SymbolMode = 'electric';
  let symbolAnimations: Animation[] = [];
  let structuredAnimations: Animation[] = [];
  let cinematicAnimations: Animation[] = [];

  const getPlaybackRate = () => Number(speedSelect?.value) || 1;

  const stopPool = (pool: Animation[]) => {
    for (const anim of pool) {
      anim.cancel();
    }
    return [];
  };

  const applyExtrudeOffsets = (dx: number, dy: number) => {
    extrudeLayers.forEach((layer, idx) => {
      const factor = extrudeLayers.length - idx;
      layer.style.transform = `translate(${(dx * factor).toFixed(2)}px, ${(dy * factor).toFixed(2)}px)`;
    });
  };

  const syncGridState = (forceGrid = false) => {
    stage.dataset.grid = String(Boolean(gridCheckbox?.checked) || forceGrid);
  };

  const resetSymbolStage = () => {
    symbolAnimations = stopPool(symbolAnimations);
    bladesGroup.style.filter = 'none';
    gooeyBlur?.setAttribute('stdDeviation', String(GOOEY_MAX_BLUR));
    if (electricGroup) {
      electricGroup.style.opacity = '0';
      electricGroup.style.filter = 'none';
    }
    electricPaths.forEach((path) => {
      path.style.strokeDasharray = '';
      path.style.strokeDashoffset = '';
      path.style.opacity = '1';
    });
    blades.forEach((blade) => {
      blade.style.transform = '';
      blade.style.opacity = '';
      blade.style.fillOpacity = '';
      blade.style.stroke = '';
      blade.style.strokeWidth = '';
      blade.style.strokeOpacity = '';
      blade.style.strokeDasharray = '';
      blade.style.strokeDashoffset = '';
    });
    if (blueprintGroup) {
      blueprintGroup.style.transform = '';
      blueprintGroup.style.opacity = '';
    }
    stage.dataset.mode = currentMode;
    if (currentMode === 'spatial') {
      applyExtrudeOffsets(1.1, 1.25);
    } else {
      extrudeLayers.forEach((layer) => {
        layer.style.transform = '';
      });
    }
    syncGridState(currentMode === 'precision');
  };

  const trackAnimation = (pool: Animation[], anim: Animation): Animation => {
    anim.playbackRate = getPlaybackRate();
    anim.finished.catch(() => {
      /* Ignore cancellation when user switches mode mid-flight */
    });
    pool.push(anim);
    return anim;
  };

  const updateSymbolUI = () => {
    const info = MODE_INFO[currentMode];
    for (const btn of modeButtons) {
      btn.setAttribute('aria-pressed', btn.dataset.mbMode === currentMode ? 'true' : 'false');
    }
    if (techEl) techEl.textContent = info.technique;
    if (statusEl) {
      statusEl.textContent = reducedMotion.matches
        ? `${info.label}: movimento reduzido ativo, marca exibida diretamente na geometria final.`
        : `${info.label} — ${info.description}`;
    }
  };

  const playSymbol = (mode: SymbolMode = currentMode) => {
    currentMode = mode;
    resetSymbolStage();
    updateSymbolUI();

    if (reducedMotion.matches) {
      return;
    }

    if (mode === 'electric' && electricGroup) {
      electricGroup.style.opacity = '1';
      electricGroup.style.filter = 'url(#mb-glow-filter)';

      electricPaths.forEach((path, index) => {
        const len = Math.max(40, path.getTotalLength());
        const seg = len * 0.34;
        path.style.strokeDasharray = `${seg.toFixed(1)} ${len.toFixed(1)}`;
        trackAnimation(
          symbolAnimations,
          path.animate(
            [
              { strokeDashoffset: `${len}`, opacity: 0.1 },
              { strokeDashoffset: `${len * 0.45}`, opacity: 1, offset: 0.2 },
              { strokeDashoffset: `${-seg}`, opacity: 1, offset: 0.88 },
              { strokeDashoffset: `${-seg}`, opacity: 0 },
            ],
            {
              duration: 920,
              delay: index * 85,
              easing: standardEasing,
            },
          ),
        );
      });

      blades.forEach((blade, index) => {
        trackAnimation(
          symbolAnimations,
          blade.animate(
            [{ fillOpacity: 0.18 }, { fillOpacity: 0.4, offset: 0.55 }, { fillOpacity: 1 }],
            {
              duration: 960,
              delay: index * 85,
              easing: entranceEasing,
            },
          ),
        );
      });

      const lastAnim = symbolAnimations[symbolAnimations.length - 1];
      lastAnim?.finished
        .then(() => {
          electricGroup.style.opacity = '0';
          electricGroup.style.filter = 'none';
        })
        .catch(() => {});
      return;
    }

    if (mode === 'assembly') {
      blades.forEach((blade, index) => {
        const [dx, dy] = ASSEMBLY_VECTORS[index % ASSEMBLY_VECTORS.length];
        trackAnimation(
          symbolAnimations,
          blade.animate(
            [
              { transform: `translate(${dx}px, ${dy}px) scale(0.84)`, opacity: 0 },
              { transform: 'translate(0px, 0px) scale(1.04)', opacity: 1, offset: 0.78 },
              { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
            ],
            {
              duration: 680,
              delay: index * 95,
              easing: entranceEasing,
            },
          ),
        );
      });
      return;
    }

    if (mode === 'signature') {
      blades.forEach((blade, index) => {
        const len = Math.max(40, blade.getTotalLength());
        blade.style.stroke = '#fdda0d';
        blade.style.strokeWidth = '1.6';
        blade.style.strokeDasharray = `${len}`;

        trackAnimation(
          symbolAnimations,
          blade.animate(
            [
              {
                strokeDashoffset: `${len}`,
                fillOpacity: 0,
                strokeOpacity: 1,
              },
              {
                strokeDashoffset: '0',
                fillOpacity: 0.1,
                strokeOpacity: 1,
                offset: 0.68,
              },
              {
                strokeDashoffset: '0',
                fillOpacity: 1,
                strokeOpacity: 0,
              },
            ],
            {
              duration: 1050,
              delay: index * 75,
              easing: standardEasing,
            },
          ),
        );
      });

      const lastAnim = symbolAnimations[symbolAnimations.length - 1];
      lastAnim?.finished
        .then(() => {
          blades.forEach((blade) => {
            blade.style.stroke = '';
            blade.style.strokeWidth = '';
            blade.style.strokeDasharray = '';
            blade.style.strokeDashoffset = '';
          });
        })
        .catch(() => {});
      return;
    }

    if (mode === 'precision') {
      syncGridState(true);
      if (blueprintGroup) {
        trackAnimation(
          symbolAnimations,
          blueprintGroup.animate(
            [
              { opacity: 0, transform: 'scale(0.92)' },
              { opacity: 0.88, transform: 'scale(1)', offset: 0.4 },
              { opacity: gridCheckbox?.checked ? 0.34 : 0.2, transform: 'scale(1)' },
            ],
            {
              duration: 920,
              easing: entranceEasing,
            },
          ),
        );
      }
      blades.forEach((blade, index) => {
        blade.style.stroke = '#fdda0d';
        blade.style.strokeWidth = '0.9';
        trackAnimation(
          symbolAnimations,
          blade.animate(
            [
              { fillOpacity: 0, strokeOpacity: 0.9, transform: 'scale(0.96)' },
              { fillOpacity: 0.15, strokeOpacity: 1, transform: 'scale(1)', offset: 0.55 },
              { fillOpacity: 1, strokeOpacity: 0, transform: 'scale(1)' },
            ],
            {
              duration: 840,
              delay: 120 + index * 70,
              easing: entranceEasing,
            },
          ),
        );
      });

      const lastAnim = symbolAnimations[symbolAnimations.length - 1];
      lastAnim?.finished
        .then(() => {
          blades.forEach((blade) => {
            blade.style.stroke = '';
            blade.style.strokeWidth = '';
          });
          syncGridState(false);
        })
        .catch(() => {});
      return;
    }

    if (mode === 'liquid') {
      const BLADE_DURATION = 1000;
      const STAGGER = 70;
      const total = BLADE_DURATION + STAGGER * (blades.length - 1);

      blades.forEach((blade, index) => {
        const [dx, dy] = LIQUID_VECTORS[index % LIQUID_VECTORS.length];
        trackAnimation(
          symbolAnimations,
          blade.animate(
            [
              { transform: `translate(${dx}px, ${dy}px) scale(0.42)`, opacity: 0 },
              { opacity: 1, offset: 0.18 },
              { transform: 'translate(0px, 0px) scale(1.04)', opacity: 1, offset: 0.72 },
              { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
            ],
            {
              duration: BLADE_DURATION,
              delay: index * STAGGER,
              easing: entranceEasing,
              fill: 'backwards',
            },
          ),
        );
      });

      // The goo strength follows a timeline of its own: drops travel as rounded
      // blobs and fuse with liquid bridges, then the blur resolves to 0 so the
      // gaps between blades reappear before the filter is removed (no snap).
      if (gooeyBlur) {
        const timeline = trackAnimation(
          symbolAnimations,
          new Animation(new KeyframeEffect(null, null, { duration: total })),
        );
        timeline.play();
        bladesGroup.style.filter = 'url(#mb-gooey-filter)';

        const tick = () => {
          if (timeline.playState === 'idle') return;
          const p = Math.min(1, Number(timeline.currentTime ?? 0) / total);
          gooeyBlur.setAttribute('stdDeviation', liquidBlurAt(p).toFixed(2));
          if (timeline.playState === 'finished') {
            bladesGroup.style.filter = 'none';
            gooeyBlur.setAttribute('stdDeviation', String(GOOEY_MAX_BLUR));
            return;
          }
          requestAnimationFrame(tick);
        };
        tick();
      }
      return;
    }

    // Spatial mode
    extrudeLayers.forEach((layer, idx) => {
      const factor = extrudeLayers.length - idx;
      const targetX = (1.1 * factor).toFixed(2);
      const targetY = (1.25 * factor).toFixed(2);
      trackAnimation(
        symbolAnimations,
        layer.animate(
          [
            { transform: 'translate(0px, 0px)', opacity: 0 },
            { transform: `translate(${targetX}px, ${targetY}px)`, opacity: 1 },
          ],
          {
            duration: 620,
            delay: idx * 35,
            easing: entranceEasing,
          },
        ),
      );
    });
    blades.forEach((blade, index) => {
      trackAnimation(
        symbolAnimations,
        blade.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.95)', opacity: 0.4 },
            { transform: 'translate(-1.2px, -1.2px) scale(1)', opacity: 1 },
          ],
          {
            duration: 620,
            delay: index * 45,
            easing: entranceEasing,
          },
        ),
      );
    });
  };

  // Pattern A: Structured inline SVG choreography (Ref. Dra. Luiza Moneta)
  const resetStructured = () => {
    structuredAnimations = stopPool(structuredAnimations);
    if (!inlineSvg) return;
    inlineSvg.querySelectorAll<SVGElement>('path, polygon, rect, g').forEach((el) => {
      el.style.transform = '';
      el.style.opacity = '';
    });
  };

  // `scrub`: build the animations for the timeline slider. Scrubbing is driven by the user,
  // so it runs even with reduced motion (nothing plays on its own).
  const playStructured = ({ scrub = false } = {}) => {
    resetStructured();
    if (!inlineSvg) return;

    if (reducedMotion.matches && !scrub) {
      if (patternsStatusEl) {
        patternsStatusEl.textContent =
          'Padrão estruturado (inline): movimento reduzido ativo, logotipo exibido imediatamente.';
      }
      return;
    }

    const isotypePaths = Array.from(
      inlineSvg.querySelectorAll<SVGPathElement>('#mb-inline-isotype path'),
    );
    const wordmarkItems = Array.from(
      inlineSvg.querySelectorAll<SVGElement>('#mb-inline-wordmark > *'),
    );
    const devPaths = Array.from(inlineSvg.querySelectorAll<SVGPathElement>('#mb-inline-dev path'));

    isotypePaths.forEach((path, index) => {
      const [dx, dy] = ASSEMBLY_VECTORS[index % ASSEMBLY_VECTORS.length];
      const anim = path.animate(
        [
          { transform: `translate(${dx * 0.65}px, ${dy * 0.65}px) scale(0.85)`, opacity: 0 },
          { transform: 'translate(0px, 0px) scale(1.04)', opacity: 1, offset: 0.78 },
          { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        ],
        { duration: 540, delay: index * 70, easing: entranceEasing, fill: 'backwards' },
      );
      anim.finished.catch(() => {});
      structuredAnimations.push(anim);
    });

    wordmarkItems.forEach((item, index) => {
      const anim = item.animate(
        [
          { transform: 'translateY(10px) scale(0.92)', opacity: 0 },
          { transform: 'translateY(0px) scale(1)', opacity: 1 },
        ],
        {
          duration: 460,
          delay: 180 + index * 38,
          easing: entranceEasing,
          fill: 'backwards',
        },
      );
      anim.finished.catch(() => {});
      structuredAnimations.push(anim);
    });

    devPaths.forEach((path, index) => {
      const anim = path.animate(
        [
          { transform: 'scale(0.82)', opacity: 0 },
          { transform: 'scale(1.06)', opacity: 1, offset: 0.75 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        {
          duration: 440,
          delay: 520 + index * 55,
          easing: entranceEasing,
          fill: 'backwards',
        },
      );
      anim.finished.catch(() => {});
      structuredAnimations.push(anim);
    });

    const lastAnim = structuredAnimations[structuredAnimations.length - 1];
    lastAnim?.finished
      .then(() => {
        structuredAnimations.forEach((anim) => anim.cancel());
        structuredAnimations = [];
      })
      .catch(() => {});

    if (patternsStatusEl) {
      patternsStatusEl.textContent =
        'Vetorial estruturado: #isotype, #wordmark e #dev coreografados em timeline com stagger.';
    }
  };

  // Pattern B: Cinematic layered reveal on intact external SVG (Ref. Bravo Equipamentos)
  const resetCinematic = () => {
    cinematicAnimations = stopPool(cinematicAnimations);
    if (bravoMask) bravoMask.style.clipPath = 'none';
    if (bravoShimmer) {
      bravoShimmer.style.opacity = '0';
      bravoShimmer.style.transform = '';
    }
    if (bravoLine) bravoLine.style.transform = 'scaleX(1)';
  };

  const playCinematic = ({ scrub = false } = {}) => {
    resetCinematic();
    if (!bravoWrap || !bravoMask || !bravoShimmer || !bravoLine) return;

    if (reducedMotion.matches && !scrub) {
      if (patternsStatusEl) {
        patternsStatusEl.textContent =
          'Revelação em camadas: movimento reduzido ativo, marca exibida sem ocultação por máscara.';
      }
      return;
    }

    const maskAnim = bravoMask.animate(
      [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }],
      { duration: 1100, easing: entranceEasing, fill: 'backwards' },
    );
    const shimmerAnim = bravoShimmer.animate(
      [
        { opacity: 0, transform: 'translateX(-130%) skewX(-22deg)' },
        { opacity: 0.95, transform: 'translateX(-10%) skewX(-22deg)', offset: 0.35 },
        { opacity: 0.95, transform: 'translateX(120%) skewX(-22deg)', offset: 0.75 },
        { opacity: 0, transform: 'translateX(230%) skewX(-22deg)' },
      ],
      { duration: 600, delay: 560, easing: standardEasing, fill: 'both' },
    );
    const lineAnim = bravoLine.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: 450,
      delay: 820,
      easing: entranceEasing,
      fill: 'backwards',
    });

    for (const anim of [maskAnim, shimmerAnim, lineAnim]) {
      anim.finished.catch(() => {});
      cinematicAnimations.push(anim);
    }

    lineAnim.finished
      .then(() => {
        resetCinematic();
      })
      .catch(() => {});

    if (patternsStatusEl) {
      patternsStatusEl.textContent =
        'Revelação cinematográfica: mask wipe (1,10 s) + golden shimmer (0,60 s) + linha dourada (0,45 s).';
    }
  };

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mbMode as SymbolMode | undefined;
      if (!mode || !(mode in MODE_INFO)) return;
      playSymbol(mode);
    });
  }

  playBtn?.addEventListener('click', () => playSymbol(currentMode));
  speedSelect?.addEventListener('change', () => {
    const rate = getPlaybackRate();
    symbolAnimations.forEach((anim) => {
      anim.playbackRate = rate;
    });
    if (symbolAnimations.length === 0) playSymbol(currentMode);
  });
  gridCheckbox?.addEventListener('change', () => syncGridState(false));

  stage.addEventListener('pointermove', (event) => {
    if (currentMode !== 'spatial' || reducedMotion.matches) return;
    const rect = stage.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((event.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    applyExtrudeOffsets(-nx * 1.4, -ny * 1.4);
  });

  stage.addEventListener('pointerleave', () => {
    if (currentMode === 'spatial') {
      applyExtrudeOffsets(1.1, 1.25);
    }
  });

  // Pattern C: self-contained animated SVG. Its CSS lives inside the file, so the only control
  // is a restart: a new URL makes the browser instantiate the image (and its animation) again.
  let standaloneRuns = 0;
  const playStandalone = () => {
    if (!standaloneImg) return;
    standaloneRuns += 1;
    const base = standaloneImg.src.split('?')[0];
    standaloneImg.src = `${base}?replay=${standaloneRuns}`;
    if (patternsStatusEl) {
      patternsStatusEl.textContent = reducedMotion.matches
        ? 'SVG autocontido: o próprio arquivo detectou movimento reduzido e mostra a marca pronta.'
        : 'SVG autocontido: animação em CSS dentro do arquivo, carregado como <img>, sem JavaScript.';
    }
  };

  // ---------- Timeline slider for patterns 1 and 2 ----------
  const patternAnimations = () => [...structuredAnimations, ...cinematicAnimations];
  const endTime = () =>
    Math.max(
      1,
      ...patternAnimations().map((anim) => Number(anim.effect?.getComputedTiming().endTime ?? 0)),
    );
  const formatSeconds = (ms: number) => `${(ms / 1000).toFixed(2).replace('.', ',')} s`;
  let scrubbing = false;
  let syncFrame = 0;

  const setScrubValue = (time: number, total: number) => {
    if (!scrubInput) return;
    const ratio = Math.min(1, Math.max(0, time / total));
    scrubInput.value = String(Math.round(ratio * 1000));
    scrubInput.setAttribute(
      'aria-valuetext',
      ratio >= 1 ? 'Fim da animação' : `${formatSeconds(time)} de ${formatSeconds(total)}`,
    );
  };

  // While patterns play on their own, the slider follows them.
  const followPlayback = () => {
    cancelAnimationFrame(syncFrame);
    const total = endTime();
    const tick = () => {
      const running = patternAnimations().filter((anim) => anim.playState === 'running');
      if (scrubbing || running.length === 0) {
        if (!scrubbing) setScrubValue(total, total);
        return;
      }
      setScrubValue(Math.max(...running.map((anim) => Number(anim.currentTime ?? 0))), total);
      syncFrame = requestAnimationFrame(tick);
    };
    tick();
  };

  const startPlayback = (...players: Array<() => void>) => {
    scrubbing = false;
    players.forEach((play) => play());
    followPlayback();
  };

  scrubInput?.addEventListener('input', () => {
    if (!scrubbing || patternAnimations().length === 0) {
      cancelAnimationFrame(syncFrame);
      playStructured({ scrub: true });
      playCinematic({ scrub: true });
      scrubbing = true;
    }
    const total = endTime();
    const time = (Number(scrubInput.value) / 1000) * total;
    for (const anim of patternAnimations()) {
      anim.pause();
      anim.currentTime = time;
    }
    setScrubValue(time, total);
    if (patternsStatusEl && time === 0) {
      patternsStatusEl.textContent =
        'Linha do tempo: padrões 1 e 2 pausados. Use as setas para avançar quadro a quadro.';
    }
  });

  playStructuredBtn?.addEventListener('click', () => startPlayback(playStructured));
  playCinematicBtn?.addEventListener('click', () => startPlayback(playCinematic));
  playStandaloneBtn?.addEventListener('click', playStandalone);
  playAllBtn?.addEventListener('click', () => {
    startPlayback(playStructured, playCinematic);
    playStandalone();
    if (patternsStatusEl) {
      patternsStatusEl.textContent = reducedMotion.matches
        ? 'Movimento reduzido ativo: os três padrões mostram a marca pronta. A linha do tempo continua disponível.'
        : 'Os três padrões em sincronia: estruturado, camadas e SVG autocontido.';
    }
  });

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      resetSymbolStage();
      resetStructured();
      resetCinematic();
      scrubbing = false;
      setScrubValue(1, 1);
    }
    updateSymbolUI();
  });

  resetSymbolStage();
  updateSymbolUI();
}
