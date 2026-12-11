---
version: alpha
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
    fontFamily: Friends
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: Friends
    fontWeight: 600
  heading:
    fontFamily: Friends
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

A identidade combina fundos escuros, tipografia firme e amarelo de alto contraste. A landing apresenta o trabalho de Thiago Prazeres em Forward Deployed Engineering. O [Design System](https://design-system.cafeina.dev.br/) reúne os exemplos visuais e os arquivos da marca.

Os valores acima resumem os [tokens CSS](src/shared/tokens.css). Na implementação, use as variáveis `--cd-*` e atualize este resumo quando um valor documentado mudar.

## Colors

Use **Amarelo Energia** na ação principal, no foco sobre fundos escuros e em destaques curtos. Use texto preto sobre o amarelo. Reserve o grafite para a identidade da marca e use os tokens de fundo e superfície da interface para distinguir página e cards. O texto principal é branco, com o token de texto secundário para descrições.

## Typography

Use Friends em WOFF2, com Arial e sans-serif como fallback. Use Regular (400) para parágrafos, SemiBold (600) para rótulos e controles e UltraBold (800) para títulos. Use entrelinha compacta em títulos e relaxada em texto corrido.

## Layout

Use a escala de 4 px dos tokens de espaçamento. Em telas estreitas, empilhe os blocos mantendo a ordem de leitura e deixe o conteúdo principal e a ação visíveis antes de elementos decorativos. No desktop, alinhe seções pelo mesmo contêiner e use o espaço extra para dar respiro ao conteúdo.

## Motion

Use movimento para dar retorno a uma ação ou demonstrar a identidade. Mantenha o conteúdo legível desde a primeira renderização e ofereça uma versão estática quando `prefers-reduced-motion` estiver ativo. Na demonstração do Design System, carregue o GSAP quando a área da animação entrar na tela.

## Voice & Content Strategy

Na landing, escreva em primeira pessoa e use exemplos concretos do trabalho junto ao cliente. Explique Forward Deployed Engineering pela rotina de entender a operação, testar soluções no fluxo real e acompanhar a adoção. Dê aos botões rótulos que indiquem a ação e o destino, como “Fale comigo no LinkedIn”.

## Components

- Use o botão amarelo em pílula para a ação principal de cada bloco. Em ações secundárias, use a versão contornada ou um link.
- Agrupe conteúdo relacionado em cards com borda discreta e título semântico. Quando houver download, informe dimensões e formato e use um rótulo específico para o arquivo.
- Use o logotipo horizontal em cabeçalhos e capas. Use o símbolo para avatares e espaços quadrados. Preserve as proporções e a área de proteção de 2× a unidade da marca.
- Use os arquivos oficiais de [capa JPG, 1600 × 400 px](public/brand/pecas/capa-cafeina-dev.jpg) e [avatar PNG, 1024 × 1024 px](public/brand/pecas/avatar-cafeina-dev.png). A galeria mostra ambos com prévia e botão de download. [Capa e avatar](https://design-system.cafeina.dev.br/#capa-e-avatar)

## Do's and Don'ts

- Preserve HTML semântico, navegação por teclado, foco visível e contraste WCAG AA. Verifique a interface com axe e teste as ações principais por teclado.
- Preserve o contraste e a proporção do logotipo. Se o fundo comprometer a leitura, use uma variante oficial apropriada.
- Evite usar cor como único sinal de estado e evite efeitos que concorram com a leitura ou atrasem a primeira renderização.
