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

Use o editor para ajustar contornos e a API para repetir uma composição aprovada. O tempo de pintura manual não foi medido. Esses números cobrem a composição, sem inferência ou geração de imagens. A CLI e o editor podem gravar metadados diferentes no PNG. Compare pixels decodificados.

### Ensaio separado de Luz de estúdio

`node creative/real-estate/luz.mjs http://127.0.0.1:8188` requer FFmpeg e a pasta `tmp/`. Gera apenas `tmp/luz-candidata.png` a partir de `luz-fg.webp`, com limiar de alfa 0,5. Para testar uma máscara refinada, passe como segundo argumento um PNG em tons de cinza de 1280 × 720 com branco sobre a luminária. Em uma prévia local de `/lab/vfx/#depth-parallax`, substitua somente a resposta da textura de primeiro plano no navegador e confira o eixo horizontal em −100% e +100%.

O teste de limiar levou 0,83 s e o processo da CLI atingiu cerca de 73 MiB de RSS. O recorte duro acentuou o serrilhado do vidro e da alça, sem melhora visível no fundo revelado. Mantivemos as cinco texturas originais e o exportador automático. Esse ensaio ainda não mede o ganho de um retoque manual no editor.

### Carregamento no navegador

Em Chromium local, a rota de Imaging carregou a base perto da área visível, a sala decorada e o módulo ao entrar no estudo, e o escritório ao selecioná-lo. Sem JavaScript, as três cenas ficam disponíveis. Em uma amostra com movimento reduzido, o clique em Escritório registrou 48 ms na Event Timing API. É uma observação de laboratório, sem garantia de tempo de download em rede móvel.
