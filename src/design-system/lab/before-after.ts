/**
 * Antes e depois (/lab/spatial/#before-after, #72). Componente nativo: um `input type="range"`
 * sobre o par de imagens move um `clip-path` na imagem de depois. Sem JavaScript, o par fica lado
 * a lado (o CSS só sobrepõe as imagens com `.is-live`).
 *
 * Teclado: setas andam 1%, Page Up/Down 10%, Home/End vão às pontas (comportamento nativo do
 * range); o valor é anunciado por `aria-valuetext` ("60% antes, 40% depois").
 */
const describe = (value: number) => `${value}% antes, ${100 - value}% depois`;

export function mountBeforeAfter(section: HTMLElement): void {
  for (const figure of section.querySelectorAll<HTMLElement>('[data-ba]')) {
    const range = figure.querySelector<HTMLInputElement>('.ba__range');
    if (!range) continue;
    const sync = () => {
      const value = Number(range.value);
      figure.style.setProperty('--ba-pos', `${value}%`);
      range.setAttribute('aria-valuetext', describe(value));
    };
    range.addEventListener('input', sync);
    sync();
    range.hidden = false;
    figure.classList.add('is-live');
  }
}
