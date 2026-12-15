# Cafeína Dev

A landing e o Design System são sites estáticos construídos com Vite. O Design System (versão 2.8) usa TypeScript em modo estrito. O filme Luz de estúdio carrega GSAP e ScrollTrigger ao ativar a exploração pela rolagem.

## Desenvolvimento

Instale as dependências com `npm ci`.

| Site          | Desenvolvimento                          | Build                                                |
| ------------- | ---------------------------------------- | ---------------------------------------------------- |
| Landing       | `npm run dev` (porta 4200)               | `npm run build` → `dist/landing`                     |
| Design system | `npm run dev:design-system` (porta 4300) | `npm run build:design-system` → `dist/design-system` |

O código fica em `src/landing/` e `src/design-system/`. Os tokens ficam em `src/shared/` e os assets da marca em `public/brand/`. O Design System usa parciais HTML em `src/design-system/partials/` via `vite.config.js` e oferece Foundations em `/`, Hub do Creative Lab em `/lab/`, rotas isoladas por especialidade (`/lab/imaging/`, `/lab/spatial/`, `/lab/branding/`, `/lab/typography/`, `/lab/css/`, `/lab/automation/`, `/lab/showcase/`, `/lab/interaction/`, `/lab/vfx/`, `/lab/commerce/` e `/lab/ai-studio/`) e Engineering em `/engineering/`.

Ao editar os tokens compartilhados, execute `npm run sync:design` e `npm run tokens:export` para atualizar o `DESIGN.md` e `public/brand/tokens.json`. O manifesto para agentes de IA em `public/brand/registry.json` e a referência `public/llms-full.txt` são gerados por `npm run registry:export` a partir de tokens, rotas, seções, componentes nativos, tratamentos tipográficos, shaders e orçamentos; o build falha se estiverem desatualizados. As skills locais para agentes (Claude Code e Antigravity) ficam em `.agents/skills/`. Para criar uma nova rota do Lab use `npm run lab:new -- <slug>`. Para publicar imagens e vídeos gerados com IA, coloque os arquivos brutos em `inputs/` (fora do Git) e rode `npm run media:ingest`: a CLI usa `ffmpeg` (ou `cwebp`) para gerar WebP em `528w`, `960w` e `1344w`, pôsteres e MP4 leves em `public/brand/ingest/`, valida os tetos de `90 KiB` por foto e `2 MiB` por vídeo, informa as dimensões reais e imprime o snippet `srcset` pronto para colar. O pré-voo completo para agentes e CI roda com `npm run doctor` (tokens, TypeScript estrito, auditoria de peso de mídia, builds, orçamentos em `npm run budgets:check` e verificação `scrollWidth === 320` sob fallback `Verdana`); a suíte completa de acessibilidade e interações roda com `npm run test:e2e` (Playwright + `axe-core`) e inclui a matriz de lançamento 2.8 e a suíte da landing (`tests/landing.spec.ts`, servida em `127.0.0.1:4201`: axe, 320 px com Verdana, sem JavaScript, movimento reduzido e capturas `landing-390`/`landing-1440`; o `budgets:check` também limita o HTML + CSS da landing, exige zero JS de módulo e imagens de até `90 KiB`). Os Web Vitals de laboratório (LCP, CLS e INP) são medidos com `PerformanceObserver` em `tests/web-vitals.spec.ts`, na landing e em toda rota do sitemap, contra limites por rota em `scripts/check-budgets.mjs` (padrão LCP ≤ 2,5 s, CLS ≤ 0,1 e INP ≤ 200 ms); `npm run vitals:report` imprime o relatório (também no resumo do job da CI) e, com `-- --write`, atualiza a tabela de `/engineering/#web-vitals`. A matriz 2.8 valida todas as rotas do sitemap com zero violações, overflow zero em `320 px` sob `Verdana`, modo sem JavaScript, movimento reduzido e capturas `390 px`/`1440 px` publicadas no artefato `visual-references-2.8`.

## Publicação

O workflow `.github/workflows/site-production.yml` tem dois jobs. O `verify` roda em todo pull request e em cada push para o `main`, sem ambiente protegido: instala o Chromium do Playwright, executa `npm run doctor` (tokens, registry, TypeScript estrito, mídia, testes de scripts, builds, orçamentos e 320 px) e `npm run test:e2e` (Playwright + `axe-core`), e publica as referências visuais. O `deploy` roda só no push para o `main`, depois do `verify`, e publica na Cloudflare Pages exatamente o build verificado:

- Landing (`cafeina-landing`) em [cafeina.dev.br](https://cafeina.dev.br)
- Design System (`cafeina-design-system`) em [design-system.cafeina.dev.br](https://design-system.cafeina.dev.br)
