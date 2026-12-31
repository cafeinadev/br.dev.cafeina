---
name: cafeina-landing-section
description: Cria ou altera uma seção da landing da Cafeína Dev (cafeina.dev.br) em HTML semântico e CSS puro, com paridade 0-JS e micro-bootstrapper <= 3,5 kB, dentro dos orçamentos, com axe zero, 320 px e movimento reduzido. Use ao adicionar ou mudar seções, cases ou CTAs em apps/landing/.
---

# Nova seção da landing

A landing (`apps/landing/index.html` + `apps/landing/landing.css`) é HTML semântico e CSS com os tokens de `src/shared/tokens.css`. A paridade **0-JS é obrigatória**: todo conteúdo e interação essencial funcionam sem JavaScript, com apenas um micro-bootstrapper `<= 3,5 kB` raw para carregar módulos sob demanda (`landing-cena.ts` e `landing-demos.ts`). Three.js, GSAP, Rive e WASM são estritamente proibidos na landing. Leia o `DESIGN.md` antes de mexer na comunicação visual.

## 1. Estrutura

```html
<section class="section" id="<slug>" aria-labelledby="<slug>-title">
  <div class="section__head">
    <h2 id="<slug>-title">Título curto e direto</h2>
    <p>Uma frase que diga o benefício para o cliente.</p>
  </div>
  <!-- conteúdo -->
</section>
```

- Um `h2` por seção, ligado por `aria-labelledby`. Use `h3` para os itens; não pule níveis.
- Se a seção entra na navegação, adicione o link em `<nav class="nav" aria-label="Seções da página">`, na ordem da página.
- Links externos com texto que diga o destino; ícones decorativos com `aria-hidden="true"`.
- Escreva em português do Brasil, sem jargão interno do Lab.

## 2. Mídia

- Toda imagem nova passa pela skill `cafeina-ai-media-ingest` (WebP `528w`/`960w`/`1344w`, até `90 KiB` cada).
- Sempre `width`, `height`, `alt` útil, `loading="lazy"` e `decoding="async"` abaixo da dobra. O LCP do hero não muda.
- Imagem gerada com IA leva a legenda de IA, como nos cases do portfólio.
- Vídeo: `preload="none"`, pôster e `muted playsinline`; nunca autoplay com movimento quando `prefers-reduced-motion: reduce`.

## 3. CSS

- Use só tokens (`--cd-color-*`, `--cd-space-*`, `--cd-radius-*`, `--cd-motion-*`). Nada de cores ou espaçamentos soltos.
- Layout fluido com `minmax(0, 1fr)`, `min()` e `clamp()`; nada de largura fixa que estoure 320 px.
- Movimento só decorativo, com animação conduzida pela rolagem (`animation-timeline`) dentro de `@supports` e `@media (prefers-reduced-motion: no-preference)`. Em `reduce`, o estado final aparece imediatamente.
- Foco visível em todo elemento interativo e contraste WCAG AA, conferido no `npm run tokens:export`.

## 4. Orçamentos e SEO

- O `routes.json` (rota `landing /`, conferida pelo `budgets:check`) limita a landing a `78 kB` de HTML + CSS (`16 kB` gzip), micro-bootstrapper de JS inicial até `3,5 kB` raw (`1,6 kB` gzip) com paridade 0-JS e módulos sob demanda até `25 kB` raw (`9 kB` gzip), sem Three.js, GSAP, Rive ou WASM, e imagens de até `90 KiB`. Mire em no máximo 80% do limite (#54).
- Web Vitals da landing: LCP ≤ 2,5 s, CLS ≤ 0,1 e INP ≤ 200 ms (`tests/web-vitals.spec.ts`).
- A landing não tem links para o Creative Lab.
- Se a seção for um case, inclua-o no JSON-LD da página. Se o título ou a descrição da página mudarem, rode `npm run og:export`.

## 5. Testes

Acrescente em `tests/landing.spec.ts`:

- a seção visível com `javaScriptEnabled: false`;
- zero violações do `AxeBuilder`;
- `assertTitleFits` em 1440, 390 e 320 px, com a fonte da marca e com a fonte larga `Cafeina Wide Fallback` (`tests/fixtures/fonts/`): sem overflow e sem palavra do h1 quebrada no meio;
- o estado final com `prefers-reduced-motion: reduce`.

Depois rode:

```bash
npm run build && npm run budgets:check
npm run test:e2e -- tests/landing.spec.ts
npm run visual:update   # a primeira dobra mudou? revise as PNGs de tests/visual/
```

e feche com a skill `cafeina-quality-gate`.
