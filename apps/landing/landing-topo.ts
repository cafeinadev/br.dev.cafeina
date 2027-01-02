// Mensagem do WhatsApp, igual em todos os botões da página.
const NUMERO = '5581997070825';

export type Partes = { empresa?: string; ramo?: string; resultado?: string; opcao?: string };

/** Endereço do WhatsApp com o que a pessoa já contou na página. Nada é enviado sem o toque dela. */
export function mensagem({ empresa, ramo, resultado, opcao }: Partes) {
  const contou = resultado || ramo;
  const pedido = `conversar sobre ${opcao ?? 'um site'}.`;
  const texto = [
    'Oi, Thiago!',
    empresa && `Sou da ${empresa}${contou ? '.' : ` e quero ${pedido}`}`,
    resultado
      ? `Testei o site no computador${ramo ? ` (${ramo})` : ''}: ${resultado}.`
      : ramo && `Quero que o meu cliente possa ${ramo.toLowerCase()} pelo site.`,
    (contou || !empresa) && `Quero ${pedido}`,
  ];
  return `https://wa.me/${NUMERO}?text=${encodeURIComponent(texto.filter(Boolean).join(' '))}`;
}
