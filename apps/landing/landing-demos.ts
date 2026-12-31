/// <reference types="vite/client" />
// Nome na tela do computador, laje em camadas, hora do sol e café em loop.
import laje1 from './media/laje-1.webp?url&no-inline';
import laje2 from './media/laje-2.avif?url&no-inline';
import laje3 from './media/laje-3.avif?url&no-inline';
import laje4 from './media/laje-4.avif?url&no-inline';
import sol1 from './media/sol-1.webp?url&no-inline';
import sol2 from './media/sol-2.webp?url&no-inline';
import sol4 from './media/sol-4.webp?url&no-inline';
import sol5 from './media/sol-5.webp?url&no-inline';
import sol6 from './media/sol-6.webp?url&no-inline';
import sol7 from './media/sol-7.webp?url&no-inline';
import sol8 from './media/sol-8.webp?url&no-inline';

// Fica no R2 (apps/lab/media/videos.json). Sem ele, a foto do fecho continua no lugar.
const CAFE = 'https://media.cafeina.dev.br/videos/koar-loop.48ef59c9b7e7.mp4';

type Hora = { hora: string; luz: string; ceu: string; noite?: true };

const HORAS: Hora[] = [
  { hora: '5:48', luz: 'O sol acabou de nascer', ceu: '#765a5b', noite: true },
  { hora: '6:36', luz: 'Sol direto na varanda', ceu: '#b9acb3' },
  { hora: '8:00', luz: 'Sol direto na varanda', ceu: '#b0c5d7' },
  { hora: '10:00', luz: 'O sol sobe e a sombra avança', ceu: '#b0c5d7' },
  { hora: '12:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '15:00', luz: 'Varanda na sombra', ceu: '#b0c5d7' },
  { hora: '17:00', luz: 'Varanda na sombra', ceu: '#b4bdcb' },
  { hora: '17:48', luz: 'O sol está se pondo', ceu: '#b69694', noite: true },
];

const pegar = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Coloca as imagens que faltam em volta da que já está no HTML e devolve todas em ordem. */
function empilhar(caixa: HTMLElement, enderecos: (string | null)[]) {
  const pronta = caixa.querySelector('img')!;
  const imagens = enderecos.map((endereco) => {
    if (!endereco) return pronta;
    const imagem = new Image();
    imagem.alt = '';
    imagem.decoding = 'async';
    imagem.src = endereco;
    return imagem;
  });
  pronta.classList.add('on');
  caixa.append(...imagens.filter((imagem) => imagem !== pronta));
  caixa.classList.add('viva');
  return imagens;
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
  const whatsapp = pegar<HTMLAnchorElement>('whatsapp');
  const padrao = whatsapp.href;
  const mostrar = () => {
    const empresa = nome.value.trim();
    pegar('marca').textContent = empresa || 'Sua empresa';
    whatsapp.href = empresa
      ? `https://wa.me/5581997070825?text=${encodeURIComponent(`Oi, Thiago! Sou da ${empresa} e quero conversar sobre um site.`)}`
      : padrao;
  };
  nome.addEventListener('input', mostrar);
  mostrar();
}

function montarLaje() {
  const etapa = pegar<HTMLInputElement>('etapa');
  const imagens = empilhar(document.querySelector<HTMLElement>('.pilha')!, [
    laje1,
    laje2,
    laje3,
    laje4,
    null,
  ]);
  const pecas = [...document.querySelectorAll<HTMLElement>('.pecas li')];
  const mostrar = () => {
    const atual = etapa.valueAsNumber - 1;
    imagens.forEach((imagem, i) => imagem.classList.toggle('on', i === atual));
    pecas.forEach((peca, i) => peca.classList.toggle('on', i === atual));
    etapa.setAttribute('aria-valuetext', pecas[atual]!.textContent!.trim().replace(/\s+/g, ' '));
  };
  etapa.addEventListener('input', mostrar);
  mostrar();
}

function montarSol() {
  const secao = pegar('sol');
  const controle = pegar<HTMLInputElement>('hora');
  const imagens = empilhar(secao.querySelector<HTMLElement>('.ceu')!, [
    sol1,
    sol2,
    null,
    sol4,
    sol5,
    sol6,
    sol7,
    sol8,
  ]);
  const mostrar = () => {
    const atual = controle.valueAsNumber;
    const { hora, luz, ceu, noite } = HORAS[atual]!;
    imagens.forEach((imagem, i) => imagem.classList.toggle('on', i === atual));
    secao.querySelector('output b')!.textContent = hora;
    secao.querySelector('output span')!.textContent = luz;
    secao.classList.toggle('noite', Boolean(noite));
    secao.style.setProperty('--ceu', ceu);
    controle.setAttribute('aria-valuetext', `${hora}, ${luz}`);
  };
  controle.addEventListener('input', mostrar);
  mostrar();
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
  aoChegar(pegar('laje'), montarLaje);
  aoChegar(pegar('sol'), montarSol);
  const economia = document.querySelector('.fita.parada');
  if (!economia && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    aoChegar(pegar('contato'), montarCafe);
}
