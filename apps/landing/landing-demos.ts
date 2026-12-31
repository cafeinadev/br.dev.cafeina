/// <reference types="vite/client" />
// Nome na tela do computador, laje em camadas, hora do sol e café em loop.
import { montarComputador } from './landing-computador.ts';
import { limitar, perseguir, Sequencia } from './landing-quadros.ts';
import { mensagem } from './landing-topo.ts';
import sol1 from './media/sol-1.webp?url&no-inline';
import sol2 from './media/sol-2.webp?url&no-inline';
import sol4 from './media/sol-4.webp?url&no-inline';
import sol5 from './media/sol-5.webp?url&no-inline';
import sol6 from './media/sol-6.webp?url&no-inline';
import sol7 from './media/sol-7.webp?url&no-inline';
import sol8 from './media/sol-8.webp?url&no-inline';

const LAJE = Object.values(
  import.meta.glob<string>('./media/laje-cena/*.webp', {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  }),
);
/** Quadro em que cada etapa da laje termina: escoras, vigotas, lajotas, malha e concreto. */
const ETAPAS = [0, 16, 34, 43, 63];

// Fica no R2 (apps/lab/media/videos.json). Sem ele, a foto do fecho continua no lugar.
const CAFE = 'https://media.cafeina.dev.br/videos/koar-loop.48ef59c9b7e7.mp4';

type Hora = { hora: string; luz: string; ceu: string; noite?: true };

// Texto branco só no amanhecer: no pôr do sol o céu é claro, e o escuro é que passa de 4,5:1.
const HORAS: Hora[] = [
  { hora: '5:48', luz: 'O sol acabou de nascer', ceu: '#765a5b', noite: true },
  { hora: '6:36', luz: 'Sol direto na varanda', ceu: '#b9acb3' },
  { hora: '8:00', luz: 'Sol direto na varanda', ceu: '#b0c5d7' },
  { hora: '10:00', luz: 'A sombra avança', ceu: '#b0c5d7' },
  { hora: '12:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '15:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '17:00', luz: 'Varanda na sombra', ceu: '#b4bdcb' },
  { hora: '17:48', luz: 'O sol está se pondo', ceu: '#b69694' },
];

/** Sem animação pela rolagem: movimento reduzido ou economia de dados. */
const parado = () =>
  document.documentElement.classList.contains('economia') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

const pegar = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Baixa um quadro e avisa quando ele já pode ser desenhado. */
const baixar = (endereco: string) => {
  const imagem = new Image();
  imagem.src = endereco;
  return imagem.decode();
};

/**
 * Deixa a cena na mão de quem visita. A rolagem faz só a entrada: uma vez, enquanto a seção chega,
 * o valor vai do mínimo até o que está no HTML. O primeiro uso do controle encerra a entrada, e
 * dali em diante só ele muda a cena.
 */
function conduzir(
  secao: HTMLElement,
  controle: HTMLInputElement,
  entrada: Promise<unknown>,
  aplicar: (valor: number) => void,
) {
  const imagem = secao.querySelector('img')!;
  const min = Number(controle.min);
  const final = Number(controle.defaultValue) - min;
  const seguir = perseguir(controle.valueAsNumber - min, aplicar);
  const fim = new AbortController();
  let chegou = 0;
  let naMao = false;
  let antes = { valor: controle.value, naMao };
  /** De 0, com a imagem apontando na base da tela, a 1, com a seção quase toda à vista. */
  const lido = () => {
    const topo = imagem.getBoundingClientRect().top;
    const falta = secao.getBoundingClientRect().bottom - innerHeight * 1.08;
    const andado = innerHeight * 0.8 - topo;
    return falta <= 0 ? 1 : limitar(andado / (andado + falta));
  };
  const entrar = () => {
    if (naMao) return;
    const agora = lido();
    // Rolar de volta não desmonta o que já entrou.
    if (agora < chegou) return;
    chegou = agora;
    controle.value = String(Math.round(chegou * final) + min);
    seguir(chegou * final);
    if (chegou === 1) fim.abort();
  };
  const usar = () => seguir(controle.valueAsNumber - min, parado());
  controle.addEventListener('input', () => {
    naMao = true;
    controle.removeAttribute('autocomplete');
    usar();
  });
  // O dedo que rola a página por cima do controle muda o valor ao encostar: desfaz quando rola.
  controle.addEventListener('pointerdown', () => {
    antes = { valor: controle.value, naMao };
  });
  controle.addEventListener('pointercancel', () => {
    controle.value = antes.valor;
    naMao = antes.naMao;
    if (!naMao && chegou < 1) controle.autocomplete = 'off';
    usar();
  });
  aplicar(controle.valueAsNumber - min);
  // O navegador pode devolver, ao recarregar, o valor que a pessoa tinha escolhido.
  if (parado() || controle.value !== controle.defaultValue) return;
  entrada.then(
    () => {
      // Com a cena já à vista, voltar ao começo seria um salto: fica o valor do HTML.
      if (naMao || lido() > 0) return;
      addEventListener('scroll', entrar, { passive: true, signal: fim.signal });
      addEventListener('resize', entrar, { signal: fim.signal });
      // Só a escolha da pessoa volta com o histórico: o meio da entrada não é escolha.
      controle.autocomplete = 'off';
      controle.value = controle.min;
      seguir(0, true);
    },
    () => {
      // Sem o primeiro quadro não há entrada, e o controle funciona do mesmo jeito.
    },
  );
}

/** Baixa e liga cada demonstração só quando ela chega perto da tela. */
function aoChegar(alvo: HTMLElement, montar: () => void) {
  const io = new IntersectionObserver(
    (entradas) => {
      if (!entradas.some((entrada) => entrada.isIntersecting)) return;
      io.disconnect();
      montar();
    },
    { rootMargin: '600px 0px' },
  );
  io.observe(alvo);
}

function montarNome() {
  const nome = pegar<HTMLInputElement>('nome');
  const botoes = document.querySelectorAll<HTMLAnchorElement>('[data-whatsapp]');
  const padrao = pegar<HTMLAnchorElement>('whatsapp').href;
  const mostrar = () => {
    const empresa = nome.value.trim();
    pegar('marca').textContent = empresa || 'Sua empresa';
    for (const botao of botoes) botao.href = empresa ? mensagem({ empresa }) : padrao;
  };
  nome.addEventListener('input', mostrar);
  mostrar();
}

function montarLaje() {
  const etapa = pegar<HTMLInputElement>('etapa');
  const pilha = document.querySelector<HTMLElement>('.pilha')!;
  const pecas = [...document.querySelectorAll<HTMLElement>('.pecas li')];
  const canvas = document.createElement('canvas');
  const tinta = canvas.getContext('2d')!;
  canvas.width = 1080;
  canvas.height = 694;
  canvas.setAttribute('aria-hidden', 'true');

  // Parada, a cena baixa só um quadro por etapa. No celular, metade deles.
  const passo = innerWidth <= 860 ? 2 : 1;
  const indices = parado() ? ETAPAS : LAJE.map((_, i) => i).filter((i) => i % passo === 0);
  let agora = 4;
  let pintado: HTMLImageElement | undefined;
  const pintar = () => {
    const base = Math.min(3, Math.floor(agora));
    const alvo = ETAPAS[base]! + (ETAPAS[base + 1]! - ETAPAS[base]!) * (agora - base);
    const quadro = sequencia.perto(
      indices.length === ETAPAS.length
        ? Math.round(agora)
        : Math.min(indices.length - 1, Math.round(alvo / passo)),
    );
    if (!quadro || quadro === pintado) return;
    pintado = quadro;
    tinta.drawImage(quadro, 0, 0);
    if (!canvas.isConnected) pilha.append(canvas);
    pilha.classList.add('viva');
  };
  const sequencia = new Sequencia(pintar);
  conduzir(pegar('laje'), etapa, parado() ? Promise.resolve() : baixar(LAJE[0]!), (valor) => {
    agora = valor;
    const atual = Math.round(valor);
    pecas.forEach((peca, i) => peca.classList.toggle('on', i === atual));
    etapa.setAttribute('aria-valuetext', pecas[atual]!.textContent!.trim().replace(/\s+/g, ' '));
    pintar();
  });
  void sequencia.carregar(indices.map((i) => LAJE[i]!));
}

function montarSol() {
  const secao = pegar('sol');
  const controle = pegar<HTMLInputElement>('hora');
  const ceu = secao.querySelector<HTMLElement>('.ceu')!;
  const imagens = [sol1, sol2, null, sol4, sol5, sol6, sol7, sol8].map((endereco) => {
    if (!endereco) return ceu.querySelector('img')!;
    const imagem = new Image();
    imagem.alt = '';
    imagem.decoding = 'async';
    imagem.src = endereco;
    return imagem;
  });
  ceu.append(...imagens);
  ceu.classList.add('viva');
  conduzir(secao, controle, Promise.all([sol1, sol2].map(baixar)), (valor) => {
    const atual = Math.round(valor);
    const base = Math.floor(valor);
    // A hora seguinte aparece por cima da atual, então a luz muda sem escurecer no meio.
    imagens.forEach((imagem, i) => {
      imagem.classList.toggle('on', i === atual);
      imagem.style.opacity = String(i === base ? 1 : i === base + 1 ? valor - base : 0);
    });
    const hora = HORAS[atual]!;
    secao.querySelector('output b')!.textContent = hora.hora;
    secao.querySelector('output span')!.textContent = hora.luz;
    secao.classList.toggle('noite', Boolean(hora.noite));
    secao.style.setProperty('--ceu', hora.ceu);
    controle.setAttribute('aria-valuetext', `${hora.hora}, ${hora.luz}`);
  });
}

function montarCafe() {
  const secao = pegar('contato');
  const video = document.createElement('video');
  const botao = document.createElement('button');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.setAttribute('aria-hidden', 'true');
  botao.type = 'button';
  botao.className = 'pausa';
  botao.hidden = true;

  let pausado = false;
  let visivel = false;
  // Só toca com a seção na tela e a aba aberta. O navegador pode recusar, e aí fica a foto.
  const decidir = () => {
    if (visivel && !pausado && !document.hidden) void video.play().catch(() => {});
    else video.pause();
    botao.textContent = pausado ? 'Tocar vídeo' : 'Pausar vídeo';
  };
  botao.addEventListener('click', () => {
    pausado = !pausado;
    decidir();
  });
  video.addEventListener('playing', () => {
    video.classList.add('on');
    botao.hidden = false;
  });
  video.addEventListener('error', () => {
    video.classList.remove('on');
    botao.hidden = true;
  });
  document.addEventListener('visibilitychange', decidir);
  new IntersectionObserver((entradas) => {
    visivel = entradas.at(-1)!.isIntersecting;
    decidir();
  }).observe(secao);

  video.src = CAFE;
  secao.querySelector('picture')!.append(video);
  secao.append(botao);
}

export function montarDemos() {
  montarNome();
  montarComputador(parado);
  aoChegar(pegar('laje'), montarLaje);
  aoChegar(pegar('sol'), montarSol);
  if (!parado()) aoChegar(pegar('contato'), montarCafe);
}
