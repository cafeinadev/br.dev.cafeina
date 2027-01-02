# Cafeína Dev

A landing e o Design System são sites estáticos construídos com Vite. O Design System (versão 3.5) usa TypeScript em modo estrito. O filme Luz de estúdio carrega GSAP e ScrollTrigger ao ativar a exploração pela rolagem, o Spatial Design de `/lab/spatial/` baixa o Three.js quando a seção aparece (com o GLSL puro desenhando até ele chegar), o Produto 3D só carrega a cena e o modelo depois do clique, e os símbolos em Rive de `/lab/interaction/` e `/lab/branding/` baixam o runtime só quando a seção se aproxima da tela, e o menu do Lab, também em Rive, só quando é usado.

As regras do projeto (orçamentos, dependências e suas exceções, ferramentas permitidas com critério, matriz de qualidade, CI e merge) estão em [SPEC.md](SPEC.md), com os números gerados por `npm run spec:export`.

## Monorepo

| Projeto       | Papel                            | Código                                   | Rota pública                                                         |
| ------------- | -------------------------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| Landing page  | Site da Cafeína Dev              | [apps/landing](apps/landing)             | [cafeina.dev.br](https://cafeina.dev.br)                             |
| Design System | Como nos apresentamos            | [apps/design-system](apps/design-system) | [design-system.cafeina.dev.br](https://design-system.cafeina.dev.br) |
| Creative Lab  | Como experimentamos              | [apps/lab](apps/lab)                     | [lab.cafeina.dev.br/](https://lab.cafeina.dev.br/)                   |
| Tech Creator  | Como compartilhamos conhecimento | [apps/tech-creator](apps/tech-creator)   | [tech.cafeina.dev.br](https://tech.cafeina.dev.br)                   |
| Cafeína HUB   | Projeto futuro                   | [apps/hub](apps/hub)                     |                                                                      |

Os quatro projetos Vite usam npm workspaces. O HUB mantém seu projeto Angular, lockfile e automação próprios. Os tokens e estilos compartilhados ficam em `src/shared/` e os assets públicos da marca em `public/brand/`.

**Índice rápido por domínio:**

- **Fundação e qualidade:** [Desenvolvimento](#desenvolvimento) · [Tokens DTCG 2025.10](#tokens-dtcg-202510-tokensjson) · [Rotas e orçamentos](#rotas-e-orçamentos-routesjson) · [Auditoria e capas OG](#auditoria-do-build-e-capas-og-siteaudit) · [Métricas de campo](#métricas-de-campo-do-lab-vitalsrum) · [Regressão visual](#regressão-visual)
- **3D, shaders e espaço:** [Atlas KTX2](#atlas-ktx2-e-memória-das-texturas-203) · [Produto 3D](#produto-3d-blender--threejs) · [Realidade aumentada](#modelos-em-realidade-aumentada-quick-look-e-webxr) · [Gaussian Splatting](#objeto-real-em-gaussian-splatting) · [Estúdio 3D](#estúdio-3d-navegável-threejs) · [Shaders em fonte única](#shaders-em-fonte-única-wgsl-e-glsl) · [Fundo SDF](#fundo-sdf-reativo-wgsl--glsl) · [Texto SDF](#texto-sdf-e-ray-marching-wgsl--glsl) · [Do grão ao raio](#do-grão-ao-raio-ray-marching-com-blender-threejs--tsl) · [HTML vivo](#html-vivo-html-in-canvas--threejs) · [Laje em camadas](#laje-em-camadas-blender--threejs) · [Real Estate Studio](#real-estate-studio)
- **IA, vídeo, áudio e agentes:** [Depth Parallax 2.5D](#depth-parallax-25d-com-luz) · [Luz na sua foto (WebGPU)](#luz-na-sua-foto-inferência-local-em-webgpu) · [Procedência offline](#procedência-e-reprodução-dos-pipelines-offline) · [Rive e menu](#símbolo-interativo-rive) · [Speculation Rules](#navegação-antecipada-no-lab-speculation-rules) · [WebCodecs quadro a quadro](#filme-quadro-a-quadro-webcodecs) · [Exportar MP4](#exportar-mp4-no-navegador-webcodecs) · [WebMCP](#página-pronta-para-agentes-de-ia-webmcp) · [Som espacial](#som-espacial-web-audio) · [Som contínuo](#som-contínuo-audioworklet)
- **Operação e mídia:** [Publicação](#publicação) · [Releases e changelog](#releases-e-changelog-releaseprepare) · [Vídeos no Cloudflare R2](#vídeos-no-cloudflare-r2) · [HyperFrames](#vídeos-com-o-hyperframes) · [Integridade de mídia](#integridade-dos-lotes-de-mídia)

## Desenvolvimento

Instale as dependências dos sites com `npm ci` na raiz.

| Projeto       | Desenvolvimento                          | Build                                                |
| ------------- | ---------------------------------------- | ---------------------------------------------------- |
| Landing page  | `npm run dev` (porta 4200)               | `npm run build` → `dist/landing`                     |
| Design System | `npm run dev:design-system` (porta 4300) | `npm run build:design-system` → `dist/design-system` |
| Creative Lab  | `npm run dev:creative-lab` (porta 4500)  | `npm run build:creative-lab` → `dist/creative-lab`   |
| Tech Creator  | `npm run dev:tech-creator` (porta 4400)  | `npm run build:tech-creator` → `dist/tech-creator`   |
| Cafeína HUB   | [Instruções do HUB](apps/hub/README.md)  |                                                      |

O Creative Lab abre em `/` e tem rotas próprias, como `/film/` e `/imaging/`. O Design System preserva `/engineering/` e redireciona as antigas URLs `/lab/*` para o subdomínio do Lab. Depois do build, use `npm run preview:creative-lab` (4501) ou `npm run preview:tech-creator` (4401).

Para a matriz de regressão, `npm run doctor` prepara também `dist/integration` com as rotas históricas do Design System e do Lab. Esse diretório só serve aos testes. Rode `npm run test:e2e` e `npm run test:vitals` depois do doctor, com as portas 4201 e 4300 livres. Os testes independentes usam os respectivos builds e rodam com `npm test -w @cafeina/lab` e `npm test -w @cafeina/tech-creator`.

O [Tech Creator](apps/tech-creator/README.md) reúne pesquisa, produção e distribuição editorial. Cada card tem seu próprio arquivo. Use `npm run export:tech-creator` para gerar os PNGs, a legenda e os textos alternativos em `dist/editorial/`.

- **Tokens, registry e skills:** ao editar `src/shared/tokens.css`, execute `npm run tokens:export`, `npm run sync:design`, `npm run og:export` e `npm run registry:export` para atualizar `public/brand/tokens.json`, `DESIGN.md`, as capas OG e o manifesto para agentes em `public/brand/registry.json` + `public/llms-full.txt`; o build e o `doctor` falham se estiverem desatualizados ou se o manifesto fugir de `public/brand/registry.schema.json` (`schemaVersion`). As skills locais para agentes (Claude Code e Antigravity) ficam em `.agents/skills/`.
- **Rotas e ingestão de mídia:** para criar uma nova rota do Lab use `npm run lab:new -- <slug>`. Para publicar imagens e vídeos gerados com IA, coloque os originais em `inputs/` (fora do Git) e rode `npm run media:ingest`: a CLI usa `ffmpeg` (ou `cwebp`) para gerar WebP em `528w`, `960w` e `1344w`, pôsteres e MP4 leves em `public/brand/ingest/`, valida os tetos de `90 KiB` por foto e `2 MiB` por vídeo, informa as dimensões reais e imprime o snippet `srcset` pronto para colar.
- **Pré-voo, E2E e Web Vitals:** o pré-voo completo roda com `npm run doctor` (tokens, TypeScript estrito, auditoria de peso e manifestos de mídia, testes de scripts, builds, orçamentos em `npm run budgets:check`, `site:audit` e verificação `scrollWidth === 320` com o `h1` inteiro na fonte da marca e na `Cafeina Wide Fallback`). A suíte funcional e de acessibilidade roda com `npm run test:e2e` (Playwright + `axe-core`, projetos `chromium` e `chromium-webgpu`), incluindo a suíte da landing (`tests/landing.spec.ts` em `127.0.0.1:4201`: axe, `320 px` nas duas fontes, modo sem JavaScript, movimento reduzido e capturas `landing-390`/`landing-1440`; `budgets:check` limita o JS inicial, as fotos a `90 KiB` e os quadros da abertura por rolagem). Os Web Vitals de laboratório (LCP, CLS e INP) rodam separadamente em `npm run test:vitals` (`tests/web-vitals.spec.ts`, uma rota por vez em navegador limpo) contra os limites de `routes.json` (padrão LCP ≤ 2,5 s, CLS ≤ 0,1 e INP ≤ 200 ms). `npm run vitals:report` imprime o relatório (`-- --write` atualiza `/engineering/#web-vitals`), registra SHA, aplicativo, rota, viewport e navegador (#121), separa o INP em `measured`, `below-threshold` e `no-input` (reprovado), mede ações representativas em Film e Spatial e, na CI, guarda o artefato `web-vitals` (90 dias) comparando `--record` com `--baseline` da última execução verde da `main`.
- **Shaders e matriz de lançamento:** o VFX Bench de `/lab/vfx/` roda os quatro shaders em WGSL (WebGPU, renderer sob demanda) e em GLSL (WebGL2), com fallback para quadro estático; o projeto `chromium-webgpu` compila o WGSL no Tint (SwiftShader) e valida o renderer fora da tela (mesmo caminho do export PNG), enquanto `scripts/shader-source.test.mjs` faz a verificação estática sem GPU. A matriz 2.9 valida todas as rotas do sitemap com zero violações, overflow zero em `320 px` nas duas fontes, modo sem JavaScript, movimento reduzido e capturas `390 px`/`1440 px` publicadas no artefato `visual-references-3.5`.

### Tokens DTCG 2025.10 (`tokens.json`)

`src/shared/tokens.css` continua sendo a fonte. `npm run tokens:export` grava `public/brand/tokens.json` no [formato DTCG 2025.10](https://www.designtokens.org/tr/2025.10/format/) (#119), e `scripts/dtcg.mjs` valida o resultado pelas regras da especificação. O `--check` do doctor recusa o arquivo quando um token tipado traz texto CSS (por exemplo, `"160ms"` em `duration`) ou quando ele não bate com o CSS. `scripts/dtcg.test.mjs` usa exemplos válidos e inválidos escritos à mão e converte cada token de volta para conferir que o valor é o mesmo do CSS.

Migração do JSON publicado (versão 2.9, registry `schemaVersion` 2.0.0):

| Tipo            | Antes                                       | Agora                                                                      |
| --------------- | ------------------------------------------- | -------------------------------------------------------------------------- |
| `color`         | `"#fdda0d"`, `"rgba(…, 0.72)"`              | `{ "colorSpace": "srgb", "components": [r, g, b], "hex": "#…", "alpha"? }` |
| `dimension`     | `"0.25rem"`                                 | `{ "value": 0.25, "unit": "rem" }`                                         |
| `duration`      | `"160ms"`                                   | `{ "value": 160, "unit": "ms" }`                                           |
| `cubicBezier`   | `"cubic-bezier(0.4, 0, 0.2, 1)"`            | `[0.4, 0, 0.2, 1]`                                                         |
| `fontFamily`    | `"'Friends', Arial, sans-serif"`            | `["Friends", "Arial", "sans-serif"]`                                       |
| `fontWeight`    | `"400"`                                     | `400`                                                                      |
| Mola `linear()` | token sem `$type` em `motion.easing-spring` | `motion.$extensions["br.dev.cafeina.css"]["easing-spring"].css`            |
| Metadados       | `version` e `source` na raiz                | `$extensions["br.dev.cafeina.meta"]` (`version`, `format`, `source`)       |
| Contraste       | `$extensions["cafeina.contrast"]`           | `$extensions["br.dev.cafeina.contrast"]` (mesmos campos)                   |

Os componentes de cor vão de 0 a 1 (canal ÷ 255) e o `hex` acompanha cada cor. A mola fica fora dos tokens porque o DTCG não tipa `linear()` e uma `cubicBezier` não reproduz o overshoot; quem consome deve usar o CSS como está. Os estilos do site não mudam: eles leem o CSS, e o contraste é auditado a partir dele.

### Rotas e orçamentos (`routes.json`)

O `routes.json` é a fonte única das rotas (#116). Cada aplicativo (`landing`, `design-system` e `creative-lab`) declara a origem, a pasta de código e as rotas, e cada rota traz os limites de HTML + CSS, de JS inicial e de Web Vitals. A chave é aplicativo e caminho, então a raiz da landing e a do Design System são rotas diferentes. Na montagem de integração (`dist/integration`), o Lab entra sob `integrationPath` (`/lab/`). Os chunks sob demanda e a lista de módulos proibidos no JS inicial ficam em `bundles`.

- O Vite gera as entradas e os `sitemap.xml` a partir dele, e `budgets:check`, `doctor`, `registry:export`, `spec:export`, `og:export` e os testes leem os mesmos dados.
- `npm run routes:check` compara o manifesto com as pastas de código, as páginas geradas e os sitemaps de cada `dist/<app>`, e aponta ausências, sobras e duplicatas. O `doctor` roda a mesma comparação, confere no preview que cada rota responde 200 com HTML e que uma rota removida não responde 200. Depois do deploy, o `domains:check` exige que cada rota do sitemap sirva o próprio HTML.
- Para adicionar uma rota do Lab, use `npm run lab:new -- <slug>` (veja o plano antes com `--dry-run`). O comando registra a rota no manifesto com os limites padrão e atualiza registry, SPEC, metatags e capa OG da rota e as listas e a tabela de Web Vitals do Engineering. Slugs inválidos, reservados ou repetidos são recusados sem alterar nada. A curadoria fica impressa no fim: conteúdo real, revisão da capa, baselines visuais (`visual:update`) e medição dos Web Vitals. O `scripts/lab-new.test.mjs` cobre o ciclo inteiro numa cópia temporária do repositório.

### Auditoria do build e capas OG (`site:audit`)

`npm run site:audit` (também no `doctor`, depois dos builds) lê `dist/landing`, `dist/design-system` e `dist/creative-lab` (ou o Lab em `dist/integration/lab/`, se o build próprio não existir) e resolve cada referência como o servidor resolveria (#123): links e âncoras, `src`, `srcset`, pôsteres, metatags e JSON-LD, `url()` dos CSS, chunks e modelos que o JS carrega sob demanda e os destinos dos `_redirects`. Nada é apagado.

- **Erro local** (sai com código 1, com a rota de origem): arquivo ou página ausente, âncora inexistente, link que passa por redirecionamento (aponte para o destino final), cache imutável em arquivo sem hash no nome e capa OG cujo nome não traz o hash do conteúdo.
- **Externo:** os links para outros domínios ficam listados no relatório. Com `-- --external` eles são consultados: 404/410 é quebra, e rede, timeout, 429 e 5xx são indisponibilidade transitória (aviso, não falha).
- **Órfãos:** arquivos que nenhuma página, CSS, JS ou declaração cita em nenhum site. São só listados para revisão.
- `site-audit.json` guarda as exceções, os órfãos aceitos, os recursos dinâmicos que o código monta em tempo de execução e os caminhos diretos obrigatórios. Toda entrada precisa de `reason`, e a exceção que não casa com nada aparece como obsoleta.
- O relatório por rota fica em `dist/site-audit.json` e no artefato `site-audit` da CI.

As capas OG levam o hash do conteúdo no nome (`public/brand/og/<slug>.<hash>.jpg`). O `og:export` renderiza numa pasta temporária e só troca o lote (imagens, `public/brand/og/manifest.json`, `apps/lab/og-covers.json`, metatags e citações das capas no HTML) depois de todas passarem; se algo falhar, o lote anterior fica. O manifesto guarda, por página, o hash da entrada (estado da peça e código e tokens do renderizador) e o SHA-256 da imagem, então o `--check` recusa capa desatualizada, dois JPEGs trocados mesmo com as mesmas dimensões e sobras de lotes anteriores. O modelo de cada capa sai do slug, então uma rota nova não muda as outras. Em `public/_headers`, só `/assets/*` e `/brand/og/*` (nomes com hash) têm cache imutável; o resto de `/brand/` vale um dia e é revalidado. Depois do deploy, o `domains:check` confere que a capa da página inicial serve os bytes do build com cache imutável e que o `tokens.json` não é imutável.

### Depth Parallax 2.5D com luz

A seção `#depth-parallax` de `/lab/vfx/` reacende uma foto com uma luz que segue o ponteiro e move um pouco a câmera em volta do objeto, sem esticar pixels. `scripts/depth/depth_layers.py` prepara cada foto offline:

- **Recorte:** SAM 2.1 escolhe o objeto a partir de uma caixa de direção de arte e o BiRefNet (ou o BiRefNet-portrait, para pessoas) dá a borda fina, com cabelo e alfa suave.
- **Fundo:** LaMa preenche o que o objeto esconde.
- **Profundidade:** Depth Anything V2 Small. O fundo fica plano por linha sob o objeto e o objeto vira um plano rígido.
- **Luz:** Marigold Normals dá as normais e o Marigold IID (lighting) separa o sombreamento original. O shader troca esse sombreamento por um novo (ambiente, Lambert e um brilho curto), com a luz vindo da direção do ponteiro, e o fundo recebe metade dela.

O site recebe cinco WebP por foto em `apps/lab/media/depth/`: fundo, objeto com alfa, profundidade empacotada e duas texturas de luz (normal x/y em RG e sombreamento em B, sem alfa). Todos os modelos têm licença que permite uso comercial (Apache 2.0, MIT ou OpenRAIL++). Por isso o RMBG-2.0, o Depth Pro e o Depth Anything V2 Base/Large ficam de fora. Para regenerar, use o ambiente fixado e os modelos registrados em [`scripts/depth/sources.json`](scripts/depth/sources.json); os passos, versões e hashes estão em [Procedência e reprodução dos pipelines offline](#procedência-e-reprodução-dos-pipelines-offline). O build não precisa do Python.

### Luz na sua foto (inferência local em WebGPU)

A seção `#local-depth` de `/lab/ai-studio/` reacende uma foto do visitante sem enviá-la (#211). A placa de vídeo dele calcula a profundidade, e o resultado entra no mesmo shader do Depth Parallax.

- **Modelo:** Depth Anything V2 Small, Apache 2.0. `scripts/depth/web_model.py` converte os pesos originais para 8 bits, num arquivo próprio de 25,2 MB. Contra o ONNX original, nas três fotos do Lab, a referência em precisão cheia dá o mesmo resultado, e a de 8 bits difere em média de 0,5% a 0,7% da faixa de profundidade.
- **Motor próprio (`shader-f16` + `subgroups`):** `apps/lab/local-depth-engine.ts` tem só as operações que esta rede usa, em WGSL, e roda num worker (#232). Quando a GPU oferece `shader-f16`, as ativações intermediárias usam `vec4<f16>` (metade da VRAM e da banda de memória) com acumuladores internos em `f32`; quando oferece `subgroups`, `NORM` e `SOFTMAX` reduzem uma linha inteira por workgroup com leituras coalescidas e `subgroupAdd` / `subgroupMax`, caindo automaticamente para `f32` e árvore em `var<workgroup>` nos demais adaptadores. O `onnxruntime-web` seria uma dependência nova, com um WASM de vários megabytes.
- **Autorização:** nada é baixado antes do clique em **Baixar o modelo**, que mostra o tamanho. O arquivo só roda se o SHA-256 bater com `apps/lab/media/ai-models.json`, fica no Cache Storage e pode ser apagado na própria seção.
- **Duas camadas sem segundo modelo (#233):** `apps/lab/local-depth-layers.ts` estima o piso morfológico de fundo, alinha a máscara de silhueta às bordas RGB da própria foto, reconstrói a área desocluída com preenchimento piramidal pull-push e entrega profundidades independentes (`dB`/`dF`) ao `depth-parallax.ts` (com refinamento ray-march de 3 passos), evitando o estiramento de contorno ao inclinar a foto.
- **Sem WebGPU ou com movimento reduzido:** ficam as três fotos prontas, com o motivo na tela, e nenhum modelo é oferecido.
- **Gerar o modelo:** baixe o `model.safetensors` da revisão registrada em `ai-models.json` e rode `python scripts/depth/web_model.py --weights model.safetensors --out inputs/models` (só precisa de NumPy). `--compare model.onnx --photo foto.webp` mede a diferença e `--tiny tests/fixtures/local-depth` refaz o modelo dos testes.
- **Publicar:** siga os passos de [Vídeos no Cloudflare R2](#vídeos-no-cloudflare-r2) com `npm run media:upload -- --only depth-anything-v2-small-int8`. A chave é `models/<id>.<12 primeiros caracteres do SHA-256>.bin`, o tipo é `application/octet-stream` e o teto é de 32 MiB.
- **Testes:** `tests/local-depth-webgpu.spec.ts` compara o motor com a referência em NumPy e confere que nenhum pedido de rede sai depois da escolha da foto.

### Procedência e reprodução dos pipelines offline

Os pipelines de IA e Blender registram o que entrou, o que rodou e o que saiu, e o `npm run provenance:check` valida isso sem rede, GPU, Python ou Blender. O mesmo comando roda no `npm run doctor` e na CI.

- **Ambiente fixado:** `scripts/pipelines.lock.json` registra Python **3.13.13** (o `onnxruntime` ainda não publica wheels para 3.15; o Python 3.15.3 do sistema não é usado neste pipeline), Blender **5.3.1**, FFmpeg **9.0.2**, Basis Universal **2.50.0** e gltfpack **1.3.0** (o binário imprime `gltfpack 1.3`). As dependências Python diretas e transitivas ficam em `scripts/depth/requirements.txt`, gerado de `scripts/depth/requirements.in` com hashes SHA-256 (instale com `pip install --require-hashes`). Node segue `.node-version`.
- **Modelos e entradas:** `scripts/depth/sources.json` registra repositório, revisão (commit), SHA-256, bytes e licença de cada modelo (Depth Anything V2 Small, SAM 2.1, BiRefNet, BiRefNet-portrait, LaMa, Marigold Normals e Marigold IID). As três fotos de origem estão no mesmo arquivo com a licença, e os manifestos registram seus bytes e SHA-256. `scripts/model-build.mjs` registra os geradores Blender (hash = revisão), `simbolo-amarelo.svg`, `vertical-principal.png`, o roteiro do storyboard, o blueprint das cenas e os painéis de luz.
- **Saídas:** `apps/lab/media/depth/manifest.json` guarda, para cada WebP, dimensões, bytes, SHA-256, parâmetros de compressão, semente 0 e parâmetros do pipeline (largura, passos/resolução do Marigold, caixas do SAM, threads). `apps/lab/media/model-manifest.json` guarda os `.glb` (estrutura, contagens, extensões e caixa delimitadora no espaço do mundo), pôsteres e quadros, com qualidade WebP, opções do `gltfpack`, semente 0 do Cycles e parâmetros de render.
- **Determinismo e tolerância:** `scripts/pipelines.lock.json` define a política. Saídas marcadas `determinism: "hash"` exigem SHA-256 idêntico (os GLBs de caneca, cônica e copo térmico, pôsteres e storyboard). `estudio.glb`, `moveis.glb`, `predio.glb` e os pôsteres do estúdio e do prédio usam tolerância porque passam por mais etapas (bake de atlas, KTX2 dentro do GLB), e a ordem dos dados no GLB e o ruído do pôster podem mudar entre execuções, embora a geometria não mude: caixa delimitadora dentro de 1 mm ou 0,1% da extensão, mesma estrutura (nós, materiais, malhas, vértices, triângulos e extensões), e WebP com média ≤ 1/255, p99 ≤ 8/255 e até 1% dos pixels alterados acima de 16/255. O pipeline de profundidade foi reproduzido em ambiente limpo (`luz`, com `--offline`): as saídas e os hashes SHA-256 batem com os WebP regerados no ambiente fixado (duas execuções idênticas). A tolerância vale para repetições no ambiente fixado (plataforma, Python e pacotes do lock). Fora dele a diferença pode ser maior: os WebP desta versão, regerados no Mac, ficaram fora do limite em relação aos anteriores, feitos em outro ambiente, nas três texturas `*-fg-light` (média até 1,6/255, p99 até 11/255) e no quadro `narrativa-modelagem` (3,7% dos pixels). Nesse caso o `compare` reprova e a troca precisa de revisão visual antes do commit.
- **Fora do Git:** `inputs/`, `models/`, `.venv*`, `.env*`, `*.onnx`, `*.onnx_data`, `*.safetensors`, checkpoints e afins estão no `.gitignore`, e o `provenance:check` falha se algum peso, ambiente ou credencial for versionado (`.env.example` sem segredos é permitido). Nenhum peso é baixado no build, no doctor ou na CI.
- **Baixar modelos (fora do repositório):** `scripts/depth/fetch_models.py` baixa os ONNX para `inputs/models/` e os pesos fp32 do Marigold para o cache do Hugging Face, sempre pela revisão e conferindo bytes/SHA-256. Use `--only <ids>`, `--onnx-only` ou `--check`; `--out` muda a pasta dos ONNX.
- **Reproduzir a profundidade (exemplo `luz`):**
  ```sh
  /opt/homebrew/bin/python3.13 -m venv .venv-depth
  .venv-depth/bin/pip install --require-hashes -r scripts/depth/requirements.txt
  HF_HUB_DISABLE_XET=1 .venv-depth/bin/python scripts/depth/fetch_models.py --out inputs/models
  HF_HUB_DISABLE_XET=1 .venv-depth/bin/python scripts/depth/depth_layers.py \
    --models inputs/models --only luz --out /tmp/depth-luz --threads 8
  node scripts/provenance.mjs compare apps/lab/media/depth/manifest.json /tmp/depth-luz --photo luz
  ```
  Sem rede, acrescente `--offline` depois de baixar os modelos; o script define `HF_HUB_OFFLINE=1`, confere os hashes dos ONNX e usa o Marigold do cache do Hugging Face. `--manifest-only` reescreve só o manifesto a partir das saídas existentes, mantendo Python, plataforma e threads da última geração; funciona com Python e Pillow, sem o ambiente fixado.
- **Reproduzir um GLB em ambiente limpo:**
  ```sh
  BLENDER=/Applications/Blender.app/Contents/MacOS/Blender \
    node scripts/model-build.mjs --out /tmp/model-build
  node scripts/provenance.mjs compare apps/lab/media/model-manifest.json /tmp/model-build
  ```
  O `compare` usa hash exato quando possível e só mede pixels/geometria nas saídas com `determinism: "tolerance"`.
- **Mudança que não altera as saídas:** o manifesto guarda o hash dos scripts e das entradas, então editar `scripts/model-build.mjs` ou `scripts/depth/depth_layers.py`, mesmo num comentário, faz o `provenance:check` falhar. Se as saídas não mudam, rode `node scripts/model-build.mjs --manifest-only` ou `python scripts/depth/depth_layers.py --manifest-only`: os dois refazem hashes, entradas e geradores sem Blender, GPU nem modelos, e mantêm as versões e os parâmetros da última geração. Se uma entrada ou um gerador Blender mudou de verdade, rode o pipeline inteiro.

### Símbolo interativo (Rive)

A seção `#rive-mark` de `/lab/interaction/` mostra o símbolo da Cafeína Dev em Rive, com uma _state machine_ (#66). O Rive é a única ferramenta de animação interativa do projeto: o Lottie não é usado.

- **Arquivo gerado por código:** `scripts/rive/marca.mjs` escreve `apps/lab/media/marca.riv` direto no formato binário do runtime (cabeçalho `RIVE` 7.x), a partir de `simbolo-amarelo.svg` e `raio.svg`. O resultado é o artboard `Marca` e a state machine `Interacao`, com as entradas `hover` (abre as peças em sequência), `pointerX`/`pointerY` (olhar, espessura e luz), `press` (troca o logo pelo raio e carrega) e `idle` (flutuação), e os gatilhos `pulse` (anel de energia) e `burst` (descarga). Cada movimento tem a própria camada e o próprio nó, então eles se somam. `npm run rive:build` regenera o arquivo e o pôster `marca-poster.webp`, renderizado pelo próprio runtime no Chromium. O build e o `doctor` falham se o `.riv` não bater com o gerador. Um arquivo feito no editor do Rive pode entrar no lugar, desde que mantenha o artboard, a state machine e as entradas `hover` e `pulse`; as outras são opcionais.
- **Exceção à regra de zero dependências:** `@rive-app/canvas-lite` (versão fixa) só existe no chunk `rive-runtime` e no WASM dele, servidos pelo próprio site, sem CDN. O `budgets:check` dá teto próprio aos dois, proíbe `rive-runtime`, `rive-mark` e `rive-motion` no JS inicial e só aceita esse `.wasm` no build. A landing nunca carrega o Rive.
- **Interação:** o palco é um `<button>`. Ponteiro e foco ligam o `hover`, e a luz e a espessura seguem o ponteiro. Clique, toque, `Enter` e `Espaço` disparam o `pulse`; segurar por cerca de 1,5 s completa a carga e soltar dispara a descarga. O logo e o raio nunca aparecem juntos: um se recolhe até sumir antes de o outro entrar. O estado é anunciado num `role="status"`.
- **Movimento e economia:** sem JavaScript, sem WASM ou com `prefers-reduced-motion` fica o pôster com o logo aberto. O botão **Pausar flutuação** desliga o único movimento contínuo (WCAG 2.2.2) sem tirar a resposta aos gestos. Fora da viewport ou com a aba oculta a animação pausa. O runtime só é baixado quando a seção se aproxima da tela.

### Brand motion em Rive

A seção `#rive-motion` de `/lab/branding/` fica ao lado das versões em SVG e mostra a abertura da marca: o raio aparece, pulsa com arcos elétricos, reage e some, e o logotipo horizontal entra no lugar.

- **Arquivo gerado por código:** `scripts/rive/marca-motion.mjs` escreve `apps/lab/media/marca-motion.riv` com a state machine `Abertura` e o gatilho `tocar`, a partir de `raio.svg` e `horizontal-principal.svg` (letras brancas, para o fundo escuro). O repouso e o último quadro são o logotipo oficial. O formato binário, a leitura dos SVGs e o pôster ficam em `scripts/rive/riv.mjs`, usado também pelo `marca.mjs`. `npm run rive:build` regenera os dois arquivos e os pôsteres, e o `doctor` confere os dois.
- **Página:** `apps/lab/rive-motion.ts` toca a abertura uma vez, quando o palco aparece. **Repetir abertura** ou um clique no palco tocam de novo, e o `role="status"` avisa o começo e o fim.
- **Movimento e economia:** a sequência dura quatro segundos, sem loop, e pausa fora da tela. Os arcos são finos e só a descarga clareia o palco, uma vez. Sem JavaScript, sem WASM ou com `prefers-reduced-motion` fica o pôster do logotipo, com o botão desligado.

### Menu do Lab em Rive

O botão **Menu** do topo do Lab abre uma colmeia em tela cheia, com um hexágono e um ícone animado por estúdio.

- **Dados e geometria:** `apps/lab/lab-menu-data.ts` lista os estúdios, em quatro grupos, e calcula o centro de cada hexágono. O gerador do `.riv` e a página leem o mesmo arquivo, então os nomes, que são links em HTML, caem em cima do desenho. Uma rota nova do Lab precisa entrar nessa lista (o `scripts/rive-marca.test.mjs` cobra); sem ícone próprio em `scripts/rive/menu.mjs`, ela recebe um hexágono.
- **Arquivos gerados por código:** `scripts/rive/menu.mjs` escreve `menu-wide.riv` (uma linha por grupo) e `menu-tall.riv` (celular), com os pôsteres. A state machine `Menu` tem as entradas `aberto`, `pronto`, `pointerX`/`pointerY` e uma `e<n>` por estúdio.
- **Página:** `apps/lab/lab-menu.ts` monta um `<dialog>`. Ponteiro e foco acendem o hexágono, as setas andam para o vizinho, `Esc` fecha e o foco volta ao botão. O estúdio da página atual já abre em destaque.
- **Economia:** nada do menu entra no JS inicial. O Rive chega quando o ponteiro alcança o botão ou o menu abre. Sem WASM ou com `prefers-reduced-motion` fica o pôster, com um anel no estúdio em destaque. Sem JavaScript, o botão leva à grade de estúdios da home.

### Navegação antecipada no Lab (Speculation Rules)

Cada página do Lab declara um `<script type="speculationrules">`, e o Chrome e o Edge baixam o HTML do estúdio antes do clique (#201). As regras ficam em `scripts/speculation.mjs`, o Vite as escreve no build com as rotas do `routes.json`, e o `site:audit` recusa página do Lab sem elas ou com regras diferentes.

- **Ponteiro:** `moderate`, com cerca de 200 ms sobre um link da home, da colmeia ou da Command Palette, ou o toque.
- **Teclado:** `moderate` não reage ao foco. Uma segunda regra, `immediate`, antecipa o link com foco visível e a opção selecionada na paleta, sem espera.
- **Só o documento:** é `prefetch`, não `prerender`. Nenhum módulo do destino roda, e vídeos e modelos continuam esperando o gesto ou a viewport. **Menu** e **Buscar** ficam de fora, porque abrem um diálogo.
- **Paleta:** os resultados que levam a uma página são links. A paleta fecha só na troca de página, porque o navegador descarta o prefetch de um link escondido.
- **Sem suporte:** Firefox e Safari ignoram as regras e navegam como antes. Com economia de dados ligada, o próprio Chrome desliga a antecipação. Nada disso usa JavaScript inicial.

### Home do Lab: Hero e menu de estúdios

- **Hero:** `apps/lab/hero-rings.ts` controla a escultura de `aneis.webp`, desenhada em Canvas 2D. Ela gira ao entrar e repousa. O ponteiro a inclina e acende os anéis próximos, o clique solta um pulso, e cada grupo do menu abaixo dá outra forma a ela. Só redesenha enquanto algo muda. O botão “Pausar anéis” congela a escultura. Sem JavaScript ou com `prefers-reduced-motion` fica a foto.
- **Renderização em worker (#202):** a escultura e as partículas WebGPU do VFX usam `OffscreenCanvas` em workers dedicados. O botão de pausa, a saída da viewport e a aba oculta suspendem cada loop. Em `canvas[data-renderer]`, `worker` identifica esse caminho, `main` indica que o navegador precisou executar o mesmo motor na página e `static` indica que o motor falhou também na página. Sem WebGPU no worker, a página tenta usar o próprio adaptador. Os limites de cada script estão em `bundles.workers` no `routes.json`.
- **Menu de estúdios:** `apps/lab/partials/lab-specialty-nav.html` é gerado por `scripts/rive/menu.mjs` a partir de `lab-menu-data.ts`, com os mesmos ícones da colmeia em SVG. Não edite o HTML à mão: rode `npm run rive:build`. O `doctor` confere se ele está em dia.

### Código colorido no Lab (Shiki)

Os trechos de código fixos do Lab recebem as cores no build, com o [Shiki](https://shiki.style) em `devDependencies`. A página sai com `<span>` prontos, sem JavaScript extra.

- **Uso:** escreva `<pre><code data-lang="css">…</code></pre>` com o texto escapado e importe `apps/lab/code.css` no `<style>` da página. As linguagens são `css`, `glsl`, `html`, `js` e `shell`. Um trecho com duas linguagens usa um `<code>` para cada uma, no mesmo `<pre>`.
- **Cores:** `scripts/code-highlight.mjs` reduz o Shiki a três papéis (`hl-k` para palavras-chave e seletores, `hl-v` para valores e `hl-c` para comentários), e `code.css` os pinta com os tokens da marca.
- **Fora do realce:** o código que o JavaScript reescreve na página (gerador de motion, tipografia cinética, Sonic Lab, shaders do VFX Bench e saídas do AI Studio) continua em uma cor, porque colorir ali exigiria um realçador no navegador ou trechos duplicados no JS.

### Métricas de campo do Lab (`vitals:rum`)

A tabela de `/engineering/#web-vitals` mede a CI. A seção logo abaixo dela, `#field-vitals`, mostra quem visita o Lab de verdade (#207). As duas nunca se misturam: cada resumo tem `kind` próprio (`lab` e `field`).

- **Coleta:** `apps/lab/field-vitals.ts` junta LCP, CLS, INP, celular ou desktop (corte em 768 px), movimento reduzido e o backend gráfico, e envia um único registro de até 1 KiB quando a página sai da tela. O módulo é baixado à parte, só em `lab.cafeina.dev.br`, então preview e testes não enviam nada. O teto é `bundles.fieldVitals` no `routes.json`.
- **Privacidade:** sem cookie, IP, navegador ou identificador. _Do Not Track_, _Global Privacy Control_ e navegador automatizado desligam o envio, e o Worker recusa de novo os dois primeiros. O motivo de uma queda de GPU é resumido numa lista fechada; a mensagem do driver não sai do navegador.
- **INP:** `measured`, `below-threshold` e `no-input` têm o mesmo sentido do laboratório. `unsupported` é o navegador que não oferece a métrica.
- **Backend:** cada cena que tenta WebGPU chama `reportBackend()` de `gpu-support.ts`, e a visita guarda o pior resultado: `WebGPU`, `WebGL2`, `software` ou `poster`. `none` é a visita em que nenhuma cena abriu, fora da proporção publicada. Uma cena nova com queda para WebGL2 precisa chamar essa função.
- **Worker:** `apps/lab/worker/index.ts` recebe `/_vitals`, as chamadas de agentes e as páginas comerciais indicadas no Wrangler. Mídia, fontes e scripts continuam servidos diretamente. Ele valida cada campo e grava no conjunto `cafeina_field_vitals` do Workers Analytics Engine, que guarda os dados por três meses.
- **Consulta:** `npm run vitals:rum` precisa de `CLOUDFLARE_API_TOKEN` com a permissão **Account Analytics: Read** e imprime o p75 de 28 dias (`-- --days 7` muda o período). Com `-- --write`, grava `apps/design-system/engineering/field-vitals.json` e a seção do Engineering. Grupos com menos de 20 visitas não são publicados. O `doctor` confere sem rede se a seção bate com o arquivo.
- **Limite:** a landing e o Design System não enviam nada, então só o Lab entra na conta.

### Demonstração comercial e ChatGPT Business

- Abra o Plantão Comercial em uma segunda aba e emita uma proposta em PDF na primeira. As abas precisam estar no mesmo navegador, perfil e origem. O feed usa `BroadcastChannel`, sem banco ou envio a outro dispositivo. Notificações são opcionais. Use dados fictícios durante a demonstração.
- O ditado só aparece com suporte do navegador. O parser é local, mas o reconhecimento de fala pode usar o serviço do navegador. Os controles manuais continuam disponíveis.
- Compare `?utm_campaign=solar&v=A` e `?utm_campaign=solar&v=B` no Lab. A resposta personalizada é privada. A landing entrega a mesma página com ou sem campanha: o Worker de Pages dela só negocia Markdown para agentes. No Lab, a métrica de campanha registra a chegada pelo CTA, o uso do motor gráfico e a emissão de PDF até o primeiro envio. Uma chegada não mede cliques abandonados antes do carregamento.
- Após a publicação, confira o conteúdo com `curl -H 'Accept: text/markdown' https://cafeina.dev.br/`. No editor de um GPT, adicione uma Action sem autenticação e importe `https://lab.cafeina.dev.br/openapi.json`. Teste `estimateLaje` com `{"span":5,"width":4,"filling":"eps"}` e `estimateSolar` com `{"billBrl":800}`. Abra o `shareUrl` retornado e compare a simulação.
- Para MCP, um administrador do ChatGPT Business pode habilitar o modo de desenvolvedor e criar um app privado com `https://lab.cafeina.dev.br/api/agent/mcp` (Streamable HTTP, sem autenticação). Confira as duas ferramentas em `tools/list` e repita os exemplos antes de publicar no workspace. Envie apenas parâmetros de simulação. Os valores são demonstrativos. [Guia da OpenAI](https://help.openai.com/pt-br/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

### Landing

A landing (`apps/landing/`) começa no estúdio, entra num grão de café e sai na tela de um computador.

- **Abertura por rolagem:** `landing-cena.ts` desenha num canvas os 64 quadros de `media/cena-deitada/` ou de `media/cena-em-pe/`, conforme o formato da tela. Sem JavaScript, com movimento reduzido ou com economia de dados, ficam a foto e as duas frases.
- **Origem das cenas:** foto e vídeo gerados com IA (Muse Image 2.0 e Muse Video 2.0), a partir de fotos do Thiago e do coador Koar, com aviso na página. Os quadros saem do vídeo com `ffmpeg -vf "select='not(mod(n,3))',unsharp=5:5:0.4" -fps_mode vfr` e viram WebP.
- **Tela do computador:** a troca de categoria (Comprar, Agendar, Orçar, Visitar) é só CSS (`:has()`). O computador é 3D ao vivo: `landing-3d-scene.ts` (Three.js, WebGPU com queda para WebGL2) carrega os `.glb` do Lab quando a seção se aproxima, com a luz de estúdio apagada, que liga quando a seção chega. A página da tela continua HTML, encaixada pela matriz da mesma câmera, com o efeito de tubo. A pessoa gira por arraste ou pelo controle; na rolagem, o texto sai, o computador cresce até ficar inteiro, para um instante e a página segue. Com movimento reduzido, economia de dados ou sem 3D, fica a foto parada. Nome e categoria ficam em `sessionStorage` e entram na mensagem do WhatsApp (`landing-demos.ts`).
- **Introdução:** `landing-faisca.ts` toca uma vez por visita um vídeo de 4,6 s (R2, um para cada formato de tela) em que uma faísca acende o estúdio e termina na foto da abertura, enquanto o título se decifra (Text Scramble). Rolar, tocar ou usar o teclado pula. Se o vídeo não chega em 1,6 s, a luz abre em CSS a partir da faísca. Não existe sem JavaScript, com movimento reduzido nem com economia de dados.
- **Site usável na tela:** `landing-tela.ts` troca a ilustração por uma ação curta por ramo (calcular os blocos de uma parede, montar uma planta, acender a luminária, marcar horário), sem repetir as seções de laje e sol, e oferece mandar o resultado pelo WhatsApp. O texto da mensagem sai sempre de `mensagem()`, em `landing-topo.ts`.
- **WhatsApp flutuante e sinal de rolagem:** em `landing-topo.css`, só com CSS. O ícone aparece no canto quando o cabeçalho sai e some no fecho, que já tem o próprio botão. A primeira tela mostra “Role para ver”, com a seta que desce três vezes e para. O clique desce no ritmo da cena (`PASSEIO`, em `landing-cena.ts`), freia nas duas frases (`LEITURA`) e para em qualquer gesto da pessoa. Com movimento reduzido, vai direto.
- **Laje e sol:** vêm antes do preço, cada um com um botão de WhatsApp. São imagens das cenas 3D do Lab, renderizadas antes. A rolagem faz só a entrada, uma vez: a laje se monta (64 quadros em `media/laje-cena/`) e o sol vai do amanhecer às 8:00. Depois, quem conduz é o controle deslizante, e a escolha da pessoa fica.
- **Movimento das seções:** CSS com `animation-timeline: view()`, só com movimento liberado. Onde o navegador não tem suporte, vale o estado final.
- **Sites em uso:** os três vídeos do portfólio (`uso-*`, no R2) foram gravados nos sites publicados. `landing-video.ts` os põe por cima das fotos só com a foto na tela, com um botão de pausa por seção.
- **Preço:** `#preco` tem as mesmas três linhas nas duas opções, e cada botão leva a opção para a mensagem do WhatsApp (`data-opcao`). O valor também está no JSON-LD.
- **Fecho:** o café passando é um vídeo em loop no R2 (`koar-loop`, em `apps/lab/media/videos.json`), com botão de pausa. Se ele não carregar, a foto continua.

### Regressão visual

`tests/visual.spec.ts` compara a primeira dobra da landing e de cada rota do `routes.json`, em `390 px` e `1440 px`, com movimento reduzido e `document.fonts.ready`, contra as baselines versionadas em `tests/visual/`. Vídeo, canvas e iframes ficam mascarados. Abaixo da primeira dobra, `tests/visual-sections.json` lista seções com estado ou pôster fixo (storyboard de Film, palco do Produto 3D, vitrine antes/depois e pôsteres do Rive), capturadas como `section-<nome>-<largura>.png` (#121). O limiar é explícito: até 1% dos pixels pode variar (`maxDiffPixelRatio: 0.01`), com tolerância de cor `0,2`. Como fontes e antialias mudam entre sistemas, as baselines são geradas na imagem Docker oficial do Playwright (`mcr.microsoft.com/playwright:v<versão>-noble`), a mesma usada pelo job `Visual diff` da CI. Esse projeto só roda com `PW_VISUAL=1`, então `npm run test:e2e` não o inclui.

- `npm run visual:check` compara no Docker.
- `npm run visual:update` regenera as baselines no Docker. Revise as PNGs alteradas antes do commit.
- Quando o job falha, as imagens esperada, atual e diff ficam no artefato `visual-diffs`.
- Ao atualizar o `@playwright/test`, troque a imagem do job e rode `npm run visual:update`. O `scripts/visual.test.mjs` falha se a versão divergir ou se faltar baseline para alguma rota.

### Atlas KTX2 e memória das texturas (#203)

O `npm run model:build` usa o executável `basisu` 2.50.0 no PATH ou em `BASISU`. Depois do `gltfpack`, o FFmpeg decodifica os WebP intermediários e `scripts/model-atlas.mjs` substitui só as imagens no GLB. O Basis Universal gera a cadeia de mipmaps nas dimensões originais. A luz do estúdio e o terreno usam UASTC. A oclusão linear e os materiais restantes usam ETC1S, com mais precisão na fachada. O lock fixa a versão e as opções. Para gerar o site a partir dos GLBs versionados, basta o Three.js já instalado. O Vite publica o JS e o WASM do transcoder com hash no próprio domínio.

No Chromium com WebGL2, o estúdio e o terreno combinaram ASTC 4×4 e ETC2 RGB. Os móveis usaram ETC2 RGB. A tabela soma os bytes dos mipmaps entregues pelo worker do `KTX2Loader` por textura e compara com a mesma cadeia em RGBA8 (4 bytes por pixel). A medida cobre apenas os atlas únicos dos modelos. A memória total do processo, o alinhamento do driver e os outros recursos da cena ficam fora da comparação. O formato depende da GPU: placas que só aceitam BC7, comuns no desktop, reduzem 4,0× nos três modelos (8,00, 13,67 e 13,33 MiB). Sem formato compatível o Three.js usa RGBA8, sem ganho e sem falha.

| Rota e modelo            |     RGBA8 | KTX2 na GPU | Redução | GLB na rede |
| ------------------------ | --------: | ----------: | ------: | ----------: |
| `/spatial/` — estúdio    | 32,00 MiB |    5,33 MiB |    6,0× | 1.896.400 B |
| `/real-estate/` — móveis | 54,67 MiB |    6,83 MiB |    8,0× | 1.752.664 B |
| `/real-estate/` — prédio | 53,33 MiB |    7,33 MiB |    7,3× | 2.727.496 B |

Os GLBs cresceram na rede e continuam abaixo de 3 MiB cada. Para medir a fidelidade, rode `npm run build:creative-lab` e `npm run model:compare -- --out /tmp/modelos-antes` antes de trocar os modelos. Refaça o build e rode `npm run model:compare -- --baseline /tmp/modelos-antes` na mesma máquina. A diferença média RGB entre pôster e primeiro quadro passou de 2,9 para 3,0/255 no estúdio e de 8,5 para 8,7/255 no prédio. O controle da caneca ficou em 2,9/255. A comparação entre quadros WebP e KTX2 aplica a tolerância de pixels do lock. No estúdio, média de 0,2623/255 e p99 de 2. No prédio, média de 0,7777/255 e p99 de 8. De perto, o reboco claro da platibanda mostra manchas muito leves do ETC1S; em UASTC, só o atlas de cor da fachada pesa 2,7 MB e o modelo passa do teto. Os móveis usam a planta interativa e não têm pôster equivalente; na Opção 1, a diferença entre os quadros WebP e KTX2 ficou em 0,46/255 no canal mais alto.

### Produto 3D (Blender + Three.js)

A seção `#product-3d` de `/lab/spatial/` mostra a caneca Cafeína Dev, modelada no Blender a partir do `simbolo-amarelo.svg` oficial.

- **Pipeline:** `scripts/blender/caneca.py` gera o modelo (corpo em torno com anel de apoio e borda arredondada, alça em D com seção oval, café com menisco e crema, e o emblema do SVG extrudado, chanfrado e curvado sobre a parede), assa a oclusão ambiente e a sombra de contato no Cycles, exporta glTF e renderiza o pôster. Antes do export, `scripts/blender/web_prep.py` apaga as faces que nenhum raio alcança. `scripts/blender/lab3d.py` reúne o que todos os geradores usam: materiais, primitivas chanfradas, atlas, bake, câmera e luz. `npm run model:build` roda o Blender (`blender` no PATH, `BLENDER=/caminho/blender` ou `BLENDER_PYTHON=python3` com o módulo `bpy` do PyPI), comprime com `gltfpack -cc` (meshopt) e grava os modelos e pôsteres em `apps/lab/media/`. Leva cerca de 20 minutos em 4 núcleos, quase tudo em bake. O build não precisa do Blender: os arquivos gerados são versionados.
- **Medidas e câmera:** `creative/3d/blueprint.json` guarda as medidas, a câmera e o sol de cada cena. Os geradores do Blender e as cenas do Three.js leem o mesmo arquivo, e `node creative/3d/blueprint.mjs` desenha as pranchas técnicas em SVG a partir dele.
- **Mesma luz nos dois lados:** `apps/lab/studio-lights.json` descreve os painéis de luz do estúdio. O Three.js os pré-filtra como ambiente e o Blender os usa nos pôsteres e no storyboard, com o mesmo tone mapping. Por isso o pôster se dissolve na cena ao vivo sem salto (`apps/lab/poster-dissolve.ts`); com `prefers-reduced-motion` a troca é direta. `npm run model:compare` coloca o render do Blender e a cena do navegador lado a lado em `dist/model-compare/`, com a diferença ampliada.
- **Caneca cônica:** `scripts/blender/caneca_conica.py` gera a segunda opção, `caneca-conica.glb`: a caneca de sublimação das fotos de referência e do mockup do Design System, com corpo cônico branco, interior e alça na cor do acabamento (amarelo ou preto) e a assinatura vertical impressa como textura WebP, sem relevo. A versão com logo preto pinta a mesma textura no navegador. O modelo só é baixado quando um acabamento da cônica é escolhido.
- **Copo térmico:** `scripts/blender/copo_termico.py` gera a terceira opção, `copo-termico.glb`, no formato dos copos térmicos de aço com alça: corpo largo que afina num pé de porta-copos, alça presa por uma cinta, tampa com disco giratório e canudo com anel de parada. A pintura eletrostática fosca vem em preto ou amarelo, com a assinatura vertical gravada a laser (o aço aparece por baixo da tinta). Como o copo é mais alto, a câmera e a sombra se ajustam ao tamanho de cada modelo. Também só é baixado quando escolhido.
- **Exceção à regra de zero dependências:** as regras do 3D estão no [SPEC.md](SPEC.md#regras-do-3d-blender--threejs). `three` é dependência de produção, mas só existe no chunk `three-runtime`, compartilhado pelas cenas 3D (#71, #73, #74) e baixado sob demanda. O `budgets:check` proíbe `product-3d` no JS inicial de qualquer rota, limita esse chunk a `1,1 MB` raw / `300 kB` gzip e cada `.glb` a `3 MiB` (tetos em `bundles` do `routes.json`; o `doctor` também audita o peso do modelo). A landing nunca carrega Three.js.
- **Palco:** a caneca projeta sombra num chão invisível (`ShadowNodeMaterial`), somada à sombra de contato assada, sobre o gradiente do palco, e o pôster sai com alfa sobre o mesmo gradiente.
- **Renderer:** `WebGPURenderer` com o backend WebGPU quando há adaptador. Antes de mostrar a cena, uma prova de vida desenha e lê um quadro; se falhar, a mesma cena reabre em WebGL2 num canvas novo, com o motivo no status. Sem GPU, sem JavaScript, antes do clique ou com falha de rede, fica o pôster.
- **Controles:** arrastar orbita, pinça e roda (com o palco em foco) dão zoom; no teclado, setas giram, `+`/`-` aproximam, `1`–`9` trocam o modelo e o acabamento e `0` reinicia. O estado é anunciado num `role="status"`. O giro automático não liga com `prefers-reduced-motion` e pausa fora da viewport ou com a aba oculta.

### Modelos em realidade aumentada (Quick Look e WebXR)

As canecas e o copo de `/lab/spatial/#product-ar` e as plantas de `/lab/real-estate/#plan-ar` abrem na câmera do celular, em tamanho real (#209). Cada planta tem duas versões: maquete na mesa (1:50, com as paredes cortadas) e tamanho real.

- **iPhone e iPad:** um link nativo `<a rel="ar">` abre o `.usdz` no Quick Look, sem JavaScript. A imagem precisa ser a única filha do link.
- **Android:** o link vira um botão, e o toque abre uma sessão WebXR (`apps/lab/ar-scene.ts`) com os mesmos `.glb` da página. Um anel mostra a superfície encontrada, o toque pousa o modelo e os botões giram, mudam de lugar ou fecham.
- **Sem realidade aumentada:** a página explica e mostra um QR Code, desenhado em SVG no build por `scripts/ar-links.mjs`. Nenhum modelo é baixado.
- **Escala:** `creative/3d/realidade-aumentada.json` converte cada modelo para metros. O gerador e o WebXR leem o mesmo arquivo.
- **Gerar os `.usdz`:** `npm run ar:build` lê os `.glb` publicados, monta as plantas com a geometria da maquete (`apps/lab/estate-3d-model.ts`), assa a oclusão no Blender e escreve os arquivos em `apps/lab/media/ar/`. Precisa do mesmo Blender e do `basisu` do `model:build` e leva cerca de 12 minutos; `-- --only <id>` refaz um só. As miniaturas ficam no Git e os `.usdz` não.
- **Quando refazer:** `models.json` guarda o hash de tudo o que entra em cada modelo, e o `doctor` falha se uma caneca, um móvel ou uma medida da planta mudar sem um `.usdz` novo. Se a mudança não altera a saída, rode `npm run ar:build -- --manifest-only`.
- **Publicar:** siga os passos de [Vídeos no Cloudflare R2](#vídeos-no-cloudflare-r2) com `npm run media:upload -- --only <id>`. A chave é `models/<id>.<12 primeiros caracteres do SHA-256>.usdz`, o tipo é `model/vnd.usdz+zip` e o teto é de 8 MiB. O cache imutável vem da mesma regra dos vídeos.
- **Testes:** `tests/ar.spec.ts` emula um Android com o [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) e confere os pixels desenhados. A câmera, o encaixe na mesa e o Quick Look só dá para conferir num aparelho.

### Objeto real em Gaussian Splatting

A seção `#gaussian-splat` de `/lab/spatial/` mostra uma planta filmada com celular, reconstruída como 113 mil manchas de cor e transparência (#210). O motor é próprio, sem Three.js nem outra biblioteca.

- **Motor:** `apps/lab/splat-gpu.ts` ordena as manchas por profundidade num compute shader (radix sort de quatro passos de 4 bits, acelerado sem contenção por `subgroupBallot` + `countOneBits` quando `subgroups` existe e com fallback `atomicOr`, #234) e as desenha com quads instanciados, de trás para a frente. A ordem só é refeita quando a direção da câmera muda. Antes de mostrar a cena, ele lê a ordem de volta e confere. Se algo falhar, a mesma captura reabre em `splat-gl.ts` (WebGL2), com a ordenação em `splat-sort-worker.ts` e o motivo no status.
- **Captura:** é a _Houseplant_ de [Marcel Padilla](https://marcelpadilla.com/Gaussian_Splat_Object_Dataset/), em CC BY 4.0, que permite uso comercial com crédito. O crédito fica visível na página e não pode sair dela. `apps/lab/media/splats.json` registra origem, revisão, hashes, licença e o que foi mudado.
- **Formato CSPL (v1 e v2):** `apps/lab/splat-format.ts` e `scripts/splat-build.mjs` suportam `CSPL` v1 (17 bytes por mancha, em planos, com gzip; a _Houseplant_ pesa 1,6 MB contra 3,6 MB do original) e `CSPL` v2 (`VERSION_SH = 2`, cabeçalho de 52 bytes com coeficientes de Harmônicos Esféricos de grau 1 ou 2 quantizados em `int8` simétrico e ingestão direta de `.ply` 3DGS com `f_rest_*`, #234).
- **Harmônicos Esféricos por ângulo (#234):** tanto `splat-gpu.ts` (WGSL) quanto `splat-gl.ts` (GLSL ES 3.00) avaliam SH de grau 1 e 2 pela direção câmera→mancha quando o arquivo traz `shDegree > 0`. A captura _Houseplant_ publicada hoje no R2 usa v1 (`grau 0`) porque o `.ply` original do autor só traz a cor base.
- **Controles:** arrastar gira, a roda (com o palco em foco) e a pinça aproximam. No teclado, setas, `+`/`-`, `1`–`4` para os enquadramentos, `Espaço` para o giro e `0` para voltar ao início. **Tamanho das manchas** mostra os pontos por baixo da imagem.
- **Movimento e economia:** a captura só é baixada no clique. A cena só desenha quando algo muda e para fora da tela ou com a aba oculta. Com `prefers-reduced-motion` fica o pôster e, se a pessoa abrir a cena, não há giro automático nem deslize de câmera.
- **Trocar ou refazer:** baixe o original do endereço `source.url` para `inputs/splats/`, rode `npm run splat:build` e `npm run splat:poster`. Uma captura nova entra em `CAPTURES`, no `scripts/splat-build.mjs`, com a licença conferida na origem.
- **Publicar:** siga os passos de [Vídeos no Cloudflare R2](#vídeos-no-cloudflare-r2) com `npm run media:upload -- --only planta`. A chave é `models/<id>.<12 primeiros caracteres do SHA-256>.cspl`, o tipo é `application/octet-stream` e o teto é de 3 MiB. O arquivo fica fora do Git.
- **Testes:** `tests/splat.spec.ts` e `tests/splat-webgpu.spec.ts` usam uma captura sintética, com um disco vermelho na frente e um azul atrás, e conferem a cor na tela dos dois lados.

### Filme quadro a quadro (WebCodecs)

Em `/lab/film/#cinematography-studio`, **Explorar pela rolagem** conduz _Luz de estúdio_ com o quadro exato nos dois sentidos (#205).

- **Arquivo próprio:** `luz-de-estudio-gop12` tem um keyframe a cada 12 quadros e nenhum quadro B. O filme do player manual tem um só keyframe em 192 quadros, então voltar um quadro exigiria decodificar desde o começo. Para gerar outro: `ffmpeg -i filme.mp4 -an -c:v libx264 -preset slow -crf 23 -g 12 -keyint_min 12 -sc_threshold 0 -bf 0 -pix_fmt yuv420p -movflags +faststart filme-gop12.mp4`.
- **Worker:** `apps/lab/frame-scrubber-worker.ts` baixa o filme uma vez, decodifica um GOP por vez com `VideoDecoder` e desenha num `OffscreenCanvas`. O cache guarda o GOP atual, os vizinhos e mais alguns no sentido da rolagem, em até 128 MiB (64 MiB com `deviceMemory` de até 4). Enquanto o quadro pedido não chega, fica o mais próximo.
- **Base para outras peças:** `apps/lab/mp4-demux.ts` lê MP4 progressivo em H.264, sem dependências nem DOM. MP4 fragmentado ou com outro codec é recusado.
- **Fallback:** sem `VideoDecoder`, com `deviceMemory` de até 2, sem CORS ou se a decodificação falhar no meio, o mesmo palco volta ao `<video>` com `currentTime`. O motor ativo e o motivo aparecem num `role="status"`. O preview local não está no CORS do R2 e por isso usa o vídeo nativo.
- **Economia:** nada é pedido a `media.cafeina.dev.br` na carga. Com `prefers-reduced-motion` o modo fica desligado, sem download nem decodificação, e restam as fotografias, os capítulos e o player manual. Sair do modo encerra o worker.
- **Testes:** `tests/film-scrub.spec.ts` usa um filme cujo número do quadro está desenhado em oito barras e confere os pixels do canvas.

### Exportar MP4 no navegador (WebCodecs)

O Creative Automation (`/lab/automation/`) e a Kinetic Typography (`/lab/typography/`) baixam a peça animada em MP4 H.264 a 60 fps, sem servidor (#208).

- **Tempo por quadro:** `apps/lab/video-export.ts` desenha o quadro _n_ no instante _n_/60 e só então o entrega ao `VideoEncoder`. Uma tela lenta atrasa o arquivo, mas não muda nenhum quadro.
- **Arquivo:** `apps/lab/mp4-mux.ts` grava o MP4 com o índice antes dos dados (_faststart_) e um keyframe por segundo. É o inverso do `mp4-demux.ts`, sem dependências nem DOM, e `scripts/mp4-mux.test.mjs` confere um com o outro.
- **Creative Automation:** `automation-video.ts` lê o SVG da prévia e o desenha em Canvas 2D, com a Friends já carregada na página. Os grupos `data-motion` do SVG dizem como cada parte entra. São 4 s, e o último quadro é a peça parada. **Exportar PNG** usa esse último quadro, porque um SVG aberto como imagem perde a fonte da página. Um elemento novo em `buildBrandSvg` precisa usar as formas que esse arquivo desenha (`rect`, `circle`, `line`, `polygon`, `text` e `tspan`).
- **Kinetic Typography:** `kinetic-video.ts` compõe o texto em 1920 × 1080 e repete Split Text, Mask Reveal e Text Scramble com os parâmetros da página. Os outros tratamentos não têm fim definido e deixam o botão desligado.
- **Fallback:** sem codificador H.264, o `MediaRecorder` grava o mesmo desenho em tempo real, em WebM (o Safari grava MP4). Sem os dois, o status avisa.
- **Manifesto:** **Copiar manifesto JSON** traz semente, tokens usados e contraste WCAG AA e, depois da exportação, os dados do vídeo (`video`: arquivo, codec, resolução, fps, duração, quadros e bytes). Se a peça mudar, `video` sai do manifesto.
- **Economia:** tudo é baixado só no clique e está na lista de módulos proibidos no JS inicial.

### Narrativa de rolagem (GSAP + Three.js)

A seção `#scroll-narrative` de `/lab/film/` conta o case da caneca em cinco cenas (símbolo, modelagem, material, luz de estúdio e produto).

- **Roteiro único:** `apps/lab/scroll-narrative-shots.json` define câmera (azimute, inclinação, zoom, deslocamento), luz, wireframe e acabamento de cada cena. O Three.js interpola esses valores e o Blender usa os mesmos números para renderizar o storyboard (`narrativa-<cena>.webp`, gerado por `npm run model:build`).
- **Rolagem nativa:** uma timeline GSAP com `ScrollTrigger` e `scrub` acompanha a rolagem, sem fixar nem sequestrar o scroll. O índice de cenas é feito de âncoras (`#cena-<id>`) que levam o foco para a cena.
- **Sem JS ou com movimento reduzido:** storyboard estático, com quadro e texto por cena. Com movimento permitido, o palco fixo mostra primeiro os quadros e pré-carrega o da próxima cena; o Three.js e o glTF chegam quando a seção se aproxima e a cena 3D entra por cima (WebGPU, WebGL2 ou, se falhar, os quadros).
- Nada disso entra na landing nem no JS inicial: `scroll-narrative` e `product-3d` estão na lista de módulos proibidos do `budgets:check`.

### Vitrine: antes e depois dos cases

A seção `#before-after` de `/lab/spatial/` (#72) completa a vitrine interativa ao lado do Produto 3D: um slider compara a foto original de cada case com a mesma foto reacendida pelo Depth Parallax 2.5D (Luz de estúdio e Bravo Equipamentos).

- **Componente nativo:** `apps/lab/before-after.ts` (menos de 0,4 kB) liga um `input type="range"` que cobre o par e move o `clip-path` da imagem de depois por uma variável CSS. Não há laço de animação.
- **Teclado:** setas andam 1%, `Page Up`/`Page Down` 10% e `Home`/`End` vão às pontas, com o valor anunciado em `aria-valuetext` ("60% antes, 40% depois") e foco visível no quadro.
- **Sem JavaScript:** o par fica lado a lado, com as duas imagens inteiras e rotuladas.
- **Imagens:** passam pelo `npm run media:ingest` (`vitrine-*-antes/depois` em `528w`, `960w` e `1344w`, todas abaixo de 90 KiB). `before-after` está na lista de módulos proibidos no JS inicial.

### Estúdio 3D navegável (Three.js)

A seção `#studio-3d` de `/lab/spatial/` é um estúdio virtual com seis objetos sobre plintos hexagonais, cada um ligado a um projeto do portfólio (Jairo Rocha Imóveis, RU da UFPE, Mega Equipamentos, Luz de estúdio, Commerce Studio e a caneca).

- **Modelo:** `scripts/blender/estudio.py` monta o estúdio (chão em curva que sobe até a parede, plintos, filetes `anel-<id>` e objetos `obj-<id>` com a origem no centro da base e a mesma escala, com a caneca importada do `caneca.py`) e renderiza o pôster. A luz, a sombra suave e a cor do chão e dos plintos são assadas no Cycles em duas texturas (materiais `cenario-*`); os objetos continuam com luz em tempo real, porque giram no destaque, e têm a oclusão assada num atlas. `npm run model:build` gera `estudio.glb` com `gltfpack -cc -kn` (mantém os nós nomeados) e `estudio-poster.webp`.
- **Acessível por construção:** sobre cada objeto fica um `<button>` HTML posicionado pela projeção da câmera. `Tab` percorre os objetos na ordem da cena com foco visível desenhado sobre o objeto e o nome anunciado; setas pulam entre objetos, `Enter` ou clique/toque abre o projeto num `<dialog>` e `Esc` volta ao enquadramento. Arrastar gira a câmera dentro de limites.
- **Lista equivalente:** a lista HTML dos projetos fica sempre visível, com ou sem JavaScript.
- O destaque acende o filete amarelo do plinto sem tingir o objeto, e as sombras no chão e nos plintos já vêm assadas.
- A cena só desenha quando a câmera ou o destaque mudam (sem laço contínuo) e, com `prefers-reduced-motion`, a câmera pula direto para o objeto em vez de deslizar.

### Shaders em fonte única (WGSL e GLSL)

O Fundo SDF, o Texto SDF e o VFX Bench escrevem cada shader uma vez, num subconjunto do WGSL, e `apps/lab/shader-source.ts` gera o WGSL do WebGPU e o GLSL do WebGL (#204). Não há biblioteca nem passo de build: o tradutor é um módulo pequeno, baixado junto com as seções.

- **Regras da fonte:** todo `let`, `var` e `const` declara o tipo, os laços têm limite constante e o corpo define `pixelColor(uv, frag)`, com a origem embaixo. A lista completa está no topo do arquivo, e `scripts/shader-source.test.mjs` recusa o que o tradutor não aceita.
- **Uniforms:** a lista `uniforms` de cada shader define o buffer do WebGPU, a `struct` do GLSL e o envio dos valores.
- **Formas da marca:** hexágono, raio e `smooth min` ficam em `apps/lab/sdf-shapes.ts`, usados pelas duas seções de SDF.
- **Igualdade:** `tests/webgpu.spec.ts` desenha cada shader em WGSL e GLSL e compara os pixels.

### Fundo SDF reativo (WGSL + GLSL)

A seção `#sdf-field` de `/lab/vfx/` demonstra um componente de fundo reutilizável: o hexágono do símbolo, o raio e gotas de café descritos por _signed distance fields_ que se fundem com `smooth min`.

- **Uso:** um contêiner `.sdf-bg` com `<canvas class="sdf-bg__canvas" aria-hidden="true" hidden>` e o conteúdo em `.sdf-bg__content`; `mountSdfField(host, { toggle, onStatus, onStats })` de `apps/lab/sdf-field.ts` liga o campo. `setEnergy(0–1)` recebe um nível externo (o áudio do #76).
- **Backends:** o mesmo campo em WGSL (WebGPU, chunk `sdf-field-gpu` baixado só com adaptador) e GLSL ES 3.0 (WebGL2), em `sdf-field-shaders.ts`. Se o dispositivo WebGPU cair, um canvas novo reabre em WebGL2. Sem GPU ou sem JavaScript fica o gradiente CSS equivalente do `.sdf-bg`.
- **Reação:** a rolagem encaixa o raio no hexágono, o ponteiro arrasta uma gota e move a luz, e o clique dá um pulso de energia. A sombra suave é marchada sobre o próprio SDF.
- **Qualidade adaptativa:** a cada 40 quadros o componente mede o tempo e troca resolução (50%, 75% ou 100%, com dpr até 1,5) e passos de marcha (12, 24 ou 40) para segurar 60 fps.
- **Movimento e economia:** botão de pausa (WCAG 2.2.2), pausa fora da viewport e com a aba oculta, e um único quadro estático com `prefers-reduced-motion`. O texto fica numa placa escura com contraste AA sobre qualquer ponto do campo. `sdf-field` está na lista de módulos proibidos no JS inicial e nunca entra na landing.

### Texto SDF e ray marching (WGSL + GLSL)

A seção `#sdf-studio` de `/lab/vfx/` (#67) desenha, num só canvas, dois usos de _signed distance fields_:

- **Texto SDF:** `scripts/sdf/text_sdf.py` lê os contornos da Friends UltraBold com `fonttools`, rasteriza "Cafeína Dev" em 8x e grava a distância até a borda em `apps/lab/media/sdf-text.png` (1024 × 256, 24 px de alcance, 0,5 na borda). O shader recorta a borda com `fwidth`, então o texto fica nítido em qualquer ampliação (até 24×), com contorno, brilho e uma fusão que faz o hexágono do símbolo crescer do centro e entalha o raio.
- **Ray marching:** uma cena curta com o prisma hexagonal do símbolo, o raio entalhado e três gotas de café fundidas com `smooth min`, sobre um chão com sombra suave e oclusão ambiente.
- **Backends:** o mesmo shader em WGSL (WebGPU, chunk `sdf-studio-gpu` baixado só com adaptador) e GLSL ES 3.0 (WebGL2), em `sdf-studio-shaders.ts`. Se o dispositivo WebGPU cair, um canvas novo reabre em WebGL2. Sem GPU ou sem JavaScript ficam os pôsteres, renderizados pelo próprio shader com `npm run sdf:posters`.
- **Controles:** modo, ampliação, fusão, giro e inclinação. No palco, setas giram a câmera (ou movem o ponto ampliado no texto), `+`/`-` ampliam e `Enter`/`Espaço` dão um pulso.
- **Qualidade adaptativa:** a cada 40 quadros o componente mede o tempo e troca resolução (50%, 75% ou 100%, dpr até 1,5) e passos de marcha (48, 80 ou 128). Quadros parados vão sempre na qualidade máxima.
- **Movimento e economia:** botão de pausa, pausa fora da viewport e com a aba oculta, e, com `prefers-reduced-motion`, quadros parados que só redesenham quando um controle muda. `sdf-studio` está na lista de módulos proibidos no JS inicial e nunca entra na landing.

### Do grão ao raio: ray marching com Blender (Three.js + TSL)

A seção `#ray-cafe` de `/lab/vfx/` mostra um café líquido sob uma redoma de vidro que passa por quatro formas: grão, cafeteira, xícara e raio. É a segunda opção de ray marching do Lab, ao lado do Texto SDF, que segue sem bibliotecas.

- **Formas do Blender, sem malha no navegador:** `scripts/blender/redoma.py` modela as quatro formas e mede a distância com sinal até cada uma numa grade de 80³ pontos. `cafe-formas.sdf` guarda os quatro campos (magia `CSDF`, resíduos de um preditor 3D, gzip) em cerca de 500 kB, e `apps/lab/ray-cafe-field.ts` abre o arquivo. No shader, os quatro campos ocupam os quatro canais de uma textura 3D: uma leitura basta para misturar qualquer par de formas.
- **Malha e raio juntos:** a base, a poça e o vidro vêm em `redoma.glb`. O café, o reflexo dele na poça e a sombra na base marcham pelo mesmo campo. O shader é escrito uma vez em TSL e vira WGSL (WebGPU) ou GLSL (WebGL2).
- **Medidas, câmera e luz:** bloco `redoma` de `creative/3d/blueprint.json`, lido pelo Blender e pela cena. O pôster sai do Cycles com a mesma câmera.
- **Controles:** forma, passagem entre formas, percurso automático e modo de ver (café, campo de distância, passos por pixel e normais). O ponteiro puxa uma gota, arrastar gira e o clique dá um pulso. No teclado, setas giram, `+`/`-` aproximam, `1`–`4` escolhem a forma, `Enter`/`Espaço` pulsam e `0` volta ao início.
- **Marca:** o raio aparece sozinho, como última forma. O logo nunca divide a cena com ele.
- **Movimento e economia:** o chunk `ray-cafe-scene`, o modelo e o campo só chegam depois do clique. A cena pausa fora da viewport, com a aba oculta e no botão. Se 40 quadros passam de 22 ms em média, ela baixa a resolução e os passos. Com `prefers-reduced-motion` o café fica parado e a troca de forma é direta.
- **Regenerar:** `npm run model:build -- --only redoma.glb` refaz só estes arquivos e mantém os outros no manifesto, com a plataforma desta rodada (e o FFmpeg, se for outro) anotada em `builtOn`.

### HTML vivo (HTML-in-Canvas + Three.js)

A rota `/lab/html-vivo/` põe um formulário HTML de verdade na tela de um computador 3D. O nome digitado sai impresso na caneca, a cor escolhida muda a caneca, a página e a luz da tela, e o botão manda um pulso que ondula a página.

- **A API:** no Chrome e no Edge 157 ou mais novos, `canvas.content = "drawable"` deixa o formulário morar dentro do `<canvas>`. O navegador entrega os pixels dele à GPU no evento `paint` e continua cuidando de foco, seleção, digitação e leitor de tela. `updateElementGeometry` diz onde ele aparece na cena, então o clique acerta o campo na tela inclinada. O nome da caneca é um segundo elemento vivo.
- **Envio próprio:** o `HTMLTexture` do Three.js 0.187 ainda usa os nomes do período de testes, que saíram do Chrome. Por isso `apps/lab/html-canvas-texture.ts` envia os pixels por conta própria, em WebGPU ou WebGL2.
- **Sem a API:** no Firefox e no Safari o formulário fica fora do canvas e controla a mesma cena, com um cartão simples na tela. Sem JavaScript, ou se a cena falhar, ficam o pôster e o formulário.
- **Modelo:** `scripts/blender/computador.py` modela o computador e o teclado, com as medidas do bloco `computador` de `creative/3d/blueprint.json`. O pôster usa a `caneca.glb` publicada e `creative/3d/html-vivo-pagina.png`, uma captura do próprio formulário em 790 × 593 px: refaça a captura se o formulário mudar. `npm run model:build -- --only computador.glb` regenera só estes arquivos.
- **Controles:** arrastar ou as setas giram, `Enter` aproxima da tela e `Esc` volta à mesa. Pelo `Tab`, a câmera se aproxima do campo em foco.
- **Economia:** o chunk `html-canvas-scene` e os modelos só chegam depois do clique, e a cena pausa fora da viewport e com a aba oculta. Com `prefers-reduced-motion`, a câmera muda de lugar sem deslizar.

### Laje em camadas (Blender + Three.js)

A rota `/lab/laje/` monta uma laje pré-moldada treliçada peça por peça: escoras, vigotas, enchimento, tela de aço e concreto. A pessoa escolhe vão, largura, altura e enchimento, e a lista de materiais acompanha.

- **Uma conta só:** `apps/lab/laje-math.ts` diz onde fica cada peça e quanto material vai. A cena e a lista usam o mesmo plano, então o que se conta na tela é o que a lista diz. As medidas ficam no bloco `laje` de `creative/3d/blueprint.json`, desenhadas na `prancha-5-laje.svg`.
- **É estimativa, não projeto:** a página diz que altura, armadura e escoramento dependem de um engenheiro responsável. Não tire esse aviso. O consumo de concreto foi conferido com a tabela de um fabricante (`scripts/laje.test.mjs`), e a sugestão de altura vem de Carvalho e Figueiredo Filho (2005). O texto atual da NBR 14859 não foi consultado.
- **Modelo:** `scripts/blender/laje.py` modela cada peça uma vez, em metros, e a cena repete com `InstancedMesh`. O concreto e a tela dependem das medidas e são desenhados em `laje-scene.ts`, com as texturas do mesmo arquivo. O `gltfpack` roda com `-noq`, para as peças continuarem em escala real. `npm run model:build -- --only laje.glb` regenera só estes arquivos.
- **Controles:** etapas, **Ver a montagem**, **Ver por dentro** (recua as camadas) e **De perto**. Arrastar gira e a pinça ou a roda (com o palco em foco) aproximam. No teclado, setas giram, `+`/`-` aproximam, `1`–`5` trocam a etapa e `0` volta ao início.
- **Economia:** a lista funciona sem a cena. O chunk `laje-scene` e o modelo só chegam depois do clique, e a cena só desenha quando algo muda. Com `prefers-reduced-motion`, cada etapa aparece pronta, sem animação. Sem JavaScript, ficam a imagem e a lista de uma laje de 4 × 3 m.

### Cafeína Studio (prévia interna)

A rota `/lab/cafeina-studio/` abre o estúdio da [milestone 16](creative/3d/cafeina-studio/studio-ondas.md) no navegador: sete câmeras, 14 peças e a luz da hora azul assada no Cycles. É interna (`internal` em `routes.json`): não entra no Lab publicado. Para ver, rode `npm run build:integration` e `APP=integration npx vite preview`.

- **Modelo:** `npm run model:build -- --only cafeina-studio` roda `scripts/blender/studio_web.py` e grava um `.glb` por ambiente e um quadro por câmera. O bake leva mais de uma hora em 4 núcleos. `--bruto <pasta>` reaproveita uma pasta já assada.
- **Câmeras, peças e ambientes** ficam em `creative/3d/cafeina-studio/web.json`. O teto do conjunto é `bundles.sceneSets`.
- **Medidas, limites e como publicar:** [CS14.md](creative/3d/cafeina-studio/CS14.md).

### Página pronta para agentes de IA (WebMCP)

A seção `#agentes` de `/lab/html-vivo/` deixa um agente de IA mexer na caneca pelos mesmos controles que a pessoa usa. O [WebMCP](https://developer.chrome.com/docs/ai/webmcp) ainda é uma proposta em teste, no Chrome a partir do 149.

- **Quatro ações:** `ver-caneca`, `personalizar-caneca` e `mostrar-em-3d` são registradas por `apps/lab/agent-tools.ts`. `preparar-pedido` é um formulário HTML com `toolname`, `tooldescription` e `toolparamdescription`: o agente preenche, e só o clique da pessoa confirma. É uma demonstração, sem venda nem envio.
- **Registro na chegada:** um agente não rola a página. Com `document.modelContext`, o módulo é baixado logo na carga. Nos outros navegadores ele espera a seção se aproximar. O 3D só é baixado quando `mostrar-em-3d` é chamada.
- **Erros:** o Chrome esconde do agente a mensagem de uma exceção. Por isso cada ação valida a entrada e devolve o motivo em `erro`.
- **Diário:** cada chamada aparece na página com quem pediu, o que pediu e o resultado, sempre como texto.
- **Demonstração:** o botão roda as mesmas funções num roteiro fixo, sem IA, em qualquer navegador.
- **Quando a proposta mudar:** o rascunho de 29/12/2026 troca `document.modelContext` por `window.toolManager`, que o Chromium 159 ainda não tem. O registro fica em `registerAll`; os eventos `toolactivated` e `toolcancel` do formulário também usam o nome atual.
- **Ligado para visitantes:** a página traz um token do [origin trial](https://developer.chrome.com/origintrials/#/register_trial/4163014905550602241), válido em `cafeina.dev.br` e nos subdomínios até 24/05/2027. Para renovar, troque o `content` da metatag `origin-trial`. Em `localhost`, use `chrome://flags/#enable-webmcp-testing`.
- **Testes:** `tests/agents.spec.ts` liga o WebMCP no Chromium e chama as ações pela API do navegador. `tests/agents-token.spec.ts` confere que o token liga tudo sem essa opção.

### Som espacial (Web Audio)

Camada sonora opcional das experiências imersivas, evolução do Sonic Lab: 0 KB de áudio, tudo sintetizado e posicionado por `PannerNode` em HRTF (`apps/lab/spatial-audio.ts`).

- **Desligado por padrão:** o `AudioContext` só nasce num gesto do usuário. A preferência e o volume ficam no `localStorage` (`cafeina-audio`) e valem em todas as rotas, mas o som só volta no primeiro gesto na página. No Safari/iOS, `navigator.audioSession.type = 'ambient'` respeita a chave de silêncio do sistema.
- **Controle:** `.audio-control` (estilo em `lab/audio-control.css`) com botão liga/desliga, volume, medidor de nível e legenda visual de cada som (por exemplo, "♪ Pulso à direita"). Fica oculto sem JavaScript.
- **Fundo SDF (`/lab/vfx/#sdf-field`):** um pad segue o ponteiro, o clique toca uma nota pentatônica no ponto tocado e o nível RMS do mix entra no `energySource` do campo.
- **Estúdio 3D (`/lab/spatial/#studio-3d`):** cada objeto toca uma nota na posição projetada pela câmera ao receber foco.
- **Movimento reduzido:** sem pad contínuo nem medidor animado, só os sons de interação. `spatial-audio` está na lista de módulos proibidos no JS inicial.

### Som contínuo (AudioWorklet)

Sintetizador contínuo do Lab (#206): textura elétrica, ressonância metálica e fluxo líquido, sem nenhum arquivo de áudio.

- **Três arquivos:** `apps/lab/flow-sound-synth.ts` é a síntese pura, testada no Node por `scripts/flow-sound.test.mjs`. `flow-sound-worklet.ts` a roda na thread de áudio. `flow-sound.ts` liga um `.audio-control` da página ao som.
- **Uso:** `mountFlowSound(control, { mix, energy, tension, hint })` devolve `rest`, `gesture`, `ramp`, `mix` e `pan`. O controle fica dentro do painel da cena, porque é o painel que precisa estar na tela. As curvas são agendadas nos `AudioParam`, no relógio do áudio, então um quadro perdido não treme o som.
- **Onde toca:** no Sonic Lab (`/lab/interaction/#sonic-lab`), pela velocidade do ponteiro ou pelos controles Energia e Tensão, com onda e espectro em tempo real; no símbolo em Rive (`#rive-mark`), pela carga; e em Do grão ao raio (`/lab/vfx/#ray-cafe`), pela fusão entre as formas.
- **Desligado por padrão:** o `AudioContext` nasce e o worklet é baixado só no clique em **Ligar som contínuo**, e a escolha não fica salva. O som é suspenso fora da tela, com a aba oculta, no botão e com `prefers-reduced-motion`, que também impede ligar. Só um controle toca por vez.
- **Sem `AudioWorklet`:** o controle avisa e fica desativado, e o resto da página segue igual. Se o download falhar, o botão permite tentar de novo.
- **Tetos:** o worklet tem limite próprio em `bundles.workers`, e `flow-sound` está na lista de módulos proibidos no JS inicial.

## Publicação

O workflow `.github/workflows/site-production.yml` tem três jobs. O `verify` roda em todo pull request e em cada push para o `main`, sem ambiente protegido: instala o Chromium do Playwright, executa `npm run doctor` (tokens, registry, TypeScript estrito, mídia, testes de scripts, builds, orçamentos e 320 px), `npm run test:e2e` (Playwright + `axe-core`) e `npm run test:vitals` (Web Vitals, uma rota por vez e em navegador limpo), e publica as referências visuais. O `visual` roda na imagem Docker do Playwright e compara as capturas com `tests/visual/`. O `deploy` roda só no push para o `main`, depois do `verify` e do `visual`, e publica na Cloudflare Pages exatamente o build verificado. A landing e o Design System saem de `npm run build:site` (o mesmo comando do `doctor` e da CI), que termina em `scripts/site-dist.mjs`: o pacote precisa ter `index.html`, `404.html` (de `src/shared/404.html`, sem ele a Pages devolve a página inicial com 200 e o cache do caminho pedido), `sitemap.xml` em XML com URLs do próprio domínio, `robots.txt` apontando para esse sitemap e os `_redirects`. O `verify` grava em `dist/site-inventory.json` os bytes e o SHA-256 de cada arquivo, e o `deploy` compara o artefato baixado com esse inventário antes de publicar. Depois do envio, `npm run domains:check` (`scripts/verify-domains.mjs`) faz GET nas duas páginas iniciais, espera que elas citem o CSS e a capa deste build antes de pedir esses arquivos, exige 404 sem cache num caminho ausente, lê o `robots.txt` e o XML de cada sitemap (HTML com 200 é recusado) e, sem seguir redirecionamentos, exige 301 com o `Location` certo em `/design-system`, `/design-system/lab/` e `/lab/`. São até 6 rodadas, com 10 s entre elas e 10 s de limite por requisição; se falhar, o job lista a URL, o esperado e o recebido:

- Landing (`cafeina-landing`) em [cafeina.dev.br](https://cafeina.dev.br)
- Design System (`cafeina-design-system`) em [design-system.cafeina.dev.br](https://design-system.cafeina.dev.br)

### Deploys independentes

| Aplicação    | Workflow                                                                     | Worker de arquivos estáticos |
| ------------ | ---------------------------------------------------------------------------- | ---------------------------- |
| Creative Lab | [creative-lab-production.yml](.github/workflows/creative-lab-production.yml) | `cafeina-creative-lab`       |
| Tech Creator | [tech-creator-production.yml](.github/workflows/tech-creator-production.yml) | `cafeina-tech-creator`       |

Alterações específicas em `apps/lab/` ou `apps/tech-creator/` publicam apenas a aplicação afetada ao entrar na `main`. Mudanças compartilhadas podem acionar mais de um fluxo. Cada workflow testa o próprio build, simula o deploy e publica o artefato verificado. Para republicar uma aplicação, execute seu workflow na `main` pelo GitHub Actions. PRs fazem apenas verificação.

Os domínios ficam no `wrangler.jsonc` de cada aplicação. O ambiente GitHub `hub-production` é o mesmo usado pela landing para obter `CLOUDFLARE_API_TOKEN`. A credencial precisa permitir o deploy de Workers e a configuração dos domínios na zona `cafeina.dev.br`. O HUB mantém seu fluxo separado.

O workflow do HUB (`hub-production.yml`) roda `npm ci`, testes e build em todo PR, sem credenciais, e só publica no push para a `main`, a partir do build verificado. Quando o PR não altera `apps/hub/`, o job conclui verde sem instalar nada. Todos os deploys usam o Wrangler fixado no `package-lock.json`.

### Releases e changelog (`release:prepare`)

A versão servida, as entregas integradas e a versão candidata são coisas diferentes (#122). `npm run release:prepare -- --version 3.1 [--candidate <sha>]` monta o rascunho em `dist/release/<versão>/` (`notes.md` e `plan.json`) e não cria tag nem release:

- **Intervalo:** do último ponto de publicação confirmado (a tag `v*` mais recente com release publicada; antes da primeira, `initial` em `release.config.json`, hoje o lançamento 2.9 em `6db1ef3`) até o SHA candidato, que precisa estar na `main`.
- **Seções:** mudanças incompatíveis, migrações, novidades e correções, pelos rótulos do PR e das issues que ele fecha (`breaking`, `migration`, `bug`), pelo prefixo `fix:`/`feat!:` e por títulos `## Migração` ou `## Mudanças incompatíveis` no corpo do PR. `overrides` em `release.config.json` corrige um PR (com `reason`). Issue fechada como não planejada, rótulos `wontfix`/`duplicate`/`invalid` e commits revertidos no intervalo ficam fora das notas, listados à parte.
- **Versão:** a candidata precisa ser a única em cada fonte (título e metatags do Design System, kickers do Engineering e de Film, peças do Creative Automation, `export-tokens.mjs`, `tokens.json`, `registry.json`, README e o artefato `visual-references-<versão>`). Qualquer divergência bloqueia o rascunho e sai em `blocked.md`, com uma prévia não publicável em `preview.md`.
- **Evidências:** link de cada PR e dos três checks obrigatórios, e a execução de produção mais recente de cada workflow no intervalo, que inclui o deploy e os testes pós-deploy. Execução falha, cancelada ou em andamento é deploy incompleto e bloqueia.
- **Idempotência:** a saída não tem data gerada; reexecutar com as mesmas entradas não muda nenhum arquivo.

O workflow `release.yml` (manual) roda a preparação com permissões só de leitura e guarda o artefato `release-<versão>`. A publicação é outro job, que só roda com `publish` marcado e depois da aprovação do ambiente `release` (configure revisor obrigatório nele): cria a tag `v<versão>` no SHA do plano e a release com as notas preparadas, e não refaz nada que já exista. `scripts/release.test.mjs` cobre a classificação, a versão divergente, o deploy incompleto, a reexecução e a publicação sem autorização.

## Real Estate Studio

Em `/lab/imaging/#real-estate-studio`, **Uma sala, dois usos** compara um ambiente fictício vazio com duas propostas de decoração por IA. O [guia do piloto](creative/real-estate/README.md) descreve os grafos do ComfyUI, as máscaras, a verificação de pixels e a preparação das imagens responsivas. O site e os testes de referência funcionam sem o ComfyUI.

Em `/lab/real-estate/`, a vertical imobiliária (#175) junta uma busca com mapa por região de Pernambuco (#170) e a ficha de um empreendimento fictício (#169). Filtros, contagem e troca de planta usam rádios e `:has()`, sem JavaScript. A maquete 3D (#171) usa as medidas da própria planta SVG (um retângulo por cômodo, em metros) para montar no Three.js as paredes cortadas na altura escolhida, com portas, janelas, porta de correr e guarda-corpo. Os 19 móveis e os três pisos vêm de `moveis.glb`, um arquivo só para as quatro plantas, modelado por `scripts/blender/moveis.py` com cor e oclusão assadas em textura; `apps/lab/estate-3d-layout.ts` diz onde cada peça fica. O chunk `estate-3d-scene` e o modelo só chegam depois do clique, dividem o `three-runtime` com as outras cenas e ficam na lista de módulos proibidos no JS inicial, junto com `estate-listing`. Os cômodos são botões HTML posicionados pela câmera: `Tab` percorre, e clique ou `Enter` separa o cômodo da maquete, com o piso e a mobília, e anuncia a área. No canvas, as setas giram e inclinam, `+`/`-` aproximam e `0` reinicia. Sem JavaScript ou sem GPU, ficam a planta e a tabela. A narrativa **Do mar à varanda** (#172) leva da praia ao apartamento em quatro cenas de um panorama SVG único: a câmera anda com a rolagem só com CSS (`animation-timeline: view()`), e com movimento reduzido ou sem suporte cada cena mostra o próprio quadro do mesmo desenho (`<use>`). O **estudo de luz** mostra o prédio fictício modelado no Blender (`scripts/blender/predio.py`, `predio.glb`), com cor e oclusão assadas e o sol em tempo real na posição calculada para a latitude do litoral sul. O piso das varandas fica amarelo só onde o sol bate direto. O prédio abre por andar: os pavimentos de cima somem do desenho, mas continuam fazendo sombra, então a luz que entra no apartamento é a do prédio inteiro. A cena (`estate-sun-scene`) chega quando a seção se aproxima e só redesenha quando a hora, a data, o andar ou o tamanho mudam. Sem GPU ou sem JavaScript ficam o pôster, renderizado no Cycles às 8h de 21 de junho com a mesma câmera, e a tabela de horários de sol por fachada, calculada com a mesma latitude e as mesmas medidas de varanda. Os geradores do catálogo, das plantas e da narrativa estão em `creative/real-estate/ficha/`.

## Vídeos no Cloudflare R2

Os vídeos do Lab ficam fora do Git, no bucket R2 `cafeina-media`, e são servidos por `https://media.cafeina.dev.br` (#194). `apps/lab/media/videos.json` registra cada um: chave, URL, bytes, SHA-256, dimensões e duração. O pôster e as legendas continuam no repositório.

**Configuração no Cloudflare:** a conta é a de `accountId` no manifesto. O bucket usa o domínio próprio `media.cafeina.dev.br` (TLS 1.2 ou mais novo), e o CORS libera `GET`, `HEAD` e `Range` para os domínios listados em `cors`. O cache imutável de `/videos/*` e `/models/*` vem de uma Response Header Transform Rule na zona `cafeina.dev.br`.

**Para publicar um vídeo novo:**

1. Gere o MP4 e o pôster com `npm run media:ingest`, com saída em `apps/lab/media/<pasta>` (teto de 2 MiB por vídeo; use `--keep-audio` se houver som). Filme com mais de 1 minuto não cabe nesse teto: codifique com `ffmpeg` em até 60 KiB por segundo e use o `media:ingest` só no pôster.
2. Acrescente a entrada em `videos.json` com `"hosted": "local"`. A chave é `videos/<id>.<12 primeiros caracteres do SHA-256>.mp4`. Confira com `npm run media:upload -- --check` e atualize a contagem em `scripts/media-r2.test.mjs`.
3. Envie com `npm run media:upload -- --only <id>`, que precisa de `CLOUDFLARE_API_TOKEN` com escrita no R2. Com o `cf` já autenticado nessa conta, a alternativa é `cf r2 objects put <chave> --bucket-name cafeina-media --content-type video/mp4 --file <arquivo>`.
4. Apague o MP4 local, mude a entrada para `"hosted": "r2"` e rode `npm run media:upload -- --verify`, que confere `Range`, tipo, cache e CORS.
5. Use a URL do manifesto no `<video>`, com `crossorigin="anonymous"` quando houver `<track>`.

Um vídeo alterado ganha hash e URL novos. Não sobrescreva uma chave publicada, porque o cache dela é imutável. O preview local não está no CORS, então vídeos com `crossorigin` só tocam nos domínios publicados; os testes do Cinema acrescentam o cabeçalho.

## Vídeos com o HyperFrames

`creative/video/` guarda os vídeos feitos em HTML, CSS e GSAP com o [HyperFrames](https://hyperframes.heygen.com). Precisa de Node 22.19 ou mais novo e do FFmpeg. A ferramenta é instalada no primeiro uso e fica fora dos sites.

```sh
npm run video -- novo <slug>       # cria o projeto a partir do modelo vertical
npm run video -- ver <slug>        # abre o editor no navegador
npm run video -- conferir <slug>   # estrutura, área livre das redes, contraste e som
npm run video -- render <slug>     # grava dist/video/<slug>.mp4
```

Os comandos copiam as fontes, os tokens, a abertura em Rive e as bibliotecas para `assets/` do projeto, que fica fora do Git, e cortam os trechos listados em `midia.json`.

O primeiro projeto é o `reel-lab` (20 s, 1080 × 1920), que apresenta o Lab. Para refazer do zero:

```sh
npm run build:creative-lab
npm run video -- gravar reel-lab   # Hero, caneca e "Do grão ao raio", quadro a quadro
npm run video -- render reel-lab
```

O `gravar` abre o build do Lab num relógio controlado, então a gravação não perde quadros. O trecho do Refil de Natal vem do original em `inputs/`, que só existe no computador do Thiago, e a trilha é sintetizada por `trilha.mjs`.

## Integridade dos lotes de mídia

Use uma pasta de saída dedicada por lote e mantenha os originais fora do Git. Instale FFmpeg e ffprobe com suporte a libwebp e libx264 para executar as verificações completas.

```sh
npm run media:ingest -- --in inputs/campanha --out public/brand/campanha --dry-run
npm run media:ingest -- --in inputs/campanha --out public/brand/campanha
```

Os dois comandos planejam os mesmos nomes, inclusive pôsteres. Se duas fontes disputarem um destino, renomeie uma delas. Para atualizar uma pasta, forneça todas as fontes do lote anterior. Para remover fontes deliberadamente, prepare o novo conjunto em outra pasta e revise as referências do site.

A CLI confere os arquivos em uma pasta temporária irmã antes de substituir o lote. Cada variante registra dimensões, bytes e SHA-256. Entradas novas também registram o hash do original e uma chave por variante que considera os parâmetros de conversão. As variantes antigas sem chave são recodificadas na primeira reexecução. O `doctor` audita os manifestos em `public/` sem precisar dos originais. Os limites vêm de `scripts/media-limits.mjs`.

Se o processo for interrompido e deixar uma pasta `.ingest-tmp`, confira se não há outra conversão ativa. Se o destino estiver ausente, recupere primeiro a subpasta `previous`. A subpasta `next` pode conter arquivos incompletos.
