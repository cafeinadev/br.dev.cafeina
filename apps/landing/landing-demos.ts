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

const HORAS: Hora[] = [
  { hora: '5:48', luz: 'O sol acabou de nascer', ceu: '#765a5b', noite: true },
  { hora: '6:36', luz: 'Sol direto na varanda', ceu: '#b9acb3' },
  { hora: '8:00', luz: 'Sol direto na varanda', ceu: '#b0c5d7' },
  { hora: '10:00', luz: 'A sombra avança', ceu: '#b0c5d7' },
  { hora: '12:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '15:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '17:00', luz: 'Varanda na sombra', ceu: '#b4bdcb' },
  { hora: '17:48', luz: 'O sol está se pondo', ceu: '#b69694', noite: true },
];

/** Sem rolagem conduzida: movimento reduzido ou economia de dados. */
const parado = () =>
  document.documentElement.classList.contains('economia') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches;

const pegar = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * Liga um controle à rolagem da cena presa. A rolagem é a posição única: arrastar o controle rola
 * a página até o ponto certo. Se a cena não está presa, o controle age sozinho.
 */
function conduzir(
  secao: HTMLElement,
  controle: HTMLInputElement,
  aplicar: (valor: number) => void,
) {
  const cena = secao.querySelector<HTMLElement>('.cena')!;
  const min = Number(controle.min);
  const passos = Number(controle.max) - min;
  const seguir = perseguir(controle.valueAsNumber - min, aplicar);
  let topo = 0;
  let curso = 0;
  const lido = () => limitar(((topo - secao.getBoundingClientRect().top) / curso - 0.04) / 0.84);
  const rolar = () => {
    if (curso < 40) return;
    const valor = lido() * passos;
    controle.value = String(Math.round(valor) + min);
    seguir(valor);
  };
  const medir = () => {
    // Cena mais alta que a tela: prende pela base, para a imagem e o controle ficarem à vista.
    topo = Math.min(0, innerHeight - cena.offsetHeight);
    curso = secao.offsetHeight - cena.offsetHeight;
    cena.style.setProperty('--topo', `${topo}px`);
    rolar();
  };
  controle.addEventListener('input', () => {
    const valor = controle.valueAsNumber - min;
    if (curso < 40) {
      seguir(valor, parado());
      return;
    }
    const inicio = secao.getBoundingClientRect().top + scrollY - topo;
    scrollTo({
      top: inicio + (0.04 + (valor / passos) * 0.84) * curso,
      behavior: 'instant',
    });
  });
  addEventListener('scroll', rolar, { passive: true });
  addEventListener('resize', medir);
  aplicar(controle.valueAsNumber - min);
  medir();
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
  conduzir(pegar('laje'), etapa, (valor) => {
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
  conduzir(secao, controle, (valor) => {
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
