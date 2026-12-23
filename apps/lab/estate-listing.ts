// Módulos sob demanda de /lab/real-estate/ (#169, #170). A página funciona sem eles: filtros,
// contagem e troca de planta são CSS. Aqui ficam a contagem por região, o mapa da busca como
// atalho dos rádios, o OpenStreetMap carregado a pedido e o CTA com a planta escolhida.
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
