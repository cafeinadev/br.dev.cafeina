---
name: cafeina-quality-gate
description: Roda o pré-voo de qualidade da Cafeína Dev (tokens, registry, TypeScript estrito, builds, orçamentos, testes de scripts, E2E com axe e 320 px) antes de commit, PR ou deploy. Use sempre que alterar código, tokens ou mídia do repositório.
---

# Quality gate da Cafeína Dev

## Quando os tokens mudarem

Depois de editar `src/shared/tokens.css`, rode:

```bash
npm run sync:design     # atualiza o DESIGN.md
npm run tokens:export   # atualiza public/brand/tokens.json e audita contraste WCAG AA
npm run registry:export # atualiza public/brand/registry.json e public/llms-full.txt
```

O `build:design-system` roda os três em modo `--check` e falha se algum arquivo gerado estiver desatualizado.

## Pré-voo

```bash
npm run doctor        # tokens, registry, TS estrito, mídia, testes de scripts, builds, sitemap, orçamentos e 320 px com Verdana
npm run test:e2e      # Playwright + axe-core em todas as rotas
npm run test:scripts  # node:test das CLIs (media:ingest, export-registry)
```

Use `npm run doctor -- --skip-browser` quando não houver Chromium disponível, e diga que a etapa de 320 px não rodou.

## Contratos que não podem regredir

- 0 violações do axe-core, foco visível, navegação completa por teclado e contraste WCAG AA.
- `scrollWidth` igual a 320 px em todas as rotas, inclusive com a fonte fallback Verdana.
- `prefers-reduced-motion`: estado final imediato e alternativa estática no Creative Lab.
- Conteúdo legível com `javaScriptEnabled: false`.
- Orçamentos de `scripts/check-budgets.mjs`:
  - JS inicial do Hub até 8 kB (3,5 kB gzip);
  - sub-rotas até 5 kB;
  - módulos sob demanda até 25 kB (9 kB gzip);
  - HTML + CSS por rota conforme `ROUTE_BUDGETS`.
- Zero dependências novas de produção.

## Publicação

O deploy roda no push para `main` pelo `.github/workflows/site-production.yml`, depois dos builds e do `test:e2e`. O check `deploy` sempre falha em PRs, porque o ambiente de produção só aceita `main`. Confira a suíte localmente antes do merge.
