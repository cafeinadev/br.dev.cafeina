/**
 * Menu do Lab: uma colmeia em tela cheia com um hexágono por estúdio. O Rive desenha os hexágonos,
 * os ícones e a luz (scripts/rive/menu.mjs); os nomes são links em HTML, na mesma geometria
 * (lab-menu-data.ts), então teclado, leitor de tela e "abrir em nova aba" funcionam como em
 * qualquer lista de links.
 *
 * O runtime só é baixado quando o ponteiro chega ao botão ou o menu abre. Antes disso, sem WASM ou
 * com prefers-reduced-motion, fica o pôster da colmeia e o destaque vira um anel em CSS. Sem
 * JavaScript, o botão leva à grade de estúdios da home.
 */
import { publicHref } from './navigation';
import { BLEED, GROUPS, LAYOUTS, STUDIOS, type LayoutName } from './lab-menu-data';
import menuCss from './lab-menu.css?inline';
import wideRiv from './media/menu-wide.riv?url';
import tallRiv from './media/menu-tall.riv?url';
import widePoster from './media/menu-wide-poster.webp?url';
import tallPoster from './media/menu-tall-poster.webp?url';

type Player = import('./rive-runtime').RivePlayer;

const RIV: Record<LayoutName, string> = { wide: wideRiv, tall: tallRiv };
const NARROW = '(max-width: 47.99rem)'; // o mesmo corte do lab-menu.css
const OPENING_MS = 750;

interface Menu {
  open(): void;
  warm(): void;
}

let menu: Menu | null = null;

/** Abre o menu ou, sem `open`, só adianta o download do Rive. */
export function labMenu(open?: boolean): void {
  menu ??= createMenu();
  if (open) menu.open();
  else menu.warm();
}

function markup(): string {
  const { wide, tall } = LAYOUTS;
  const far = Math.max(
    ...wide.cells.map(([x, y]) => Math.hypot(x - wide.width / 2, y - wide.height / 2)),
  );
  let index = 0;
  const groups = GROUPS.map(({ name, studios }, g) => {
    const rowY = wide.cells[index][1];
    const links = studios.map(({ slug, name: label, lang, about }) => {
      const k = index++;
      const [wx, wy] = wide.cells[k];
      const [tx, ty] = tall.cells[k];
      const wait = Math.hypot(wx - wide.width / 2, wy - wide.height / 2) / far;
      const place = `--wide-x:${wx};--wide-y:${wy};--tall-x:${tx};--tall-y:${ty}`;
      return `<a class="lab-menu__studio" href="${publicHref(`/lab/${slug}/`)}" data-studio="${k}" aria-describedby="lab-menu-about-${k}" style="${place};--delay:${Math.round(200 + wait * 400)}ms"><span${lang ? ` lang="${lang}"` : ''}>${label}</span></a><span id="lab-menu-about-${k}" hidden>${about}</span>`;
    });
    return `<div role="group" aria-labelledby="lab-menu-group-${g}"><p class="lab-menu__group" id="lab-menu-group-${g}" style="--group-y:${rowY};--delay:${200 + g * 80}ms">${name}</p>${links.join('')}</div>`;
  });
  const size = `--bleed:${BLEED};--wide-w:${wide.width};--wide-h:${wide.height};--wide-r:${wide.radius};--tall-w:${tall.width};--tall-h:${tall.height};--tall-r:${tall.radius}`;
  return `
    <div class="lab-menu__bar">
      <h2 id="lab-menu-title">Estúdios do Lab</h2>
      <div class="lab-menu__actions">
        <a href="${publicHref('/lab/')}">Início</a>
        <button type="button" data-close>Fechar</button>
      </div>
    </div>
    <nav class="lab-menu__comb" aria-label="Estúdios" style="${size}">
      <picture>
        <source media="${NARROW}" srcset="${tallPoster}" />
        <img src="${widePoster}" alt="" />
      </picture>
      <canvas class="lab-menu__canvas--wide" aria-hidden="true" hidden></canvas>
      <canvas class="lab-menu__canvas--tall" aria-hidden="true" hidden></canvas>
      ${groups.join('')}
    </nav>
    <p class="lab-menu__about" aria-hidden="true"></p>`;
}

function createMenu(): Menu {
  const style = document.createElement('style');
  style.textContent = menuCss;
  document.head.append(style);
  const dialog = document.createElement('dialog');
  dialog.className = 'lab-menu';
  dialog.setAttribute('aria-labelledby', 'lab-menu-title');
  dialog.innerHTML = markup();
  document.body.append(dialog);

  const comb = dialog.querySelector<HTMLElement>('.lab-menu__comb')!;
  const poster = comb.querySelector('img')!;
  const about = dialog.querySelector<HTMLElement>('.lab-menu__about')!;
  const links = [...comb.querySelectorAll<HTMLAnchorElement>('.lab-menu__studio')];
  const here = links.findIndex((link) => link.pathname === location.pathname);
  links[here]?.setAttribute('aria-current', 'page');

  const narrow = matchMedia(NARROW);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canvases: Record<LayoutName, HTMLCanvasElement> = {
    wide: comb.querySelector('.lab-menu__canvas--wide')!,
    tall: comb.querySelector('.lab-menu__canvas--tall')!,
  };
  // Um arquivo por formato de tela, baixado na primeira vez que aquele formato aparece.
  const players: Partial<Record<LayoutName, Player>> = {};
  const ready = new Set<LayoutName>();
  const asked = new Set<LayoutName>();
  let layout: LayoutName = narrow.matches ? 'tall' : 'wide';
  let still = reduced.matches;
  let active = -1;
  let sleep = 0;
  let opening = 0;

  const live = () => ready.has(layout) && !still;

  /** Mostra o canvas do formato atual, ou o pôster enquanto ele não vem. */
  const show = () => {
    const on = live();
    for (const name of ['wide', 'tall'] as const) {
      canvases[name].hidden = !on || name !== layout;
      if (!on || name !== layout || !dialog.open) players[name]?.pause();
    }
    poster.hidden = on;
    comb.toggleAttribute('data-live', on);
    if (!on || !dialog.open) return;
    const player = players[layout];
    player?.resize();
    links.forEach((_, k) => player?.set(`e${k}`, k === active && !opening));
    player?.set('aberto', true);
    player?.play();
  };

  const load = () => {
    const name = layout;
    if (still || asked.has(name)) return;
    asked.add(name);
    import('./rive-runtime')
      .then(({ createRivePlayer }) => {
        players[name] = createRivePlayer({
          canvas: canvases[name],
          src: RIV[name],
          artboard: 'Menu',
          stateMachine: 'Menu',
          required: ['aberto', 'pronto', ...links.map((_, k) => `e${k}`)],
          onReady: () => {
            ready.add(name);
            // Com o pôster já na tela, a colmeia aparece montada em vez de nascer de novo.
            if (dialog.open) players[name]?.set('pronto', true);
            show();
          },
          onError: () => {}, // o pôster e os links continuam valendo
        });
      })
      .catch(() => {});
  };

  /** Fim da entrada: o estúdio atual acende. */
  const settle = () => {
    if (!opening) return;
    clearTimeout(opening);
    opening = 0;
    comb.removeAttribute('data-opening');
    players[layout]?.set(`e${active}`, true);
  };

  const activate = (index: number) => {
    settle();
    if (index === active) return;
    const player = players[layout];
    links[active]?.removeAttribute('data-active');
    player?.set(`e${active}`, false);
    active = index;
    links[active]?.setAttribute('data-active', '');
    player?.set(`e${active}`, true);
    about.textContent = STUDIOS[active]?.about ?? '';
  };

  // A luz chega atrasada ao ponteiro, e a colmeia responde com peso.
  let frame = 0;
  let [lightX, lightY, aimX, aimY] = [0, 0, 0, 0];
  const follow = () => {
    lightX += (aimX - lightX) * 0.14;
    lightY += (aimY - lightY) * 0.14;
    players[layout]?.look(lightX, lightY);
    const arrived = Math.abs(aimX - lightX) + Math.abs(aimY - lightY) < 0.2;
    frame = arrived || !dialog.open ? 0 : requestAnimationFrame(follow);
  };
  const aim = (x: number, y: number) => {
    const clamp = (value: number) => Math.max(-100, Math.min(100, value));
    aimX = clamp(x);
    aimY = clamp(y);
    if (!frame && live()) frame = requestAnimationFrame(follow);
  };
  const aimAt = (index: number) => {
    const { width, height, cells } = LAYOUTS[layout];
    const [x, y] = cells[index];
    aim((x / width) * 200 - 100, (y / height) * 200 - 100);
  };

  dialog.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse') return;
    const box = comb.getBoundingClientRect();
    aim(
      ((event.clientX - box.left) / box.width) * 200 - 100,
      ((event.clientY - box.top) / box.height) * 200 - 100,
    );
  });
  links.forEach((link, k) => {
    const pick = () => activate(k);
    link.addEventListener('pointerenter', pick);
    link.addEventListener('focus', () => {
      pick();
      aimAt(k);
    });
  });

  /** Setas: o vizinho mais próximo naquela direção. */
  const neighbor = (from: number, dx: number, dy: number) => {
    const { cells } = LAYOUTS[layout];
    const [x, y] = cells[from];
    let best = -1;
    let bestCost = Infinity;
    cells.forEach(([cx, cy], k) => {
      const along = (cx - x) * dx + (cy - y) * dy;
      const across = Math.abs((cx - x) * dy) + Math.abs((cy - y) * dx);
      const cost = along + across * 2;
      // Para os lados, só na mesma linha.
      if (along > 1 && (dy || across < 1) && cost < bestCost) [best, bestCost] = [k, cost];
    });
    return best;
  };
  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };
  comb.addEventListener('keydown', (event) => {
    const step = ARROWS[event.key];
    const from = links.indexOf(event.target as HTMLAnchorElement);
    if (!step || from < 0) return;
    event.preventDefault();
    links[neighbor(from, ...step)]?.focus();
  });

  dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
  links[here]?.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    dialog.close();
  });
  dialog.addEventListener('close', () => {
    settle();
    for (const player of Object.values(players)) {
      player.set('aberto', false);
      player.set('pronto', false);
    }
    // A state machine ainda precisa de alguns quadros para voltar ao começo.
    sleep = window.setTimeout(show, 200);
  });
  // Ao voltar pelo histórico, a página não reaparece com o menu aberto.
  addEventListener('pagehide', () => dialog.close());

  narrow.addEventListener('change', (event) => {
    layout = event.matches ? 'tall' : 'wide';
    if (dialog.open) {
      load();
      players[layout]?.set('pronto', true);
    }
    show();
  });
  reduced.addEventListener('change', (event) => {
    still = event.matches;
    if (dialog.open) load();
    show();
  });
  new ResizeObserver(() => players[layout]?.resize()).observe(comb);

  return {
    warm: load,
    open: () => {
      if (dialog.open) return;
      clearTimeout(sleep);
      dialog.showModal();
      // O estúdio da página, ou o primeiro, já começa em destaque.
      links[Math.max(here, 0)].focus();
      if (live()) {
        comb.setAttribute('data-opening', '');
        opening = window.setTimeout(settle, OPENING_MS);
      }
      load();
      show();
    },
  };
}
