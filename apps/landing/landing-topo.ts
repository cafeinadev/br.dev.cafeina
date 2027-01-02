// Mensagem do WhatsApp, igual em todos os botões da página.
const NUMERO = '5581997070825';

export type Partes = { empresa?: string; ramo?: string; resultado?: string; opcao?: string };

/** Endereço do WhatsApp com o que a pessoa já contou na página. Nada é enviado sem o toque dela. */
export function mensagem({ empresa, ramo, resultado, opcao }: Partes) {
  const texto = [
    'Oi, Thiago!',
    empresa &&
      `Sou da ${empresa}${resultado ? '.' : ` e quero conversar sobre ${opcao ?? 'um site'}.`}`,
    resultado && `Testei o site no computador${ramo ? ` (${ramo})` : ''}: ${resultado}.`,
    (resultado || !empresa) && 'Quero conversar sobre um site.',
  ];
  return `https://wa.me/${NUMERO}?text=${encodeURIComponent(texto.filter(Boolean).join(' '))}`;
}
