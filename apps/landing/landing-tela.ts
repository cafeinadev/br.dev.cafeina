/// <reference types="vite/client" />
// O site dentro do computador: cada ramo tem uma ação de verdade, e o resultado pode ir pelo
// WhatsApp. Sem este módulo, a tela continua como ilustração.
import { mensagem } from './landing-topo.ts';

/** Blocos de 40 × 20 cm com a junta: 12,5 por m². A 2,60 m de altura, são 32,5 por metro. */
const BLOCOS = 32.5;
const METROS = [2, 8] as const;

const LUZES = ['âmbar', 'rosa', 'verde'] as const;

/** Nome curto, nome inteiro e horários de cada dia. O traço na frente marca o que já foi ocupado. */
const DIAS = [
  ['Qui', 'quinta', ['9:00', '-10:30', '14:00']],
  ['Sex', 'sexta', ['-9:00', '10:30', '15:00']],
  ['Sáb', 'sábado', ['8:00', '9:30', '-11:00']],
] as const;

type Fim = { titulo: string; frase: string; resultado: string };

function criar<T extends keyof HTMLElementTagNameMap>(
  tag: T,
  classe = '',
  ...dentro: (Node | string)[]
) {
  const elemento = document.createElement(tag);
  if (classe) elemento.className = classe;
  elemento.append(...dentro);
  return elemento;
}

function botao(texto: string, classe: string, agir: () => void) {
  const elemento = criar('button', classe, texto);
  elemento.type = 'button';
  elemento.addEventListener('click', agir);
  return elemento;
}

function grupo(nome: string, classe: string, itens: HTMLElement[]) {
  const elemento = criar('div', classe, ...itens);
  elemento.setAttribute('role', 'group');
  elemento.setAttribute('aria-label', nome);
  return elemento;
}

const marcar = (itens: HTMLElement[], atual: number) =>
  itens.forEach((item, i) => item.setAttribute('aria-pressed', String(i === atual)));

export function montarTela(secao: HTMLElement) {
  const lente = secao.querySelector<HTMLElement>('.lente')!;
  const site = lente.querySelector<HTMLElement>('.site')!;
  const foto = site.querySelector<HTMLElement>('.foto')!;
  const planta = site.querySelector<HTMLElement>('.planta')!;
  const empresa = secao.querySelector<HTMLInputElement>('#nome')!;

  const aviso = criar('p', 'aviso');
  aviso.setAttribute('role', 'status');
  const uso = criar('div', 'uso');

  // --- Fim: o resultado e o convite para mandar ---
  const titulo = criar('b');
  const frase = criar('span');
  const texto = criar('p', '', titulo, frase);
  texto.tabIndex = -1;
  const mandar = criar('a', 'mandar', 'Mandar pelo WhatsApp');
  mandar.draggable = false;
  const mudar = botao('Mudar', 'outro', () => {
    abrir(false);
    aviso.textContent = 'Você pode mudar a escolha.';
    uso.querySelector<HTMLElement>('.principal')!.focus({ preventScroll: true });
  });
  const fim = criar('div', 'fecho', texto, mudar, mandar);
  let resultado = '';
  let concluido = 0;

  const abrir = (pronto: boolean) => {
    site.classList.toggle('pronto', pronto);
    fim.hidden = !pronto;
    uso.hidden = pronto;
    foto.inert = pronto;
  };
  const enderecar = () => {
    const ramo = secao.querySelector('[name="ramo"]:checked + span')!.textContent!;
    mandar.href = mensagem({ empresa: empresa.value.trim(), ramo, resultado });
  };
  const concluir = (dados: Fim) => {
    titulo.textContent = dados.titulo;
    frase.textContent = dados.frase;
    resultado = dados.resultado;
    secao.dispatchEvent(new CustomEvent('escolha', { detail: resultado }));
    concluido = performance.now();
    enderecar();
    abrir(true);
    aviso.textContent = `${dados.titulo} ${dados.frase} Se quiser, mande pelo WhatsApp.`;
    // O foco vai para o texto, e não para o link: Enter segurado não pode abrir o WhatsApp.
    texto.focus({ preventScroll: true });
  };
  mandar.addEventListener('click', (evento) => {
    // O segundo toque de um toque duplo em "concluir" cairia aqui sem querer.
    if (performance.now() - concluido < 600) evento.preventDefault();
  });
  empresa.addEventListener('input', enderecar);

  // --- Ações de cada ramo ---
  const ramos: Record<string, () => Node[]> = {
    obra() {
      let metros = 5;
      const conta = criar('p', 'legenda');
      const blocos = () => Math.ceil(metros * BLOCOS);
      const medida = () => `${metros} m × 2,60 m`;
      const mostrar = () => {
        site.style.setProperty('--m', String(metros));
        conta.textContent = `${medida()}: ${blocos()} blocos`;
        menos.disabled = metros === METROS[0];
        mais.disabled = metros === METROS[1];
      };
      const mudarPara = (novo: number) => {
        metros = novo;
        mostrar();
        aviso.textContent = `Parede de ${medida()}: ${blocos()} blocos.`;
        // O botão que se desliga perderia o foco.
        if (menos.disabled) mais.focus({ preventScroll: true });
        if (mais.disabled) menos.focus({ preventScroll: true });
      };
      const menos = botao('−', 'outro', () => mudarPara(metros - 1));
      const mais = botao('+', 'outro', () => mudarPara(metros + 1));
      menos.setAttribute('aria-label', 'Diminuir a parede');
      mais.setAttribute('aria-label', 'Aumentar a parede');
      mostrar();
      const pedir = botao('Pedir orçamento', 'principal', () =>
        concluir({
          titulo: `${blocos()} blocos.`,
          frase: `Parede de ${medida()}, sem contar perdas.`,
          resultado: `calculei uma parede de ${medida()}, com ${blocos()} blocos`,
        }),
      );
      return [conta, criar('div', 'doca', menos, mais, pedir)];
    },

    imovel() {
      let tres = false;
      let aberta = false;
      const dito = () => `${tres ? 3 : 2} quartos, cozinha ${aberta ? 'aberta' : 'fechada'}`;
      const quartos = [2, 3].map((n) =>
        botao(`${n} quartos`, '', () => {
          tres = n === 3;
          mudar();
        }),
      );
      const cozinha = botao('', 'cozinha', () => {
        aberta = !aberta;
        mudar();
      });
      const mostrar = () => {
        marcar(quartos, Number(tres));
        cozinha.textContent = aberta ? 'Fechar cozinha' : 'Abrir cozinha';
        planta.classList.toggle('tres', tres);
        planta.classList.toggle('aberta', aberta);
      };
      const mudar = () => {
        mostrar();
        aviso.textContent = `${dito()}.`;
      };
      planta.children[1]!.replaceWith(cozinha);
      foto.append(planta);
      mostrar();
      const querer = botao('Quero esta', 'principal', () =>
        concluir({
          titulo: 'Sua planta está pronta.',
          frase: `${dito()}.`,
          resultado: `montei uma planta de ${dito().replace(',', ' e')}`,
        }),
      );
      return [criar('div', 'doca', grupo('Quartos', 'trilho', quartos), querer)];
    },

    loja() {
      let acesa = false;
      let luz = 0;
      const mostrar = () => {
        site.classList.toggle('apagada', !acesa);
        site.dataset.luz = LUZES[luz]!;
        chave.setAttribute('aria-checked', String(acesa));
        marcar(cores, luz);
      };
      const chave = botao('Luz', 'chave', () => {
        acesa = !acesa;
        mostrar();
        aviso.textContent = acesa ? `Luminária acesa, luz ${LUZES[luz]}.` : 'Luminária apagada.';
      });
      chave.setAttribute('role', 'switch');
      chave.setAttribute('aria-label', 'Luz da luminária');
      const cores = LUZES.map((nome, i) => {
        const cor = botao('', `cor cor--${i}`, () => {
          acesa = true;
          luz = i;
          mostrar();
          aviso.textContent = `Luminária acesa, luz ${nome}.`;
        });
        cor.setAttribute('aria-label', `Luz ${nome}`);
        return cor;
      });
      mostrar();
      const comprar = botao('Comprar', 'principal', () => {
        acesa = true;
        mostrar();
        concluir({
          titulo: 'Boa escolha.',
          frase: `Luminária com luz ${LUZES[luz]}.`,
          resultado: `escolhi a luminária com luz ${LUZES[luz]}`,
        });
      });
      return [chave, criar('div', 'doca', grupo('Cor da luz', 'cores', cores), comprar)];
    },

    servico() {
      let dia = 1;
      let hora = '';
      const dias = DIAS.map(([curto, inteiro], i) => {
        const item = botao(curto, '', () => {
          dia = i;
          hora = '';
          mostrar();
          const livres = DIAS[i]![2].filter((h) => !h.startsWith('-'));
          aviso.textContent = `${inteiro}: horários livres ${livres.join(' e ')}.`;
        });
        item.setAttribute('aria-label', inteiro);
        return item;
      });
      const horas = DIAS[0][2].map((_, i) =>
        botao('', '', () => {
          hora = DIAS[dia]![2][i]!;
          mostrar();
          aviso.textContent = `${DIAS[dia]![1]}, ${hora}, escolhido. Falta confirmar.`;
        }),
      );
      const confirmar = botao('', 'principal', () => {
        const quando = `${DIAS[dia]![1]}, ${hora}`;
        concluir({
          titulo: `${quando[0]!.toUpperCase()}${quando.slice(1)}.`,
          frase: 'Horário escolhido.',
          resultado: `escolhi ${quando}`,
        });
      });
      const mostrar = () => {
        const lista: readonly string[] = DIAS[dia]![2];
        marcar(dias, dia);
        marcar(horas, lista.indexOf(hora));
        horas.forEach((item, i) => {
          item.disabled = lista[i]!.startsWith('-');
          item.textContent = lista[i]!.replace('-', '');
        });
        confirmar.disabled = !hora;
        confirmar.textContent = hora ? `Confirmar ${DIAS[dia]![1]} ${hora}` : 'Escolha a hora';
      };
      mostrar();
      return [
        criar('div', 'marcacao', grupo('Dia', 'trilho', dias), grupo('Horário', 'horas', horas)),
        criar('div', 'doca', confirmar),
      ];
    },
  };

  const mostrarRamo = () => {
    const ramo = secao.querySelector<HTMLInputElement>('[name="ramo"]:checked')!.value;
    foto.replaceChildren();
    site.classList.remove('apagada');
    aviso.textContent = '';
    abrir(false);
    uso.replaceChildren(...ramos[ramo]!());
  };
  secao.addEventListener('change', (evento) => {
    if ((evento.target as HTMLInputElement).name === 'ramo') mostrarRamo();
  });

  // A ilustração dá lugar aos controles, e a tela passa a existir para leitores de tela.
  site.querySelectorAll('.agenda, .planta, i, .barra span').forEach((parte) => parte.remove());
  site.append(uso, fim, aviso);
  site.classList.add('vivo');
  mostrarRamo();
  lente.removeAttribute('aria-hidden');
  lente.setAttribute('role', 'group');
  lente.setAttribute('aria-label', 'Site de exemplo na tela do computador');
}
