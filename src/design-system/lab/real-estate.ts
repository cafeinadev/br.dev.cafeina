export function mountEstate(section: HTMLElement) {
  const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
    section.querySelector<T>(selector)!;
  const stage = get('.estate-stage');
  const slider = get<HTMLInputElement>('[type=range]');
  const line = get('.estate-line');
  const before = get('[data-empty] figcaption');
  const caption = get('[role=status]');
  const living = caption.textContent;
  const buttons = section.querySelectorAll<HTMLButtonElement>('[data-mode]');
  let lastSplit = 32;
  let drag: number | null = null;
  let office = false;
  function render(value: number) {
    const x = Math.min(100, Math.max(0, value));
    const comparing = x > 0 && x < 100;
    if (comparing) lastSplit = x;
    stage.style.setProperty('--split', x + '%');
    slider.valueAsNumber = Math.round(x);
    slider.setAttribute(
      'aria-valuetext',
      Math.round(x) +
        '% vazia, ' +
        (100 - Math.round(x)) +
        '% ' +
        (office ? 'escritório' : 'sala de estar'),
    );
    line.hidden = !comparing;
    before.hidden = (stage.clientWidth * x) / 100 < 80;
    get('[data-office] figcaption').hidden = get('[data-living] figcaption').hidden =
      (stage.clientWidth * (100 - x)) / 100 < 125;
    const mode = comparing ? 'compare' : x === 0 ? 'full' : 'empty';
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  }
  function layout() {
    office = get<HTMLInputElement>('[value=office]').checked;
    get('[data-office]').hidden = !office;
    get('[data-living]').hidden = office;
    caption.textContent = office
      ? 'A escrivaninha recebe luz lateral. A poltrona verde cria um canto de leitura junto à varanda.'
      : living;
    render(slider.valueAsNumber);
  }
  function move(e: PointerEvent) {
    const rect = stage.getBoundingClientRect();
    render((100 * (e.clientX - rect.left)) / rect.width);
  }
  slider.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    slider.focus({ preventScroll: true });
    slider.setPointerCapture(e.pointerId);
    drag = e.pointerId;
    move(e);
  });
  slider.addEventListener('pointermove', (e) => {
    if (drag === e.pointerId) move(e);
  });
  slider.addEventListener('lostpointercapture', (e) => {
    if (drag === e.pointerId) {
      drag = null;
      // O controle nativo também tenta atualizar o valor no fim do toque.
      render(parseFloat(stage.style.getPropertyValue('--split')));
    }
  });
  slider.addEventListener('input', () => {
    if (drag === null) render(slider.valueAsNumber);
    else slider.valueAsNumber = Math.round(parseFloat(stage.style.getPropertyValue('--split')));
  });
  buttons.forEach((b) =>
    b.addEventListener('click', () =>
      render(b.dataset.mode === 'empty' ? 100 : b.dataset.mode === 'full' ? 0 : lastSplit),
    ),
  );
  get('fieldset').addEventListener('change', layout);
  section.querySelectorAll<HTMLElement>('[hidden]').forEach((el) => (el.hidden = false));
  stage.classList.add('is-ready');
  layout();
  new ResizeObserver(() => render(slider.valueAsNumber)).observe(stage);
}
