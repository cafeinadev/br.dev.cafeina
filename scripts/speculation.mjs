// Speculation Rules do Creative Lab (#201): fonte única para o build (vite.config.js) e o site:audit.
//
// Só prefetch: o navegador baixa o HTML do destino, sem executar módulos nem pedir vídeos ou modelos.
// Ponteiro: "moderate" (cerca de 200 ms sobre o link, ou o toque). Teclado: "moderate" não reage ao
// foco, então uma segunda regra antecipa o link com foco visível e a opção selecionada na paleta,
// que mantém o foco no campo de busca.

// Menu e Buscar são links só para quem está sem JavaScript: o clique abre um diálogo.
const DIALOG_LINKS = ['[data-lab-menu-open]', '[data-cmd-open]'];
const KEYBOARD_LINKS = ['a:focus-visible', 'a[role="option"][aria-selected="true"]'];

/** Regras para os caminhos das rotas do Lab, como o build os publica. */
export function labSpeculationRules(paths) {
  const studios = [{ href_matches: paths }, { not: { selector_matches: DIALOG_LINKS } }];
  return {
    prefetch: [
      { where: { and: studios }, eagerness: 'moderate' },
      {
        where: { and: [...studios, { selector_matches: KEYBOARD_LINKS }] },
        eagerness: 'immediate',
      },
    ],
  };
}
