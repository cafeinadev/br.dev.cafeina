# Cafeína Dev

- As regras do projeto (orçamentos, dependências, ferramentas permitidas com critério, matriz de qualidade, CI e merge) estão em [SPEC.md](SPEC.md). Siga-o em toda mudança.

- A landing e o Design System usam HTML semântico e CSS com Vite. O código do Design System usa TypeScript em modo estrito e APIs nativas do navegador.
- Consulte [DESIGN.md](DESIGN.md) ao trabalhar na interface, na comunicação visual ou em assets da marca.
- Use os tokens de cor, tipografia e espaçamento de `src/shared/tokens.css`.
- Execute `npm run sync:design` após editar os tokens compartilhados para atualizar o `DESIGN.md`.
- Mantenha a navegação por teclado, o foco visível e o contraste WCAG AA. Verifique a acessibilidade com axe quando alterar a interface.
- 3D é feito com Blender + Three.js, com limites próprios. Siga as [regras do 3D](SPEC.md#regras-do-3d-blender--threejs) ao criar ou alterar modelos e cenas.
- Respeite `prefers-reduced-motion` e ofereça alternativas estáticas nas experiências do Creative Lab.
- Execute `npm run build` e `npm run build:design-system` ao alterar código compartilhado.
- Rotas, limites por rota e orçamentos dos chunks ficam em `routes.json`. Não liste rotas em outro lugar: Vite, sitemaps, orçamentos, registry e testes leem desse manifesto.
- Execute `npm run registry:export` ao criar ou alterar rotas, seções, tokens, tratamentos tipográficos, shaders ou orçamentos, para atualizar `public/brand/registry.json` e `public/llms-full.txt`.
- Use as skills locais em `.agents/skills/` (também visíveis em `.claude/skills/`): `cafeina-studio-scaffold` para novas rotas do Lab, `cafeina-landing-section` para seções da landing, `cafeina-ai-media-ingest` para publicar mídia gerada com IA, `cafeina-video` para criar vídeos com o HyperFrames e `cafeina-quality-gate` antes de commit ou deploy.
