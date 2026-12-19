# Fonte larga dos testes de 320 px

`cafeina-wide-fallback-400.woff2` e `cafeina-wide-fallback-700.woff2` são um recorte latino da
DejaVu Sans 2.37 (Book e Bold), renomeado para "Cafeina Wide Fallback" e sem hinting. Em negrito
ela tem as larguras da Verdana: o título de `/lab/film/` sem o `&shy;` mediu 373 px nas duas
(#114). Só os testes e o `doctor` usam estes arquivos, por `wide-fallback.mjs`; o site não.

- Origem: `dejavu-fonts-ttf-2.37.tar.bz2` do release oficial
  (github.com/dejavu-fonts/dejavu-fonts, SHA-256
  `fa9ca4d13871dd122f61258a80d01751d603b4d3ee14095d65453b4e846e17d7`).
- Faixas: U+0020–017F, U+2010–2044, U+20AC, U+2190–2199, U+2212, U+2264–2265; só `kern`.
- Licença: [LICENSE-DejaVu.txt](LICENSE-DejaVu.txt) (Bitstream Vera e domínio público). O nome
  mudou porque a licença pede outro nome para versões modificadas.
