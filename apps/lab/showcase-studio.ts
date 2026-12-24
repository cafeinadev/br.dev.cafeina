import { publicHref } from './navigation';
import bravoDetailUrl from './media/industrial/bravo-detail.webp';
import megaDetailUrl from './media/industrial/mega-detail.webp';
// Capas OG com hash no nome (#123), geradas por npm run og:export.
import covers from './og-covers.json';

interface CaseDetail {
  id: string;
  index: number;
  kicker: string;
  title: string;
  desc: string;
  primaryAlt: string;
  detailSrc: string;
  detailAlt: string;
  direction: string;
  stack: string;
  metric: string;
  href: string;
}

const CASES: Record<string, CaseDetail> = {
  'luz-de-estudio': {
    id: 'luz-de-estudio',
    index: 0,
    kicker: '01 · Produto & Cinematografia',
    title: 'Luz de estúdio',
    desc: 'Produção multimodelo combinando fotografia inicial, plano de detalhe 3:2 no encontro do vidro âmbar com metal grafite e clipe 720p controlado por interseção.',
    primaryAlt: 'Luminária Luz de estúdio em ambiente escuro',
    detailSrc: '/brand/portfolio/luz-de-estudio-detalhe-528.webp',
    detailAlt: 'Detalhe em três quartos do vidro âmbar sobre base cilíndrica grafite',
    direction: 'Vidro âmbar translúcido e base cilíndrica grafite sob luz lateral quente',
    stack: 'Multi-model Imaging · WebGL2 · Native Video',
    metric: 'WebP < 95 KB · Vídeo sob demanda (0 B iniciais)',
    href: '/lab/film/#cinematography-studio',
  },
  'bravo-equipamentos': {
    id: 'bravo-equipamentos',
    index: 1,
    kicker: '02 · Setor Industrial B2B',
    title: 'Bravo Equipamentos',
    desc: 'Identidade de alta confiança para locação de módulos habitacionais ISO 20′, unindo malha blueprint, revelação geométrica em máscara chanfrada e CTAs comerciais diretos.',
    primaryAlt: 'Módulo habitacional em contêiner ISO da Bravo Equipamentos',
    detailSrc: bravoDetailUrl,
    detailAlt: 'Acabamento construtivo e estrutura do módulo Bravo Equipamentos',
    direction: 'Engineering Blueprint · Máscaras chanfradas de aço',
    stack: 'Barlow Condensed OFL · WAAPI Reveal · Native Dialog',
    metric: 'Conversão direta via WhatsApp e briefing técnico',
    href: '/lab/branding/#industrial-pilot',
  },
  'mega-equipamentos': {
    id: 'mega-equipamentos',
    index: 2,
    kicker: '03 · Energia & Engenharia',
    title: 'Mega Equipamentos',
    desc: 'Apresentação de força industrial para geradores de 5 kVA com alternância entre plano geral de obra e detalhe construtivo, preservando leitura sob movimento reduzido.',
    primaryAlt: 'Gerador industrial Mega Equipamentos de 5 kVA em operação',
    detailSrc: megaDetailUrl,
    detailAlt: 'Painel e detalhe mecânico do gerador Mega Equipamentos',
    direction: 'Energia contínua · Alto contraste grafite e amarelo',
    stack: 'CSS Grid · clip-path geométrico · Imagens WebP',
    metric: '100% operacional com JavaScript desligado',
    href: '/lab/branding/#industrial-pilot',
  },
  // Cases 04–08: detalhes por URL pública (sem import), para não criar chunk compartilhado.
  'commerce-studio': {
    id: 'commerce-studio',
    index: 3,
    kicker: '04 · Commerce B2B',
    title: 'Commerce Studio',
    desc: 'Configurador de escopo e cotação sem backend, simulador de ROI a partir de LCP, TTFB e Slow 4G e tabelas comparativas acessíveis para vender serviço técnico.',
    primaryAlt: 'Configurador de escopo do Commerce Studio com cotação em tempo real',
    detailSrc: `/brand/og/${covers['lab-commerce']}`,
    detailAlt: 'Peça de compartilhamento do Commerce Studio gerada pelo Creative Automation',
    direction: 'Grafite e âmbar com dados em tabular-nums',
    stack: 'Formulários nativos · SVG acessível · Dialog',
    metric: 'Cotação instantânea sem servidor',
    href: '/lab/commerce/#scope-configurator',
  },
  'vfx-bench': {
    id: 'vfx-bench',
    index: 4,
    kicker: '05 · GPU & Shaders',
    title: 'VFX Bench',
    desc: 'Liquid Amber FBM, vidro canelado, Bayer 8×8 e halo cromático em WGSL no WebGPU e em GLSL no WebGL2, comparados lado a lado com fallback estático.',
    primaryAlt: 'Anéis âmbar procedurais renderizados na GPU',
    detailSrc: `/brand/og/${covers['lab-vfx']}`,
    detailAlt: 'Peça de compartilhamento do VFX Bench gerada pelo Creative Automation',
    direction: 'Luz âmbar procedural sobre grafite profundo',
    stack: 'WebGPU · WGSL · WebGL2 · GLSL',
    metric: '4 shaders · PNG 1920×1080 nos dois backends',
    href: '/lab/vfx/#vfx-bench',
  },
  'generative-art': {
    id: 'generative-art',
    index: 5,
    kicker: '06 · Creative Coding',
    title: 'Arte generativa',
    desc: 'Campo de partículas por semente reproduzível, com exportação em SVG e PNG e quadro congelado em prefers-reduced-motion.',
    primaryAlt: 'Campo de partículas âmbar gerado por algoritmo',
    detailSrc: `/brand/og/${covers['lab']}`,
    detailAlt: 'Peça de compartilhamento do Creative Lab gerada pelo Creative Automation',
    direction: 'Braços espirais em âmbar sobre fundo profundo',
    stack: 'Canvas 2D · SVG · Semente determinística',
    metric: 'Mesma semente, mesmo quadro',
    href: '/lab/#creative-coding',
  },
  'creative-automation': {
    id: 'creative-automation',
    index: 6,
    kicker: '07 · Automação de campanhas',
    title: 'Creative Automation',
    desc: 'Kit de peças por formato gerado a partir dos tokens da marca; as imagens de compartilhamento das 15 páginas do site saem deste estúdio via npm run og:export.',
    primaryAlt: 'Peça de campanha 1200 × 630 gerada pelo Creative Automation',
    detailSrc: `/brand/og/${covers['lab-automation']}`,
    detailAlt: 'Outra peça 1200 × 630 da mesma campanha automatizada',
    direction: 'Templates editorial, spotlight e kinetic',
    stack: 'Tokens DTCG · Playwright · JPEG 1200×630',
    metric: '15 peças geradas e verificadas no build',
    href: '/lab/automation/',
  },
  'real-estate': {
    id: 'real-estate',
    index: 7,
    kicker: '08 · Vertical imobiliária',
    title: 'Real Estate',
    desc: 'Catálogo fictício de Pernambuco com filtros e contagem sem JavaScript, ficha de lançamento com quatro plantas, maquete 3D montada das medidas da planta, narrativa de rolagem só em CSS e estudo de sol nas varandas por hora e data.',
    primaryAlt:
      'Prédio residencial fictício de seis andares com varandas ao sol, coqueiros e piscina, renderizado no Blender',
    detailSrc: `/brand/og/${covers['lab-real-estate']}`,
    detailAlt: 'Peça de compartilhamento da rota Real Estate gerada pelo Creative Automation',
    direction: 'Litoral sul: areia, verde e o amarelo da marca no sol das varandas',
    stack: ':has() · Blender + Three.js · animation-timeline',
    metric: 'Busca e plantas funcionam com JavaScript desligado',
    href: '/lab/real-estate/#real-estate-search',
  },
};

const CURTAIN_KEYFRAMES: Record<string, Keyframe[]> = {
  chamfer: [
    { opacity: 1, clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)' },
    { opacity: 0.92, clipPath: 'polygon(18% 0, 100% 0, 84% 100%, 0 100%)' },
    { opacity: 0, clipPath: 'polygon(100% 0, 100% 0, 100% 100%, 100% 100%)' },
  ],
  iris: [
    { opacity: 1, clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)' },
    { opacity: 0.88, clipPath: 'polygon(15% 15%, 85% 15%, 85% 85%, 15% 85%)' },
    { opacity: 0, clipPath: 'polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)' },
  ],
  blades: [
    { opacity: 1, clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)' },
    { opacity: 0.9, clipPath: 'polygon(0 38%, 100% 22%, 100% 78%, 0 62%)' },
    { opacity: 0, clipPath: 'polygon(0 50%, 100% 50%, 100% 50%, 0 50%)' },
  ],
};

function mountHero(doc: Document, reducedMotion: MediaQueryList): void {
  const stage = doc.querySelector<HTMLElement>('#sr-stage');
  const curtain = doc.querySelector<HTMLElement>('[data-sr-curtain]');
  const modeSelect = doc.querySelector<HTMLSelectElement>('#sr-curtain-mode');
  const angleInput = doc.querySelector<HTMLInputElement>('#sr-spot-angle');
  const spreadInput = doc.querySelector<HTMLInputElement>('#sr-spot-spread');
  const replayBtn = doc.querySelector<HTMLButtonElement>('#sr-replay');
  const status = doc.querySelector<HTMLElement>('#sr-status');
  if (!stage || !curtain) return;

  let activeAnim: Animation | null = null;
  let pointerRaf = 0;

  const playCurtain = (reason: string) => {
    activeAnim?.cancel();
    activeAnim = null;
    if (reducedMotion.matches) {
      curtain.style.opacity = '0';
      if (status) status.textContent = 'Movimento reduzido ativo: quadro editorial estático.';
      return;
    }
    const mode = modeSelect?.value ?? 'chamfer';
    const frames = CURTAIN_KEYFRAMES[mode] ?? CURTAIN_KEYFRAMES.chamfer;
    activeAnim = curtain.animate(frames, {
      duration: 680,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      fill: 'none',
    });
    if (status) {
      status.textContent = `Abertura ${mode} reproduzida em 60 fps (${reason}).`;
    }
  };

  const syncSpotlight = () => {
    if (angleInput) {
      stage.style.setProperty('--sr-spot-angle', `${angleInput.value}deg`);
      angleInput.setAttribute('aria-valuetext', `${angleInput.value} graus`);
    }
    if (spreadInput) {
      stage.style.setProperty('--sr-spot-spread', `${spreadInput.value}%`);
      spreadInput.setAttribute('aria-valuetext', `${spreadInput.value}%`);
    }
  };

  stage.addEventListener('pointermove', (e) => {
    if (reducedMotion.matches || pointerRaf) return;
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = 0;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = Math.min(92, Math.max(8, ((e.clientX - rect.left) / rect.width) * 100));
      const y = Math.min(92, Math.max(8, ((e.clientY - rect.top) / rect.height) * 100));
      stage.style.setProperty('--sr-spot-x', `${x.toFixed(1)}%`);
      stage.style.setProperty('--sr-spot-y', `${y.toFixed(1)}%`);
    });
  });

  angleInput?.addEventListener('input', syncSpotlight);
  spreadInput?.addEventListener('input', syncSpotlight);
  modeSelect?.addEventListener('change', () => playCurtain('troca de cortina'));
  replayBtn?.addEventListener('click', () => playCurtain('replay manual'));

  const syncMotionPolicy = () => {
    if (replayBtn) replayBtn.disabled = reducedMotion.matches;
    if (reducedMotion.matches) {
      activeAnim?.cancel();
      activeAnim = null;
      curtain.style.opacity = '0';
      if (status) status.textContent = 'Movimento reduzido ativo: quadro editorial estático.';
    }
  };

  reducedMotion.addEventListener('change', syncMotionPolicy);
  syncSpotlight();
  syncMotionPolicy();
  if (!reducedMotion.matches) playCurtain('entrada');
}

function mountEditorialReel(doc: Document, reducedMotion: MediaQueryList): void {
  const shell = doc.querySelector<HTMLElement>('#reel-shell');
  const viewport = doc.querySelector<HTMLElement>('#reel-viewport');
  const track = doc.querySelector<HTMLElement>('#reel-track');
  const jumps = Array.from(doc.querySelectorAll<HTMLButtonElement>('[data-reel-jump]'));
  const cards = Array.from(doc.querySelectorAll<HTMLElement>('.reel-card'));
  const transitionSelect = doc.querySelector<HTMLSelectElement>('#reel-transition-mode');
  const statusEl = doc.querySelector<HTMLElement>('#reel-status');
  const dialog = doc.querySelector<HTMLDialogElement>('#case-theater');
  const panel = doc.querySelector<HTMLElement>('#case-theater-panel');
  const closeBtn = doc.querySelector<HTMLButtonElement>('#case-theater-close');
  if (!shell || !viewport || !track || cards.length === 0 || !dialog || !panel) return;

  let maxShift = 0;
  let scrollRaf = 0;
  let activeCaseId = 'luz-de-estudio';
  let activeTrigger: HTMLElement | null = null;

  const setActiveJump = (index: number) => {
    jumps.forEach((btn, i) => {
      if (i === index) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    const detail = Object.values(CASES)[index];
    if (detail && statusEl) {
      statusEl.textContent = `${String(index + 1).padStart(2, '0')} / ${String(cards.length).padStart(2, '0')} · ${detail.title}`;
    }
  };

  const updateScrollProgress = () => {
    scrollRaf = 0;
    if (shell.dataset.pinned !== 'true' || maxShift <= 0) {
      shell.style.setProperty('--reel-progress', '0');
      return;
    }
    const rect = shell.getBoundingClientRect();
    const totalScrollable = Math.max(1, shell.offsetHeight - window.innerHeight);
    const traveled = Math.min(totalScrollable, Math.max(0, -rect.top));
    const progress = traveled / totalScrollable;
    shell.style.setProperty('--reel-progress', progress.toFixed(4));
    const nearest = Math.min(
      cards.length - 1,
      Math.max(0, Math.round(progress * (cards.length - 1))),
    );
    setActiveJump(nearest);
  };

  const layoutPinnedRail = () => {
    if (reducedMotion.matches || window.innerWidth < 760) {
      shell.dataset.pinned = 'false';
      maxShift = 0;
      shell.style.setProperty('--reel-max-shift', '0px');
      shell.style.setProperty('--reel-progress', '0');
      return;
    }
    shell.dataset.pinned = 'true';
    maxShift = Math.max(0, track.scrollWidth - viewport.clientWidth);
    if (maxShift <= 24) {
      shell.dataset.pinned = 'false';
      maxShift = 0;
      return;
    }
    shell.style.setProperty('--reel-max-shift', `${maxShift}px`);
    shell.style.setProperty('--reel-travel', `${Math.max(480, maxShift)}px`);
    updateScrollProgress();
  };

  const scrollToCardIndex = (index: number) => {
    const clamped = Math.min(cards.length - 1, Math.max(0, index));
    setActiveJump(clamped);
    if (shell.dataset.pinned === 'true') {
      const shellTop = shell.getBoundingClientRect().top + window.scrollY;
      const travel = Math.max(1, shell.offsetHeight - window.innerHeight);
      const targetProgress = cards.length > 1 ? clamped / (cards.length - 1) : 0;
      viewport.scrollLeft = 0;
      window.scrollTo({
        top: shellTop + travel * targetProgress,
        behavior: reducedMotion.matches ? 'instant' : 'smooth',
      });
    } else {
      cards[clamped]?.scrollIntoView({
        block: 'nearest',
        behavior: reducedMotion.matches ? 'instant' : 'smooth',
      });
    }
  };

  jumps.forEach((btn) => {
    btn.addEventListener('click', () => {
      scrollToCardIndex(Number(btn.dataset.reelJump ?? 0));
    });
  });

  let pointerFocus = false;
  doc.addEventListener(
    'pointerdown',
    () => {
      pointerFocus = true;
    },
    true,
  );
  doc.addEventListener(
    'keydown',
    () => {
      pointerFocus = false;
    },
    true,
  );

  cards.forEach((card, index) => {
    card.addEventListener('focusin', () => {
      if (shell.dataset.pinned !== 'true' || pointerFocus) return;
      viewport.scrollLeft = 0;
      setActiveJump(index);
      const cardRect = card.getBoundingClientRect();
      const vpRect = viewport.getBoundingClientRect();
      if (cardRect.left >= vpRect.left - 4 && cardRect.right <= vpRect.right + 4) return;
      const targetProgress = cards.length > 1 ? index / (cards.length - 1) : 0;
      shell.style.setProperty('--reel-progress', targetProgress.toFixed(4));
    });
  });

  const populateDialog = (detail: CaseDetail, cardPrimarySrc?: string) => {
    const kicker = doc.querySelector<HTMLElement>('#case-theater-kicker');
    const title = doc.querySelector<HTMLElement>('#case-theater-title');
    const desc = doc.querySelector<HTMLElement>('#case-theater-desc');
    const primary = doc.querySelector<HTMLImageElement>('#case-theater-primary');
    const secondary = doc.querySelector<HTMLImageElement>('#case-theater-detail');
    const direction = doc.querySelector<HTMLElement>('#case-spec-direction');
    const stack = doc.querySelector<HTMLElement>('#case-spec-stack');
    const metric = doc.querySelector<HTMLElement>('#case-spec-metric');
    const link = doc.querySelector<HTMLAnchorElement>('#case-theater-link');

    if (kicker) kicker.textContent = detail.kicker;
    if (title) title.textContent = detail.title;
    if (desc) desc.textContent = detail.desc;
    if (primary) {
      if (cardPrimarySrc) primary.src = cardPrimarySrc;
      primary.alt = detail.primaryAlt;
    }
    if (secondary) {
      secondary.src = detail.detailSrc;
      secondary.alt = detail.detailAlt;
    }
    if (direction) direction.textContent = detail.direction;
    if (stack) stack.textContent = detail.stack;
    if (metric) metric.textContent = detail.metric;
    if (link) link.href = publicHref(detail.href);
  };

  const openCase = (caseId: string, trigger: HTMLElement | null) => {
    const detail = CASES[caseId];
    if (!detail) return;
    activeCaseId = caseId;
    activeTrigger = trigger;

    const originCard = doc.querySelector<HTMLElement>(`.reel-card[data-case-id="${caseId}"]`);
    const originMedia = originCard?.querySelector<HTMLElement>('.reel-card__media');
    const cardImg = originCard?.querySelector<HTMLImageElement>('img');
    const cardImgSrc = cardImg?.currentSrc || cardImg?.src;
    const originTitle = originCard?.querySelector<HTMLElement>('h3');
    const preferredMode = transitionSelect?.value ?? 'vt';
    const engineNote = doc.querySelector<HTMLElement>('#case-theater-engine-note');
    const dialogPrimary = doc.querySelector<HTMLElement>('#case-theater-primary');
    const dialogTitle = doc.querySelector<HTMLElement>('#case-theater-title');

    if (reducedMotion.matches) {
      populateDialog(detail, cardImgSrc);
      dialog.dataset.transitionEngine = 'instant';
      if (engineNote)
        engineNote.textContent = 'Motor ativo: abertura estática (movimento reduzido)';
      if (!dialog.open) dialog.showModal();
      closeBtn?.focus({ preventScroll: true });
      return;
    }

    if (preferredMode === 'vt' && 'startViewTransition' in doc) {
      if (originMedia) originMedia.style.viewTransitionName = 'case-hero-media';
      if (originTitle) originTitle.style.viewTransitionName = 'case-hero-title';
      dialog.dataset.transitionEngine = 'view-transition';
      if (engineNote) engineNote.textContent = 'Motor ativo: document.startViewTransition()';

      const vt = doc.startViewTransition(() => {
        if (originMedia) originMedia.style.viewTransitionName = '';
        if (originTitle) originTitle.style.viewTransitionName = '';
        if (dialogPrimary) dialogPrimary.style.viewTransitionName = 'case-hero-media';
        if (dialogTitle) dialogTitle.style.viewTransitionName = 'case-hero-title';
        populateDialog(detail, cardImgSrc);
        if (!dialog.open) dialog.showModal();
      });

      void vt.ready.catch(() => {});
      void vt.finished.finally(() => {
        if (originMedia) originMedia.style.viewTransitionName = '';
        if (originTitle) originTitle.style.viewTransitionName = '';
        if (dialogPrimary) dialogPrimary.style.viewTransitionName = '';
        if (dialogTitle) dialogTitle.style.viewTransitionName = '';
        closeBtn?.focus({ preventScroll: true });
      });
      return;
    }

    // Fallback FLIP com Web Animations API
    const firstRect = (originMedia ?? originCard)?.getBoundingClientRect();
    populateDialog(detail, cardImgSrc);
    dialog.dataset.transitionEngine = 'flip';
    if (engineNote) engineNote.textContent = 'Motor ativo: fallback FLIP (WAAPI)';
    if (!dialog.open) dialog.showModal();
    closeBtn?.focus({ preventScroll: true });

    if (firstRect && firstRect.width > 0 && firstRect.height > 0) {
      const lastRect = panel.getBoundingClientRect();
      const dx = firstRect.left - lastRect.left;
      const dy = firstRect.top - lastRect.top;
      const sx = Math.max(0.25, firstRect.width / Math.max(1, lastRect.width));
      const sy = Math.max(0.25, firstRect.height / Math.max(1, lastRect.height));
      panel.style.transformOrigin = 'top left';
      panel.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.7 },
          { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
        ],
        { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }
  };

  const closeCase = () => {
    const returnTarget =
      activeTrigger && activeTrigger.isConnected
        ? activeTrigger
        : doc.querySelector<HTMLElement>(`[data-case-open="${activeCaseId}"]`);
    const originCard = doc.querySelector<HTMLElement>(`.reel-card[data-case-id="${activeCaseId}"]`);
    const originMedia = originCard?.querySelector<HTMLElement>('.reel-card__media');
    const dialogPrimary = doc.querySelector<HTMLElement>('#case-theater-primary');
    const mode = dialog.dataset.transitionEngine;

    const finishClose = () => {
      if (dialog.open) dialog.close();
      if (originMedia) originMedia.style.viewTransitionName = '';
      if (dialogPrimary) dialogPrimary.style.viewTransitionName = '';
      returnTarget?.focus({ preventScroll: true });
    };

    if (!reducedMotion.matches && mode === 'view-transition' && 'startViewTransition' in doc) {
      if (dialogPrimary) dialogPrimary.style.viewTransitionName = 'case-hero-media';
      const vt = doc.startViewTransition(() => {
        if (dialogPrimary) dialogPrimary.style.viewTransitionName = '';
        if (originMedia) originMedia.style.viewTransitionName = 'case-hero-media';
        if (dialog.open) dialog.close();
      });
      void vt.ready.catch(() => {});
      void vt.finished.finally(() => {
        if (originMedia) originMedia.style.viewTransitionName = '';
        returnTarget?.focus({ preventScroll: true });
      });
      return;
    }

    finishClose();
  };

  doc.querySelectorAll<HTMLButtonElement>('[data-case-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.caseOpen ?? '';
      openCase(id, btn);
    });
  });

  closeBtn?.addEventListener('click', closeCase);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeCase();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) closeCase();
  });

  window.addEventListener(
    'scroll',
    () => {
      if (!scrollRaf) scrollRaf = requestAnimationFrame(updateScrollProgress);
    },
    { passive: true },
  );

  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(layoutPinnedRail);
    ro.observe(viewport);
    ro.observe(track);
  }
  reducedMotion.addEventListener('change', layoutPinnedRail);
  layoutPinnedRail();
}

export function mountShowcase(doc: Document): void {
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  mountHero(doc, reducedMotion);
  mountEditorialReel(doc, reducedMotion);
}
