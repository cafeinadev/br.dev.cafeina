---
name: cafeina-video
description: Cria, confere e renderiza vídeos da Cafeína Dev (reels, aberturas e cartelas) em HTML e CSS com o HyperFrames, com a abertura da marca em Rive e planos gravados do Lab. Use ao montar ou alterar um vídeo em creative/video/.
---

# Vídeos com o HyperFrames

## 1. Crie o projeto

```bash
npm run video -- novo <slug>
```

O modelo é vertical (1080 × 1920, 30 fps), com uma legenda e a abertura da marca no fim. Use `creative/video/reel-lab/` como exemplo completo.

## 2. Monte as cenas

- Cada elemento com tempo tem `class="clip"`, `data-start` e `data-duration`, em segundos. O `data-duration` do `#root` é a duração do vídeo.
- O movimento fica numa única timeline GSAP pausada, registrada no fim em `window.__timelines['<data-composition-id>']`. Nada de `Date.now()`, `Math.random()`, timers ou repetição infinita.
- Vídeo entra com `muted playsinline`, sem `play()` nem mudança de `currentTime`.
- Rive: `riveNoTempo(canvas, { src, animacao })` devolve uma função que desenha o instante pedido.
- Planos ficam em `assets/planos/`, fora do Git. Declare a origem de cada um em `midia.json`: `trechos` (cortados de um original), `gravados` (feitos pelo `gravar.mjs`) ou `gerados` (feitos por um script, como a trilha).

## 3. Regras da marca

- Logo e raio nunca aparecem ao mesmo tempo. Na abertura, passe o tempo por `semCruzar()`.
- Legenda em português simples, sem jargão. O primeiro quadro já traz a frase.
- As cenas têm durações diferentes. Tipografia e logo sempre entram animados.
- Texto dentro da área livre: 288 a 1248 px na vertical e 120 a 888 px na horizontal.
- Cena feita com IA leva o selo "Cena feita com IA".

## 4. Confira e renderize

```bash
npm run video -- conferir <slug>
npm run video -- render <slug>
```

Corrija todos os erros do `conferir` e avalie os avisos. O MP4 sai em `dist/video/<slug>.mp4`. Extraia quadros com o FFmpeg e olhe os cortes antes de entregar. A publicação é decisão do Thiago. Para levar o vídeo ao Lab, siga "Vídeos no Cloudflare R2" no README.
