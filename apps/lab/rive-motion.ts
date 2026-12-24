/**
 * Brand motion em Rive (/lab/branding/#rive-motion). O .riv é gerado por
 * scripts/rive/marca-motion.mjs: o raio aparece, pulsa, reage e some, e o logotipo entra.
 *
 * A sequência toca uma vez, quando o palco aparece, e de novo pelo botão ou por um clique no
 * palco. Não há loop. Sem JavaScript, sem WASM ou com prefers-reduced-motion fica o pôster do
 * logotipo pronto, com o botão desligado.
 */
import rivUrl from './media/marca-motion.riv?url';

export function mountRiveMotion(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#rm-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#rm-canvas');
  const poster = section.querySelector<HTMLImageElement>('#rm-poster');
  const status = section.querySelector<HTMLElement>('#rm-status');
  const button = section.querySelector<HTMLButtonElement>('#rm-play');
  if (!stage || !canvas || !poster || !status || !button) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Atualizado só pelo evento: ler .matches a cada quadro podia engolir o change no Chromium.
  let still = reduced.matches;
  let player: import('./rive-runtime').RivePlayer | null = null;
  let ready = false;
  let loading = false;
  let failed = false;
  let visible = false;
  let opened = false;

  const say = (text: string) => {
    status.textContent = text;
  };
  const running = () => ready && !failed && visible && !document.hidden && !still;

  const play = () => {
    if (running()) player?.fire('tocar');
  };
  button.addEventListener('click', play);
  stage.addEventListener('click', play);

  const onState = (names: string[]) => {
    if (still) return;
    if (names.includes('sequencia')) say('Abertura: o raio pulsa, reage e dá lugar ao logotipo.');
    else if (names.includes('pronto') && opened) say('Logotipo pronto.');
  };

  const show = (live: boolean) => {
    poster.hidden = live;
    canvas.hidden = !live;
    button.disabled = !live;
  };
  const fail = (message: string) => {
    failed = true;
    show(false);
    say(`Rive indisponível (${message}): logotipo estático.`);
  };
  const sync = () => {
    if (!ready || failed) return;
    if (!running()) {
      player?.pause();
      return;
    }
    player?.play();
    if (!opened) {
      opened = true;
      play();
    }
  };
  const load = () => {
    if (loading) return;
    loading = true;
    say('Carregando o runtime do Rive (WASM)…');
    import('./rive-runtime')
      .then(({ createRivePlayer }) => {
        player = createRivePlayer({
          canvas,
          src: rivUrl,
          stateMachine: 'Abertura',
          required: ['tocar'],
          onReady: () => {
            ready = true;
            applyMotion();
          },
          onError: fail,
          onState,
        });
      })
      .catch(() => fail('falha de rede'));
  };
  const applyMotion = () => {
    if (failed) return;
    if (still) {
      show(false);
      say('Movimento reduzido: logotipo pronto, sem animação.');
    } else if (ready) {
      show(true);
      player?.resize();
      say('Logotipo pronto.');
    } else {
      load();
    }
    sync();
  };

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1].isIntersecting;
        sync();
      },
      { threshold: 0.4 },
    ).observe(stage);
  } else {
    visible = true;
  }
  document.addEventListener('visibilitychange', sync);
  if ('ResizeObserver' in window) new ResizeObserver(() => player?.resize()).observe(stage);
  reduced.addEventListener('change', (event) => {
    still = event.matches;
    applyMotion();
  });
  applyMotion();
}
