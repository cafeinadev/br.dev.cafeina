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
  const params = new URLSearchParams(location.search);
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    if (params.get(input.name) === input.value) input.checked = true;
  }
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
    if (!announce) return;
    if (status) status.textContent = plural(total);
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(f)) url.searchParams.set(key, value);
    history.replaceState(history.state, '', url);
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
  const voiceBtn = form.querySelector<HTMLButtonElement>('#re-voice');
  if (voiceBtn && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
    void import('./voice-parser').then(({ attachVoiceInput, voiceFeedback, parseVoiceEstate }) => {
      attachVoiceInput(
        voiceBtn,
        (text) => {
          const parsed = parseVoiceEstate(text);
          const pick = (name: string, value: string | number | undefined) => {
            if (value === undefined) return null;
            const input = form.querySelector<HTMLInputElement>(
              `input[name="${name}"][value="${value}"]`,
            );
            if (!input) return null;
            input.checked = true;
            return input;
          };
          const changed = [
            pick('finalidade', parsed.finalidade),
            pick('regiao', parsed.regiao),
            pick('tipo', parsed.tipo),
            pick('quartos', parsed.quartos),
          ].find(Boolean);
          if (changed) {
            changed.dispatchEvent(new Event('change', { bubbles: true }));
            if (status) {
              status.textContent = `${voiceFeedback(parsed)} ${status.textContent ?? ''}`;
            }
          } else if (status) {
            status.textContent = `Voz: "${parsed.raw}". Não reconheci filtros.`;
          }
        },
        (msg) => {
          if (status) status.textContent = msg;
        },
      );
    });
  }
  update(false);
}

const PLAN_META: Record<
  string,
  {
    areaSqm: number;
    quartos: string;
    suites: string;
    banheiros: string;
    varanda: string;
    price: number;
    comfort: string;
  }
> = {
  '1': {
    areaSqm: 79,
    quartos: '3',
    suites: '1',
    banheiros: '2',
    varanda: '8,8 m²',
    price: 690000,
    comfort: 'Brisa SE/L pela varanda (8,8 m²) com exaustão cruzada',
  },
  '2': {
    areaSqm: 89,
    quartos: '3',
    suites: '1',
    banheiros: '2',
    varanda: '9,5 m²',
    price: 765000,
    comfort: 'Corredor de vento ampliado pela sala de 18,3 m²',
  },
  '3': {
    areaSqm: 92,
    quartos: '3',
    suites: '2',
    banheiros: '3',
    varanda: '9,8 m²',
    price: 815000,
    comfort: 'Duas suítes em fachadas opostas ampliam a exaustão',
  },
  '4': {
    areaSqm: 109,
    quartos: '3',
    suites: '2',
    banheiros: '3',
    varanda: '11,1 m²',
    price: 940000,
    comfort: 'Vão sala-varanda (35,3 m²) maximiza a renovação de ar',
  },
};

const fmtBrl = (value: number) =>
  `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const pdfPt = (n: number) => Number(n.toFixed(2)).toString();

function drawFloorplanSketch(
  box: { x: number; y: number; w: number; h: number },
  ops: string[],
  planId: string,
  rooms: Room[],
  encodeWinAnsi: (text: string) => string,
): void {
  const { x, y, w, h } = box;
  // Moldura e cabeçalho do croqui
  ops.push(`1 1 1 rg 0.84 0.83 0.78 RG 0.75 w ${pdfPt(x)} ${pdfPt(y)} ${pdfPt(w)} ${pdfPt(h)} re B`);
  ops.push(
    `0.96 0.95 0.93 rg ${pdfPt(x + 0.5)} ${pdfPt(y + h - 18.5)} ${pdfPt(w - 1)} 18 re f`,
  );
  ops.push(
    `0.15 0.16 0.13 rg BT /F2 7.4 Tf 1 0 0 1 ${pdfPt(x + 8)} ${pdfPt(y + h - 12.5)} Tm (${encodeWinAnsi(`PLANTA ESQUEMÁTICA — OPÇÃO ${planId} · VENTILAÇÃO SE/L`)}) Tj ET`,
  );

  if (rooms.length === 0) return;
  const maxW = Math.max(...rooms.map((r) => r.x + r.w));
  const maxH = Math.max(...rooms.map((r) => r.y + r.h));
  const padX = 18;
  const padTop = 26;
  const padBot = 20;
  const scale = Math.min((w - padX * 2) / maxW, (h - padTop - padBot) / maxH);
  const ox = x + (w - maxW * scale) / 2;
  const oy = y + padBot + (h - padTop - padBot - maxH * scale) / 2;

  for (const r of rooms) {
    const rx = ox + r.x * scale;
    const ry = oy + (maxH - r.y - r.h) * scale;
    const rw = r.w * scale;
    const rh = r.h * scale;
    if (r.id === 'varanda') {
      ops.push('0.98 0.95 0.84 rg 0.55 0.52 0.42 RG 0.7 w [3 2] 0 d');
    } else if (r.id === 'circulacao') {
      ops.push('0.93 0.93 0.91 rg 0.65 0.65 0.62 RG 0.5 w [] 0 d');
    } else {
      ops.push('0.97 0.97 0.95 rg 0.35 0.36 0.32 RG 0.7 w [] 0 d');
    }
    ops.push(`${pdfPt(rx)} ${pdfPt(ry)} ${pdfPt(rw)} ${pdfPt(rh)} re B`);

    if (r.id !== 'circulacao' && rw >= 16) {
      const label = r.name
        .replace(/^Banho.*/, 'WC')
        .replace(' para 2 ambientes', '')
        .replace('Área de serviço', 'Serviço')
        .replace('Varanda gourmet', 'Varanda');
      ops.push(
        `0.18 0.19 0.16 rg BT /F1 5.6 Tf 1 0 0 1 ${pdfPt(rx + 3)} ${pdfPt(ry + rh / 2 - 2)} Tm (${encodeWinAnsi(label)}) Tj ET`,
      );
    }
  }

  // Vetores de ventilação cruzada (brisa SE/L entrando pela varanda até a fachada oposta)
  const varanda = rooms.find((r) => r.id === 'varanda');
  if (varanda) {
    const vx = ox + (varanda.x + varanda.w * 0.35) * scale;
    const vy0 = oy + (maxH - (varanda.y + varanda.h * 0.85)) * scale;
    const vy1 = oy + (maxH - 0.5) * scale;
    const vx2 = ox + (varanda.x + varanda.w * 0.75) * scale;
    const rxEnd = ox + (maxW - 0.4) * scale;
    const ryMid = oy + (maxH - varanda.y * 0.78) * scale;
    ops.push('0.12 0.56 0.74 RG 1.1 w [4 2.5] 0 d');
    ops.push(`${pdfPt(vx)} ${pdfPt(vy0)} m ${pdfPt(vx)} ${pdfPt(vy1)} l S`);
    ops.push(`${pdfPt(vx2)} ${pdfPt(vy0)} m ${pdfPt(vx2 + 12)} ${pdfPt(ryMid)} l ${pdfPt(rxEnd)} ${pdfPt(ryMid)} l S`);
    ops.push('[] 0 d 0.12 0.56 0.74 rg');
    ops.push(
      `${pdfPt(vx)} ${pdfPt(vy1 + 4)} m ${pdfPt(vx - 3)} ${pdfPt(vy1 - 1.5)} l ${pdfPt(vx + 3)} ${pdfPt(vy1 - 1.5)} l f`,
    );
    ops.push(
      `${pdfPt(rxEnd + 4)} ${pdfPt(ryMid)} m ${pdfPt(rxEnd - 1.5)} ${pdfPt(ryMid + 3)} l ${pdfPt(rxEnd - 1.5)} ${pdfPt(ryMid - 3)} l f`,
    );
  }

  ops.push(
    `0.12 0.48 0.64 rg BT /F2 6.3 Tf 1 0 0 1 ${pdfPt(x + 8)} ${pdfPt(y + 7)} Tm (${encodeWinAnsi('Alísios SE (135°) / Leste (95°) · Entrada pela varanda → ventilação cruzada')}) Tj ET`,
  );
}

export function mountListing(section: HTMLElement): void {
  const cta = section.querySelector<HTMLAnchorElement>('[data-cta]');
  const status = section.querySelector<HTMLElement>('[data-plan-status]');
  const map = section.querySelector<HTMLElement>('[data-map]');
  const open = section.querySelector<HTMLAnchorElement>('[data-map-open]');
  const ventToggle = section.querySelector<HTMLInputElement>('[data-vent-toggle]');
  const pdfBtn = section.querySelector<HTMLButtonElement>('#re-pdf-btn');
  const leadName = section.querySelector<HTMLInputElement>('#re-lead-name');
  const leadContact = section.querySelector<HTMLInputElement>('#re-lead-contact');

  const initial = new URLSearchParams(location.search);
  for (const input of section.querySelectorAll<HTMLInputElement>('input[name="planta"]')) {
    if (initial.get('planta') === input.value) input.checked = true;
  }
  if (ventToggle && initial.has('vent')) ventToggle.checked = initial.get('vent') === '1';

  const shareUrl = (planId: string) => {
    const url = new URL(location.pathname, location.origin);
    url.searchParams.set('planta', planId);
    if (ventToggle?.checked) url.searchParams.set('vent', '1');
    url.hash = 'ficha-plantas';
    return url.href;
  };

  const currentPlan = () =>
    section.querySelector<HTMLInputElement>('input[name="planta"]:checked')?.value ?? '1';

  const update = (announce: boolean) => {
    const planId = currentPlan();
    const caption = section.querySelector(`[data-plan="${planId}"] caption`)?.textContent?.trim();
    if (!caption) return;
    if (cta) {
      const text = `Quero visitar o Residencial Maré Mansa, ${caption}.`;
      cta.href = `https://wa.me/?text=${encodeURIComponent(text)}`;
      cta.firstChild!.textContent = `Quero visitar a ${caption.split(' · ')[0]} `;
    }
    if (announce && status) status.textContent = `Mostrando a ${caption}.`;
  };
  section.addEventListener('change', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.name === 'planta') update(true);
    if (target === ventToggle && status) {
      status.textContent = ventToggle.checked
        ? 'Ventilação cruzada exibida na planta.'
        : 'Ventilação cruzada ocultada.';
    }
  });
  update(false);

  pdfBtn?.addEventListener('click', async () => {
    pdfBtn.disabled = true;
    const prevLabel = pdfBtn.textContent;
    pdfBtn.textContent = 'Gerando PDF…';
    try {
      const { downloadProposalPdf, createProposalCode, encodeWinAnsi } = await import(
        './proposal-pdf'
      );
      const planId = currentPlan();
      const meta = PLAN_META[planId] ?? PLAN_META['1']!;
      const rooms = readRooms(section, planId);
      const now = new Date();
      const code = createProposalCode(`mare-mansa-opcao-${planId}`, now.toISOString());
      const perSqm = Math.round(meta.price / meta.areaSqm);
      const reserve = Math.round(meta.price * 0.1);
      const balance = meta.price - reserve;

      downloadProposalPdf({
        source: 'real-estate',
        filename: `proposta-mare-mansa-opcao-${planId}-${code.toLowerCase()}.pdf`,
        code,
        title: `FICHA E PROPOSTA — RESIDENCIAL MARÉ MANSA (OPÇÃO ${planId})`,
        subtitle: 'Litoral Sul de Pernambuco · Empreendimento Demonstrativo',
        issuedAt: now,
        validDays: 15,
        lead: {
          name: leadName?.value.trim() || 'Interessado(a) — Visita / Reserva',
          contact: leadContact?.value.trim() || 'A informar no atendimento',
          city: 'Ipojuca / PE',
        },
        summaryPairs: [
          ['Tipologia', `Opção ${planId} · ${meta.areaSqm} m² privativos`],
          ['Dormitórios', `${meta.quartos} quartos (${meta.suites} suíte${meta.suites === '1' ? '' : 's'})`],
          ['Banheiros / Vagas', `${meta.banheiros} banheiros · 2 vagas`],
          ['Varanda gourmet', `${meta.varanda} (fachada nascente)`],
          ['Orientação solar', 'Nascente / mar (sol até ~11h)'],
          ['Ventos predominantes', 'SE 135° (abr–set) · E 95° (out–mar)'],
          ['Conforto térmico', meta.comfort],
        ],
        rows: [
          {
            item: `Unidade Opção ${planId}`,
            amount: `${meta.areaSqm} m²`,
            detail: `${meta.quartos} qts · ${meta.suites} suíte(s) · varanda ${meta.varanda}`,
            unit: `${fmtBrl(perSqm)}/m²`,
            subtotal: fmtBrl(meta.price),
          },
          {
            item: 'Vagas de garagem',
            amount: '2 vagas',
            detail: 'Vinculadas à unidade no subsolo',
            unit: 'Incluso',
            subtotal: 'Incluso',
          },
          {
            item: 'Sinal de reserva (ref.)',
            amount: '10%',
            detail: 'Condição demonstrativa para pré-reserva',
            unit: 'Ref.',
            subtotal: fmtBrl(reserve),
          },
          {
            item: 'Saldo / financiamento',
            amount: '90%',
            detail: 'Direto com incorporadora ou banco',
            unit: 'Ref.',
            subtotal: fmtBrl(balance),
          },
        ],
        totalLabel: 'VALOR DE REFERÊNCIA',
        totalValue: fmtBrl(meta.price),
        totalSubtext: `Referência ${fmtBrl(perSqm)}/m² · Pré-reserva estimada ${fmtBrl(reserve)}`,
        disclaimer:
          'Empreendimento e tabela de preços fictícios para demonstração do Cafeína Dev Creative Lab. Plantas ilustrativas sem escala de projeto executivo. Valores, disponibilidade e condições de reserva estão sujeitos a memorial descritivo e tabela vigente.',
        shareUrl: shareUrl(planId),
        drawSketch: (box, ops) => drawFloorplanSketch(box, ops, planId, rooms, encodeWinAnsi),
      });
      if (status) {
        status.textContent = `Ficha e proposta da Opção ${planId} baixada (${code}).`;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'erro inesperado';
      if (status) status.textContent = `Não foi possível gerar o PDF (${msg}).`;
    } finally {
      pdfBtn.disabled = false;
      pdfBtn.textContent = prevLabel;
    }
  });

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
