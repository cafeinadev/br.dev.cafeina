# Cafeína Studio 1.0 · Plano de execução da milestone 16

Cada seção é a ficha de um agente dedicado. Os critérios vêm das issues no GitHub. As ondas indicam a primeira liberação possível. Começar assim que os predecessores entregarem evidências validadas e uma revisão reproduzível. Conferir mudanças na issue antes de iniciar.

## Progresso da [milestone 16](https://github.com/cafeinadev/br.dev.cafeina/milestone/16)

**8 de 11 ondas concluídas** na [revisão cae8fda](https://github.com/cafeinadev/br.dev.cafeina/commit/cae8fdad910aa290fae98b5c0a3a86b6c4b37f20). A próxima é a **onda 9**, com [CS12 · #293](https://github.com/cafeinadev/br.dev.cafeina/issues/293) liberada para validar o fotorrealismo dos ambientes em Cycles.

O GitHub registra 11 das 16 issues encerradas. A direção de arte da CS01 foi aprovada e integrada. A [#281](https://github.com/cafeinadev/br.dev.cafeina/issues/281) permanece aberta para acompanhar o conjunto até a revisão da CS16.

| Onda | Agentes | Estado | PRs integrados ou dependências pendentes |
| --- | --- | --- | --- |
| [1](#onda-1) | CS01 | Concluída | [#300](https://github.com/cafeinadev/br.dev.cafeina/pull/300) |
| [2](#onda-2) | CS02 | Concluída | [#301](https://github.com/cafeinadev/br.dev.cafeina/pull/301) |
| [3](#onda-3) | CS03 | Concluída | [#302](https://github.com/cafeinadev/br.dev.cafeina/pull/302) |
| [4](#onda-4) | CS04 | Concluída | [#314](https://github.com/cafeinadev/br.dev.cafeina/pull/314) |
| [5](#onda-5) | CS05, CS06, CS07 | Concluída | [#317](https://github.com/cafeinadev/br.dev.cafeina/pull/317), [#318](https://github.com/cafeinadev/br.dev.cafeina/pull/318), [#319](https://github.com/cafeinadev/br.dev.cafeina/pull/319) |
| [6](#onda-6) | CS08 | Concluída | [#320](https://github.com/cafeinadev/br.dev.cafeina/pull/320) |
| [7](#onda-7) | CS09, CS10, CS15 | Concluída | [#322](https://github.com/cafeinadev/br.dev.cafeina/pull/322), [#323](https://github.com/cafeinadev/br.dev.cafeina/pull/323), [#321](https://github.com/cafeinadev/br.dev.cafeina/pull/321) |
| [8](#onda-8) | CS11 | Concluída | [#325](https://github.com/cafeinadev/br.dev.cafeina/pull/325), [#326](https://github.com/cafeinadev/br.dev.cafeina/pull/326) |
| [9](#onda-9) | CS12 | Liberada | Dependências concluídas |
| [10](#onda-10) | CS13 (opcional), CS14 | Aguarda CS12 | [#293](https://github.com/cafeinadev/br.dev.cafeina/issues/293) |
| [11](#onda-11) | CS16 | Aguarda CS12 e CS14 | [#293](https://github.com/cafeinadev/br.dev.cafeina/issues/293), [#295](https://github.com/cafeinadev/br.dev.cafeina/issues/295) |

Na onda 6, Thiago aprovou o primeiro plano e o fundo revisado do piloto. Na onda 8, o PR #326 corrigiu a alteração da timeline e o acúmulo de animações da chuva. A CS13 permanece opcional para a entrega 1.0.

## Coordenação

- CS01 entrega a direção de arte dentro de #281. Manter a issue de acompanhamento aberta até a revisão de CS16. Para liberar CS02, basta aceitar a etapa CS01.
- CS04 entrega uma versão comum do blueprint com eixos, origens, pontos de encaixe e câmeras. CS05, CS06 e CS07 trabalham em módulos separados. CS05 registra os encaixes definitivos e CS08 integra os três módulos.
- CS08 registra a decisão visual antes da expansão. Devolver falhas de escala a CS03–04 e de acabamento a CS05–07. Repetir as provas afetadas antes de liberar a onda 7.
- CS15 define o esquema de receitas com os IDs do piloto. CS09 e CS10 entregam catálogos separados. CS11 acrescenta presets. CS15 confere a compatibilidade dos IDs com os responsáveis antes da integração em CS16.
- Priorizar CS14 sobre CS13 se disputarem GPU. Medir custos de render sem concorrência. CS13 é opcional e pode continuar após a entrega interna.
- Usar worktree, branch e Draft PR por issue de implementação. Entregar SHA, comandos, resultados por critério e localização das provas. Manter originais e renders pesados fora do Git. Preservar a vitrine existente.
- Seguir SPEC.md e cafeina-quality-gate. Rodar npm run doctor antes de cada commit, E2E e vitals em mudanças de interface e visual:update via Docker se mudar a primeira dobra. Exigir CI verde. Merge exclusivo do Thiago. Sem deploy.

## Onda 1

**Estado** · Concluída

### Agente CS01 · [#281](https://github.com/cafeinadev/br.dev.cafeina/issues/281) · Direção de arte e acompanhamento do plano

#### Objetivo do Creative Lab

Construir um estúdio virtual permanente da Cafeína Dev para fotografia, vídeo e inspeção 3D. A mesma cena em escala real deve permitir trocar câmera, luz e objetos sem reconstruir o ambiente. Preservar a vitrine 3D de seis plintos já existente.

**Primeira decisão de qualidade em CS08.** Comparar o plano da bancada de *Refil de Natal* em 9:16 com o piloto em Blender e validar a mesma disposição em uma vista geral 16:9 e no detalhe da oficina. Corrigir escala ou materiais antes de expandir o estúdio.

#### CS01 · 0.1 · Direção de arte

- [x] Consolidar o guia visual a partir do filme e dos estudos conceituais v0.2. Guardar as referências originais fora do Git.
- [x] Registrar em planta a janela para o rio à esquerda, a bancada de café à frente, o braço industrial no centro, as seis telas sob o mezanino e o jardim com cobogó à direita.
- [x] Conciliar a iluminação quente e a hora azul do Recife com madeira, pedra, concreto e cerâmica pernambucana. Separar a decoração sazonal da cena permanente.
- [x] Fixar uma referência por câmera, registrar divergências entre perspectivas e validar a composição antes de iniciar CS02.

**Libera** CS02

## Onda 2

**Estado** · Concluída

### Agente CS02 · [#282](https://github.com/cafeinadev/br.dev.cafeina/issues/282) · Desenhar térreo e mezanino com medidas e circulação

Plano do Creative Lab · #281

**Marco 0.2 · P0**
**Depende de** CS01 (#281)

Definir o espaço antes de modelar objetos. Usar metros, declarar origem e eixos e definir a conversão entre Blender e glTF.

#### Critérios de aceite

- [x] Testar 12 × 18 m, pé-direito de 7 m e mezanino de 72 m². Confirmar ou revisar cada hipótese em planta. As medidas são cenográficas, sem uso para obra civil.
- [x] Cotar vãos, níveis, escada, guarda-corpo, passagens e zonas de câmera. Mapear café, robótica, mesa de desenvolvimento, lounge, jardim, edição e áudio.
- [x] Conferir circulação com figura humana e espaço de operação do braço. Verificar as bancadas de 3,60 × 1,00 m e 3,00 × 1,50 m. Dimensionar seis telas 16:9 em 3 × 2 sem esticar a imagem.
- [x] Entregar plantas legíveis, quadro de áreas e lista de dimensões validadas ou alteradas.

**Libera** CS03

## Onda 3

**Estado** · Concluída

### Agente CS03 · [#283](https://github.com/cafeinadev/br.dev.cafeina/issues/283) · Gerar plantas, cortes, elevações e mapa de câmeras a partir do blueprint

Plano do Creative Lab · #281

**Marco 0.2 · P0**
**Depende de** CS02 (#282)

Criar uma entrada própria em `creative/3d/blueprint.json` e estender `creative/3d/blueprint.mjs`. A chave `estudio` continua descrevendo a vitrine de seis plintos.

#### Critérios de aceite

- [x] Representar cotas, orientação, eixos, níveis, escala, nomes de ambientes, materiais e IDs das peças. Conferir a conversão de unidades com uma medida de controle.
- [x] Gerar em SVG as plantas do térreo, mezanino e cobertura, os dois cortes ortogonais, elevações internas, fachadas e uma axonometria explodida.
- [x] Sobrepor mobiliário, luzes e cones de câmera em camadas identificadas. Produzir memorial com o que fica fora do piloto.
- [x] Alterar uma dimensão em teste e conferir o reflexo em planta e corte. Regenerar duas vezes e comparar as saídas, preservando as pranchas anteriores.

**Libera** CS04

## Onda 4

**Estado** · Concluída

### Agente CS04 · [#284](https://github.com/cafeinadev/br.dev.cafeina/issues/284) · Validar escala e enquadramentos no blockout do Blender

Plano do Creative Lab · #281

**Marco 0.3 · P0**
**Depende de** CS03 (#283)

Montar o volume neutro com Blender Python para testar o espaço em três enquadramentos antes de detalhar os objetos.

#### Critérios de aceite

- [x] Derivar o volume das medidas de CS03. Incluir escala humana, corrimão, escada, circulação entre bancadas e área de atuação do braço. Manter volumes simplificados restritos ao estudo.
- [x] Salvar câmeras para bancada 9:16, vista geral 16:9 e close da oficina. Registrar altura, sensor, lente, alvo e margem de enquadramento.
- [x] Sobrepor o plano vertical ao quadro de referência. Conferir borda da bancada, pilares, painel, linha do mezanino e espaço para o apresentador.
- [x] Entregar três renders neutros com uma única disposição. Corrigir problemas no blueprint e registrar a versão escolhida antes da modelagem final.

**Libera** CS05, CS06, CS07

## Onda 5

**Estado** · Concluída

### Agente CS05 · [#285](https://github.com/cafeinadev/br.dev.cafeina/issues/285) · Construir a arquitetura visível no piloto com Blender Python

Plano do Creative Lab · #281

**Marco 0.4 · P0**
**Depende de** CS04 (#284)

Reproduzir a estrutura do estúdio à hora azul. Priorizar o que as câmeras de CS04 enxergam.

#### Critérios de aceite

- [x] Gerar piso, pilares, vigas, janelas, forro ripado, mezanino, guarda-corpo de vidro e rasgos de luz em `scripts/blender/`. Ler o blueprint em escala real.
- [x] Modelar o cobogó de terracota com vazios reais, variações discretas e jardim visível. Testar a passagem de luz em vista oblíqua.
- [x] Nomear coleções e pontos de encaixe do painel, da bancada e do símbolo. Verificar normais, chanfros, espessuras e contato das peças.
- [x] Entregar comparação com o blockout nas três câmeras. Regenerar a estrutura sem duplicar nós nem modificar a vitrine `estudio.glb`.

**Libera** CS08

### Agente CS06 · [#287](https://github.com/cafeinadev/br.dev.cafeina/issues/287) · Modelar a bancada de café e o conjunto Koar como objetos reutilizáveis

Plano do Creative Lab · #281

**Marco 0.5 · P0**
**Depende de** CS04 (#284)

Preparar o primeiro plano do filme com materiais legíveis em close e espaço central para o apresentador.

#### Critérios de aceite

- [x] Criar tampo em pedra, marcenaria, coador cerâmico canelado, jarra de vidro, café, chaleira, moedor e caneca amarela. Avaliar reaproveitamento dos scripts de caneca existentes.
- [x] Registrar por objeto dimensões, origem, pivô, versão, material, procedência e níveis de detalhe. Separar modelo mestre, close e derivados web.
- [x] Testar alça, borda, espessura, menisco, refração, encaixe do coador e sombra de contato em vista lateral e macro.
- [x] Instanciar o conjunto isolado e no cenário sem ajuste manual de escala. Entregar ficha do conjunto e provas de câmera.

**Libera** CS08

### Agente CS07 · [#286](https://github.com/cafeinadev/br.dev.cafeina/issues/286) · Montar o braço articulado, o painel de seis telas e a estação de trabalho

Plano do Creative Lab · #281

**Marco 0.5 · P0**
**Depende de** CS04 (#284)

Construir a área de prototipagem como foco tecnológico. O braço industrial e o robô barista de bancada são objetos distintos.

#### Critérios de aceite

- [x] Modelar mesa técnica, ferramental, peça de teste, braço com seis articulações, garra e cabos. Definir pivôs, limites e controle da ponta no Blender.
- [x] Testar poses de repouso, aproximação e inspeção. Conferir contato com a peça e ausência de colisões no movimento previsto.
- [x] Instalar seis telas em 3 × 2 com composição âmbar contínua e dois monitores de trabalho mostrando código fictício e o modelo da peça. Manter a proporção de cada tela.
- [x] Entregar prova da oficina em close e vista aberta, inventário com IDs e demonstração de que se pode trocar o conteúdo das telas sem remodelá-las.

**Libera** CS08

## Onda 6

**Estado** · Concluída

### Agente CS08 · [#288](https://github.com/cafeinadev/br.dev.cafeina/issues/288) · Comparar o piloto com Refil de Natal e decidir sobre a expansão

Plano do Creative Lab · #281

**Marco 0.6 · P0**
**Depende de** CS05 (#285), CS06 (#287), CS07 (#286)

Reunir arquitetura, café e robótica em uma cena no Cycles. A prova de continuidade vem antes do acabamento dos outros ambientes.

#### Critérios de aceite

- [x] Combinar céu azul do Recife e reflexos do rio com iluminação quente embutida, emissões das telas e materiais PBR. Compartilhar as luzes relevantes via `apps/lab/studio-lights.json` sem alterar cenas anteriores.
- [x] Renderizar a bancada em 1080 × 1920 e a vista geral em 1920 × 1080, além do detalhe do braço, sem deslocar mobiliário entre tomadas.
- [x] Montar comparativo local com o filme e os conceitos. Avaliar perspectiva, silhueta do mezanino, espaço para o apresentador, brilho das telas, leitura do café e contraste exterior/interior. Registrar tempo de render e pico de memória no equipamento de referência.
- [x] Registrar a decisão de direção de arte e as correções por câmera. Se a escala divergir, revisar CS03–04. Se os materiais ou objetos falharem, corrigir CS05–07. Avançar à expansão após a revisão do piloto.

**Libera** CS09, CS10, CS15

## Onda 7

**Estado** · Concluída

### Agente CS09 · [#289](https://github.com/cafeinadev/br.dev.cafeina/issues/289) · Completar o térreo, o mezanino e o entorno do Recife

Plano do Creative Lab · #281

**Marco 0.7 · P1**
**Depende de** CS08 (#288)

Expandir o cenário validado. Criar coleções carregáveis por ambiente para manter a edição local leve.

#### Critérios de aceite

- [x] Completar lounge, poltrona de couro, mesa lateral, paisagismo, circulação, escada e fachada. Integrar no mezanino as áreas de edição, áudio e biblioteca.
- [x] Construir a vista do rio com vegetação, ponte e edifícios em profundidade. Conferir paralaxe em duas posições da câmera e reflexos no vidro.
- [x] Verificar contracampo, circulação e vista superior sem paredes abertas ou sobreposições. Repetir as tomadas do piloto para identificar regressões.
- [x] Entregar catálogo por ambiente e mapa de peças, com versão, escala, origem e perfis de detalhe. Identificar os elementos sazonais removíveis.

**Libera** CS11, CS12

### Agente CS10 · [#291](https://github.com/cafeinadev/br.dev.cafeina/issues/291) · Preparar Xicrinha e o robô barista para cenas reutilizáveis

Plano do Creative Lab · #281

**Marco 0.7 · P1**
**Depende de** CS08 (#288)

Adaptar os personagens próprios da Cafeína Dev ao cenário. Avaliar primeiro os modelos e estudos do filme de Natal.

#### Critérios de aceite

- [x] Comparar proporções e materiais com os personagens do filme. Registrar o que pode ser reutilizado e quais componentes precisam de nova modelagem.
- [x] Separar controles de olhos, boca, alça, reservatório, bico e articulações conforme o personagem. Manter adereços de Natal opcionais.
- [x] Testar expressões, repouso, aproximação e pose de servir na bancada. Conferir contatos, altura do bico sobre a xícara e ausência de interpenetrações.
- [x] Entregar folhas de poses e renders em close com e sem adereços. Validar a troca de personagens sem alterar a câmera ou o cenário.

**Libera** CS13, CS16

### Agente CS15 · [#290](https://github.com/cafeinadev/br.dev.cafeina/issues/290) · Automatizar montagem, render e exportação por receita JSON e CLI

Plano do Creative Lab · #281

**Marco 1.0 · P1**
**Depende de** CS08 (#288)

Criar o fluxo local de produção. Pode avançar em paralelo ao detalhamento após o piloto. Os comandos propostos são interfaces futuras.

#### Critérios de aceite

- [x] Definir esquema para versão de cena, ambientes, objetos, câmera, iluminação, clima, personagens, formato, passes, resolução e perfil Master ou Web.
- [x] Propor comandos `studio:build`, `studio:render` e `studio:export` com validação de entradas, saída configurável e erros claros. Recusar IDs desconhecidos antes de renderizar e preservar originais.
- [x] Executar a mesma receita em diretórios limpos. Registrar versões de ferramentas, parâmetros, hashes ou tolerâncias conforme `scripts/pipelines.lock.json` e conferir que não surgem objetos duplicados.
- [x] Fornecer receitas da bancada vertical e da oficina horizontal, instruções de reprodução e teste de falha. Evitar novas dependências de produção e manter o build web independente do Blender.

**Libera** CS16

## Onda 8

**Estado** · Concluída

### Agente CS11 · [#292](https://github.com/cafeinadev/br.dev.cafeina/issues/292) · Criar catálogo de câmeras, luzes e variações de clima

Plano do Creative Lab · #281

**Marco 0.7 · P1**
**Depende de** CS09 (#289)

Permitir a troca de horário e lente mantendo a geometria fixa. Manter a hora azul do piloto como referência.

#### Critérios de aceite

- [x] Salvar presets para geral, contracampo, bancada vertical, mesa de desenvolvimento, detalhe do braço, lounge e mezanino com sensor, lente, posição, alvo, foco e abertura.
- [x] Preparar luz diurna, fim de tarde, hora azul e noite. Registrar exposição, gestão de cor e valores de luz junto às configurações do projeto.
- [x] Testar chuva opcional no exterior com vidro molhado e reflexos coerentes. Isolar o custo da simulação e manter uma versão estática.
- [x] Entregar folha de contato de uma mesma câmera nos quatro horários e comparação das câmeras na hora azul. Confirmar que as transformações dos objetos permanecem idênticas.

**Libera** CS12

## Onda 9

**Estado** · Liberada

### Agente CS12 · [#293](https://github.com/cafeinadev/br.dev.cafeina/issues/293) · Validar fotorrealismo arquitetônico em Cycles nos ambientes completos

Plano do Creative Lab · #281

**Marco 0.8 · P1**
**Depende de** CS09 (#289), CS11 (#292)

Avaliar L4 em vistas abertas e detalhes. Registrar o custo de um render útil antes de planejar sequências longas.

#### Critérios de aceite

- [ ] Refinar mapas PBR, veios da madeira, poros de concreto, costuras, espessuras, exposição e microvariação cerâmica. Conferir o emblema com a arte oficial.
- [ ] Inspecionar a 100% geral, bancada, oficina, lounge e mezanino. Revisar escala, sombras, reflexos, texturas repetidas, ruído, vazamentos de luz e peças flutuantes.
- [ ] Gerar passes de profundidade, normais e máscaras de objeto. Se houver refinamento no ComfyUI, preservar o render bruto, registrar o grafo e comparar contornos, marca e continuidade.
- [ ] Guardar localmente imagens de referência, configuração do Cycles, versões, memória e tempos por quadro. Registrar parecer por câmera e pendências visuais.

**Libera** CS13, CS14, CS16

## Onda 10

**Estado** · Aguarda CS12

### Agente CS13 · [#294](https://github.com/cafeinadev/br.dev.cafeina/issues/294) · Testar um plano cinematográfico com ação e câmera em movimento

Plano do Creative Lab · #281

**Marco 0.8 · P2**
**Depende de** CS10 (#291), CS12 (#293)

Avaliar L5 só nos elementos protagonistas. O teste é independente da entrega web e da versão reutilizável inicial.

#### Critérios de aceite

- [ ] Produzir teste proposto de 5 s a 24 fps com o robô servindo a Xicrinha, foco passando para o café e movimento discreto do braço ao fundo.
- [ ] Ensaiar em baixa resolução. Medir três quadros representativos, estimar custo da sequência e escolher resolução, amostras e estratégia de cache antes do render completo.
- [ ] Verificar fluido, vapor, continuidade do nível de café, contato, reflexos, articulações e estabilidade temporal. Revisar quadro a quadro e em velocidade normal.
- [ ] Guardar teste, receita, custos e lista de ajustes. Usar o fluxo local de HyperFrames e FFmpeg para montagem quando necessário. Manter vídeos e caches fora do Git.

**Libera** experimento independente

### Agente CS14 · [#295](https://github.com/cafeinadev/br.dev.cafeina/issues/295) · Integrar a inspeção interativa com Three.js no Creative Lab

Plano do Creative Lab · #281

**Marco 0.9 · P1**
**Depende de** CS12 (#293)

Preparar a experiência interna a partir de derivados do Blender. Preservar a vitrine de plintos, os sites existentes e os limites de produção.

#### Critérios de aceite

- [ ] Exportar nós nomeados, LODs e GLBs comprimidos com meshopt. Assar a iluminação fixa no Cycles, usar KTX2 com mipmaps nos atlas do estúdio e comprimir os demais conforme `SPEC.md`. Registrar procedência no manifesto.
- [ ] Carregar Three.js sob demanda e respeitar `routes.json` para cada arquivo e o conjunto da cena. Medir transferência e memória por ambiente. Usar pôster da câmera inicial até o primeiro quadro pronto.
- [ ] Permitir escolher as câmeras e inspecionar peças pelo teclado. Testar 320 px, axe, foco, pausa, movimento reduzido, ausência de GPU e de JS. Exibir uma alternativa estática em todos os casos.
- [ ] Validar com `npm run model:compare`, build do Lab, `npm run doctor` e auditoria de orçamentos. Se houver nova rota, aplicar o scaffold do Lab, manifesto, menu e registry. Manter a prévia interna sem deploy.

**Libera** CS16

## Onda 11

**Estado** · Aguarda CS12 e CS14

### Agente CS16 · [#296](https://github.com/cafeinadev/br.dev.cafeina/issues/296) · Comprovar o reuso em uma segunda produção e fechar o plano do Studio

Plano do Creative Lab · #281

**Marco 1.0 · P1**
**Depende de** CS10 (#291), CS12 (#293), CS14 (#295), CS15 (#290)

Validar o ciclo de produção em outro enquadramento e horário, sem os adereços de Natal. O teste cinematográfico CS13 permanece opcional.

#### Critérios de aceite

- [ ] Recriar o piloto em ambiente limpo e gerar uma segunda cena diurna com a Xicrinha na oficina só por configuração. Comparar os IDs e transformações dos elementos fixos.
- [ ] Demonstrar que um objeto pode ser reutilizado isoladamente e no estúdio. Revisar o catálogo de peças, presets, receitas e as instruções para adicionar um novo objeto.
- [ ] Comparar os resultados Master e Web com as mesmas câmeras. Anexar ao registro interno tempos, memória, tamanhos, resultados de acessibilidade e desvios aceitos.
- [ ] Registrar a versão interna, evidências de revisão e pendências. Aplicar a matriz de qualidade e o fluxo de PR do repositório nas implementações futuras. Manter publicação e merge como decisões separadas.

**Libera** entrega interna 1.0
