// Mapa corporal de sintomas (#92). O formulário e o :has() já fazem o essencial sem script;
// aqui entram o clique no corpo, o status anunciado, a mensagem para copiar e a entrada em
// sequência do Padrão A. As especialidades de cada região vêm do data-for do HTML.

const listFormat = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

export function mountSymptomMap(section: HTMLElement): void {
  const form = section.querySelector<HTMLFormElement>('#sm-form');
  const figure = section.querySelector<SVGSVGElement>('#sm-figure');
  const status = section.querySelector<HTMLElement>('#sm-status');
  const message = section.querySelector<HTMLElement>('#sm-message');
  const messageText = section.querySelector<HTMLElement>('#sm-message-text');
  const copy = section.querySelector<HTMLButtonElement>('#sm-copy');
  if (!form || !figure || !status || !message || !messageText || !copy) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="regiao"]'));
  const labelOf = (input: HTMLInputElement) =>
    input.closest('label')?.querySelector('strong')?.textContent?.trim() ?? input.value;

  const specs = Array.from(section.querySelectorAll<HTMLElement>('.sm-specs li')).map((li) => ({
    name: li.querySelector('strong')?.textContent?.trim() ?? '',
    regions: li.dataset.for?.split(' ') ?? [],
  }));

  const announce = () => {
    const checked = inputs.filter((i) => i.checked);
    message.hidden = copy.hidden = !checked.length;
    // Com seleção, a tela já mostra tudo isto nos cartões e na mensagem: o status fica só na voz.
    status.toggleAttribute('data-quiet', checked.length > 0);
    if (!checked.length) {
      status.textContent = 'Nenhuma região marcada.';
      return;
    }
    const regions = listFormat.format(checked.map(labelOf));
    const names = listFormat.format(
      specs
        .filter((spec) => checked.some((i) => spec.regions.includes(i.value)))
        .map((spec) => spec.name),
    );
    status.textContent = `${checked.length === 1 ? 'Região marcada' : 'Regiões marcadas'}: ${regions}. Especialidades: ${names}.`;
    messageText.textContent = `Olá! No mapa de sintomas, marquei: ${regions}. Gostaria de conversar sobre: ${names}.`;
  };

  const pulse = (region: string) => {
    if (reduced.matches) return;
    figure.querySelectorAll<SVGElement>(`[data-region="${region}"]`).forEach((el) => {
      el.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.06)' }, { transform: 'scale(1)' }],
        {
          duration: 320,
          easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
        },
      );
    });
  };

  form.addEventListener('change', (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.checked) pulse(input.value);
    announce();
  });

  // O reset limpa as caixas depois do evento; o anúncio espera o próximo quadro.
  form.addEventListener('reset', () => requestAnimationFrame(announce));

  // Sem permissão para a área de transferência, o texto fica selecionado para copiar à mão.
  copy.addEventListener('click', async () => {
    status.removeAttribute('data-quiet');
    try {
      await navigator.clipboard.writeText(messageText.textContent ?? '');
      status.textContent = 'Mensagem copiada.';
    } catch {
      getSelection()?.selectAllChildren(messageText);
      status.textContent = 'Não deu para copiar sozinho. O texto está selecionado: use copiar.';
    }
  });

  // O corpo é um espelho do formulário: o clique marca a caixa correspondente, sem tirar o foco.
  figure.addEventListener('click', (event) => {
    const region = (event.target as Element | null)
      ?.closest<SVGElement>('[data-region]')
      ?.getAttribute('data-region');
    const input = inputs.find((i) => i.value === region);
    if (!input) return;
    input.checked = !input.checked;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });

  // Padrão A: as formas entram de cima para baixo, em sequência. Movimento reduzido mostra o corpo pronto.
  if (!reduced.matches) {
    const shapes = Array.from(
      figure.querySelectorAll<SVGGraphicsElement>('.sm-body, [data-region]'),
    );
    shapes
      .map((el) => ({ el, y: el.getBBox().y }))
      .sort((a, b) => a.y - b.y)
      .forEach(({ el }, index) => {
        el.animate(
          [
            { transform: 'translateY(-8px) scale(0.9)', opacity: 0 },
            { transform: 'translateY(0) scale(1)', opacity: 1 },
          ],
          {
            duration: 420,
            delay: index * 45,
            easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
            fill: 'backwards',
          },
        );
      });
  }

  section.dataset.ready = 'true';
}
