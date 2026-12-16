// Mapa corporal de sintomas (#92). O formulário e o :has() já fazem o essencial sem script;
// aqui entram o clique no corpo, o status anunciado e a entrada em sequência do Padrão A.

const SPECS_BY_REGION: Record<string, readonly string[]> = {
  cabeca: ['Enxaquecas e cefaleias'],
  ouvidos: ['Reabilitação vestibular', 'Zumbido (tinnitus)'],
  rosto: ['DTM (disfunção temporomandibular)', 'Paralisia facial'],
  pescoco: ['Traumato-ortopedia'],
  coluna: ['Traumato-ortopedia'],
  maos: ['Reumatologia', 'Traumato-ortopedia'],
  quadril: ['Traumato-ortopedia', 'Gerontologia'],
  joelhos: ['Traumato-ortopedia'],
  pes: ['Gerontologia', 'Neurologia adulta'],
  corpo: ['Reumatologia', 'Neurologia adulta'],
};

const listFormat = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

export function mountSymptomMap(section: HTMLElement): void {
  const form = section.querySelector<HTMLFormElement>('#sm-form');
  const figure = section.querySelector<SVGSVGElement>('#sm-figure');
  const status = section.querySelector<HTMLElement>('#sm-status');
  if (!form || !figure || !status) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const inputs = Array.from(form.querySelectorAll<HTMLInputElement>('input[name="regiao"]'));
  const labelOf = (input: HTMLInputElement) =>
    input.closest('label')?.querySelector('strong')?.textContent?.trim() ?? input.value;

  const announce = () => {
    const checked = inputs.filter((i) => i.checked);
    if (!checked.length) {
      status.textContent = 'Nenhuma região marcada.';
      return;
    }
    const specs = [...new Set(checked.flatMap((i) => SPECS_BY_REGION[i.value] ?? []))];
    const regions = listFormat.format(checked.map(labelOf));
    status.textContent = `${checked.length === 1 ? 'Região marcada' : 'Regiões marcadas'}: ${regions}. Especialidades: ${listFormat.format(specs)}.`;
  };

  const pulse = (region: string) => {
    if (reduced.matches) return;
    figure.querySelectorAll<SVGElement>(`[data-region="${region}"]`).forEach((el) => {
      el.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }],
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
      figure.querySelectorAll<SVGGraphicsElement>('.sm-body > *, [data-region]'),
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
