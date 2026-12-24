# Tech Creator

**Como compartilhamos conhecimento**

Projeto da Cafeína Dev para pesquisa, produção e distribuição editorial. A primeira edição, [Do prompt ao post](content/do-prompt-ao-post/publication.json), mostra como preservar decisões de um carrossel ao trabalhar com pessoas e agentes de IA.

## Trabalhar em uma edição

Na raiz do monorepo, rode `npm ci` e `npm run dev:tech-creator`. Abra [localhost:4400](http://localhost:4400).

1. Em **Pesquisa**, registre a pauta, as anotações e as fontes.
2. Em **Produção**, escolha um card. Edite título, texto, composição, tipografia, cor e descrição da arte. **Salvar card** grava apenas aquele JSON na cópia local do repositório.
3. Em **Histórico**, compare o rascunho com o arquivo salvo ou com um dos oito commits mais recentes daquele arquivo. **Usar esta versão** traz os campos editáveis para o rascunho. Confira a prévia e salve para confirmar a restauração.
4. Em **Distribuição**, revise a legenda e os textos alternativos. Pesquisa e legenda são salvas juntas em `publication.json`.
5. Em **Exportar**, baixe o PNG selecionado ou o ZIP com todos os PNGs, a legenda e os textos alternativos. O navegador inclui as edições em tela, mesmo antes de salvar.

Os commits registram as versões no Git. Se duas abas ou um agente editarem o mesmo arquivo, o editor detecta a divergência ao salvar. Copie o texto pendente antes de recarregar para comparar com a nova versão.

## Figma via MCP

O piloto [Do prompt ao post](content/do-prompt-ao-post/publication.json) tem um arquivo de Design no Figma com seis frames nativos e editáveis. O vínculo entre os arquivos do Git e as camadas do Figma fica em [figma.json](content/do-prompt-ao-post/figma.json).

Antes de uma sincronização, rode `npm run figma:check`. O comando valida a edição, a ordem dos cards e a presença dos IDs de frame, título e corpo. Use `npm run figma:manifest` para gerar o payload que o agente envia ao MCP. O agente deve alterar somente o card solicitado, conferir overflow e guardar uma versão nomeada no Figma depois da revisão.

O texto e a ordem continuam versionados no Git. O Figma preserva composição, tipografia, arte e ajustes manuais. A conta Figma usada no piloto não oferece Friends, então o arquivo registra Barlow Condensed como fallback visual até a fonte ser disponibilizada.

## Editar diretamente no repositório

Cada pasta em `content/` contém uma edição. Em [publication.json](content/do-prompt-ao-post/publication.json), `order` define a sequência dos IDs. Cada ID aponta para `cards/<id>.json`. Assim, trocar a ordem preserva a identidade de cada card.

| Pedido                            | Arquivo                                                            | Campo                                         |
| --------------------------------- | ------------------------------------------------------------------ | --------------------------------------------- |
| Experimentar outra capa           | [capa.json](content/do-prompt-ao-post/cards/capa.json)             | `layout` pode ser `poster`, `texto` ou `arte` |
| Mudar o título do terceiro card   | [titulo.json](content/do-prompt-ao-post/cards/titulo.json)         | `title` aceita quebras de linha com `\n`      |
| Mudar a tipografia do quinto card | [tipografia.json](content/do-prompt-ao-post/cards/tipografia.json) | `font` pode ser `friends` ou `barlow`         |

Para iniciar outro carrossel, copie a pasta da edição com um nome em letras minúsculas, números e hífens. Edite os textos, as referências e a ordem. O seletor de publicações aparece ao recarregar o editor com mais de uma edição. Os campos e limites estão em [content-model.ts](content-model.ts). As composições usam o mesmo [renderizador](render.ts) no editor e na exportação.

## Reprodução e entrega

Com o Chromium instalado por `npx playwright install chromium`, rode `npm run export:tech-creator` na raiz. A CLI compila e exporta todas as edições salvas para `dist/editorial/<edição>/` com PNGs de 1080 × 1350 px, `legenda.txt` e `textos-alternativos.txt`. Use o mesmo ambiente e a versão do Chromium do lockfile para comparações byte a byte.

O build de `tech.cafeina.dev.br` em `dist/tech-creator/` inclui somente as edições listadas em [published.json](published.json). Cada identificador corresponde à pasta da edição. A publicação expõe todos os campos dessa edição, inclusive pesquisa e fontes. Revise-os antes de adicionar o identificador. O editor local e a exportação em `dist/editorial-preview/` continuam lendo todas as edições. Essa prévia fica fora do deploy.

Em prévia estática, o editor oferece download dos JSONs. A gravação no repositório e a leitura do Git funcionam no servidor local de desenvolvimento. Para distribuição, use o pacote exportado.
