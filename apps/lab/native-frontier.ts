// Fronteira experimental: support badges plus the few interactions CSS cannot do alone.
// Every demo is styled entirely in native-frontier.css; this module only detects and wires.

const supports = (property: string, value: string) => CSS.supports(property, value);

const FEATURE_TESTS: Record<string, () => boolean> = {
  'scroll-state': () => supports('container-type', 'scroll-state'),
  'light-dark': () => supports('color', 'light-dark(red, blue)'),
  scope: () => 'CSSScopeRule' in window,
  'field-sizing': () => supports('field-sizing', 'content'),
  'timeline-scope': () => supports('timeline-scope', '--a'),
  'vt-class': () => 'startViewTransition' in document && supports('view-transition-class', 'a'),
  carousel: () => CSS.supports('selector(::scroll-marker)'),
  'anchor-size': () => supports('width', 'anchor-size(width)'),
  'style-queries': () => false, // replaced by a rendered probe in mountBadges
  'user-invalid': () => CSS.supports('selector(:user-invalid)'),
  if: () => supports('padding', 'if(style(--x: y): 1px; else: 2px)'),
  attr: () => supports('color', 'attr(data-x type(<color>), red)'),
  function: () => 'CSSFunctionRule' in window,
  'text-box': () => supports('text-box', 'trim-both cap alphabetic'),
  'initial-letter': () => supports('initial-letter', '3'),
  shape: () => supports('clip-path', 'shape(from 0 0, line to 100% 0)'),
  'corner-shape': () => supports('corner-shape', 'squircle'),
  'reading-flow': () => supports('reading-flow', 'grid-order'),
  'contrast-color': () => supports('color', 'contrast-color(red)'),
  'content-visibility': () => supports('content-visibility', 'auto'),
  property: () => 'registerProperty' in CSS,
  preferences: () =>
    matchMedia('(prefers-reduced-transparency: no-preference)').media !== 'not all',
};

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function styleQueriesWork(root: HTMLElement) {
  const probe = root.querySelector<HTMLElement>('.nx-themes span');
  return !!probe && getComputedStyle(probe).borderTopStyle === 'solid';
}

function mountBadges(root: HTMLElement) {
  let supported = 0;
  const cards = Array.from(root.querySelectorAll<HTMLElement>('[data-nx]'));
  for (const card of cards) {
    const key = card.dataset.nx ?? '';
    const ok = key === 'style-queries' ? styleQueriesWork(root) : !!FEATURE_TESTS[key]?.();
    if (ok) supported += 1;
    const badge = card.querySelector<HTMLElement>('[data-nx-badge]');
    if (!badge) continue;
    badge.dataset.state = ok ? 'yes' : 'no';
    badge.textContent = ok ? 'Suportado' : 'Sem suporte: alternativa';
  }
  const summary = root.querySelector('#nx-summary');
  if (summary) {
    summary.textContent =
      supported === cards.length
        ? `Todos os ${cards.length} recursos funcionam neste navegador.`
        : `${supported} de ${cards.length} recursos funcionam neste navegador. Os demais mostram a alternativa estática.`;
  }
}

function mountShuffle(root: HTMLElement) {
  const button = root.querySelector<HTMLButtonElement>('#nx-shuffle');
  const list = root.querySelector<HTMLElement>('.nx-chips');
  if (!button || !list) return;
  const chips = Array.from(list.children) as HTMLElement[];

  const reorder = () => {
    const items = Array.from(list.children);
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j]!, items[i]!];
    }
    list.append(...items);
  };

  button.disabled = false;
  button.addEventListener('click', () => {
    if (reducedMotion.matches || !('startViewTransition' in document)) {
      reorder();
      return;
    }
    // Unique names only for the length of the transition, so cross-page transitions ignore them.
    chips.forEach((chip, i) => (chip.style.viewTransitionName = `nx-chip-${i}`));
    const transition =
      'types' in ViewTransition.prototype
        ? document.startViewTransition({ update: reorder, types: ['nx-shuffle'] })
        : document.startViewTransition(reorder);
    transition.ready.catch(() => {}); // skipped transitions still reorder
    void transition.finished.finally(() => {
      chips.forEach((chip) => (chip.style.viewTransitionName = ''));
    });
  });
}

function mountRanges(root: HTMLElement) {
  const fnWidth = root.querySelector<HTMLInputElement>('#nx-fn-width');
  const fnFrame = root.querySelector<HTMLElement>('.nx-fn');
  if (fnWidth && fnFrame) {
    const sync = () => {
      fnFrame.style.setProperty('--nx-fn-width', fnWidth.value);
      fnWidth.setAttribute('aria-valuetext', `${fnWidth.value}% da largura`);
    };
    fnWidth.addEventListener('input', sync);
    sync();
  }

  const contrast = root.querySelector<HTMLInputElement>('#nx-contrast-l');
  const swatch = root.querySelector<HTMLElement>('#nx-contrast');
  if (contrast && swatch) {
    const sync = () => {
      swatch.style.setProperty('--nx-l', contrast.value);
      const text = getComputedStyle(swatch).color;
      const tone = /^rgb\(0, 0, 0|oklch\(0 |^color\(srgb 0 0 0/.test(text) ? 'preto' : 'branco';
      contrast.setAttribute(
        'aria-valuetext',
        `Luminosidade ${Math.round(Number(contrast.value) * 100)}%, texto ${tone}`,
      );
    };
    contrast.addEventListener('input', sync);
    sync();
  }
}

function mountValidation(root: HTMLElement) {
  const input = root.querySelector<HTMLInputElement>('#nx-email');
  if (!input) return;
  const sync = () => {
    let invalid = false;
    try {
      invalid = input.matches(':user-invalid');
    } catch {
      invalid = false;
    }
    if (invalid) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  };
  input.addEventListener('blur', sync);
  input.addEventListener('input', sync);
}

function mountReadingFlow(root: HTMLElement) {
  const flow = root.querySelector<HTMLElement>('.nx-flow');
  const readout = root.querySelector<HTMLElement>('#nx-flow-readout');
  if (!flow || !readout) return;
  const buttons = Array.from(flow.querySelectorAll<HTMLButtonElement>('button'));
  flow.addEventListener('focusin', (event) => {
    const target = event.target as HTMLElement;
    const step = target.dataset.step;
    if (!step) return;
    const visual = buttons
      .slice()
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
      .indexOf(target as HTMLButtonElement);
    readout.textContent = `Foco no botão ${step}, na posição visual ${visual + 1} de ${buttons.length}.`;
  });
}

function mountContentVisibility(root: HTMLElement) {
  const list = root.querySelector<HTMLOListElement>('#nx-cv');
  const toggle = root.querySelector<HTMLInputElement>('#nx-cv-toggle');
  const measure = root.querySelector<HTMLButtonElement>('#nx-cv-measure');
  const readout = root.querySelector<HTMLElement>('#nx-cv-readout');
  if (!list || !toggle || !measure || !readout) return;

  const words = ['Token', 'Componente', 'Padrão', 'Variação', 'Estado', 'Camada'];
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 600; i += 1) {
    const li = document.createElement('li');
    li.textContent = `${words[i % words.length]} ${String(i + 1).padStart(3, '0')}`;
    fragment.append(li);
  }
  list.append(fragment);

  const apply = () => {
    if (toggle.checked) list.dataset.cv = '';
    else delete list.dataset.cv;
  };
  toggle.addEventListener('change', apply);
  apply();

  measure.disabled = false;
  measure.addEventListener('click', () => {
    // Force a full relayout of the list by nudging its width, and time it.
    const start = performance.now();
    for (let i = 0; i < 5; i += 1) {
      list.style.inlineSize = `calc(100% - ${(i % 2) + 1}px)`;
      void list.scrollHeight;
    }
    list.style.inlineSize = '';
    const ms = (performance.now() - start) / 5;
    readout.textContent = `${toggle.checked ? 'Com' : 'Sem'} content-visibility: ${ms.toFixed(2)} ms por layout (600 itens).`;
  });
}

function mountRing(root: HTMLElement) {
  const ring = root.querySelector<HTMLButtonElement>('#nx-ring');
  if (!ring) return;
  let turns = 0;
  ring.addEventListener('click', () => {
    turns += 1;
    ring.style.setProperty('--nx-angle', `${turns * 360}deg`);
    ring.toggleAttribute('data-turns', turns % 2 === 1);
  });
}

function mountPreferences(root: HTMLElement) {
  const rows: Array<[string, string, [string, string]]> = [
    ['.nx-prefs__contrast', '(prefers-contrast: more)', ['Mais contraste', 'Padrão']],
    ['.nx-prefs__transparency', '(prefers-reduced-transparency: reduce)', ['Reduzida', 'Padrão']],
    ['.nx-prefs__motion', '(prefers-reduced-motion: reduce)', ['Reduzido', 'Padrão']],
  ];
  for (const [selector, query, [on, off]] of rows) {
    const cell = root.querySelector<HTMLElement>(selector);
    if (!cell) continue;
    const mq = matchMedia(query);
    const sync = () =>
      (cell.textContent = mq.media === 'not all' ? 'Não detectável' : mq.matches ? on : off);
    mq.addEventListener('change', sync);
    sync();
  }
}

export function mountNativeFrontier(section: HTMLElement) {
  const root = section.querySelector<HTMLElement>('#native-frontier');
  if (!root) return;
  mountShuffle(root);
  mountRanges(root);
  mountValidation(root);
  mountReadingFlow(root);
  mountContentVisibility(root);
  mountRing(root);
  mountPreferences(root);
  mountBadges(root);
}
