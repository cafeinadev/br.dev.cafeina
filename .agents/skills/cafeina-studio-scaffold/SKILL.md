---
name: cafeina-studio-scaffold
description: Cria e integra uma nova rota de estúdio do Creative Lab (/lab/<slug>/) no Design System da Cafeína Dev. Use ao adicionar um estúdio, experimento ou rota MPA nova ao Lab.
---

# Novo estúdio do Creative Lab

Siga o `AGENTS.md` e o `DESIGN.md`. Use apenas HTML semântico, CSS com os tokens de `src/shared/tokens.css` e TypeScript estrito com APIs nativas. Não adicione dependências de produção.

## 1. Gerar a rota

```bash
npm run lab:new -- <slug> --title "Nome do Estúdio" --specialty "Pilar X · Especialidade" --dry-run
npm run lab:new -- <slug> --title "Nome do Estúdio" --specialty "Pilar X · Especialidade"
```

Rode primeiro com `--dry-run` para ver o plano sem gravar nada. Um slug inválido, reservado (`media`, `partials`, `assets`, `brand`) ou já usado é recusado sem alterar nenhum arquivo.

O scaffolder cria `apps/lab/<slug>/` (`index.html`, `<slug>.css`, `<slug>.ts`) e registra a rota em `routes.json` (85 kB de HTML + CSS, 5 kB de JS inicial e Web Vitals no padrão), de onde saem o sitemap, os orçamentos e a matriz de testes. Sem `--no-test`, ele também acrescenta um teste base em `tests/design-system.spec.ts`.

Depois de gravar, o comando atualiza os derivados na ordem certa: `registry:export`, `spec:export`, metatags e capa OG só da rota nova (`og:export -- --route /lab/<slug>/`), as listas de rotas do Engineering (`routes:engineering`) e uma linha sem medição (—) na tabela de Web Vitals (`vitals:report -- --add-pending`). Se um passo falhar, ele lista os comandos que faltam.

Ao final ele imprime a curadoria que continua com você. Depois de escrever o conteúdo real, rode de novo `npm run registry:export` e `npm run og:export -- --route /lab/<slug>/`. Revise a capa OG. Gere as baselines com `npm run visual:update` (Docker) e revise as PNGs. Meça os Web Vitals com o E2E e `npm run vitals:report -- --write`.

## 2. Construir as seções

- Cada experimento é uma `<section class="experiment" id="…" aria-labelledby="…">` legível sem JavaScript. O JS só aprimora: controles ficam com `hidden` no HTML e o módulo os revela.
- Carregue o código pesado sob demanda em um módulo `apps/lab/<nome>.ts`, montado por `observeSections` de `../route-mount` no `<slug>.ts`. Cada módulo pode ter até 25 kB raw (9 kB gzip). Módulo de cena 3D (Blender + Three.js) tem teto próprio, `bundles.scene3d` do `routes.json`: inclua o prefixo do chunk em `chunkPrefixes` e siga as regras do 3D do `SPEC.md`.
- Adicione o nome do módulo em `bundles.forbiddenInitialModules` do `routes.json`.
- Não use `import` de imagens que outras rotas já importam. Isso cria um chunk compartilhado e pode estourar o JS inicial de `/lab/showcase/` (limite de 3,5 kB). Leia a URL de um `<img>` ou de um `<template>` no HTML, que o Vite processa.
- Respeite `prefers-reduced-motion` (estado final imediato, cancele animações em andamento) e ofereça alternativa estática.
- Use `aria-live` só em mudanças concluídas (no `change`, não a cada `input`).
- Gráficos em SVG ou Canvas ficam `aria-hidden` e têm uma `<table>` semântica com os mesmos dados.

## 3. Integrar ao Lab

- **Hub** (`apps/lab/index.html`): crie um card `hub-card` no grupo certo de `#estudios` (Para negócios, Imagem e filme, 3D e código ou Marca e interação), com imagem, nome, uma frase e `data-vt="<slug>"` no título, a regra `[data-vt='<slug>'] { view-transition-name: vt-<slug>; }` em `src/shared/experience.css` e o total de estúdios no kicker. O teste exige nomes únicos.
- **Menu da home** (`apps/lab/partials/lab-specialty-nav.html`): adicione um link no mesmo grupo e na mesma posição. O teste da #16 exige 4 grupos e um link por rota do `routes.json`.
- **Command Palette** (`apps/lab/command-palette.ts`): crie uma entrada em `ROUTES` e uma por experimento em `EXPERIMENTS`.
- **Engineering**: as listas de orçamentos e de rotas isoladas saem do `routes.json` (`npm run routes:engineering`). Não edite os blocos `routes:*` à mão.

## Prévia interna

O merge na `main` publica o Lab. Para integrar uma rota sem publicá-la, marque-a em `routes.json` com `"internal": true` e um `note` com o motivo. Ela passa a existir só em `dist/integration` e no servidor local (`APP=integration npx vite`), coberta pela matriz de testes, pelos orçamentos e pelos Web Vitals. Sitemap, menu, paleta, prefetch, registry, `SPEC.md`, capas OG e `dist/creative-lab` ficam sem ela, e a auditoria de rotas recusa o build se um arquivo escapar. Pule a seção 3 e use `<meta name="robots" content="noindex, nofollow">`.

Para publicar: remova `internal`, `note` e a meta `robots`, faça a seção 3, rode `registry:export`, `spec:export`, `routes:engineering`, `og:export -- --route /lab/<slug>/` e `vitals:report -- --add-pending`, e gere as baselines.

## 4. Testar

Escreva um bloco no `tests/design-system.spec.ts` que cubra:

- a página com `javaScriptEnabled: false`;
- as interações principais por teclado;
- `prefers-reduced-motion: reduce`;
- `assertNoHorizontalOverflow` em 1440 px e 320 px;
- zero violações do `AxeBuilder`.

Depois rode o `cafeina-quality-gate` e `npm run registry:export`.
