/// <reference types="vite/client" />
// O site dentro do computador: cada ramo tem uma ação de verdade, e o resultado pode ir pelo
// WhatsApp. Sem este módulo, a tela continua como ilustração.
import { mensagem } from './landing-topo.ts';
import escoras from './media/laje-cena/00.webp?url&no-inline';
import vigotas from './media/laje-cena/16.webp?url&no-inline';
import lajotas from './media/laje-cena/34.webp?url&no-inline';
import malha from './media/laje-cena/43.webp?url&no-inline';
import concreto from './media/laje-cena/63.webp?url&no-inline';
import manha from './media/sol-3.webp?url&no-inline';
import meioDia from './media/sol-5.webp?url&no-inline';
import tarde from './media/sol-8.webp?url&no-inline';

/** Quadro, botão que leva à próxima etapa e aviso de cada etapa da laje. */
const LAJE = [
  [escoras, 'Pôr vigotas', 'Paredes e escoras no lugar'],
  [vigotas, 'Pôr lajotas', 'Vigotas no lugar'],
  [lajotas, 'Pôr a malha', 'Lajotas no lugar'],
  [malha, 'Pôr concreto', 'Malha de aço no lugar'],
  [concreto, 'Calcular material', 'Concreto no lugar'],
] as const;

const SOL = [
  ['8:00', manha, 'Sol direto na varanda'],
  ['12:00', meioDia, 'Varanda na sombra'],
  ['17:48', tarde, 'O sol está se pondo'],
] as const;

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

export function montarTela(secao: HTMLElement, parado: () => boolean) {
  const lente = secao.querySelector<HTMLElement>('.lente')!;
  const site = lente.querySelector<HTMLElement>('.site')!;
  const foto = site.querySelector<HTMLElement>('.foto')!;
  const empresa = secao.querySelector<HTMLInputElement>('#nome')!;

  const estado = criar('span', 'estado');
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
  };
  const enderecar = () => {
    const ramo = secao.querySelector('[name="ramo"]:checked + span')!.textContent!;
    mandar.href = mensagem({ empresa: empresa.value.trim(), ramo, resultado });
  };
  const concluir = (dados: Fim) => {
    titulo.textContent = dados.titulo;
    frase.textContent = dados.frase;
    resultado = dados.resultado;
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

  // --- Foto: a nova entra por cima da atual, só depois de pronta ---
  let pedida = '';
  const trocar = async (endereco: string) => {
    pedida = endereco;
    const nova = new Image();
    nova.alt = '';
    nova.draggable = false;
    nova.src = endereco;
    await nova.decode().catch(() => {});
    if (pedida !== endereco) return;
    const antigas = [...foto.children];
    foto.append(nova);
    const limpar = () => antigas.forEach((antiga) => antiga.remove());
    if (parado() || !antigas.length) limpar();
    else
      nova.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 380,
        easing: 'ease-out',
      }).onfinish = limpar;
  };
  const adiantar = (enderecos: string[]) => {
    if (!document.documentElement.classList.contains('economia'))
      for (const endereco of enderecos) new Image().src = endereco;
  };

  // --- Ações de cada ramo ---
  const ramos: Record<string, () => Node[]> = {
    obra() {
      let etapa = 0;
      const passos = criar('span', 'passos', ...LAJE.map(() => criar('span')));
      const ir = (nova: number) => {
        etapa = nova;
        const [quadro, proxima, dito] = LAJE[etapa]!;
        void trocar(quadro);
        avancar.textContent = proxima;
        voltar.disabled = !etapa;
        estado.textContent = `${etapa + 1} de ${LAJE.length}`;
        [...passos.children].forEach((passo, i) => passo.classList.toggle('on', i <= etapa));
        return dito;
      };
      const mover = (nova: number) => {
        aviso.textContent = `${ir(nova)}. Etapa ${nova + 1} de ${LAJE.length}.`;
        // O botão que se desliga perderia o foco.
        if (!nova) avancar.focus({ preventScroll: true });
      };
      const voltar = botao('←', 'outro', () => mover(etapa - 1));
      voltar.setAttribute('aria-label', 'Tirar a última peça');
      const avancar = botao('', 'principal', () => {
        if (etapa < LAJE.length - 1) mover(etapa + 1);
        else
          concluir({
            titulo: 'Sua laje está montada.',
            frase: 'Vigotas, lajotas, malha e concreto.',
            resultado: 'montei a laje com vigotas, lajotas, malha e concreto',
          });
      });
      ir(0);
      adiantar(LAJE.map(([quadro]) => quadro));
      return [criar('div', 'doca', voltar, passos, avancar)];
    },

    imovel() {
      let atual = 0;
      const legenda = criar('p', 'legenda');
      const horas = SOL.map(([hora], i) =>
        botao(hora, '', () => {
          ir(i);
          aviso.textContent = `${hora}. ${SOL[i]![2]}.`;
        }),
      );
      const ir = (nova: number) => {
        atual = nova;
        marcar(horas, atual);
        legenda.textContent = SOL[atual]![2];
        void trocar(SOL[atual]![1]);
      };
      ir(0);
      adiantar(SOL.map(([, imagem]) => imagem));
      const agendar = botao('Agendar visita', 'principal', () => {
        const [hora, , luz] = SOL[atual]!;
        concluir({
          titulo: `Visita às ${hora}.`,
          frase: `${luz}.`,
          resultado: `escolhi visitar o imóvel às ${hora} (${luz.toLowerCase()})`,
        });
      });
      return [legenda, criar('div', 'doca', grupo('Hora do dia', 'trilho', horas), agendar)];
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
    pedida = '';
    foto.replaceChildren();
    site.classList.remove('apagada');
    estado.textContent = aviso.textContent = '';
    abrir(false);
    uso.replaceChildren(...ramos[ramo]!());
  };
  secao.addEventListener('change', (evento) => {
    if ((evento.target as HTMLInputElement).name === 'ramo') mostrarRamo();
  });

  // A ilustração dá lugar aos controles, e a tela passa a existir para leitores de tela.
  site.querySelectorAll('.agenda, i, .barra span').forEach((parte) => parte.remove());
  site.querySelector('.barra')!.append(estado);
  site.append(uso, fim, aviso);
  site.classList.add('vivo');
  mostrarRamo();
  lente.removeAttribute('aria-hidden');
  lente.setAttribute('role', 'group');
  lente.setAttribute('aria-label', 'Site de exemplo na tela do computador');
}
