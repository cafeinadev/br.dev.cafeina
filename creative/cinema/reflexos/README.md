# Reflexos · Estudo 01

[Cinema Studio](https://lab.cafeina.dev.br/cinema/) estreia com um estudo de realismo fantástico de 8,5 segundos. O Cine Aurora é fictício e a arquitetura do Recife inspirou a fachada. As grades permanecem fechadas mesmo quando as lâmpadas acendem.

## Montagem

| Quadros a 24 fps | Ação |
| --- | --- |
| 0 a 35 | Um carro passa fora de quadro. A luz varre a rua molhada. |
| 36 a 161 | A fachada acesa aparece na poça. A mão toca a superfície no quadro 94. |
| 162 a 203 | As lâmpadas acendem do centro para as laterais. Ouvimos o projetor. |

A ferramenta de imagens do Codex criou [quatro imagens de base](PROMPTS.md). O [renderizador](reflexos.cpp) calcula ondas de gravidade e tensão superficial em uma camada de água de 10 mm. A cada quadro, a normal da superfície determina a direção do reflexo. A primeira montagem usava um recorte articulado. A versão publicada combina o gesto do Veo 3.1 Lite com ondas calculadas em C++. O contato do dedo e o reflexo próximo são aproximações. O [áudio estéreo](som.mjs) combina ruído filtrado, impulsos e osciladores a 48 kHz.

## Renderização local

Os originais e os arquivos intermediários ficam em `inputs/`, fora do Git. Para reproduzir a montagem, use um diretório de trabalho vazio com as quatro imagens aprovadas em `plates/`. As duas fachadas e a poça têm 1939 × 811 px. A mão tem 1254 × 1254 px com transparência. O [registro SHA-256](SHA256SUMS.txt) identifica os originais exatos. Gerar imagens novamente com os mesmos prompts pode dar resultados diferentes.

No Mac com Clang, Node.js e FFmpeg com libx264, a partir da raiz do repositório, com as imagens já em `inputs/cinema/reflexos/plates/`:

```sh
cp creative/cinema/reflexos/{reflexos.cpp,som.mjs,video.sh,mix.sh} inputs/cinema/reflexos/
(cd inputs/cinema/reflexos && bash video.sh && bash mix.sh)
```

Os scripts substituem os renders dessa pasta. A montagem gera Reflexos.mp4 em 1920 × 804 e o plano isolado Poca.mp4. O build da aplicação usa apenas a cópia web, os pôsteres e os fotogramas versionados.

## Montagem híbrida

No Google Flow, um quadro da poça serviu de referência para o Nano Banana 3. O Veo 3.1 Lite animou o resultado. A composição usa uma máscara suave ao redor da mão e aplica a simulação ao reflexo. O toque coincide com a nota grave. O início, o desfecho e a trilha vêm da primeira montagem.

Após renderizar a primeira versão, coloque o clipe baixado em `inputs/cinema/reflexos/flow/reflexos-veo.mp4`. A partir da raiz:

```sh
cp -R creative/cinema/reflexos/{flow,hibrido.sh} inputs/cinema/reflexos/
(cd inputs/cinema/reflexos && bash flow/render.sh && bash hibrido.sh)
```

## Versão web

Em dois diretórios separados, preparar a montagem e os fotogramas dos instantes 0,2 s, 2,4 s e 8,4 s em PNG, com os nomes `fechado`, `reflexo` e `luz`. Para uma nova edição, gerar em outro destino para preservar o manifesto da versão anterior.

```sh
npm run media:ingest -- --in inputs/cinema/reflexos/filme --out apps/lab/media/cinema --poster-at 4.25 --keep-audio
npm run media:ingest -- --in inputs/cinema/reflexos/fotogramas --out apps/lab/media/cinema-frames --widths 528
```

A página oferece controle nativo, legendas dos sons, descrição em texto e três quadros estáticos. O vídeo H.264 de 1344 × 562 preserva os 204 quadros e a trilha AAC. Confira os [arquivos publicados pelo Lab](../../../apps/lab/media/cinema) e a [página](../../../apps/lab/cinema).
