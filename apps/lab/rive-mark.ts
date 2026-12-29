/**
 * Símbolo interativo em Rive (/lab/interaction/#rive-mark, #66). O .riv é gerado por
 * scripts/rive/marca.mjs a partir dos SVGs da marca, com a state machine "Interacao":
 *
 * - hover (ponteiro ou foco) abre as peças do logo;
 * - pointerX/pointerY levam o olhar, a espessura e a luz para o ponteiro;
 * - um toque curto dispara pulse; segurar liga press: o logo se recolhe até sumir e só então o raio
 *   entra e carrega. Com a carga completa, soltar dispara burst: o raio some e o logo volta;
 * - idle liga a flutuação, o único movimento contínuo, que o botão de pausa desliga.
 *
 * O logo e o raio nunca aparecem juntos (regra da marca). Ponteiro, toque e teclado (Enter/Espaço)
 * dirigem as mesmas entradas. O runtime (JS + WASM) só é baixado quando a seção chega perto da tela,
 * e nunca com prefers-reduced-motion: aí fica o pôster, com o logo aberto. Fora da viewport ou com
 * a aba oculta a animação pausa.
 *
 * O som contínuo (#206) é opcional e segue os mesmos gestos: a carga sobe com o raio, a descarga
 * estala e o repouso fica num zumbido baixo.
 */
import { mountFlowSound } from './flow-sound';
import rivUrl from './media/marca.riv?url';

/** Pose do pôster: o canvas parte dela, e a troca não dá salto. */
const POSTER_LOOK = { x: -45, y: -55 };
/** Pose do foco por teclado, que não tem ponteiro para seguir. */
const FOCUS_LOOK = { x: -35, y: -45 };
const FOLLOW_MS = 90;
/** Tempo de segurar até a carga completa, o mesmo da state machine. */
const CHARGE_S = 1.5;

export function mountRiveMark(section: HTMLElement): void {
  const stage = section.querySelector<HTMLButtonElement>('#rive-stage');
  const canvas = section.querySelector<HTMLCanvasElement>('#rive-canvas');
  const poster = section.querySelector<HTMLImageElement>('#rive-poster');
  const status = section.querySelector<HTMLElement>('#rive-status');
  const idleToggle = section.querySelector<HTMLButtonElement>('#rive-idle');
  if (!stage || !canvas || !poster) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Lido uma vez e atualizado só pelo evento: consultar .matches a cada quadro podia engolir o
  // change no Chromium, e o pôster não voltava.
  let still = reduced.matches;
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  let mark: import('./rive-runtime').RivePlayer | null = null;
  let ready = false;
  let loading = false;
  let visible = true;
  let hovered = false;
  let focused = false;
  let idle = true;

  const running = () => ready && visible && !document.hidden && !still;

  // ── Olhar: segue o ponteiro com atraso e só roda enquanto não chega ao alvo ──
  const look = { ...POSTER_LOOK };
  let target = { x: 0, y: 0 };
  let lookFrame = 0;
  let lookTime = 0;
  const follow = (now: number) => {
    lookFrame = 0;
    if (!running()) return;
    const k = 1 - Math.exp(-Math.min(now - lookTime, 50) / FOLLOW_MS);
    lookTime = now;
    look.x += (target.x - look.x) * k;
    look.y += (target.y - look.y) * k;
    const arrived = Math.hypot(target.x - look.x, target.y - look.y) < 0.3;
    if (arrived) Object.assign(look, target);
    mark?.look(look.x, look.y);
    if (!arrived) lookFrame = requestAnimationFrame(follow);
  };
  const lookAt = (x: number, y: number) => {
    target = { x, y };
    if (lookFrame || !running()) return;
    lookTime = performance.now();
    lookFrame = requestAnimationFrame(follow);
  };
  const lookAtPointer = (event: PointerEvent) => {
    const box = stage.getBoundingClientRect();
    const axis = (value: number, start: number, size: number) =>
      Math.max(-100, Math.min(100, ((value - start) / size) * 200 - 100));
    lookAt(axis(event.clientX, box.left, box.width), axis(event.clientY, box.top, box.height));
  };
  const lookAway = () => {
    if (focused && stage.matches(':focus-visible')) lookAt(FOCUS_LOOK.x, FOCUS_LOOK.y);
    else lookAt(0, 0);
  };

  const audio = section.querySelector<HTMLElement>('.audio-control');
  const sound =
    audio &&
    mountFlowSound(audio, {
      mix: { electric: 1, metal: 0.25 },
      energy: 0.12,
      tension: 0.1,
      hint: 'Som contínuo ligado: segure o símbolo para carregar.',
    });

  // ── Carga: apertar começa, soltar decide entre pulso e descarga ──
  // Quem diz se a carga está completa é a state machine, ao entrar no estado "carregado".
  let pressed = false;
  let charged = false;
  let releasedAt = -Infinity;
  let touch = false;
  const endPress = () => {
    pressed = false;
    charged = false;
    mark?.set('press', false);
  };
  const press = () => {
    if (!running() || pressed) return;
    pressed = true;
    mark?.set('press', true);
    sound?.ramp(0.85, 0.75, CHARGE_S);
  };
  const pulse = () => {
    mark?.fire('pulse');
    sound?.gesture(0.5, 0.4, 0.2);
    say('Pulso: anel de energia.');
  };
  const release = () => {
    if (!pressed) return;
    const discharge = charged;
    endPress();
    releasedAt = performance.now();
    if (discharge) {
      mark?.fire('burst');
      sound?.gesture(1, 1, 0.3);
      say('Descarga: o raio some e o logo volta.');
    } else pulse();
  };
  const cancel = () => {
    if (!pressed) return;
    endPress();
    sound?.gesture(0, 0.1);
    say('Carga cancelada.');
  };

  const sync = () => {
    if (!mark || !ready) return;
    if (running()) {
      mark.play();
      lookAt(target.x, target.y);
    } else {
      cancel();
      mark.pause();
    }
  };

  const showPoster = (text: string) => {
    poster.hidden = false;
    canvas.hidden = true;
    if (idleToggle) idleToggle.hidden = true;
    say(text);
  };
  const showCanvas = () => {
    poster.hidden = true;
    canvas.hidden = false;
    if (idleToggle) idleToggle.hidden = false;
  };

  const load = () => {
    if (mark || loading || still) return;
    loading = true;
    say('Carregando o runtime do Rive (WASM)…');
    import('./rive-runtime')
      .then(({ createRivePlayer }) => {
        mark = createRivePlayer({
          canvas,
          src: rivUrl,
          stateMachine: 'Interacao',
          required: ['hover', 'pulse'],
          onReady: () => {
            ready = true;
            mark?.look(look.x, look.y);
            mark?.set('hover', hovered || focused);
            mark?.set('idle', idle);
            // A preferência pode ter mudado durante o download.
            if (still) {
              applyMotion();
              return;
            }
            showCanvas();
            mark?.resize();
            sync();
            say('Rive ativo: passe o ponteiro, clique ou segure o símbolo.');
          },
          onState: (names) => {
            if (!pressed) return;
            if (names.includes('carregando')) say('Carregando: o logo deu lugar ao raio.');
            if (names.includes('carregado')) {
              charged = true;
              say('Carga completa: solte para descarregar.');
            }
          },
          onError: (message) => showPoster(`Rive indisponível (${message}): pôster estático.`),
        });
      })
      .catch(() => showPoster('Rive indisponível (falha de rede): pôster estático.'));
  };

  // No toque, o navegador manda pointerleave e focus logo depois de soltar: eles não podem trocar o
  // aviso do pulso ou da descarga.
  const setHover = (announce = true) => {
    mark?.set('hover', hovered || focused);
    if (announce && running()) {
      say(hovered || focused ? 'Destaque: logo aberto, com a luz no ponteiro.' : 'Repouso.');
    }
  };
  stage.addEventListener('pointerenter', (event) => {
    hovered = true;
    lookAtPointer(event);
    setHover();
  });
  stage.addEventListener('pointermove', lookAtPointer);
  stage.addEventListener('pointerleave', (event) => {
    hovered = false;
    cancel();
    lookAway();
    setHover(event.pointerType === 'mouse');
  });
  stage.addEventListener('focus', () => {
    focused = true;
    if (!hovered) lookAway();
    setHover(!touch || performance.now() - releasedAt > 500);
  });
  stage.addEventListener('blur', () => {
    focused = false;
    cancel();
    if (!hovered) lookAway();
    setHover();
  });

  stage.addEventListener('pointerdown', (event) => {
    touch = event.pointerType !== 'mouse';
    if (event.isPrimary && event.button === 0) press();
  });
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', cancel);
  // O toque longo abriria o menu do navegador no meio da carga.
  stage.addEventListener('contextmenu', (event) => {
    if (pressed) event.preventDefault();
  });
  const isActionKey = (event: KeyboardEvent) => event.key === 'Enter' || event.key === ' ';
  stage.addEventListener('keydown', (event) => {
    if (!isActionKey(event) || !running()) return;
    event.preventDefault();
    touch = false;
    if (!event.repeat) press();
  });
  stage.addEventListener('keyup', (event) => {
    if (!isActionKey(event) || !running()) return;
    event.preventDefault();
    release();
  });
  // Leitores de tela e controle por voz mandam só o clique, sem ponteiro nem tecla antes.
  stage.addEventListener('click', () => {
    if (running() && performance.now() - releasedAt > 500) pulse();
  });

  idleToggle?.addEventListener('click', () => {
    idle = !idle;
    mark?.set('idle', idle);
    idleToggle.textContent = idle ? 'Pausar flutuação' : 'Retomar flutuação';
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
    if (still) {
      sync();
      showPoster('Movimento reduzido: estado final estático do símbolo (pôster).');
    } else if (ready) {
      showCanvas();
      sync();
    } else if (visible) {
      load();
    }
  };
  reduced.addEventListener('change', (event) => {
    still = event.matches;
    applyMotion();
  });
  applyMotion();
}
