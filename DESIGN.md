---
version: '3.5'
name: Cafeína Dev
description: Identidade visual e orientações de interface da Cafeína Dev.
colors:
  primary: '#fdda0d'
  graphite: '#333530'
  background: '#191b16'
  surface: '#1f211d'
  on-background: '#ffffff'
  on-primary: '#000000'
typography:
  body:
    fontFamily: 'Friends'
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: 'Friends'
    fontWeight: 600
  heading:
    fontFamily: 'Friends'
    fontWeight: 800
    lineHeight: 1.05
spacing:
  xs: 0.25rem
  sm: 0.5rem
  md: 1rem
  lg: 1.5rem
  xl: 2rem
rounded:
  sm: 0.25rem
  md: 0.5rem
  lg: 1.25rem
  full: 999px
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.on-primary}'
    rounded: '{rounded.full}'
  card:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.on-background}'
    rounded: '{rounded.md}'
  brand-avatar:
    backgroundColor: '{colors.graphite}'
---

# Cafeína Dev

## Overview

A identidade combina fundos escuros, tipografia firme e amarelo de alto contraste. A landing apresenta Thiago Prazeres como Creative Developer e mostra seu trabalho com movimento, código criativo e interação na web. O Design System 3.5 reúne [Foundations](https://design-system.cafeina.dev.br/) para identidade e componentes comerciais nativos, [Creative Lab](https://lab.cafeina.dev.br/) para experimentos — incluindo os onze tratamentos do **Kinetic Typography Studio** e o piloto **Art Direction Studio** com código reutilizável — e [Engineering](https://design-system.cafeina.dev.br/engineering/) para orçamentos, Web Vitals e critérios de produção.

Os [tokens CSS](src/shared/tokens.css) são a fonte dos valores da interface e geram [tokens.json](public/brand/tokens.json) no formato DTCG 2025.10 via `npm run tokens:export` (cada valor com o tipo e a estrutura da especificação; a migração está no README). Ao editar um token, execute `npm run tokens:export`, `npm run sync:design`, `npm run og:export` e `npm run registry:export`. A página Foundations lê as amostras diretamente do CSS.

## Colors

Use **Amarelo Energia** na ação principal, no foco sobre fundos escuros e em destaques curtos. Use texto preto sobre o amarelo. Reserve o grafite para a identidade da marca e distinga a profundidade das camadas escuras pelos tokens dedicados: `--cd-color-background-deep` (`#111209`) para palcos interativos, blocos de código e capas OG; `--cd-color-background-page` (`#191b16`) para o fundo base das páginas; `--cd-color-surface-elevated-dark` (`#1f211d`, com hover próprio) para cards e painéis; e `--cd-color-surface-glass` para barras translúcidas. O texto principal é branco; use `--cd-color-text-muted-on-dark` para descrições, `--cd-color-text-faint-on-dark` para metadados secundários e os tokens `--cd-color-border-on-dark*` para divisórias. Para impressão, converta a paleta com o perfil ICC indicado pela gráfica e valide as cores em uma prova. [Conversão para o perfil de destino](https://helpx.adobe.com/indesign/desktop/save-export-and-publish/save-and-export/adobe-pdf-export-options.html)

## Typography

Use **Friends** (`--cd-font-family-brand`) em WOFF2, com Arial e sans-serif como fallback. Use Regular para parágrafos, SemiBold para rótulos e controles e UltraBold para títulos. Use entrelinha compacta em títulos e relaxada em texto corrido. Reserve `--cd-font-family-condensed` (`Barlow Condensed`) a composições display, industriais ou editoriais específicas do Creative Lab, sem substituir a Friends na navegação ou na interface base. Em `320 px`, todo `h1` precisa caber inteiro sem corte nem quebra de palavra fora de um `&shy;` editorial, tanto na Friends quanto na `Cafeina Wide Fallback`.

## Layout

Use a escala dos tokens de espaçamento. Em telas estreitas, empilhe os blocos mantendo a ordem de leitura e deixe o conteúdo principal e a ação visíveis antes de elementos decorativos. No desktop, alinhe seções pelo mesmo contêiner e use o espaço extra para dar respiro ao conteúdo.

## Motion

Use os tokens `--cd-motion-duration-*` para distinguir feedback, transição, entrada e ênfase. Aplique a curva padrão a mudanças de estado, a curva de entrada para desacelerar na chegada e a de aceleração para saídas. Use `--cd-motion-easing-spring`, uma mola amortecida escrita com `linear()`, para encaixes curtos com leve overshoot, como balões e peças que se acomodam.

Em uma coreografia de destaque, mova a peça até `--cd-motion-phase-travel`, amplie até `--cd-motion-phase-accent` e retorne à escala original no fim. Use `--cd-motion-scale-subtle` por padrão e `--cd-motion-scale-expressive` para uma peça em foco. Em revelações por foco óptico (`filter: blur`), use raios curtos (`4–7 px`), trave a nitidez e a opacidade antes do fim do deslocamento e encerre em `filter: none` para liberar a superfície de filtro na GPU e preservar o antialias do texto.

Com `prefers-reduced-motion` ativo, exiba o estado final imediatamente. Se a preferência mudar durante a reprodução, cancele o efeito e preserve esse estado. Quando o movimento voltar a ser permitido, aguarde nova ação. Toda animação contínua oferece botão de pausa (WCAG 2.2.2) e suspende fora da viewport ou com a aba oculta; camadas sonoras começam sempre desligadas e só iniciam após gesto explícito do visitante. As demos usam TypeScript e APIs nativas. O Creative Lab documenta o equivalente em GSAP e carrega os módulos de Canvas sob demanda. [Performance & Accessibility](https://design-system.cafeina.dev.br/engineering/#performance-accessibility)

## Voice & Content Strategy

Na landing, o amarelo é o fundo da página, com texto escuro, e o preto fica para a abertura, o portfólio e o contato. Escreva em primeira pessoa e mostre o trabalho com exemplos que a pessoa possa mexer. Mostre como direção visual, prototipagem, movimento e interação afetam a experiência. Use rótulos de ação específicos, como “Ver portfólio” ou “Fale comigo no LinkedIn”.

Nomeie a oferta de sites, landing pages e fotografia com IA na abertura. No portfólio, indique o objetivo da página e o contexto da imagem. Identifique estudos autorais e imagens geradas com IA.

## Components

- Use o botão amarelo em pílula para a ação principal de cada bloco. Em ações secundárias, use a versão contornada ou um link.
- Utilize componentes nativos (`<dialog>`, `Popover API`, `<details name="...">` exclusivo e formulários com `:user-invalid` e `aria-live`) sem adicionar dependências obrigatórias ao bundle inicial.
- Agrupe conteúdo relacionado em cards com borda discreta e título semântico. Quando houver download, informe dimensões e formato e use um rótulo específico para o arquivo.
- Use o logotipo horizontal em cabeçalhos e capas. Use o símbolo para avatares e espaços quadrados. Preserve as proporções e a área de proteção de 2× a unidade da marca.
- Use os arquivos oficiais de [capa JPG, 1600 × 400 px](public/brand/pecas/capa-cafeina-dev.jpg) e [avatar PNG, 1024 × 1024 px](public/brand/pecas/avatar-cafeina-dev.png). A galeria mostra ambos com prévia e botão de download. [Capa e avatar](https://design-system.cafeina.dev.br/#capa-e-avatar)

## Do's and Don'ts

- Preserve HTML semântico, navegação por teclado, foco visível e contraste WCAG AA. Verifique a interface com axe e teste as ações principais por teclado.
- Preserve o contraste e a proporção do logotipo. Se o fundo comprometer a leitura, use uma variante oficial apropriada.
- Evite usar cor como único sinal de estado e evite efeitos que concorram com a leitura ou atrasem a primeira renderização.
