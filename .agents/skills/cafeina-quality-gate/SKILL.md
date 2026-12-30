---
name: cafeina-quality-gate
description: Roda o pré-voo de qualidade da Cafeína Dev (tokens, registry, TypeScript estrito, builds, orçamentos, testes de scripts, E2E com axe e 320 px) antes de commit, PR ou deploy. Use sempre que alterar código, tokens ou mídia do repositório.
---

# Quality gate da Cafeína Dev

As regras completas e os números atuais estão no [SPEC.md](../../../SPEC.md) da raiz. Esta skill é o checklist de execução.

## Quando os tokens mudarem

Depois de editar `src/shared/tokens.css`, rode **nesta ordem** (`og:export` inclui `tokens.css` no hash das capas e lê a versão de `tokens.json`):

```bash
npm run tokens:export   # atualiza public/brand/tokens.json e audita contraste WCAG AA
npm run sync:design     # atualiza o DESIGN.md
npm run og:export       # atualiza capas public/brand/og/ e blocos OG das páginas
npm run registry:export # atualiza public/brand/registry.json e public/llms-full.txt
npm run spec:export     # atualiza o bloco de números do SPEC.md (rode também ao mudar orçamentos)
```

O `build:design-system` e o `doctor` conferem os arquivos gerados em modo `--check` e falham se algum estiver desatualizado.

## Pré-voo

```bash
npm run doctor        # tokens, registry, TS estrito, mídia, testes de scripts, builds, sitemap, orçamentos e 320 px com a fonte da marca e a fonte larga
npm run test:e2e      # Playwright + axe-core em todas as rotas
npm run test:vitals   # LCP, CLS e INP por rota, uma por vez
npm run test:scripts  # node:test das CLIs (media:ingest, export-registry)
npm run site:audit    # links, âncoras, recursos, redirects, cabeçalhos e capas OG do build (o doctor já roda)
```

Revise os possíveis órfãos que o `site:audit` lista antes de apagar qualquer arquivo. Para aceitar um órfão ou uma exceção, registre em `site-audit.json` com o motivo.

Use `npm run doctor -- --skip-browser` quando não houver Chromium disponível, e diga que a etapa de 320 px não rodou.

## Contratos que não podem regredir

- 0 violações do axe-core, foco visível, navegação completa por teclado e contraste WCAG AA.
- `scrollWidth` igual a 320 px em todas as rotas e o h1 inteiro (sem palavra quebrada fora de um `&shy;`), com a fonte da marca e com a fonte larga `Cafeina Wide Fallback`. Ela fica em `tests/fixtures/fonts/` e substitui a Verdana, que o Linux da CI troca por outra família.
- `prefers-reduced-motion`: estado final imediato e alternativa estática no Creative Lab.
- Conteúdo legível com `javaScriptEnabled: false`.
- Orçamentos do `routes.json`, listados na seção Números do `SPEC.md`.
- Zero dependências novas de produção, fora as exceções do kit com critério do `SPEC.md`.

## Publicação

O `Verify` e o `Visual diff` rodam em todo PR e precisam ficar verdes. O `Deploy` fica skipped em PR e, no push para `main`, compara o artefato com o inventário do Verify, publica na Cloudflare Pages o build verificado e confere os dois domínios (`npm run domains:check`). Veja a seção CI, merge e publicação do `SPEC.md`.
