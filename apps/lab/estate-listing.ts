// Módulos sob demanda de /lab/real-estate/ (#169, #170, #171). A página funciona sem eles: filtros,
// contagem e troca de planta são CSS. Aqui ficam a contagem por região, o mapa da busca como
// atalho dos rádios, o OpenStreetMap carregado a pedido e o CTA com a planta escolhida.
import { type EstateView, INITIAL_VIEW } from './estate-3d-constants';
import type { EstateScene, Room } from './estate-3d-scene';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';

const MODEL_URL = new URL('./media/moveis.glb', import.meta.url).href;
const MAP_EMBED =
  'https://www.openstreetmap.org/export/embed.html?bbox=-35.02%2C-8.47%2C-34.92%2C-8.37&layer=mapnik';

type Filters = Record<'finalidade' | 'regiao' | 'tipo' | 'quartos', string>;

// Mesma regra do CSS, para contar por região sem depender do layout.
const matches = (card: HTMLElement, f: Filters, ignoreRegion = false): boolean =>
  (f.finalidade === 'todas' || card.dataset.deal === f.finalidade) &&
  (ignoreRegion || f.regiao === 'todas' || card.dataset.region === f.regiao) &&
  (f.tipo === 'todos' || card.dataset.type === f.tipo) &&
  Number(card.dataset.beds) >= Number(f.quartos);

const plural = (n: number) => (n === 1 ? '1 imóvel encontrado' : `${n} imóveis encontrados`);

export function mountSearch(section: HTMLElement): void {
  const form = section.querySelector<HTMLFormElement>('.search__filters');
  const cards = [...section.querySelectorAll<HTMLElement>('.estate-card')];
  const status = section.querySelector<HTMLElement>('[data-search-status]');
  const map = section.querySelector<HTMLElement>('.search__map');
  if (!form) return;
  const empty = document.createElement('p');
  empty.className = 'experiment__note';
  empty.hidden = true;
  empty.textContent = 'Nenhum imóvel com esses filtros. Tente outra região ou menos quartos.';
  section.querySelector('.search__list')?.after(empty);

  const read = (): Filters => {
    const data = new FormData(form);
    return {
      finalidade: String(data.get('finalidade')),
      regiao: String(data.get('regiao')),
      tipo: String(data.get('tipo')),
      quartos: String(data.get('quartos')),
    };
  };
  const update = (announce: boolean) => {
    const f = read();
    const total = cards.filter((card) => matches(card, f)).length;
    for (const el of section.querySelectorAll<HTMLElement>('[data-count], [data-map-count]')) {
      const region = el.dataset.count ?? el.dataset.mapCount;
      const n = cards.filter((c) => c.dataset.region === region && matches(c, f, true)).length;
      el.textContent = el.dataset.count ? `(${n})` : String(n);
    }
    empty.hidden = total > 0;
    if (announce && status) status.textContent = plural(total);
  };
  form.addEventListener('change', () => update(true));
  form.addEventListener('submit', (event) => event.preventDefault());

  // O mapa é um atalho visual dos rádios de região: clicar na região selecionada volta para
  // todo o estado. Quem usa teclado ou leitor de tela usa os próprios rádios.
  map?.classList.add('is-interactive');
  map?.addEventListener('click', (event) => {
    const region = (event.target as Element).closest<SVGElement>('[data-map-region]')?.dataset
      .mapRegion;
    if (!region) return;
    const target = form.querySelector<HTMLInputElement>(`#regiao-${region}`);
    const next = target?.checked ? form.querySelector<HTMLInputElement>('#regiao-todas') : target;
    if (!next) return;
    next.checked = true;
    next.dispatchEvent(new Event('change', { bubbles: true }));
  });
  update(false);
}

export function mountListing(section: HTMLElement): void {
  const cta = section.querySelector<HTMLAnchorElement>('[data-cta]');
  const status = section.querySelector<HTMLElement>('[data-plan-status]');
  const map = section.querySelector<HTMLElement>('[data-map]');
  const open = section.querySelector<HTMLAnchorElement>('[data-map-open]');

  const update = (announce: boolean) => {
    const input = section.querySelector<HTMLInputElement>('input[name="planta"]:checked');
    const caption = input
      ? section.querySelector(`[data-plan="${input.value}"] caption`)?.textContent?.trim()
      : undefined;
    if (!caption) return;
    if (cta) {
      const text = `Quero visitar o Residencial Maré Mansa, ${caption}.`;
      cta.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
      cta.firstChild!.textContent = `Quero visitar a ${caption.split(' · ')[0]} `;
    }
    if (announce && status) status.textContent = `Mostrando a ${caption}.`;
  };
  section.addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).name === 'planta') update(true);
  });
  update(false);

  open?.addEventListener(
    'click',
    (event) => {
      if (!map) return;
      event.preventDefault();
      const frame = document.createElement('iframe');
      frame.title = 'Mapa interativo da região do Residencial Maré Mansa';
      frame.src = MAP_EMBED;
      frame.loading = 'lazy';
      frame.referrerPolicy = 'no-referrer';
      map.replaceChildren(frame);
      map.tabIndex = -1;
      map.focus();
      if (status) status.textContent = 'Mapa interativo carregado.';
    },
    { once: true },
  );
}

// Maquete 3D (#171). As medidas vêm da planta SVG da página (40 px por metro, 2 px de margem),
// e os nomes e áreas, da tabela da mesma planta: a maquete nunca diverge do que está escrito.
const PX_PER_M = 40;
const OFFSET = 2;

export function readRooms(section: HTMLElement, plan: string): Room[] {
  const figure = section.querySelector<HTMLElement>(`[data-plan="${plan}"]`);
  if (!figure) return [];
  return [...figure.querySelectorAll<SVGRectElement>('rect[data-room]')].map((rect) => {
    const id = rect.dataset.room!;
    const row = figure.querySelector(`tr[data-room="${id}"]`);
    const n = (attr: string) =>
      (Number(rect.getAttribute(attr)) - (attr === 'x' || attr === 'y' ? OFFSET : 0)) / PX_PER_M;
    return {
      id,
      name: row?.querySelector('th')?.textContent?.trim() ?? 'Circulação',
      area: row?.querySelector('td')?.textContent?.trim() ?? '',
      x: n('x'),
      y: n('y'),
      w: n('width'),
      h: n('height'),
    };
  });
}

export function mountPlan3d(section: HTMLElement): void {
  const root = section.querySelector<HTMLElement>('[data-plan3d]');
  const firstCanvas = root?.querySelector<HTMLCanvasElement>('canvas');
  const overlay = root?.querySelector<HTMLElement>('.plan3d__rooms');
  const load = root?.querySelector<HTMLButtonElement>('[data-plan3d-load]');
  const walls = root?.querySelector<HTMLInputElement>('[data-plan3d-walls]');
  const reset = root?.querySelector<HTMLButtonElement>('[data-plan3d-reset]');
  const status = root?.querySelector<HTMLElement>('[data-plan3d-status]');
  if (!root || !firstCanvas || !overlay || !load || !walls || !reset || !status) return;
  root.hidden = false;
  let canvas = firstCanvas;
  let scene: EstateScene | null = null;
  let rooms: Room[] = [];
  let selected: string | null = null;
  let timer = 0;
  const plan = () =>
    section.querySelector<HTMLInputElement>('input[name="planta"]:checked')?.value ?? '1';

  const position = () => {
    if (!scene) return;
    for (const button of overlay.querySelectorAll<HTMLButtonElement>('button')) {
      const point = scene.project(button.dataset.room!);
      button.hidden = !point;
      if (point) button.style.translate = `${point.x}px ${point.y}px`;
    }
  };
  const describe = () => {
    if (!scene) return;
    const v = scene.view();
    root.dataset.azimuth = String(Math.round(v.azimuth));
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      status.textContent = `Vista girada ${Math.round(v.azimuth)}°, inclinação ${Math.round(v.elevation)}°, zoom ${Math.round(v.zoom * 100)}%.`;
    }, 300);
  };
  const nudge = (next: Partial<EstateView>) => {
    scene?.setView(next);
    position();
    describe();
  };
  const choose = (id: string | null) => {
    selected = id;
    scene?.select(id);
    for (const button of overlay.querySelectorAll<HTMLButtonElement>('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.room === id));
    }
    const room = rooms.find((r) => r.id === id);
    if (room) status.textContent = `${room.name}${room.area ? `, ${room.area}` : ''}.`;
  };
  const build = () => {
    if (!scene) return;
    rooms = readRooms(section, plan());
    scene.setPlan(rooms);
    root.dataset.plan = plan();
    overlay.replaceChildren(
      ...rooms
        .filter((r) => r.id !== 'circulacao')
        .map((r) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.dataset.room = r.id;
          // O nome acessível começa pelo texto visível (WCAG 2.5.3) e completa o nome da tabela.
          const short = r.name.replace(/^Banho.*/, 'WC').replace(' para 2 ambientes', '');
          button.textContent = short;
          const full = r.name.startsWith(short) ? r.name : `${short} (${r.name.toLowerCase()})`;
          button.setAttribute('aria-label', `${full}, ${r.area}`);
          button.setAttribute('aria-pressed', String(r.id === selected));
          button.addEventListener('click', () => choose(selected === r.id ? null : r.id));
          return button;
        }),
    );
    if (selected && !rooms.some((r) => r.id === selected)) selected = null;
    choose(selected);
    position();
  };

  const bind = (target: HTMLCanvasElement) => {
    target.addEventListener('keydown', (event) => {
      if (!scene) return;
      const v = scene.view();
      const keys: Record<string, Partial<EstateView>> = {
        ArrowLeft: { azimuth: v.azimuth - 15 },
        ArrowRight: { azimuth: v.azimuth + 15 },
        ArrowUp: { elevation: v.elevation + 8 },
        ArrowDown: { elevation: v.elevation - 8 },
        '+': { zoom: v.zoom * 1.15 },
        '=': { zoom: v.zoom * 1.15 },
        '-': { zoom: v.zoom / 1.15 },
        '0': { ...INITIAL_VIEW },
      };
      const next = keys[event.key];
      if (!next) return;
      event.preventDefault();
      nudge(next);
    });
    let drag: { x: number; y: number } | null = null;
    target.addEventListener('pointerdown', (event) => {
      drag = { x: event.clientX, y: event.clientY };
      target.setPointerCapture(event.pointerId);
    });
    target.addEventListener('pointermove', (event) => {
      if (!drag || !scene) return;
      const v = scene.view();
      nudge({
        azimuth: v.azimuth - (event.clientX - drag.x) * 0.4,
        elevation: v.elevation + (event.clientY - drag.y) * 0.25,
      });
      drag = { x: event.clientX, y: event.clientY };
    });
    const end = () => (drag = null);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };
  bind(canvas);

  section.addEventListener('change', (event) => {
    if ((event.target as HTMLInputElement).name === 'planta') build();
  });
  walls.addEventListener('input', () => {
    scene?.setWallHeight(Number(walls.value) / 100);
  });
  walls.addEventListener('change', () => {
    status.textContent = `Paredes em ${walls.value}% do pé-direito.`;
  });
  reset.addEventListener('click', () => nudge({ ...INITIAL_VIEW }));
  new ResizeObserver(() => {
    scene?.resize();
    position();
  }).observe(canvas.parentElement!);

  load.addEventListener('click', async () => {
    load.disabled = true;
    root.setAttribute('aria-busy', 'true');
    status.textContent = 'Carregando o Three.js e os móveis da maquete…';
    let reason = '';
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createEstateScene } = await import('./estate-3d-scene');
      canvas.hidden = false;
      const options = {
        instant: matchMedia('(prefers-reduced-motion: reduce)').matches,
        onFrame: position,
        rooms: readRooms(section, plan()),
      };
      try {
        scene = await createEstateScene(canvas, MODEL_URL, reason !== '', options);
      } catch (error) {
        if (reason) throw error;
        reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
        // O canvas já tem contexto WebGPU: um canvas novo recebe o WebGL2.
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        canvas = fresh;
        bind(canvas);
        scene = await createEstateScene(canvas, MODEL_URL, true, options);
      }
    } catch (error) {
      canvas.hidden = true;
      load.disabled = false;
      const why = error instanceof Error ? error.message : 'falha';
      reportBackend('poster', why);
      status.textContent = `A maquete não abriu (${why}). A planta e a tabela acima continuam valendo.`;
      return;
    } finally {
      root.removeAttribute('aria-busy');
    }
    scene.setWallHeight(Number(walls.value) / 100);
    load.hidden = true;
    overlay.hidden = false;
    walls.parentElement!.hidden = false;
    reset.hidden = false;
    root.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    build();
    canvas.focus();
    status.textContent = `Maquete da Opção ${plan()} aberta em ${scene.backend}. Escolha um cômodo para ver a área.`;
  });
}
