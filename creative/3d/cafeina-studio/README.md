# Cafeína Studio · Direção de arte

[CS01 · Marco 0.1 · L0](https://github.com/cafeinadev/br.dev.cafeina/issues/281) · Recife, hora azul

O café ocupa o primeiro plano. Atrás do apresentador, a garra branca se recorta contra as telas escuras. O reflexo da ponte no rio ainda aparece pela janela quando as luzes internas já estão acesas. Essa passagem do café à oficina deve funcionar com uma única disposição do mobiliário.

[Estudo dimensional · CS02](CS02.md) · [Pranchas e memorial · CS03](CS03.md) · [Volume e câmeras · CS04](CS04.md) · [Piloto e revisão · CS08](CS08.md)

## Implantação

![Planta conceitual do estúdio com as posições das câmeras A, B e C](implantacao.svg)

A orientação parte de quem está atrás da câmera A. À esquerda, a janela acompanha a margem do rio. A bancada de café atravessa a frente do quadro. Reserve espaço para o apresentador entre ela e a mesa técnica central. Ao fundo, sob o mezanino, seis telas em três colunas e duas linhas ficam acima dos dois monitores da estação de trabalho. À direita, o pilar com o símbolo separa o painel do jardim com cobogó.

A [prancha](implantacao.svg) fixa relações de posição. CS02 testará as medidas e a circulação. Em CS03, use uma entrada própria no [blueprint](../blueprint.json) e preserve a chave `estudio` da vitrine de seis plintos.

## Três câmeras, uma cena

| Câmera             | Referência principal                     | O que conferir no quadro                                                                                                                                                                                                                                        |
| ------------------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · Bancada · 9:16 | _Refil de Natal_, reel v02, 00:00:05.000 | Olhe de frente para a bancada. Deixe o rosto um pouco à esquerda do centro, o rio na margem esquerda e o braço industrial visível à direita do rosto. A borda de pedra desce para a direita. Reserve o canto inferior direito para o robô barista e a Xicrinha. |
| B · Geral · 16:9   | Estudo 1                                 | Parta do lado direito da bancada e abra para o fundo. Inclua café no canto inferior esquerdo, mesa técnica no centro, linha do mezanino acima do painel e poltrona junto ao cobogó à direita. Preserve uma faixa de piso livre entre as mesas.                  |
| C · Oficina · 16:9 | Estudo 3                                 | Da frente esquerda da mesa técnica, olhe para a peça vazada. Mostre a base do braço à esquerda, uma fresta entre a garra e a peça, cabos junto às articulações e o jardim à direita. A peça deve continuar legível contra o fundo da oficina.                   |

### Divergências resolvidas para o piloto

- **Bancada.** No estudo 2, o coador e a jarra ficam à esquerda e a caneca à direita. No filme, os personagens ocupam a direita e o apresentador apoia os braços no tampo. Reserve o centro para os braços e agrupe os utensílios à esquerda, fora do recorte estreito de A. O estudo 2 é mais largo que 9:16. Use o filme para definir o corte.
- **Parede do fundo.** Em A, o ombro oculta parte da mesa e a árvore de Natal ocupa a borda direita. Em B, a vista aberta revela o pilar e o jardim. Preserve a posição do pilar de B e aceite a ocultação em A. O painel continua com seis telas mesmo quando a câmera só mostra parte delas.
- **Oficina.** O braço parece pequeno diante do painel em B e domina C. Aproxime a câmera e mude o ângulo para obter o detalhe. Mantenha a base presa à esquerda da peça, na mesma mesa. O robô barista de balcão é um personagem independente.

## Luz e matéria

| Elemento                       | Direção                                                                                                                                                 | Sinal de leitura                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Janela e rio                   | Mantenha a luz fria da hora azul do Recife. Separe folhagem próxima, ponte e edifícios distantes.                                                       | Entre os montantes ainda se distinguem os reflexos verticais da ponte.                       |
| Madeira e concreto             | A luz quente sob o mezanino acompanha o ripado. Use luz rasante no pilar de concreto e preserve o símbolo oficial da [Cafeína Dev](../../../DESIGN.md). | Os veios acompanham as ripas e os poros do pilar aparecem fora da área iluminada do símbolo. |
| Pedra e café                   | Tampo escuro acetinado, jarra transparente e coador Koar de cerâmica canelada.                                                                          | Um reflexo largo atravessa a pedra. A borda da jarra e o nível do café permanecem separados. |
| Cerâmica pernambucana e jardim | Use terracota no cobogó, com variação discreta de queima. Deixe luz e folhas aparecerem pelos vazios.                                                   | A textura continua visível nas bordas e há profundidade além da parede.                      |
| Oficina                        | Distribua uma composição âmbar contínua nas seis telas. Controle o brilho para preservar o branco do braço e o preto dos cabos.                         | Em A, o rosto chama atenção primeiro. Em C, a garra se destaca das linhas luminosas.         |

**Cena permanente.** Arquitetura, jardim, mobiliário, painel, estação, braço industrial e seus pontos de apoio permanecem no lugar. O conjunto de café e os personagens são instâncias reutilizáveis.

**Camada de Natal.** Agrupe árvore, enfeites, luzes festivas e gorro da Xicrinha em uma coleção desligável. Ao ocultá-la, a caneca, o barista e a iluminação arquitetônica devem continuar funcionando. Legendas e cartelas pertencem à montagem.

## Registro da revisão visual

A comparação do quadro A com os estudos 1 a 3 confirma a sequência janela, café, oficina e mezanino. B estabelece a ligação com o jardim que o corte vertical omite. C conserva a ordem da base, peça e pilar. A composição é coerente em nível conceitual. A [CS04](CS04.md) registra a escala, a visibilidade da garra e o espaço para o apresentador no volume neutro. A [CS08](CS08.md) compara as três tomadas do piloto com o filme e os estudos.

Antes de iniciar [CS02](https://github.com/cafeinadev/br.dev.cafeina/issues/282), registre na revisão de CS01 a decisão sobre o recorte de A, a posição do café e as oclusões aceitas acima.

### Fontes locais

O reel tem 1080 × 1920 a 24 quadros por segundo. O quadro de A é o de índice 120, contando do zero. Os três arquivos numerados em `Pictures/Cafeína Studio` correspondem às vistas descritas para os estudos conceituais v0.2 em #281. A versão é a indicada no plano. Os nomes dos PNGs não informam a revisão. Mantenha originais e imagens de conferência fora do Git.

| Fonte                  | Arquivo                                                   | SHA-256                                                            |
| ---------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| Filme                  | `inputs/cinema/natal-reset-2026/natal-refil-reel-v02.mp4` | `93b024c2fb23ac7ffe27568142b52fe551a98fcf99123fcd1da96cf904f652b8` |
| Estudo 1 · 1672 × 941  | `Blue Hour Robotics Studio, Recife-1.png`                 | `427df0511044a1218f3824c175874baa5912f7403889d24c0b983a79cf2e4a35` |
| Estudo 2 · 1053 × 1493 | `Blue hour coffee studio-2.png`                           | `e62fec9c78eb0a46232cd397e990764df490e16ad0ef1a6b8aa345993ee9bf6e` |
| Estudo 3 · 1672 × 941  | `Robotic Arm Over Lattice Prototype-3.png`                | `324913aa316b53a0b85ce8ec6bc7768744dd8a74eea65ec3486f305861d69208` |

Para conferir A no diretório que contém os originais, extraia uma cópia temporária sem sobrescrever arquivos existentes.

```sh
ffmpeg -n -i inputs/cinema/natal-reset-2026/natal-refil-reel-v02.mp4 \
  -vf 'select=eq(n\,120)' -frames:v 1 "${TMPDIR:-/tmp}/cs01-bancada.png"
```
