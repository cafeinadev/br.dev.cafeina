import { initLabVideos, observeSections } from './route-mount';

const reducedMotion = initLabVideos();
const hero = document.querySelector<HTMLElement>('#hub-hero');
if (hero && !reducedMotion.matches) {
  // Sem o módulo, fica a foto da escultura.
  void import('./hero-rings').then((m) => m.mountHeroRings(hero)).catch(() => {});
}

const film = document.querySelector<HTMLVideoElement>('#film');
const frame = document.querySelector<HTMLSelectElement>('#film-frame');
const loop = document.querySelector<HTMLInputElement>('#film-loop');

if (film && frame && loop) {
  const updateFilm = () => {
    film.dataset.frame = frame.value;
    film.loop = loop.checked && !reducedMotion.matches;
  };
  frame.addEventListener('change', updateFilm);
  loop.addEventListener('change', updateFilm);
  const updateLoopPolicy = () => {
    loop.disabled = reducedMotion.matches;
    if (loop.disabled) loop.checked = false;
    updateFilm();
  };
  reducedMotion.addEventListener('change', updateLoopPolicy);
  updateLoopPolicy();
}

const SECTOR_PITCHES: Record<string, string> = {
  todos: 'abertos para explorar por setor, disciplina ou entrega.',
  construcao: 'para construtoras e indústria: 3D técnico, orçamento, proposta em PDF e identidade.',
  imobiliario: 'para incorporadoras e vendas: maquete 3D, insolação, plantas, ambientes e escopo.',
  marca: 'para produto, direção de arte, filme, tipografia cinética e automação de campanhas.',
  engenharia: 'para engenharia de interface, WebGPU, shaders, IA e fronteira do CSS nativo.',
};

const studiosSection = document.querySelector<HTMLElement>('#estudios');
const sectorNote = document.querySelector<HTMLElement>('#hub-sector-note');
const sectorRadios = Array.from(
  document.querySelectorAll<HTMLInputElement>('input[name="hub-sector"]'),
);

if (studiosSection && sectorNote && sectorRadios.length > 0) {
  const cards = Array.from(studiosSection.querySelectorAll<HTMLElement>('.hub-card'));
  const validSectors = new Set(sectorRadios.map((radio) => radio.value));

  const syncSector = (sector: string, updateUrl: boolean) => {
    const active = validSectors.has(sector) ? sector : 'todos';
    const count =
      active === 'todos'
        ? cards.length
        : cards.filter((card) => (card.dataset.sectors ?? '').split(/\s+/).includes(active)).length;
    const pitch = SECTOR_PITCHES[active] ?? SECTOR_PITCHES.todos;
    sectorNote.textContent = `${count} ${count === 1 ? 'estúdio' : 'estúdios'} ${pitch}`;

    if (updateUrl) {
      const url = new URL(location.href);
      if (active === 'todos') url.searchParams.delete('setor');
      else url.searchParams.set('setor', active);
      history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const initialSector = new URLSearchParams(location.search).get('setor') ?? 'todos';
  const initialRadio = sectorRadios.find((radio) => radio.value === initialSector);
  if (initialRadio) initialRadio.checked = true;
  syncSector(initialRadio ? initialRadio.value : 'todos', false);

  for (const radio of sectorRadios) {
    radio.addEventListener('change', () => {
      if (radio.checked) syncSector(radio.value, true);
    });
  }
}

observeSections({
  movimento: async (section) => {
    const { mountMotion } = await import('./motion-lab');
    mountMotion(section);
  },
  'scroll-experiences': async (section) => {
    const { mountScrollExperience } = await import('./scroll-experience');
    mountScrollExperience(section);
  },
  'creative-coding': async (section) => {
    const { mountParticles } = await import('./graphics');
    mountParticles(section);
  },
});
