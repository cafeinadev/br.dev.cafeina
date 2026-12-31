/// <reference types="vite/client" />
// Abertura conduzida pela rolagem: a foto do estúdio dá lugar aos quadros do vídeo, que entram no
// grão e terminam na luz amarela. Há uma sequência deitada e outra em pé, e só uma é baixada.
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

const limitar = (valor: number) => Math.min(1, Math.max(0, valor));
const suavizar = (valor: number) => valor * valor * (3 - 2 * valor);

/** Um quadro a cada oito e depois os do meio: a cena responde cedo e ganha fluidez. */
export function ordemDosQuadros(total: number): number[] {
  const ordem = new Set<number>();
  for (const passo of [8, 4, 2, 1]) for (let i = 0; i < total; i += passo) ordem.add(i);
  return [...ordem];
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
  let quadros: (HTMLImageElement | undefined)[] = [];
  let pedido = 0;

  const maisProximo = (alvo: number) => {
    for (let d = 0; d < quadros.length; d++) {
      const quadro = quadros[alvo - d] ?? quadros[alvo + d];
      if (quadro) return quadro;
    }
    return undefined;
  };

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

    const quadro = maisProximo(Math.round(limitar((p - 0.03) / 0.89) * (quadros.length - 1)));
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

  const carregar = async () => {
    if (reduzido.matches) return;
    const lista = emPe.matches ? EM_PE : DEITADA;
    const destino: (HTMLImageElement | undefined)[] = Array.from({ length: lista.length });
    quadros = destino;
    const trazer = async (i: number) => {
      const quadro = new Image();
      quadro.src = lista[i]!;
      try {
        await quadro.decode();
        destino[i] = quadro;
        pedir();
      } catch {
        // Sem este quadro, a cena usa o vizinho mais próximo.
      }
    };
    const ordem = ordemDosQuadros(lista.length);
    for (let i = 0; i < ordem.length && quadros === destino; i += 6)
      await Promise.all(ordem.slice(i, i + 6).map(trazer));
    if (quadros === destino) fita.dataset.cena = emPe.matches ? 'em-pe' : 'deitada';
  };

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
