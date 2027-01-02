/// <reference types="vite/client" />
// Abertura conduzida pela rolagem: a foto do estúdio dá lugar aos quadros do vídeo, que entram no
// grão e terminam na luz amarela. Há uma sequência deitada e outra em pé, e só uma é baixada.
import { limitar, Sequencia } from './landing-quadros.ts';

const DEITADA = Object.values(
  import.meta.glob<string>('./media/cena-deitada/*.webp', {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  }),
);
const EM_PE = Object.values(
  import.meta.glob<string>('./media/cena-em-pe/*.webp', {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  }),
);

const suavizar = (valor: number) => valor * valor * (3 - 2 * valor);

/** Segundos que o botão "Role para ver" leva para passar os quadros e dar tempo de ler as falas. */
const PASSEIO = 2.4;

/** Trechos em que uma frase está na tela: o passeio freia para dar tempo de ler. */
const LEITURA = [
  [0.45, 0.58],
  [0.68, 0.8],
] as const;
const FREIO = 0.14;

/** Desce até o alvo do link no ritmo da cena. Qualquer gesto da pessoa devolve a rolagem a ela. */
function passear(fita: HTMLElement, link: HTMLAnchorElement, parado: () => boolean) {
  const alvo = document.querySelector<HTMLElement>(link.hash)!;
  let gesto: AbortController | undefined;
  link.addEventListener('click', (evento) => {
    if (parado() || evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
    evento.preventDefault();
    gesto?.abort();
    const controle = (gesto = new AbortController());
    const { signal } = controle;
    for (const tipo of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      addEventListener(tipo, () => controle.abort(), { passive: true, signal });
    let onde = scrollY;
    let antes = 0;
    let velocidade = 0;
    const passo = (agora: number) => {
      if (signal.aborted) return;
      const dt = Math.min(0.1, (agora - (antes || agora)) / 1000);
      antes = agora;
      const curso = Math.max(1, fita.offsetHeight - innerHeight);
      const falta = alvo.getBoundingClientRect().top + scrollY - onde;
      // Na luz amarela já não há o que ver, então acelera. Perto da seção, freia.
      const cena = -fita.getBoundingClientRect().top / curso;
      const lendo = LEITURA.some(([de, ate]) => cena > de - 0.03 && cena < ate);
      const pressa = cena > 0.88 ? 2.6 : lendo ? FREIO : 1;
      const ritmo = Math.min((curso / PASSEIO) * pressa, falta * 3 + 20);
      velocidade += (ritmo - velocidade) * Math.min(1, dt * 4);
      onde += Math.min(falta, velocidade * dt);
      scrollTo({ top: onde, behavior: 'instant' });
      if (falta > 1) requestAnimationFrame(passo);
      else {
        controle.abort();
        // A âncora nativa fecha o percurso: grava o endereço e leva o foco para a seção.
        location.hash = link.hash;
      }
    };
    requestAnimationFrame(passo);
  });
}

export function montarCena(fita: HTMLElement) {
  const canvas = fita.querySelector('canvas')!;
  const tinta = canvas.getContext('2d')!;
  const palco = fita.querySelector<HTMLElement>('.palco')!;
  const luz = fita.querySelector<HTMLElement>('.luz')!;
  const aviso = fita.querySelector<HTMLElement>('.ia')!;
  const falas = [...fita.querySelectorAll<HTMLElement>('.fala')];
  const emPe = matchMedia('(max-aspect-ratio: 1/1)');
  const reduzido = matchMedia('(prefers-reduced-motion: reduce)');
  let pedido = 0;

  const pintar = () => {
    pedido = 0;
    if (reduzido.matches) {
      canvas.style.opacity = '0';
      palco.style.removeProperty('--veu');
      aviso.style.opacity = '';
      for (const fala of falas) fala.style.cssText = '';
      return;
    }
    const largura = canvas.clientWidth;
    const altura = canvas.clientHeight;
    if (!largura || !altura) return;
    const p = limitar(
      -fita.getBoundingClientRect().top / Math.max(1, fita.offsetHeight - innerHeight),
    );

    palco.style.setProperty('--veu', String(1 - limitar((p - 0.05) / 0.12)));
    luz.style.opacity = String(limitar((p - 0.825) / 0.06));
    aviso.style.opacity = String(1 - limitar((p - 0.79) / 0.04));
    for (const fala of falas) {
      const de = Number(fala.dataset.de);
      const ate = Number(fala.dataset.ate);
      fala.style.opacity = String(limitar((p - de) / 0.04) * limitar((ate - p) / 0.04));
      fala.style.translate = `0 ${(1 - limitar((p - de) / 0.06)) * 28}px`;
    }

    const quadro = sequencia.perto(Math.round(limitar((p - 0.03) / 0.89) * (DEITADA.length - 1)));
    if (!quadro) return;
    const densidade = devicePixelRatio > 1 ? 1.5 : 1;
    const w = Math.round(largura * densidade);
    const h = Math.round(altura * densidade);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const escala = Math.max(w / quadro.naturalWidth, h / quadro.naturalHeight);
    const sw = w / escala;
    const sh = h / escala;
    // O recorte começa igual ao object-position da foto e chega ao centro junto com o grão.
    const inicio = emPe.matches ? 0.1 : 0.25;
    const foco = inicio + (0.5 - inicio) * suavizar(limitar((p - 0.15) / 0.25));
    tinta.drawImage(
      quadro,
      (quadro.naturalWidth - sw) * foco,
      (quadro.naturalHeight - sh) / 2,
      sw,
      sh,
      0,
      0,
      w,
      h,
    );
    canvas.style.opacity = String(limitar((p - 0.015) / 0.045));
  };
  const pedir = () => {
    pedido ||= requestAnimationFrame(pintar);
  };

  const sequencia = new Sequencia(pedir);

  const carregar = async () => {
    if (reduzido.matches) return;
    const formato = emPe.matches ? 'em-pe' : 'deitada';
    if (await sequencia.carregar(formato === 'em-pe' ? EM_PE : DEITADA))
      fita.dataset.cena = formato;
  };

  passear(fita, fita.querySelector<HTMLAnchorElement>('.desce')!, () => reduzido.matches);
  emPe.addEventListener('change', () => void carregar());
  reduzido.addEventListener('change', () => {
    pedir();
    void carregar();
  });
  addEventListener('scroll', pedir, { passive: true });
  addEventListener('resize', pedir);
  pedir();
  void carregar();
}
