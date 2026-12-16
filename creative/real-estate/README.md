# Uma sala, dois usos

O [Real Estate Studio](../../src/design-system/lab/imaging/index.html) usa uma sala fictícia inspirada no Recife. As três imagens são simulações com IA. Não representam um anúncio nem garantem dimensões. O ImageGen gerou a sala vazia e, a partir dela, duas edições independentes. O ComfyUI combina cada edição com a sala vazia. Só os WebP e o manifesto de mídia vão para a pasta pública do estudo.

## Preparar uma reprodução

Use os [prompts originais](PROMPTS.md) como registro de procedência. Gerar novamente pode mudar a perspectiva e exige novas máscaras. Para repetir a composição exata, copie os três PNG originais do piloto para `inputs/real-estate/` na raiz do projeto. Eles ficam fora do Git. Todos têm 1536 × 1024 px, mesma orientação e mesmo enquadramento.

| Original            | Grafo do editor                           | Máscara da API |
| ------------------- | ----------------------------------------- | -------------- |
| sala-vazia.png      | Base comum                                | —              |
| sala-decorada.png   | [sala-virtual](comfyui/sala-virtual.json) | estar.png      |
| sala-escritorio.png | [escritorio](comfyui/escritorio.json)     | escritorio.png |

Execute os comandos a partir da raiz. Instale as dependências do projeto e o Chromium do Playwright. Para as verificações offline bastam o repositório e essas dependências.

```sh
npm ci
npx playwright install chromium
npm run test:scripts
node creative/real-estate/verify.mjs --offline
# Com os originais presentes
(cd creative/real-estate && shasum -a 256 -c SHA256SUMS.txt)
```

## Editor e composição local

O ensaio usou ComfyUI 0.49.0, frontend 1.61.21, Python 3.13.13 e PyTorch 2.15.0 em CPU. Em uma instalação isolada do ComfyUI, execute `python main.py --cpu --listen 127.0.0.1 --port 8188 --disable-all-custom-nodes`. Os grafos usam apenas nós nativos e dispensam modelos e GPU. Os arquivos enviados e os resultados permanecem nas pastas locais do servidor. Use uma instalação descartável para dados temporários.

1. Copie os três PNG para a pasta de entrada do ComfyUI. Abra um dos dois JSON do editor. Confira os nós 01 e 02 com a base e a proposta.
2. Abra o editor de máscara na cópia do nó 03. Selecione móveis, tapetes, objetos e sombras. Preserve vista, teto, esquadrias, tomadas visíveis e frestas. Verifique os pés da poltrona e o encontro dos móveis com o piso em tamanho real.
3. Execute o grafo. Confira nas prévias que branco inclui a proposta e preto mantém a base. O nó 07 salva a composição e o 09 exporta a máscara em tons de cinza. O editor usa alfa invertido. Os JSON `-api.json` leem o canal vermelho da máscara exportada.
4. Para o piloto, os contornos foram traçados em [masks.mjs](masks.mjs) e suavizados no Canvas. Os dois PNG de máscara versionados são as referências. Rodar esse script os sobrescreve e pode produzir diferenças entre versões do navegador.

A CLI usa HTTP de loopback, um identificador por execução e limite de 90 segundos. Acrescente `--dry-run` aos comandos de composição para validar as entradas sem enviar arquivos. Use uma pasta de preparação nova a cada rodada. Se usar outra porta, passe `--server http://127.0.0.1:PORTA` à CLI e a URL como primeiro argumento de `verify.mjs`.

```sh
node creative/real-estate/verify.mjs
npm run estate:compose -- --scene estar --base inputs/real-estate/sala-vazia.png --proposal inputs/real-estate/sala-decorada.png --mask creative/real-estate/estar.png --out tmp/revisao
npm run estate:compose -- --scene escritorio --base inputs/real-estate/sala-vazia.png --proposal inputs/real-estate/sala-escritorio.png --mask creative/real-estate/escritorio.png --out tmp/revisao
node creative/real-estate/check-output.mjs tmp/revisao
```

Revise a sobreposição das duas composições com a base a 100%. Após a aprovação visual, registre os hashes dos três PNG revisados em um arquivo separado. O comando abaixo copia a base sem substituir arquivos e compara os bytes com o original antes de registrar a aprovação.

```sh
cp -n inputs/real-estate/sala-vazia.png tmp/revisao/
cmp inputs/real-estate/sala-vazia.png tmp/revisao/sala-vazia.png &&
  (cd tmp/revisao && shasum -a 256 sala-vazia.png sala-decorada.png sala-escritorio.png) > tmp/aprovados.sha256
npm run estate:ingest -- --in tmp/revisao --approved tmp/aprovados.sha256 --out tmp/web --dry-run
npm run estate:ingest -- --in tmp/revisao --approved tmp/aprovados.sha256 --out tmp/web
```

A lista de aprovação identifica os arquivos revisados. Guarde-a separada das imagens. Se alguma cena mudar, revise-a novamente antes de emitir outra lista. O comando ignora rascunhos e máscaras fora da lista, recusa nomes inesperados, ausências ou hashes divergentes e encaminha os três originais ao mesmo pipeline de `media:ingest`. A troca de lote ocorre após a verificação das variantes e do manifesto.

Compare com [o manifesto da entrega](../../public/brand/real-estate/media-manifest.json). Confira os nove WebP em 528, 960 e 1344 px com proporção 3:2 e até 90 KiB cada. Para preparar a entrega definitiva use o destino `public/brand/real-estate` seguindo a política de colisão do ingest. A compressão com perdas pode modificar até as áreas protegidas. Verifique contornos, cor e enquadramento novamente no comparador. A igualdade exata vale apenas para PNG antes da compressão.

## Validação da sprint 3.2

Os dois grafos abriram no editor com os nove nós e os originais presentes. O teste local converte os grafos do editor para execução pela API e também executa os dois grafos próprios da API. Em cada controle de 96 × 32, a base vale 20 e a edição vale 220 em cada canal. A máscara parcial tem faixas 0, 128 e 255 nessa ordem. Inverter a máscara troca as faixas externas e falha. O cinza admite uma unidade por canal pelo arredondamento de ponto flutuante em 8 bits.

| Pixels divergentes  | Preta | Branca | Parcial |
| ------------------- | ----: | -----: | ------: |
| Estar · editor      |     0 |      0 |       0 |
| Estar · API         |     0 |      0 |       0 |
| Escritório · editor |     0 |      0 |       0 |
| Escritório · API    |     0 |      0 |       0 |

A CI valida conexões e decodifica as 12 saídas gravadas sem servidor. Para regenerá-las, use `node creative/real-estate/verify.mjs http://127.0.0.1:8188 --record` e revise o diff. A verificação em resolução integral encontrou **0 alterações em 570.415 pixels protegidos** na sala de estar e **0 em 602.184** no escritório. A revisão do enquadramento continua necessária dentro da máscara.

### Custo local

Apple M1 Pro com 16 GiB. Uma inicialização até a primeira resposta de `/system_stats` levou 5,78 s. A tabela mede o tempo total da CLI com o servidor aquecido, incluindo envio, fila, consulta de status e gravação. O RSS é do processo do servidor em outra rodada, com uma amostra aproximadamente a cada 50 ms. Os picos são aproximados e compartilham o mesmo processo.

| Cena       | Três execuções em segundos | Mediana | Pico RSS |
| ---------- | -------------------------- | ------: | -------: |
| Estar      | 0,60 · 0,38 · 0,71         |  0,60 s |  673 MiB |
| Escritório | 0,38 · 0,49 · 0,44         |  0,44 s |  672 MiB |

### Ajuste no Mask Editor e repetição pela API (#132)

Em outra rodada no mesmo M1 Pro de 16 GiB, o ComfyUI 0.49.1 iniciou em **6,389 s** até responder a `/system_stats`. Ambiente em CPU, frontend 1.61.21, Python 3.13 e PyTorch 2.15, com nós nativos. A entrada de cada cena foi a proposta original de 1536 × 1024 px, com o alfa invertido a partir da máscara versionada de estar ou escritório.

No Mask Editor do nó 03, ajustei manualmente as regiões de sombra e contorno, com dois traços de borracha definidos por cena. O Playwright aplicou os mesmos pontos nas três repetições. Os valores da coluna Ajuste incluem configuração e traços. Não incluem a inspeção da imagem, a escolha dos pontos ou a curva de aprendizado de um operador humano. O salvamento do editor exportou a seleção. A execução do grafo mede do envio pelo editor até o registro no histórico. A execução da API inclui upload e recuperação do PNG, com as imagens e a máscara exportada já escolhidas.

| Cena       | Ajuste no editor (ms) | Salvar máscara (ms) | Executar pelo editor (ms) | Repetir pela API (ms) | RSS do servidor, editor / API |
| ---------- | --------------------- | ------------------- | ------------------------- | --------------------- | ----------------------------- |
| Estar      | 585, 584, 583         | 678, 668, 583       | 744, 329, 330             | 303, 272, 275         | 593 / 591 MiB                 |
| Escritório | 553, 600, 500         | 608, 592, 592       | 383, 472, 275             | 273, 275, 271         | 609 / 591 MiB                 |

RSS aproximado, amostrado a cada 50 ms no mesmo servidor, sem somar Chromium ou a CLI. Os tempos incluem fila, renderização e cache do ambiente local. As seis comparações usaram a máscara em tons de cinza exportada pelo nó 09. Nenhum pixel diferiu em mais de um nível por canal RGB entre editor e API. A diferença de um nível decorre da exportação intermediária em 8 bits.

Para repetir o ajuste, use borracha com opacidade 65%, dureza 30% e passo 3 px. No estar, use espessura 26 px e trace sobre `(151,448) → (173,451) → (195,455) → (208,456)` e `(1337,637) → (1350,632) → (1364,630) → (1376,628)`. No escritório, use 27 px e trace sobre `(443,849) → (466,840) → (489,830) → (514,822)` e `(364,315) → (370,338) → (373,360) → (377,382)`. As coordenadas são relativas à origem da foto. Após salvar, execute o grafo e passe a máscara do nó 09 ao comando de composição da cena.

Use o editor para correções de contorno e a API para repetir lotes aprovados. Essas medições cobrem composição em CPU com máscaras existentes. Elas não estimam o tempo de pintar uma máscara do zero, de gerar imagens ou de produzir vídeo.

### Retoque da luminária no Depth Parallax (#133)

Comparei o recorte publicado de SAM 2.1 + BiRefNet com uma correção na mesma foto de 1280 × 720 px. Carreguei o pôster original com a máscara automática como alfa invertido. No Mask Editor do ComfyUI, usei uma borracha suave sobre a borda interna da alça e as laterais do vidro. O [PNG em tons de cinza do editor](luz-mask-editor.png) guarda o retoque. A composição reaproveita as cores da textura de primeiro plano e mistura o alfa original com a máscara editada em nós nativos.

```sh
mkdir -p tmp
node creative/real-estate/luz.mjs http://127.0.0.1:8188 creative/real-estate/luz-mask-editor.png 0.25 tmp/luz-suave.png
node creative/real-estate/luz.mjs http://127.0.0.1:8188 creative/real-estate/luz-mask-editor.png 1 tmp/luz-integral.png
```

O script usa FFmpeg para ler o WebP e o ComfyUI para aplicar a máscara. Para reproduzir a captura, use a prévia local de `/lab/vfx/#depth-parallax`. Substitua somente a resposta do asset `luz-fg-*.webp` pelo PNG e repita em −100% e +100% de inclinação horizontal, inclinação vertical 0%, profundidade 100% e luz nova 70%. Compare com a renderização sem substituição.

[Comparação nos extremos do parallax](luz-parallax-comparacao.webp)

A aplicação integral interrompeu o contorno da alça e deixou o fundo preenchido aparecer em trechos do vidro. Com mistura a 25%, o contorno ficou mais contínuo, mas a diferença foi sutil e a alça ainda perdeu brilho em pontos. O fundo preservou a mesma textura, com mais área visível apenas onde o alfa diminuiu. O controle a 0% e o resultado a 25% tiveram RGB idêntico após a mesma decodificação. Houve diferença de mais de um nível de alfa em 7.063 pixels, com diferença máxima de 64 níveis.

Os traços dirigidos levaram 1,85 s e o salvamento, 0,23 s, em uma aplicação automatizada no editor. O servidor chegou a cerca de 576 MiB de RSS na fase de edição. A composição a 25% levou 0,79 s da chamada da CLI à gravação, com cerca de 73 MiB de RSS para o processo da CLI. A escolha dos contornos e a revisão visual ocorreram fora desse cronômetro.

**Decisão.** Manter o recorte automático da luminária em produção. O ajuste a 25% pode servir como ponto de partida para casos em que o halo seja perceptível. As cinco texturas, o shader e o exportador automático permanecem com os mesmos arquivos.

### Carregamento no navegador

Em Chromium local, a rota de Imaging carregou a base perto da área visível, a sala decorada e o módulo ao entrar no estudo, e o escritório ao selecioná-lo. Sem JavaScript, as três cenas ficam disponíveis. Em uma amostra com movimento reduzido, o clique em Escritório registrou 48 ms na Event Timing API. É uma observação de laboratório, sem garantia de tempo de download em rede móvel.
