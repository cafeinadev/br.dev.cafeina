---
name: cafeina-studio-scaffold
description: Cria e integra uma nova rota de estúdio do Creative Lab (/lab/<slug>/) no Design System da Cafeína Dev. Use ao adicionar um estúdio, experimento ou rota MPA nova ao Lab.
---

# Novo estúdio do Creative Lab

Siga o `AGENTS.md` e o `DESIGN.md`. Use apenas HTML semântico, CSS com os tokens de `src/shared/tokens.css` e TypeScript estrito com APIs nativas. Não adicione dependências de produção.

## 1. Gerar a rota

```bash
npm run lab:new -- <slug> --title "Nome do Estúdio" --specialty "Pilar X · Especialidade"
```

O scaffolder cria `src/design-system/lab/<slug>/` (`index.html`, `<slug>.css`, `<slug>.ts`) e registra a rota em `vite.config.js`, `scripts/check-budgets.mjs` (85 kB de HTML + CSS) e `src/design-system/sitemap.xml`. Sem `--no-test`, ele também acrescenta um teste base em `tests/design-system.spec.ts`.

## 2. Construir as seções

- Cada experimento é uma `<section class="experiment" id="…" aria-labelledby="…">` legível sem JavaScript. O JS só aprimora: controles ficam com `hidden` no HTML e o módulo os revela.
- Carregue o código pesado sob demanda em um módulo `src/design-system/lab/<nome>.ts`, montado por `observeSections` de `../route-mount` no `<slug>.ts`. Cada módulo pode ter até 25 kB raw (9 kB gzip).
- Adicione o nome do módulo em `FORBIDDEN_INITIAL_MODULES` de `scripts/check-budgets.mjs`.
- Não use `import` de imagens que outras rotas já importam. Isso cria um chunk compartilhado e pode estourar o JS inicial de `/lab/showcase/` (limite de 3,5 kB). Leia a URL de um `<img>` ou de um `<template>` no HTML, que o Vite processa.
- Respeite `prefers-reduced-motion` (estado final imediato, cancele animações em andamento) e ofereça alternativa estática.
- Use `aria-live` só em mudanças concluídas (no `change`, não a cada `input`).
- Gráficos em SVG ou Canvas ficam `aria-hidden` e têm uma `<table>` semântica com os mesmos dados.

## 3. Integrar ao Lab

- **Hub** (`src/design-system/lab/index.html`): crie um card `studio-card` com `data-vt="<slug>"` no título e a regra `[data-vt='<slug>'] { view-transition-name: vt-<slug>; }` em `src/design-system/experience.css`. O teste exige nomes únicos.
- **Navegação por especialidade** (`src/design-system/partials/lab-specialty-nav.html`): o teste da #16 exige exatamente 5 grupos. Adicione o link num grupo existente.
- **Command Palette** (`src/design-system/lab/command-palette.ts`): crie uma entrada em `ROUTES` e uma por experimento em `EXPERIMENTS`.
- **Engineering** (`src/design-system/engineering/index.html`): cite a rota nas listas de orçamentos e de rotas isoladas.

## 4. Testar

Escreva um bloco no `tests/design-system.spec.ts` que cubra:

- a página com `javaScriptEnabled: false`;
- as interações principais por teclado;
- `prefers-reduced-motion: reduce`;
- `assertNoHorizontalOverflow` em 1440 px e 320 px;
- zero violações do `AxeBuilder`.

Depois rode o `cafeina-quality-gate` e `npm run registry:export`.
