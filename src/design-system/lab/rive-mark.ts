/**
 * Símbolo interativo em Rive (/lab/interaction/#rive-mark, #66). O .riv é gerado por
 * scripts/rive/marca.mjs a partir dos SVGs da marca, com a state machine "Interacao": a entrada
 * hover abre o símbolo e mostra o raio, o gatilho pulse solta um anel de energia.
 *
 * O runtime (JS + WASM) só é baixado quando a seção chega perto da tela, e nunca com
 * prefers-reduced-motion: aí fica o pôster, que é o estado final do destaque. Fora da viewport ou
 * com a aba oculta a animação pausa. Ponteiro, foco e teclado (Enter/Espaço no botão) dirigem as
 * mesmas entradas.
 */
import rivUrl from './media/marca.riv?url';

export function mountRiveMark(section: HTMLElement): void {
  const stage = section.querySelector<HTMLButtonElement>('#rive-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#rive-canvas');
  const poster = section.querySelector<HTMLImageElement>('#rive-poster');
  const status = section.querySelector<HTMLElement>('#rive-status');
  if (!stage || !canvas || !poster) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  let mark: import('./rive-runtime').RiveMark | null = null;
  let loading = false;
  let visible = true;
  let hovered = false;
  let focused = false;

  const sync = () => {
    if (!mark) return;
    if (visible && !document.hidden) mark.play();
    else mark.pause();
  };

  const showPoster = (text: string) => {
    poster.hidden = false;
    canvas.hidden = true;
    say(text);
  };

  const load = () => {
    if (mark || loading || reduced.matches) return;
    loading = true;
    say('Carregando o runtime do Rive (WASM)…');
    import('./rive-runtime')
      .then(({ createRiveMark }) => {
        mark = createRiveMark(
          canvas,
          rivUrl,
          () => {
            poster.hidden = true;
            canvas.hidden = false;
            mark?.resize();
            mark?.setHover(hovered || focused);
            sync();
            say('Rive ativo: passe o ponteiro, foque ou clique no símbolo.');
          },
          (message) => showPoster(`Rive indisponível (${message}): pôster estático.`),
        );
      })
      .catch(() => showPoster('Rive indisponível (falha de rede): pôster estático.'));
  };

  const setHover = () => {
    mark?.setHover(hovered || focused);
    if (mark) say(hovered || focused ? 'Destaque: símbolo aberto e raio aceso.' : 'Repouso.');
  };
  stage.addEventListener('pointerenter', () => {
    hovered = true;
    setHover();
  });
  stage.addEventListener('pointerleave', () => {
    hovered = false;
    setHover();
  });
  stage.addEventListener('focus', () => {
    focused = true;
    setHover();
  });
  stage.addEventListener('blur', () => {
    focused = false;
    setHover();
  });
  // Botão nativo: clique, toque, Enter e Espaço disparam o pulso.
  stage.addEventListener('click', () => {
    if (!mark) return;
    mark.pulse();
    say('Pulso: anel de energia.');
  });

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) load();
        sync();
      },
      { rootMargin: '200px 0px' },
    ).observe(stage);
  } else {
    load();
  }
  document.addEventListener('visibilitychange', sync);
  if ('ResizeObserver' in window) new ResizeObserver(() => mark?.resize()).observe(stage);

  const applyMotion = () => {
    if (reduced.matches) {
      mark?.pause();
      showPoster('Movimento reduzido: estado final estático do símbolo (pôster).');
    } else if (mark) {
      poster.hidden = true;
      canvas.hidden = false;
      sync();
    } else if (visible) {
      load();
    }
  };
  reduced.addEventListener('change', applyMotion);
  applyMotion();
}
