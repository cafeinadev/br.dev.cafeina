# Cafeína Dev

A landing e o Design System são sites estáticos construídos com Vite. O Design System usa TypeScript em modo estrito. O filme Luz de estúdio carrega GSAP e ScrollTrigger ao ativar a exploração pela rolagem.

## Desenvolvimento

Instale as dependências com `npm ci`.

| Site | Desenvolvimento | Build |
| --- | --- | --- |
| Landing | `npm run dev` (porta 4200) | `npm run build` → `dist/landing` |
| Design system | `npm run dev:design-system` (porta 4300) | `npm run build:design-system` → `dist/design-system` |

O código fica em `src/landing/` e `src/design-system/`. Os tokens ficam em `src/shared/` e os assets da marca em `public/brand/`. O Design System tem três entradas: Foundations em `/`, Creative Lab em `/lab/` e Engineering em `/engineering/`.

Ao editar os tokens compartilhados, execute `npm run sync:design` para atualizar os valores do `DESIGN.md`. O build do Design System verifica a sincronização.

## Publicação

A Cloudflare é a plataforma padrão para novos projetos e migrações de hospedagem da Cafeína Dev.

A Netlify publica a landing em [cafeina.dev.br](https://cafeina.dev.br) e o design system em [design-system.cafeina.dev.br](https://design-system.cafeina.dev.br). Os comandos de build e os diretórios de publicação são configurados por site na Netlify.
