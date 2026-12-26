---
name: cafeina-ai-media-ingest
description: Leva uma imagem ou vídeo gerado com IA da direção de arte até o site da Cafeína Dev com WebP responsivo, pôster, tetos de peso e snippet srcset. Use ao publicar fotos ou vídeos de ImageGen, Nano Banana ou Veo.
---

# Pipeline de mídia gerada com IA

## 1. Direção de arte

Monte o prompt na Prompt & Art Direction Matrix de `/lab/ai-studio/#prompt-matrix`. Escolha a direção (Outono Profundo, Produto Âmbar ou Industrial Bravo/Mega), o modelo (ImageGen, Nano Banana Pro ou Veo 3.1), o formato e o plano. Copie o JSON técnico, o prompt e as restrições negativas.

## 2. Inspeção

Abra o resultado no Inspetor Multimodelo (`/lab/ai-studio/#model-inspector`) ou compare-o com a referência. Revise o checklist de fidelidade da direção: geometria, textura, luz, paleta e ausência de artefatos a 2,5×. Não publique uma imagem reprovada em qualquer critério.

## 3. Conversão

Coloque os arquivos aprovados em `inputs/`. A pasta está no `.gitignore`, então os originais nunca entram no repositório. Depois rode:

```bash
npm run media:ingest
# opções: --out public/brand/<pasta> --widths 528,960,1344 --quality 82 --poster-at 1 --keep-audio --dry-run --json
```

Requer `ffmpeg` e `ffprobe` com `libwebp` e `libx264`. Para fotos, o `cwebp` é aceito como alternativa.

A CLI gera, sem ampliar a fonte:

- `<nome>-528.webp`, `-960.webp` e `-1344.webp`;
- `<nome>-poster-*.webp` e `<nome>-<largura>.mp4` com `+faststart` para vídeos;
- `media-manifest.json`.

Ela reduz a qualidade até cada foto caber em **90 KiB** e cada vídeo em **2 MiB**. Se um arquivo continuar acima do teto, sai com código 1. Nesse caso, recorte ou simplifique a fonte, em vez de forçar.

## 4. Publicação

- Cole o snippet impresso (`<img srcset sizes width height loading="lazy">` ou `<video poster preload="none">`).
- Escreva um `alt` descritivo no lugar de `DESCREVA A IMAGEM`.
- Identifique na legenda que a imagem foi gerada com IA, como pede o `DESIGN.md`.
- Mídia dentro de `apps/lab/media/` também passa pela auditoria do `npm run doctor`: 90 KiB por WebP e 2 MiB por MP4.
- Vídeos precisam de controle de pausa e alternativa estática com `prefers-reduced-motion`.
- Vídeos do Lab não entram no Git: registre em `apps/lab/media/videos.json` e envie ao R2 como descreve o [README](../../../README.md#vídeos-no-cloudflare-r2).
