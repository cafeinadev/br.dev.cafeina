/**
 * Brand motion em Rive (/lab/branding/#rive-motion). O .riv é gerado por
 * scripts/rive/marca-motion.mjs, com a state machine "Momentos": abertura, espera, reação e
 * conclusão. A troca entre os momentos é do arquivo; a página só liga as entradas e lê o estado
 * atual para marcar o botão e escrever o aviso.
 *
 * A abertura toca uma vez, quando o palco aparece. A espera é o único movimento contínuo e só roda
 * a pedido, com o próprio botão para parar (WCAG 2.2.2). Sem JavaScript, sem WASM ou com
 * prefers-reduced-motion fica o pôster do símbolo pronto, com os botões desligados.
 */
import rivUrl from './media/marca-motion.riv?url';

type Moment = 'abertura' | 'espera' | 'toque' | 'conclusao';

const MESSAGES: Record<Moment, string> = {
  abertura: 'Abertura: as peças se encaixam e o raio acende.',
  espera: 'Espera: a energia passa de peça em peça até você parar ou concluir.',
  toque: 'Reação: o símbolo responde ao toque.',
  conclusao: 'Conclusão: descarga e meia-volta, de novo no símbolo pronto.',
};
const isMoment = (name: string): name is Moment => name in MESSAGES;

/** Espera do envio simulado: pouco mais que uma volta completa da energia (1,6 s). */
const SEND_MS = 2200;
const REACTION_MS = 900;

export function mountRiveMotion(section: HTMLElement): void {
  const stage = section.querySelector<HTMLElement>('#rm-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#rm-canvas');
  const poster = section.querySelector<HTMLImageElement>('#rm-poster');
  const status = section.querySelector<HTMLElement>('#rm-status');
  const buttons = [...section.querySelectorAll<HTMLButtonElement>('[data-rm]')];
  if (!stage || !canvas || !poster || !status) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Atualizado só pelo evento: ler .matches a cada quadro podia engolir o change no Chromium.
  let still = reduced.matches;
  let player: import('./rive-runtime').RivePlayer | null = null;
  let ready = false;
  let loading = false;
  let failed = false;
  let visible = false;
  let opened = false;
  let waiting = false;
  let inside = false;
  let sendTimer = 0;
  let reactionTimer = 0;

  const say = (text: string) => {
    status.textContent = text;
  };
  const running = () => ready && visible && !document.hidden && !still;

  const mark = (current: Moment | null) => {
    for (const button of buttons) {
      if (button.dataset.rm === current) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  };
  const setWaiting = (on: boolean) => {
    waiting = on;
    player?.set('espera', on);
    const button = buttons.find(({ dataset }) => dataset.rm === 'espera');
    if (button) button.textContent = on ? 'Parar espera' : 'Espera';
  };

  // A state machine avisa cada estado novo. "calmo" é o fim da onda do toque, que corre por cima
  // do momento atual; "pronto" é o repouso.
  const onState = (names: string[]) => {
    for (const name of names) {
      if (isMoment(name)) {
        mark(name);
        say(MESSAGES[name]);
      } else if (name === 'pronto' || name === 'calmo') {
        mark(waiting ? 'espera' : null);
      }
    }
  };

  const actions: Record<string, () => void> = {
    abertura: () => {
      setWaiting(false);
      player?.fire('abrir');
    },
    espera: () => {
      setWaiting(!waiting);
      if (!waiting) say('Pronto: símbolo montado e raio aceso.');
    },
    toque: () => {
      player?.set('hover', true);
      player?.fire('toque');
      clearTimeout(reactionTimer);
      reactionTimer = window.setTimeout(() => player?.set('hover', inside), REACTION_MS);
    },
    conclusao: () => {
      setWaiting(false);
      player?.fire('concluir');
    },
    envio: () => {
      setWaiting(true);
      sendTimer = window.setTimeout(actions.conclusao, SEND_MS);
    },
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      clearTimeout(sendTimer);
      if (running()) actions[button.dataset.rm ?? '']?.();
    });
  }

  // ── Ponteiro ──
  const lookAt = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    const axis = (value: number, start: number, size: number) =>
      Math.max(-100, Math.min(100, ((value - start) / size) * 200 - 100));
    player?.look(
      axis(event.clientX, box.left, box.width),
      axis(event.clientY, box.top, box.height),
    );
  };
  stage.addEventListener('pointerenter', (event) => {
    inside = true;
    lookAt(event);
    player?.set('hover', true);
  });
  stage.addEventListener('pointermove', lookAt);
  stage.addEventListener('pointerleave', () => {
    inside = false;
    player?.set('hover', false);
    player?.look(0, 0);
  });
  // click, e não pointerdown: rolar a página com o dedo no palco não conta como toque.
  stage.addEventListener('click', () => {
    if (running()) actions.toque();
  });

  // ── Carregamento e economia ──
  const show = (live: boolean) => {
    poster.hidden = live;
    canvas.hidden = !live;
    for (const button of buttons) button.disabled = !live;
  };
  const fail = (message: string) => {
    failed = true;
    show(false);
    say(`Rive indisponível (${message}): símbolo estático.`);
  };
  const sync = () => {
    if (!player || !ready || failed) return;
    if (!running()) {
      player.pause();
      return;
    }
    player.play();
    if (!opened) {
      opened = true;
      actions.abertura();
    }
  };
  const applyMotion = () => {
    if (failed) return;
    if (still) {
      clearTimeout(sendTimer);
      setWaiting(false);
      mark(null);
      show(false);
      say('Movimento reduzido: símbolo pronto, sem animação.');
    } else if (ready) {
      show(true);
      player?.resize();
      say('Rive ativo: escolha um momento ou passe o ponteiro no símbolo.');
    } else {
      load();
    }
    sync();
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
          stateMachine: 'Momentos',
          required: ['abrir', 'espera', 'concluir', 'toque'],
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
