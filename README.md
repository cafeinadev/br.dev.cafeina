# Cafeína Dev

A landing e o Design System são sites estáticos construídos com Vite. O Design System (versão 2.7) usa TypeScript em modo estrito. O filme Luz de estúdio carrega GSAP e ScrollTrigger ao ativar a exploração pela rolagem.

## Desenvolvimento

Instale as dependências com `npm ci`.

| Site          | Desenvolvimento                          | Build                                                |
| ------------- | ---------------------------------------- | ---------------------------------------------------- |
| Landing       | `npm run dev` (porta 4200)               | `npm run build` → `dist/landing`                     |
| Design system | `npm run dev:design-system` (porta 4300) | `npm run build:design-system` → `dist/design-system` |

O código fica em `src/landing/` e `src/design-system/`. Os tokens ficam em `src/shared/` e os assets da marca em `public/brand/`. O Design System tem cinco entradas: Foundations em `/`, Creative Lab em `/lab/`, rotas isoladas de tipografia em `/lab/typography/` e de CSS experimental em `/lab/css/`, e Engineering em `/engineering/`.

Ao editar os tokens compartilhados, execute `npm run sync:design` e `npm run tokens:export` para atualizar o `DESIGN.md` e `public/brand/tokens.json`. O build do Design System verifica ambos (`--check`), executa TypeScript estrito e valida, com `npm run budgets:check`, os orçamentos de JavaScript e de HTML + CSS por rota. Os testes de interação e acessibilidade rodam com `npm run test:e2e` (Playwright + `axe-core`).

## Publicação

A publicação em produção é automatizada pelo workflow `.github/workflows/site-production.yml` no GitHub Actions, após os checks de build, orçamentos de JS e Playwright + `axe-core`, com deploy contínuo para dois projetos na Cloudflare Pages:

- Landing (`cafeina-landing`) em [cafeina.dev.br](https://cafeina.dev.br)
- Design System (`cafeina-design-system`) em [design-system.cafeina.dev.br](https://design-system.cafeina.dev.br)
