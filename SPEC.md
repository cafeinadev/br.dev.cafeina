# SPEC — regras do projeto Cafeína Dev

Este documento reúne num só lugar as regras que valem para a landing (`cafeina.dev.br`), o Design System (`design-system.cafeina.dev.br`), o Creative Lab (`lab.cafeina.dev.br`) e o Tech Creator (`tech.cafeina.dev.br`); `apps/hub/` é um projeto Angular isolado com lockfile e verificação (`HUB verify`) próprios. Pessoas e agentes de IA seguem o que está aqui. Os números da seção [Números](#números) são gerados a partir das fontes de verdade por `npm run spec:export`, e o `npm run doctor` e a CI falham se o bloco estiver desatualizado. Para mudar um limite, edite a fonte (`routes.json` para rotas e orçamentos, `scripts/media-limits.mjs` ou `apps/lab/package.json`) e rode `npm run spec:export`.

Documentos vizinhos: [DESIGN.md](DESIGN.md) (identidade visual e tokens), [README.md](README.md) (desenvolvimento e cada experiência do Lab), [AGENTS.md](AGENTS.md) (atalhos para agentes) e o manifesto [`public/brand/registry.json`](public/brand/registry.json).

## Princípios

1. **Conteúdo primeiro.** Toda página funciona sem JavaScript, com HTML semântico. O JavaScript melhora a experiência, mas nunca é a única forma de chegar ao conteúdo.
2. **A landing é leve na chegada.** HTML e CSS com paridade 0-JS obrigatória (100% do conteúdo legível e utilizável sem JavaScript) e um micro-bootstrapper `<= 3,5 kB` raw, que baixa sob demanda a abertura por rolagem e as demonstrações. A introdução (vídeo curto no R2, uma vez por visita e pulável) e os quadros da abertura só começam depois da primeira tela pronta, têm limite próprio (`bundles.scrollScene`) e não são baixados com movimento reduzido nem com economia de dados. GSAP, Rive e arquivos WASM são proibidos na landing. Three.js entra só no computador da seção "tela" (decisão do Thiago em 02/01/2027): chunk próprio e os modelos do Lab, baixados quando a seção se aproxima, nunca com movimento reduzido nem economia de dados, com a foto parada como alternativa. As outras cenas 3D entram como imagens prontas. Experimentos moram no Lab, e a landing não tem links para ele.
3. **Plataforma antes de biblioteca.** Use CSS (incluindo scroll-driven animations e view transitions), WAAPI, Web Audio, WebGL2 e WebGPU antes de qualquer dependência.
4. **Tudo sob demanda.** Código pesado só chega com um gesto do usuário (clique) ou quando a seção entra na viewport, num chunk com orçamento próprio. A navegação antecipada do Lab baixa só o HTML do destino (`prefetch`, nunca `prerender`), com as regras de `scripts/speculation.mjs`.
5. **Movimento é opcional.** `prefers-reduced-motion: reduce` sempre leva a um estado final imediato ou a um quadro estático.

## Dependências de produção

A regra é **zero dependências novas de produção**. As exceções aprovadas pelo Thiago estão listadas no bloco gerado (`apps/lab/package.json`) e seguem as regras do kit abaixo. Ferramentas de build e teste ficam em `devDependencies`. Modelos de IA e o Blender rodam offline e só os arquivos gerados entram no repositório.

## Ferramentas permitidas com critério

Fazem parte do kit, mas cada uso precisa se justificar. Regras comuns a todas:

- nunca na landing (a exceção é o computador 3D do princípio 2);
- carregamento sob demanda (clique ou entrada na viewport), fora do JS inicial de qualquer rota;
- chunk com orçamento próprio em `bundles` do `routes.json` e nome na lista de módulos proibidos no JS inicial (`bundles.forbiddenInitialModules`);
- `prefers-reduced-motion` respeitado e alternativa estática sem JavaScript (pôster, storyboard ou quadro).

| Ferramenta   | Quando usar                                                                                                                                                                                                                                                                                                                 | Exemplo no Lab                                                                                                |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Blender**  | Modelar e renderizar objetos 3D da marca. Exporta glTF/GLB comprimido (meshopt) e pôsteres estáticos do próprio modelo. Roda offline (`npm run model:build`); o build do site não depende dele.                                                                                                                             | Canecas, estúdio, móveis, prédio, computador e laje (`scripts/blender/`)                                      |
| **Three.js** | Cena 3D com modelos glTF, materiais PBR, iluminação ou controles de câmera.                                                                                                                                                                                                                                                 | Produto 3D, narrativa, estúdio, maquete, estudo de luz, café em ray marching, HTML vivo e laje                |
| **GSAP**     | Timelines complexas e coordenadas demais para CSS, scroll-driven animations ou WAAPI. O resto fica nas APIs nativas.                                                                                                                                                                                                        | Filme Luz de estúdio e narrativa de rolagem (ScrollTrigger com `scrub`)                                       |
| **Rive**     | Única ferramenta para animações interativas com state machines (#66); o Lottie não é usado. Runtime `@rive-app/canvas-lite` (JS + WASM do próprio site, sem CDN) só no chunk `rive-runtime`. Os `.riv` da marca são gerados por `npm run rive:build` e podem ser trocados por arquivos do editor com a mesma state machine. | Símbolo interativo (`/lab/interaction/#rive-mark`), brand motion (`/lab/branding/#rive-motion`) e menu do Lab |

### Critério para gráficos e 3D

- **Three.js** quando houver cena 3D com modelos glTF, materiais PBR, iluminação ou controles de câmera.
- **Shaders próprios** (WGSL no WebGPU, com fallback em GLSL no WebGL2 e quadro estático) para efeitos 2D, campos SDF e fundos. Exemplos: VFX Bench, partículas em compute e fundo SDF reativo.
- WebGPU é preferido quando há adaptador. O fallback para WebGL2 tem de mostrar o motivo no status e nunca pode deixar a área vazia.
- Em qualquer caso, Three.js é carregado sob demanda. Na landing, só no computador do princípio 2.

### Regras do 3D (Blender + Three.js)

Decisão do Thiago em 24/12/2026: objeto, ambiente ou prédio em 3D é modelado no Blender e mostrado com Three.js, com limites maiores que os do resto do site.

- **Modelo no Blender:** o que tem forma própria (produto, móvel, prédio, planta, luminária) vem de um script em `scripts/blender/`, com chanfro nas quinas, curvas lisas e escala real. No código da cena ficam só a geometria que depende de dados da página (como as paredes de uma planta) e os controles. Nada de blocos ou esferas no lugar do objeto final.
- **Luz assada quando a cena é parada:** oclusão ambiente, sombra suave e luz rebatida saem do Cycles para texturas dentro do `.glb`. Estúdio, móveis e prédio usam KTX2 com mipmaps. Os demais modelos usam WebP. O Three.js carrega o transcoder Basis Universal local sob demanda. Só ele e o Rive podem emitir WASM. A luz em tempo real fica para o que se move ou muda (câmera, reflexos, giro do objeto, hora do sol).
- **Material procedural vira textura:** madeira, tecido, pedra e reboco são assados num atlas de cor. Cor lisa continua como material, para o navegador poder trocar o acabamento.
- **Medidas, câmera e luz num lugar só:** `creative/3d/blueprint.json` e `apps/lab/studio-lights.json` alimentam o Blender e o Three.js. O pôster usa o enquadramento inicial da cena e se dissolve nela. `npm run model:compare` coloca os dois lado a lado para revisão.
- **Modelo em partes:** o que a pessoa pode abrir ou destacar (cômodo, andar, objeto) é um nó com nome próprio no glTF.
- **Forma do Blender em campo de distância:** quando uma peça precisa derreter em outra, o script pode medir a malha numa grade e entregar um `.sdf` em vez do `.glb` (`cafe-formas.sdf`). Vale o mesmo teto do modelo.
- **Shader próprio** continua para efeitos 2D, campos SDF e fundos. Ele não substitui um modelo quando o assunto é um objeto ou um prédio.
- **Limites próprios:** o teto de cada `.glb` (com as texturas dentro) é `bundles.modelBytes` e o de cada módulo de cena é `bundles.scene3d`, no `routes.json`; os valores estão em [Números](#números). Um módulo novo de cena entra em `scene3d.chunkPrefixes`. O teto é um limite, não uma meta: use só o que aparece na tela.
- **Custo por quadro:** a sombra em tempo real só é refeita quando algo que projeta sombra muda (`shadow.autoUpdate = false`), e os shaders são compilados com `compileAsync` antes do primeiro quadro. A cena só troca o pôster quando a GPU termina esse quadro (`gpuIdle`), para o primeiro clique não esperar por ele. Sem placa de vídeo (`isSoftwareGpu`), a caneca, a maquete e o prédio desenham em meia resolução, e a sombra da maquete e do prédio cai para 1024 px; com GPU, a qualidade é sempre a cheia.
- **Realidade aumentada (#209):** o iPhone abre o `.usdz` pelo próprio link (`<a rel="ar">` com a imagem como única filha), sem JavaScript. O Android usa WebXR (`ar-scene`, baixado no toque) com os mesmos `.glb`. A escala é a de um objeto real e fica em `creative/3d/realidade-aumentada.json`. Onde nada disso existe, a página explica e mostra um QR Code gerado no build. Os `.usdz` vão para o R2, com hash no nome e registro em `apps/lab/media/models.json`, e nunca entram no Git. As dependências `qrcode-generator` e `iwer` são só de desenvolvimento.
- **Captura real em Gaussian Splatting (#210, #234):** quando o objeto existe e o valor está em mostrá-lo como é, a cena pode vir de um vídeo em vez do Blender. O motor é próprio (`splat-gpu` em WebGPU, com `subgroupBallot` no radix sort e fallback `atomicOr`, e `splat-gl` em WebGL2), sem dependência nova, e lê `CSPL` v1 (cor base) e v2 (Harmônicos Esféricos de grau 1 e 2 dependentes de ângulo). A captura precisa de licença que permita uso comercial, conferida na origem e registrada em `apps/lab/media/splats.json`, com o crédito visível na página. O arquivo `.cspl` fica no R2, nunca no Git, e só é baixado no clique.
- **O que não muda:** 3D fora do JS inicial (e da landing, salvo o computador do princípio 2), carregado por clique ou aproximação da seção, com pôster renderizado do mesmo modelo, movimento reduzido, teclado, queda para WebGL2 e procedência em `model-manifest.json`.

### Vídeos (HyperFrames)

Decisão do Thiago em 26/12/2026: o [HyperFrames](https://github.com/heygen-com/hyperframes) (Apache 2.0) faz parte do kit para produzir vídeos em HTML e CSS, como reels, aberturas e cartelas.

- **Fora dos sites:** é ferramenta de produção, isolada em `creative/video/` com `package.json` e lockfile próprios, fora dos workspaces. Nenhum site depende dele, e a CI não o instala. Versão fixa.
- **Animação interativa continua no Rive.** O HyperFrames gera o arquivo de vídeo e pode usar os `.riv` da marca, posicionados no tempo por `creative/video/rive-tempo.js`.
- **Nada de vídeo no Git:** planos, trilhas e renders ficam locais, com a origem em `midia.json`. O que for ao Lab segue as regras de mídia e o Cloudflare R2.
- **Telemetria desligada** pelo `npm run video`, que também usa o Chromium do Playwright em vez de baixar outro.
- **Antes de entregar:** `npm run video -- conferir <slug>` sem erros.

### Mídia gerada com IA e preparação offline

- Fotos e vídeos gerados com IA passam por `npm run media:ingest` (WebP responsivo, pôster e tetos de peso) e são rotulados como IA.
- **Vídeos do Lab (#194):** ficam no Cloudflare R2 (`https://media.cafeina.dev.br`), com hash no nome, e nunca no Git. O registro é `apps/lab/media/videos.json`, conferido no `doctor`. Filme com mais de 1 minuto pode passar de 2 MiB, até 60 KiB por segundo, só no R2 e com `preload="none"` (o `ela-e-indie-540`, de 4 min 56 s, é o primeiro). Vídeo conduzido quadro a quadro precisa de um arquivo próprio, com keyframe a cada 12 quadros e sem quadros B. O passo a passo está no [README](README.md#vídeos-no-cloudflare-r2).
- Mapas de profundidade, recortes, preenchimentos e mapas de luz (Depth Anything V2 Small, SAM 2.1, BiRefNet, LaMa, Marigold) são gerados por `scripts/depth/depth_layers.py`. Só os WebP resultantes entram no site. Modelo de IA usado para gerar asset publicado precisa de licença que permita uso comercial: RMBG-2.0, Depth Pro e Depth Anything V2 Base/Large não entram.
- **IA no navegador (#211, #232, #233):** o modelo só é baixado com um clique que informa o tamanho, vem do R2 com o SHA-256 conferido antes de rodar e tem licença Apache 2.0 ou MIT, registrada em `apps/lab/media/ai-models.json`. A inferência roda num worker, em WGSL próprio, sem biblioteca: quando a GPU oferece `shader-f16` e `subgroups`, o motor reduz banda/VRAM e usa reduções de subgrupo, mantendo fallback obrigatório em `f32` e `var<workgroup>` coberto por teste de paridade; a foto é separada em duas camadas com preenchimento pull-push sem baixar segundo modelo. Nenhum dado do visitante sai do aparelho, e um teste vigia a rede. Sem WebGPU ou com movimento reduzido ficam os exemplos prontos.
- **Ferramentas para agentes no navegador (WebMCP, #238):** ações expostas por `document.modelContext` ou formulários com `toolname` operam sobre os mesmos controles visíveis da página, devolvem erros estruturados no resultado (em vez de lançar exceções opacas), registram cada chamada na interface e nunca executam envio ou ação irreversível sem confirmação explícita da pessoa.
- O retrato do Thiago aparece só no Portrait Studio.
- **Procedência (#120):** versões de Python (3.13, lock com hashes em `scripts/depth/requirements.txt`), Blender (5.3.1), FFmpeg (9.0.2) e gltfpack (1.3.0) ficam em `scripts/pipelines.lock.json`; revisão, SHA-256 e licença de modelos e entradas ficam em `scripts/depth/sources.json` e nos manifestos `apps/lab/media/depth/manifest.json` e `apps/lab/media/model-manifest.json`, ao lado de parâmetros, semente 0, dimensões, hashes das saídas e tolerâncias. Pesos, credenciais, ambientes locais e originais privados ficam fora do Git (`.gitignore`); `npm run provenance:check` valida tudo offline, sem baixar modelos nem exigir GPU, Python ou Blender, e roda no `doctor` e na CI. Reprodução em ambiente limpo: `scripts/depth/depth_layers.py --out <pasta> --only <foto>` e `scripts/model-build.mjs --out <pasta>`, comparados com `node scripts/provenance.mjs compare <manifesto> <pasta>`. Detalhes no [README](README.md#procedência-e-reprodução-dos-pipelines-offline).

## Matriz de qualidade

Toda rota do sitemap e a landing passam, em toda mudança:

- **Acessibilidade:** axe-core com zero violações WCAG AA, foco visível, navegação completa por teclado e contraste AA (tokens auditados por `tokens:export`).
- **320 px:** `scrollWidth` igual a 320 px e o h1 inteiro, sem palavra quebrada fora de um `&shy;`, com a fonte da marca e com a fonte larga `Cafeina Wide Fallback` (recorte da DejaVu Sans em `tests/fixtures/fonts/`, com as larguras da Verdana). Título com palavra longa ganha um `&shy;` no ponto certo; `overflow-wrap: anywhere` não conta como solução.
- **Sem JavaScript:** conteúdo legível e alternativas estáticas visíveis.
- **Movimento reduzido:** estado final imediato, sem animação contínua.
- **Capturas:** 390 px e 1440 px por rota no artefato `visual-references-3.5`, e regressão visual da primeira dobra e das seções de `tests/visual-sections.json` contra `tests/visual/` (até 1% dos pixels, gerada na imagem Docker do Playwright).
- **Web Vitals de laboratório** (`npm run test:vitals`, uma rota por vez em navegador limpo) dentro dos limites do bloco gerado, com INP medido (uma rota sem entrada observada reprova) e o registro do commit comparado com a main no resumo do job.
- **Web Vitals de campo (#207):** só do Lab, em seção separada da de laboratório e sem limite que reprove. Nada que identifique a pessoa é coletado, sem script de terceiros.
- **Fallback WebGPU:** WGSL compilado no Tint (projeto `chromium-webgpu`) e caminho WebGL2 coberto no projeto `chromium`.
- **Build íntegro:** `npm run site:audit` sem erro local (links, âncoras, `srcset`, `url()` de CSS, recursos dinâmicos, destinos de redirecionamento, cabeçalhos e capas OG) e sem link interno que passe por redirecionamento. Exceções e órfãos aceitos ficam em `site-audit.json`, sempre com motivo.
- **Cache:** só arquivo com hash no nome recebe cache imutável (`/assets/*` e as capas de `/brand/og/*`). O que pode mudar com o mesmo nome revalida.

Animação contínua precisa de botão de pausa (WCAG 2.2.2) e pausa fora da viewport e com a aba oculta. Som é sempre opcional, desligado por padrão e só começa com um gesto do usuário.

## Arquivos gerados

Não edite à mão: rode o comando e versione o resultado. O doctor falha se algum estiver desatualizado.

| Arquivo                                                                     | Comando                                                                                                          |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `DESIGN.md` (tokens)                                                        | `npm run sync:design`                                                                                            |
| `public/brand/tokens.json`                                                  | `npm run tokens:export`                                                                                          |
| `public/brand/registry.json` e `public/llms-full.txt`                       | `npm run registry:export`                                                                                        |
| Metatags OG/JSON-LD e `public/brand/og/` (capas com hash e `manifest.json`) | `npm run og:export`                                                                                              |
| Tabela de Web Vitals em `/engineering/`                                     | `npm run vitals:report -- --write`                                                                               |
| Seção de campo em `/engineering/#field-vitals` e `field-vitals.json`        | `npm run vitals:rum -- --write` (precisa de token do Cloudflare)                                                 |
| Bloco de números deste `SPEC.md`                                            | `npm run spec:export`                                                                                            |
| Baselines visuais em `tests/visual/`                                        | `npm run visual:update` (no Docker)                                                                              |
| Modelos `.glb`, pôsteres, storyboard e `model-manifest.json`                | `npm run model:build` (Blender), ou `node scripts/model-build.mjs --manifest-only` sem mudar as saídas           |
| Modelos `.usdz`, miniaturas e `apps/lab/media/models.json`                  | `npm run ar:build` (Blender), ou `npm run ar:build -- --manifest-only` sem mudar as saídas                       |
| Captura `.cspl` e `apps/lab/media/splats.json`                              | `npm run splat:build` (precisa do original em `inputs/splats/`), e `npm run splat:poster` para o pôster          |
| `apps/lab/media/depth/manifest.json`                                        | `scripts/depth/depth_layers.py --manifest-only` (sem mudar as saídas)                                            |
| `scripts/depth/requirements.txt`                                            | `uv pip compile --python 3.13 --generate-hashes scripts/depth/requirements.in -o scripts/depth/requirements.txt` |

## CI, merge e publicação

1. Todo trabalho acontece numa branch, com pull request em rascunho.
2. Os jobs **Verify (doctor, budgets & E2E)**, **Visual diff (390/1440 px)** e **HUB verify (npm ci, test & build)** rodam em todo PR, sem filtro de caminhos, e precisam ficar verdes. O Verify agrega duas partes que rodam em paralelo: o doctor (`npm run doctor`, `npm run test:vitals` e o pacote de deploy) e o `npm run test:e2e` dividido em seis shards (`--shard=N/6`, dois workers cada: com mais, as cenas 3D em SwiftShader estouram o timeout). Ele sempre roda (`if: always()`) e só passa se o doctor e todos os shards passarem, porque um check obrigatório pulado contaria como aprovado. Quando o PR não toca `apps/hub/`, o HUB verify conclui verde sem instalar nada. Nenhum job de PR recebe credenciais: só os deploys, restritos ao push na `main`, usam o ambiente `hub-production`.
3. O merge é squash e acontece só com a decisão explícita do Thiago, que é quem clica em merge. `scripts/ci-workflows.test.mjs` (no doctor) confere que os três checks existem com esses nomes, rodam em todo PR e que nenhum deploy roda em PR.
4. Os workflows publicam artefatos verificados da `main`. Landing e Design System usam Cloudflare Pages: `npm run build:site` gera os dois pacotes e `scripts/site-dist.mjs` exige `index.html`, `404.html` (`src/shared/404.html`), `sitemap.xml` em XML, `robots.txt` com o sitemap do próprio domínio e os `_redirects`. O Verify grava o inventário (bytes e SHA-256) do pacote, o Deploy recusa um artefato que difira dele e, depois de publicar, `npm run domains:check` espera os HTMLs citarem os assets com hash deste build, exige `404` sem cache imutável em caminho ausente e confere nos dois domínios a versão publicada, o robots, os sitemaps e os 301. Creative Lab e Tech Creator têm workflows independentes com Workers Static Assets. A montagem de integração em `dist/integration` serve apenas para testes.
5. Os deploys usam o Wrangler fixado no `package-lock.json` (`npx --no-install wrangler`), nunca uma versão resolvida na hora do job.
6. Antes de cada commit, rode `npm run doctor`. Use a skill `cafeina-quality-gate` como checklist.
7. Uma versão só é publicada a partir de `npm run release:prepare` sem bloqueios (versão igual em todas as fontes e deploy de produção verificado no intervalo). A publicação da tag e da release é um passo separado, no job `publish` do `release.yml`, com a aprovação do ambiente `release`.

## Números

<!-- spec:start (gerado por npm run spec:export; não edite à mão) -->

### Orçamentos (de `routes.json`)

| Rota                | HTML + CSS raw | HTML + CSS gzip |
| ------------------- | -------------- | --------------- |
| `/`                 | 70 kB          | 14 kB           |
| `/lab/`             | 125 kB         | 26 kB           |
| `/lab/imaging/`     | 85 kB          | 18 kB           |
| `/lab/spatial/`     | 85 kB          | 18 kB           |
| `/lab/branding/`    | 115 kB         | 24 kB           |
| `/lab/typography/`  | 60 kB          | 12 kB           |
| `/lab/css/`         | 95 kB          | 18 kB           |
| `/lab/automation/`  | 60 kB          | 13 kB           |
| `/lab/showcase/`    | 85 kB          | 18 kB           |
| `/lab/interaction/` | 85 kB          | 18 kB           |
| `/lab/vfx/`         | 85 kB          | 18 kB           |
| `/lab/commerce/`    | 85 kB          | 18 kB           |
| `/lab/ai-studio/`   | 85 kB          | 18 kB           |
| `/lab/film/`        | 85 kB          | 18 kB           |
| `/lab/native/`      | 85 kB          | 18 kB           |
| `/lab/cinema/`      | 85 kB          | 18 kB           |
| `/lab/real-estate/` | 98 kB          | 22 kB           |
| `/lab/html-vivo/`   | 85 kB          | 18 kB           |
| `/lab/laje/`        | 85 kB          | 18 kB           |
| `/lab/solar/`       | 85 kB          | 18 kB           |
| `/engineering/`     | 48 kB          | 11,5 kB         |
| Landing `/`         | 78 kB          | 16 kB           |

- **JS inicial:** Hub `/lab/` até 8 kB raw (3,5 kB gzip); sub-rotas do Lab até 5,5 kB raw (`/lab/imaging/` até 5 kB, `/lab/spatial/` até 5 kB, `/lab/branding/` até 5 kB, `/lab/typography/` até 5 kB, `/lab/css/` até 5 kB, `/lab/automation/` até 5 kB, `/lab/showcase/` até 3,5 kB, `/lab/interaction/` até 5 kB, `/lab/commerce/` até 5 kB, `/lab/ai-studio/` até 5 kB, `/lab/film/` até 5 kB, `/lab/native/` até 5 kB, `/lab/cinema/` até 5 kB, `/lab/real-estate/` até 5 kB, `/lab/html-vivo/` até 5 kB, `/lab/laje/` até 5 kB, `/lab/solar/` até 5 kB); na landing, apenas micro-bootstrapper até 3,5 kB raw (1,6 kB gzip) com paridade 0-JS e módulos sob demanda.
- **Módulos sob demanda:** até 25 kB raw (9 kB gzip) cada.
- **Módulos de cena 3D:** até 150 kB raw (50 kB gzip) cada.
- **Tetos próprios:** cenas 3D, workers, métrica de campo, Three.js, Rive e Basis Universal têm o limite de cada arquivo em `bundles`, no [`routes.json`](routes.json).
- **Proibidos no JS inicial de qualquer rota:** os módulos de `bundles.forbiddenInitialModules`, no [`routes.json`](routes.json).
- **Foto:** até 90 KiB, também na landing.
- **Cenas da landing por rolagem (abertura e laje):** 64 quadros e até 2.200 kB por sequência. Da abertura, só o formato da tela é baixado, e a laje só vem quando a seção se aproxima.
- **Computador 3D da landing:** os modelos `computador.glb` e `caneca.glb` do Lab e o Three.js, baixados só quando a seção se aproxima.
- **Vídeo:** até 2.048 KiB.
- **SVG:** até 32 KiB.
- **Modelo `.glb`:** até 3.072 KiB.
- **Arquivos só no R2** (`.usdz`, `.cspl` e modelos de IA): tetos em [`scripts/media-limits.mjs`](scripts/media-limits.mjs).
- **Web Vitals de laboratório:** LCP ≤ 2500 ms, CLS ≤ 0.1 e INP ≤ 200 ms em 22 rotas (landing e todo o sitemap do Design System).

### Dependências de produção (de `apps/lab/package.json`)

- `@rive-app/canvas-lite` 2.60.0
- `gsap` ^3.15.1
- `three` ^0.187.0

<!-- spec:end -->
