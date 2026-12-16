// Motion (#movimento): linear vs. chosen curve, curve graph, slow motion, frame trail and live code.
// Lazy-loaded by lab.ts; every value comes from the motion tokens in tokens.css.
import { readToken } from '../../src/shared/token-values';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const token = (name: string) => readToken(`--cd-motion-${name}`);
const SLOW_RATE = 0.25;
const TRAIL_STEPS = 10;
// Graph geometry (viewBox 0 0 100 100): time runs 5 → 95, progress 0 → 1 maps to y 85 → 15.
const GRAPH_X = 90;
const GRAPH_Y = 70;
const GSAP_EASE: Record<string, string> = {
  entrance: 'expo.out',
  standard: 'power2.inOut',
  accelerate: 'power2.in',
  spring: 'back.out(2.2)',
};

function durationMs(name: string) {
  const value = token(`duration-${name}`);
  const time = Number.parseFloat(value);
  return value.endsWith('ms') ? time : time * 1000;
}

// Samples any CSS easing (cubic-bezier or linear()) through the browser's own timing engine.
function easingSampler(curve: string): (t: number) => number {
  try {
    const effect = new KeyframeEffect(null, null, { duration: 1000, easing: curve, fill: 'both' });
    const probe = new Animation(effect, null);
    return (t) => {
      probe.currentTime = t * 1000;
      return effect.getComputedTiming().progress ?? t;
    };
  } catch {
    return (t) => t;
  }
}

const seconds = (ms: number) => String(Math.round(ms) / 1000);

export function mountMotion(section: HTMLElement) {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const duration = $<HTMLSelectElement>('#motion-duration');
  const easing = $<HTMLSelectElement>('#motion-easing');
  const intensity = $<HTMLSelectElement>('#motion-intensity');
  const controls = $<HTMLFieldSetElement>('#motion-controls');
  const slow = $<HTMLInputElement>('#motion-slow');
  const trail = $<HTMLInputElement>('#motion-trail');
  const play = $<HTMLButtonElement>('#motion-play');
  const status = $<HTMLElement>('#motion-status');
  const curvePath = $<SVGPathElement>('#motion-graph-curve');
  const graphTitle = $<SVGTitleElement>('#motion-graph-title');
  const dotX = $<SVGGElement>('.motion-graph__dot-x');
  const dotY = $<SVGCircleElement>('.motion-graph__dot-x circle');
  const dotLinear = $<SVGCircleElement>('.motion-graph__dot--linear');
  const codeOutput = $<HTMLElement>('#motion-code-output');
  const copy = $<HTMLButtonElement>('#motion-copy');
  const copyStatus = $<HTMLElement>('#motion-copy-status');
  const markers = Array.from(section.querySelectorAll<HTMLElement>('[data-motion]'));
  const trails = Array.from(section.querySelectorAll<HTMLElement>('[data-trail]'));
  if (
    !duration ||
    !easing ||
    !intensity ||
    !controls ||
    !slow ||
    !trail ||
    !play ||
    !status ||
    !curvePath ||
    !dotX ||
    !dotY ||
    !dotLinear ||
    !codeOutput
  ) {
    return;
  }

  const travel = Number(token('phase-travel'));
  const accent = Number(token('phase-accent'));
  const standard = token('easing-standard');
  const end = 'translateX(var(--motion-travel))';
  const graphEnd = { x: `translateX(${GRAPH_X}px)`, y: `translateY(-${GRAPH_Y}px)` };
  let animations: Animation[] = [];

  const label = (select: HTMLSelectElement) =>
    select.selectedOptions[0]?.dataset.label ?? select.selectedOptions[0]?.textContent ?? '';

  for (const option of duration.options) {
    option.dataset.label = option.textContent ?? '';
    option.textContent += ` · ${durationMs(option.value)} ms`;
  }
  const springOption = easing.querySelector<HTMLOptionElement>('option[value="spring"]');
  if (springOption && !CSS.supports('transition-timing-function', 'linear(0, 1)')) {
    springOption.disabled = true;
    springOption.textContent += ' (sem suporte)';
  }

  const curve = () => token(`easing-${easing.value}`);

  const renderGraph = () => {
    const sample = easingSampler(curve());
    const points: string[] = [];
    for (let step = 0; step <= 48; step += 1) {
      const t = step / 48;
      const x = 5 + t * GRAPH_X;
      const y = 85 - sample(t) * GRAPH_Y;
      points.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    curvePath.setAttribute('d', `M${points.join('L')}`);
    if (graphTitle) {
      graphTitle.textContent =
        easing.value === 'spring'
          ? 'Gráfico da curva Mola: o progresso passa do ponto de chegada e volta, comparado à linear.'
          : `Gráfico da curva ${label(easing)}: progresso ao longo do tempo, comparado à linear.`;
    }
    return sample;
  };

  const renderTrail = (sample: (t: number) => number) => {
    const visible = trail.checked || reducedMotion.matches;
    for (const container of trails) {
      container.hidden = !visible;
      if (!visible) continue;
      const fn = container.dataset.trail === 'linear' ? (t: number) => t : sample;
      container.replaceChildren(
        ...Array.from({ length: TRAIL_STEPS + 1 }, (_, step) => {
          const ghost = document.createElement('b');
          ghost.style.setProperty('--p', fn(step / TRAIL_STEPS).toFixed(4));
          return ghost;
        }),
      );
    }
  };

  const renderCode = () => {
    const d = duration.value;
    const e = easing.value;
    const i = intensity.value;
    const total = durationMs(d);
    const scale = token(`scale-${i}`);
    const easingToken = `--cd-motion-easing-${e}`;
    codeOutput.textContent = [
      '/* CSS: transição com os tokens */',
      '.marca {',
      `  transition: translate var(--cd-motion-duration-${d}) var(${easingToken});`,
      '}',
      '',
      '/* WAAPI: deslocamento, destaque e retorno */',
      'const token = (nome) =>',
      '  getComputedStyle(document.documentElement).getPropertyValue(nome).trim();',
      'const fim = `translateX(${distancia}px)`;',
      'marca.animate(',
      '  [',
      `    { transform: 'translateX(0)', easing: token('${easingToken}') },`,
      `    { transform: fim, offset: ${travel}, easing: token('--cd-motion-easing-standard') },`,
      `    { transform: \`\${fim} scale(${scale})\`, offset: ${accent}, easing: token('--cd-motion-easing-standard') },`,
      '    { transform: `${fim} scale(1)` },',
      '  ],',
      `  { duration: ${total} },`,
      ');',
      '',
      `/* GSAP: ${GSAP_EASE[e]} aproxima a curva; para a forma exata, use CustomEase */`,
      'gsap.timeline()',
      `  .to(marca, { x: distancia, duration: ${seconds(total * travel)}, ease: '${GSAP_EASE[e]}' })`,
      `  .to(marca, { scale: ${scale}, duration: ${seconds(total * (accent - travel))}, ease: 'power2.inOut' })`,
      `  .to(marca, { scale: 1, duration: ${seconds(total * (1 - accent))}, ease: 'power2.inOut' });`,
    ].join('\n');
  };

  let sample = renderGraph();

  const stopAnimations = () => {
    for (const animation of animations) animation.cancel();
    animations = [];
  };

  const setFinalFrame = () => {
    for (const marker of markers) marker.style.transform = end;
    dotX.style.transform = graphEnd.x;
    dotY.style.transform = graphEnd.y;
    dotLinear.style.transform = `${graphEnd.x} ${graphEnd.y}`;
  };

  const showFinalFrame = () => {
    stopAnimations();
    setFinalFrame();
    renderTrail(sample);
    status.textContent =
      'Movimento reduzido: quadro final e rastro de quadros exibidos sem transição.';
  };

  const rate = () => (slow.checked ? SLOW_RATE : 1);

  play.addEventListener('click', () => {
    if (reducedMotion.matches || typeof Element.prototype.animate !== 'function') {
      showFinalFrame();
      return;
    }

    stopAnimations();
    setFinalFrame();
    const total = durationMs(duration.value);
    const chosen = curve();
    const scale = token(`scale-${intensity.value}`);
    const hold = (from: string, to: string, ease: string): Keyframe[] => [
      { transform: from, easing: ease },
      { transform: to, offset: travel },
      { transform: to },
    ];

    animations = [
      ...markers.map((marker) =>
        marker.animate(
          [
            {
              transform: 'translateX(0)',
              easing: marker.dataset.motion === 'linear' ? 'linear' : chosen,
            },
            { transform: end, offset: travel, easing: standard },
            { transform: `${end} scale(${scale})`, offset: accent, easing: standard },
            { transform: `${end} scale(1)` },
          ],
          { duration: total },
        ),
      ),
      dotX.animate(hold('translateX(0)', graphEnd.x, 'linear'), { duration: total }),
      dotY.animate(hold('translateY(0)', graphEnd.y, chosen), { duration: total }),
      dotLinear.animate(hold('translate(0, 0)', `${graphEnd.x} ${graphEnd.y}`, 'linear'), {
        duration: total,
      }),
    ];
    for (const animation of animations) animation.playbackRate = rate();

    const slowNote = slow.checked ? ` · câmera lenta: ${total / SLOW_RATE} ms` : '';
    status.textContent = `${label(duration)} (${total} ms) · curva ${label(easing)} · destaque ${label(intensity).toLowerCase()}${slowNote}.`;
  });

  slow.addEventListener('change', () => {
    for (const animation of animations) animation.updatePlaybackRate(rate());
  });
  trail.addEventListener('change', () => renderTrail(sample));
  easing.addEventListener('change', () => {
    sample = renderGraph();
    renderTrail(sample);
    renderCode();
  });
  duration.addEventListener('change', renderCode);
  intensity.addEventListener('change', renderCode);

  copy?.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API indisponível');
      await navigator.clipboard.writeText(codeOutput.textContent ?? '');
      if (copyStatus) copyStatus.textContent = 'Código copiado.';
    } catch {
      getSelection()?.selectAllChildren(codeOutput);
      if (copyStatus) {
        copyStatus.textContent = 'Código selecionado: copie com Ctrl+C ou ⌘C.';
      }
    }
  });

  const updatePreference = () => {
    slow.disabled = reducedMotion.matches;
    if (reducedMotion.matches) {
      showFinalFrame();
      return;
    }
    renderTrail(sample);
    status.textContent = 'Escolha a duração, a curva e a intensidade e use Comparar curvas.';
  };

  renderCode();
  controls.disabled = false;
  if (copy) copy.disabled = false;
  reducedMotion.addEventListener('change', updatePreference);
  updatePreference();
}
