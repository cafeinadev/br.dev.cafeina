// Peças comuns das cenas presas à rolagem: sequência de quadros e valor que persegue o alvo.
export const limitar = (valor: number, min = 0, max = 1) => Math.min(max, Math.max(min, valor));

/** Um quadro a cada oito e depois os do meio: a cena responde cedo e ganha fluidez. */
export function ordemDosQuadros(total: number): number[] {
  const ordem = new Set<number>();
  for (const passo of [8, 4, 2, 1]) for (let i = 0; i < total; i += passo) ordem.add(i);
  return [...ordem];
}

export class Sequencia {
  private quadros: (HTMLImageElement | undefined)[] = [];

  constructor(private aoChegar: () => void) {}

  /** Índice do quadro pedido ou, se ele ainda não chegou, do vizinho mais próximo. */
  indice(alvo: number) {
    for (let d = 0; d < this.quadros.length; d++) {
      if (this.quadros[alvo - d]) return alvo - d;
      if (this.quadros[alvo + d]) return alvo + d;
    }
    return -1;
  }

  quadro(indice: number) {
    return this.quadros[indice];
  }

  perto(alvo: number) {
    return this.quadro(this.indice(alvo));
  }

  /** Baixa seis por vez. Devolve false se outra lista entrou no lugar antes do fim. */
  async carregar(lista: string[], ordem = ordemDosQuadros(lista.length)) {
    const destino: (HTMLImageElement | undefined)[] = Array.from({ length: lista.length });
    this.quadros = destino;
    const trazer = async (i: number) => {
      const quadro = new Image();
      quadro.src = lista[i]!;
      try {
        await quadro.decode();
        destino[i] = quadro;
        if (this.quadros === destino) this.aoChegar();
      } catch {
        // Sem este quadro, a cena usa o vizinho mais próximo.
      }
    };
    for (let i = 0; i < ordem.length && this.quadros === destino; i += 6)
      await Promise.all(ordem.slice(i, i + 6).map(trazer));
    return this.quadros === destino;
  }
}

/** Valor que alcança o alvo com suavidade, sem deixar um laço rodando quando chega. */
export function perseguir(inicial: number, aplicar: (valor: number) => void) {
  let atual = inicial;
  let alvo = inicial;
  let pedido = 0;
  let antes = 0;
  const passo = (agora: number) => {
    const segundos = antes ? Math.min((agora - antes) / 1000, 0.05) : 1 / 60;
    antes = agora;
    atual += (alvo - atual) * (1 - Math.exp(-segundos * 11));
    if (Math.abs(alvo - atual) < 0.003) atual = alvo;
    aplicar(atual);
    pedido = atual === alvo ? 0 : requestAnimationFrame(passo);
    if (!pedido) antes = 0;
  };
  return (novo: number, direto = false) => {
    alvo = novo;
    if (direto) {
      cancelAnimationFrame(pedido);
      pedido = antes = 0;
      aplicar((atual = novo));
    } else if (alvo !== atual) pedido ||= requestAnimationFrame(passo);
  };
}
