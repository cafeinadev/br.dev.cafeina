import { observeSections } from '../route-mount';

// A ficha funciona sem JavaScript. O módulo só acrescenta o que precisa dele: o mapa interativo
// carregado a pedido (fachada estática até o clique), o texto do WhatsApp com a planta escolhida
// e o anúncio da troca de planta para leitores de tela.
const MAP_EMBED =
  'https://www.openstreetmap.org/export/embed.html?bbox=-35.02%2C-8.47%2C-34.92%2C-8.37&layer=mapnik';

observeSections({
  'real-estate': async (section) => {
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
  },
});
