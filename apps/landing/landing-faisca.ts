/// <reference types="vite/client" />
// Introdução: a faísca acende o estúdio até a foto da abertura, enquanto o título se decifra.
// O vídeo fica no R2 (apps/lab/media/videos.json). Sem ele, a luz abre a partir da faísca em CSS.
const DEITADO = 'https://media.cafeina.dev.br/videos/faisca.a96483cc763a.mp4';
const EM_PE = 'https://media.cafeina.dev.br/videos/faisca-em-pe.0b9c152ceadd.mp4';
const SINAIS = 'AEIOUKRSTX01234579#%&*+=/<>{}';
/** Letra estreita recebe sinal estreito, para não invadir a vizinha. */
const ESTREITOS = 'il1|/!:;';
/** Tempo máximo de espera pelo vídeo: depois disso a introdução segue só com CSS. */
const ESPERA = 1600;

/** Embaralha as letras do título e resolve da esquerda para a direita, sem mexer nas linhas. */
export function decifrar(titulo: HTMLElement, duracao: number): () => void {
  const texto = titulo.textContent!;
  const letras: { caixa: HTMLElement; certa: string; quando: number; sinais: string }[] = [];
  const frase = document.createElement('span');
  frase.setAttribute('aria-hidden', 'true');
  const total = texto.replace(/\s/g, '').length;
  for (const palavra of texto.split(' ')) {
    const grupo = document.createElement('span');
    grupo.className = 'palavra';
    for (const certa of palavra) {
      const caixa = document.createElement('span');
      caixa.textContent = certa;
      grupo.append(caixa);
      const quando = (letras.length / total) * 0.72 + Math.random() * 0.28;
      letras.push({ caixa, certa, quando: quando * duracao, sinais: SINAIS });
    }
    if (frase.childNodes.length) frase.append(' ');
    frase.append(grupo);
  }
  titulo.setAttribute('aria-label', texto);
  titulo.replaceChildren(frase);
  // Cada letra guarda a própria largura: o sinal trocado não empurra a palavra.
  const larguras = letras.map(({ caixa }) => caixa.getBoundingClientRect().width);
  const corpo = parseFloat(getComputedStyle(titulo).fontSize);
  letras.forEach((letra, i) => {
    const { caixa } = letra;
    if (larguras[i]! < corpo * 0.42) letra.sinais = ESTREITOS;
    caixa.style.width = `${larguras[i]! / corpo}em`;
    caixa.className = 'ruido';
  });

  let pedido = 0;
  let inicio = 0;
  let troca = 0;
  const terminar = () => {
    cancelAnimationFrame(pedido);
    titulo.textContent = texto;
    titulo.removeAttribute('aria-label');
  };
  const passo = (agora: number) => {
    inicio ||= agora;
    const t = agora - inicio;
    const trocar = agora - troca > 55;
    if (trocar) troca = agora;
    let faltam = 0;
    for (const letra of letras) {
      if (t >= letra.quando) {
        if (letra.caixa.className) {
          letra.caixa.textContent = letra.certa;
          letra.caixa.className = '';
        }
        continue;
      }
      faltam++;
      // A letra só começa a piscar um pouco antes de resolver: o título nasce da esquerda.
      const acesa = t > letra.quando - duracao * 0.45;
      if (trocar)
        letra.caixa.textContent = acesa
          ? letra.sinais[Math.floor(Math.random() * letra.sinais.length)]!
          : '\u00a0';
    }
    if (faltam) pedido = requestAnimationFrame(passo);
    else terminar();
  };
  passo(performance.now());
  return terminar;
}

/** Toca a introdução e resolve quando a foto da abertura está à vista. */
export async function acender(fita: HTMLElement): Promise<void> {
  const escuro = fita.querySelector<HTMLElement>('.escuro')!;
  const titulo = fita.querySelector<HTMLElement>('h1')!;
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  const emPe = matchMedia('(max-aspect-ratio: 1/1)').matches;
  video.src = emPe ? EM_PE : DEITADO;
  fita.classList.add('acendendo');

  // Rolar, tocar ou usar o teclado pula a introdução.
  const corte = new AbortController();
  const pulou = new Promise<'pulou'>((pronto) => {
    for (const gesto of ['scroll', 'wheel', 'touchmove', 'pointerdown', 'keydown'])
      addEventListener(gesto, () => pronto('pulou'), { passive: true, signal: corte.signal });
  });
  const esperar = (ms: number) => new Promise<'tempo'>((ok) => setTimeout(() => ok('tempo'), ms));
  const evento = (nome: string) =>
    new Promise<string>((ok) => video.addEventListener(nome, () => ok(nome), { once: true }));

  const luzes = () =>
    new Promise<string>((ok) =>
      video.addEventListener(
        'timeupdate',
        () => video.currentTime > (emPe ? 2.7 : 2) && ok('luzes'),
      ),
    );
  const falhou = evento('error');
  const chegou = await Promise.race([evento('canplaythrough'), falhou, pulou, esperar(ESPERA)]);
  let parar = () => {};
  if (chegou !== 'pulou') {
    let tocando = false;
    if (chegou === 'canplaythrough') {
      escuro.append(video);
      tocando = await video.play().then(
        () => true,
        () => false,
      );
    }
    // O título começa quando as luzes do estúdio acendem.
    if (tocando) await Promise.race([luzes(), falhou, pulou, esperar(6000)]);
    else {
      video.remove();
      escuro.classList.add('abrindo');
      await Promise.race([esperar(700), pulou]);
    }
    parar = decifrar(titulo, 2200);
    fita.classList.add('decifrando');
    await Promise.race(
      tocando ? [evento('ended'), falhou, pulou, esperar(5000)] : [esperar(1900), pulou],
    );
  }
  corte.abort();
  video.pause();
  if (scrollY > 0) parar();
  fita.classList.add('acesa');
  await esperar(700);
  escuro.remove();
}
