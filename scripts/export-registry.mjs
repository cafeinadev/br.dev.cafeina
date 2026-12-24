// registry:export — manifesto machine-readable do Design System para agentes de IA.
// Gera public/brand/registry.json e public/llms-full.txt a partir do código-fonte.
// Uso: npm run registry:export  ·  node scripts/export-registry.mjs --check (falha se desatualizado)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_PHOTO_BYTES, MAX_VIDEO_BYTES } from './media-ingest.mjs';
import { readSchema, REGISTRY_SCHEMA_VERSION, SCHEMA_PATH, validate } from './registry-schema.mjs';

import { loadRoutes } from './routes.mjs';

const SITE = loadRoutes().apps['design-system'].origin;

/** Páginas da montagem de integração (Design System + Creative Lab em /lab/), do routes.json. */
export function readEntries(root) {
  return loadRoutes(root).integration.map((route) => route.integrationEntry);
}

const read = (root, path) => readFileSync(resolve(root, path), 'utf8');

const decode = (text) =>
  text
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Limites por rota e globais, do manifesto routes.json (#116). */
export function readBudgets(root) {
  const manifest = loadRoutes(root);
  const lab = manifest.apps['creative-lab'].routes;
  const hub = lab.find((route) => route.path === '/').initialJs;
  const subroutes = lab.filter((route) => route.path !== '/' && route.initialJs);
  const { lazyModule, forbiddenInitialModules } = manifest.bundles;
  // Rotas da integração rotuladas como design-system: é a montagem servida na porta 4300.
  const label = (route) => (route.integrationPath === null ? route.app : 'design-system');
  return {
    routes: Object.fromEntries(
      manifest.integration.map((route) => [
        route.integrationEntry,
        {
          route: route.integrationPath,
          htmlCssRawBytes: route.htmlCss.rawBytes,
          htmlCssGzipBytes: route.htmlCss.gzipBytes,
        },
      ]),
    ),
    webVitals: {
      default: manifest.webVitalsCeiling,
      routes: [
        ...manifest.routes.filter((route) => route.integrationPath === null),
        ...manifest.integration,
      ].map((route) => ({
        app: label(route),
        route: route.integrationPath ?? route.path,
        ...route.webVitals,
      })),
    },
    js: {
      initialHubRawBytes: hub.rawBytes,
      initialHubGzipBytes: hub.gzipBytes,
      initialSubrouteRawBytes: Math.max(...subroutes.map((route) => route.initialJs.rawBytes)),
      lazyModuleRawBytes: lazyModule.rawBytes,
      lazyModuleGzipBytes: lazyModule.gzipBytes,
      forbiddenInitialModules: [...forbiddenInitialModules],
    },
  };
}

/** Título, descrição, URL canônica e seções de uma página HTML. */
export function readPage(root, entry) {
  const source = loadRoutes(root).integration.find(
    (route) => route.integrationEntry === entry,
  )?.file;
  if (!source) throw new Error(`Página fora do routes.json: ${entry}`);
  const html = read(root, source);
  const meta = (name) =>
    decode(html.match(new RegExp(`name="${name}"\\s+content="([^"]*)"`))?.[1] ?? '');
  const headings = new Map(
    Array.from(html.matchAll(/<h2[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h2>/g), ([, id, text]) => [
      id,
      decode(text),
    ]),
  );
  const sections = Array.from(html.matchAll(/<section\b([^>]*)>/g), ([, attrs]) => ({
    id: attrs.match(/\bid="([^"]+)"/)?.[1],
    labelledBy: attrs.match(/aria-labelledby="([^"]+)"/)?.[1],
  }))
    .filter((s) => s.id && s.labelledBy && headings.has(s.labelledBy))
    .map((s) => ({ id: s.id, title: headings.get(s.labelledBy) }));
  const path = `/${entry.replace(/index\.html$/, '')}`;
  return {
    path,
    url: `${SITE}${path}`,
    entry: source,
    title: decode(html.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').replace(
      / \| Cafeína Dev Design System$/,
      '',
    ),
    description: meta('description'),
    sections,
    html,
  };
}

const NATIVE_COMPONENTS = [
  {
    id: 'dialog',
    element: '<dialog>',
    pattern: /<dialog\b/,
    note: 'Modal nativo com showModal(), Esc e retorno de foco.',
  },
  {
    id: 'popover',
    element: '[popover]',
    pattern: /\bpopover\b(?!-)/,
    note: 'Popover API com light dismiss.',
  },
  {
    id: 'details-name',
    element: '<details name>',
    pattern: /<details\b[^>]*\bname=/,
    note: 'Acordeão exclusivo sem JavaScript.',
  },
  {
    id: 'form-validation',
    element: '<form> + :user-invalid',
    pattern: /<form\b/,
    note: 'Validação HTML nativa com :user-invalid e aria-live.',
  },
  {
    id: 'output',
    element: '<output>',
    pattern: /<output\b/,
    note: 'Resultados calculados anunciados por tecnologia assistiva.',
  },
  {
    id: 'table',
    element: '<table>',
    pattern: /<table\b/,
    note: 'Tabela semântica como alternativa acessível a gráficos.',
  },
  {
    id: 'canvas',
    element: '<canvas>',
    pattern: /<canvas\b/,
    note: 'Canvas 2D/WebGL com alternativa estática.',
  },
  {
    id: 'svg-filter',
    element: '<filter>',
    pattern: /<filter\b/,
    note: 'Filtros SVG (refração, gooey, displacement).',
  },
];

function readTypography(root) {
  const source = read(root, `apps/lab/kinetic-typography.ts`);
  const block = source.match(/EFFECT_LABELS[^{]*\{([\s\S]*?)\};/)?.[1] ?? '';
  return Array.from(block.matchAll(/'?([\w-]+)'?:\s*'([^']+)'/g), ([, id, label]) => ({
    id,
    label,
  }));
}

function readShaders(root) {
  const source = read(root, `apps/lab/vfx-studio.ts`);
  const block = source.slice(source.indexOf('const FRAG_BODIES'));
  const wgslSource = read(root, `apps/lab/vfx-wgsl.ts`);
  const wgsl = wgslSource.slice(wgslSource.indexOf('export const WGSL_BODIES'));
  return Array.from(
    block.matchAll(/^\s{2}'?([\w-]+)'?:\s*\{\s*name:\s*'([^']+)'/gm),
    ([, id, name]) => {
      const hasWgsl = new RegExp(`^  ${id}: \``, 'm').test(wgsl);
      // Backends em ordem de preferência: WebGPU (WGSL) primeiro, GLSL como fallback (#56).
      const backends = [
        ...(hasWgsl
          ? [{ language: 'WGSL', backend: 'WebGPU', source: `apps/lab/vfx-wgsl.ts` }]
          : []),
        { language: 'GLSL ES', backend: 'WebGL2/WebGL1', source: `apps/lab/vfx-studio.ts` },
      ];
      return {
        id,
        name,
        stage: 'fragment',
        route: '/lab/vfx/',
        language: 'GLSL ES (WebGL2/WebGL1)',
        languages: hasWgsl
          ? ['WGSL (WebGPU)', 'GLSL ES (WebGL2/WebGL1)']
          : ['GLSL ES (WebGL2/WebGL1)'],
        backends,
      };
    },
  )
    .concat(readComputeShaders(root))
    .concat(readSdfShaders(root))
    .concat(readSdfStudioShaders(root))
    .concat(readEstateSunShaders(root));
}

/** Insolação das varandas (#172): SDF com sombra marchada em WGSL (WebGPU) e GLSL ES 3.0 (WebGL2). */
function readEstateSunShaders(root) {
  const path = `apps/lab/estate-sun-shaders.ts`;
  if (!existsSync(resolve(root, path))) return [];
  const match = read(root, path).match(/ESTATE_SUN_SHADER = \{ id: '([\w-]+)', name: '([^']+)' \}/);
  if (!match) return [];
  return [
    {
      id: match[1],
      name: match[2],
      stage: 'fragment',
      route: '/lab/real-estate/',
      language: 'WGSL (WebGPU)',
      languages: ['WGSL (WebGPU)', 'GLSL ES 3.0 (WebGL2)'],
      backends: [
        { language: 'WGSL', backend: 'WebGPU', source: path },
        { language: 'GLSL ES', backend: 'WebGL2', source: path },
      ],
    },
  ];
}

/** Texto SDF e ray marching (#67): um shader, dois modos, em WGSL (WebGPU) e GLSL ES 3.0 (WebGL2). */
function readSdfStudioShaders(root) {
  const path = `apps/lab/sdf-studio-shaders.ts`;
  if (!existsSync(resolve(root, path))) return [];
  const match = read(root, path).match(/SDF_STUDIO_SHADER = \{ id: '([\w-]+)', name: '([^']+)' \}/);
  if (!match) return [];
  return [
    {
      id: match[1],
      name: match[2],
      stage: 'fragment',
      route: '/lab/vfx/',
      language: 'WGSL (WebGPU)',
      languages: ['WGSL (WebGPU)', 'GLSL ES 3.0 (WebGL2)'],
      backends: [
        { language: 'WGSL', backend: 'WebGPU', source: path },
        { language: 'GLSL ES', backend: 'WebGL2', source: path },
      ],
    },
  ];
}

/** Fundo SDF reativo (#75): o mesmo campo em WGSL (WebGPU) e GLSL ES 3.0 (WebGL2). */
function readSdfShaders(root) {
  const path = `apps/lab/sdf-field-shaders.ts`;
  if (!existsSync(resolve(root, path))) return [];
  const match = read(root, path).match(/SDF_SHADER = \{ id: '([\w-]+)', name: '([^']+)' \}/);
  if (!match) return [];
  return [
    {
      id: match[1],
      name: match[2],
      stage: 'fragment',
      route: '/lab/vfx/',
      language: 'WGSL (WebGPU)',
      languages: ['WGSL (WebGPU)', 'GLSL ES 3.0 (WebGL2)'],
      backends: [
        { language: 'WGSL', backend: 'WebGPU', source: path },
        { language: 'GLSL ES', backend: 'WebGL2', source: path },
      ],
    },
  ];
}

/** Compute shaders WGSL (#58): só WebGPU, com quadro estático como alternativa. */
function readComputeShaders(root) {
  const path = `apps/lab/vfx-particles-gpu.ts`;
  if (!existsSync(resolve(root, path))) return [];
  const match = read(root, path).match(/COMPUTE_SHADER = \{ id: '([\w-]+)', name: '([^']+)' \}/);
  if (!match) return [];
  return [
    {
      id: match[1],
      name: match[2],
      stage: 'compute',
      route: '/lab/vfx/',
      language: 'WGSL (WebGPU)',
      languages: ['WGSL (WebGPU)'],
      backends: [{ language: 'WGSL', backend: 'WebGPU', source: path }],
    },
  ];
}

function readArtDirections(root) {
  const source = read(root, `apps/lab/ai-matrix.ts`);
  const directions = source.slice(
    source.indexOf('export const DIRECTIONS'),
    source.indexOf('export const MODELS'),
  );
  const models = source.slice(
    source.indexOf('export const MODELS'),
    source.indexOf('const VIDEO_RATIOS'),
  );
  return {
    directions: Array.from(
      directions.matchAll(/^\s{2}(\w+): \{\s*label: '([^']+)'/gm),
      ([, id, label]) => ({ id, label }),
    ),
    models: Array.from(
      models.matchAll(/^\s{2}'?([\w-]+)'?: \{\s*label: '([^']+)',\s*kind: '(\w+)'/gm),
      ([, id, label, kind]) => ({ id, label, output: kind }),
    ),
  };
}

function readSkills(root) {
  const dir = resolve(root, '.agents/skills');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
    .map((d) => {
      const text = readFileSync(join(dir, d.name, 'SKILL.md'), 'utf8');
      const front = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
      return {
        name: front.match(/^name:\s*(.+)$/m)?.[1].trim() ?? d.name,
        description: front.match(/^description:\s*(.+)$/m)?.[1].trim() ?? '',
        path: `.agents/skills/${d.name}/SKILL.md`,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const CLI = [
  {
    script: 'lab:new',
    usage: 'npm run lab:new -- <slug> [--title] [--specialty] [--dry-run]',
    purpose: 'Cria uma rota MPA do Lab já registrada no Vite, orçamentos, sitemap e E2E.',
  },
  {
    script: 'media:ingest',
    usage: 'npm run media:ingest -- [--in inputs] [--out public/brand/ingest]',
    purpose: 'Converte mídia de IA em WebP 528/960/1344w, pôsteres e MP4 dentro dos tetos.',
  },
  {
    script: 'doctor',
    usage: 'npm run doctor [-- --skip-browser]',
    purpose:
      'Pré-voo completo: tokens, registry, TS estrito, mídia, testes de scripts, builds, orçamentos e 320 px.',
  },
  {
    script: 'registry:export',
    usage: 'npm run registry:export',
    purpose: 'Regenera public/brand/registry.json e public/llms-full.txt.',
  },
  {
    script: 'tokens:export',
    usage: 'npm run tokens:export',
    purpose: 'Exporta tokens DTCG com auditoria de contraste WCAG.',
  },
  {
    script: 'sync:design',
    usage: 'npm run sync:design',
    purpose: 'Sincroniza o frontmatter do DESIGN.md com os tokens.',
  },
  {
    script: 'budgets:check',
    usage: 'npm run budgets:check',
    purpose: 'Confere orçamentos de HTML, CSS e JS por rota no dist.',
  },
  {
    script: 'test:e2e',
    usage: 'npm run test:e2e',
    purpose: 'Playwright + axe-core em todas as rotas.',
  },
  {
    script: 'test:scripts',
    usage: 'npm run test:scripts',
    purpose: 'node:test das CLIs internas.',
  },
];

function vitalsFor(budgets, app, route) {
  const match = budgets.webVitals.routes.find((v) => v.app === app && v.route === route);
  return match ? { lcpMs: match.lcpMs, cls: match.cls, inpMs: match.inpMs } : null;
}

export function buildRegistry(root = process.cwd()) {
  const tokens = JSON.parse(read(root, 'public/brand/tokens.json'));
  const budgets = readBudgets(root);
  const entries = readEntries(root);
  const pages = entries.map((entry) => readPage(root, entry));
  const { $description, $extensions, ...tokenGroups } = tokens;
  const { version, source, format } = $extensions['br.dev.cafeina.meta'];
  const contrastAudit = $extensions['br.dev.cafeina.contrast'] ?? [];

  const routes = pages.map(({ html, ...page }, index) => ({
    ...page,
    area:
      page.path === '/'
        ? 'foundations'
        : page.path.startsWith('/lab/')
          ? 'creative-lab'
          : 'engineering',
    budget: budgets.routes[entries[index]] ?? null,
    webVitals: vitalsFor(budgets, 'design-system', page.path),
  }));

  const components = NATIVE_COMPONENTS.map(({ pattern, ...c }) => ({
    ...c,
    routes: pages.filter((p) => pattern.test(p.html)).map((p) => p.path),
  })).filter((c) => c.routes.length);

  return {
    $schema: `${SITE}/brand/registry.schema.json`,
    schemaVersion: REGISTRY_SCHEMA_VERSION,
    name: 'Cafeína Dev Design System',
    version,
    site: SITE,
    generatedBy: 'scripts/export-registry.mjs',
    tokens: {
      format,
      source,
      url: `${SITE}/brand/tokens.json`,
      contrastAudit,
      groups: tokenGroups,
    },
    routes,
    components,
    typographyTreatments: readTypography(root),
    shaders: readShaders(root),
    artDirection: readArtDirections(root),
    contracts: {
      accessibility: {
        standard: 'WCAG 2.2 AA',
        axeViolations: 0,
        minViewportPx: 320,
        horizontalOverflowPx: 0,
        fallbackFont: 'Cafeina Wide Fallback, com as larguras da Verdana',
        reducedMotion:
          'Estado final imediato; experiências do Creative Lab oferecem alternativa estática.',
        noJavaScript: 'Conteúdo base legível com JavaScript desativado.',
        keyboard: 'Todos os controles operáveis por teclado com foco visível.',
      },
      budgets: {
        js: budgets.js,
        webVitals: {
          default: budgets.webVitals.default,
          landing: vitalsFor(budgets, 'landing', '/'),
          measuredBy: 'tests/web-vitals.spec.ts (PerformanceObserver no Playwright)',
        },
      },
      media: {
        photoMaxBytes: MAX_PHOTO_BYTES,
        videoMaxBytes: MAX_VIDEO_BYTES,
        widths: [528, 960, 1344],
      },
      dependencies:
        'Zero dependências novas de produção; GSAP só no filme Luz de estúdio, sob demanda.',
    },
    cli: CLI,
    agentSkills: readSkills(root),
  };
}

const kb = (bytes) => `${Math.round(bytes / 100) / 10} kB`;
const kib = (bytes) =>
  bytes >= 1024 * 1024 ? `${bytes / (1024 * 1024)} MiB` : `${Math.round(bytes / 1024)} KiB`;

export function buildLlmsFull(registry, root = process.cwd()) {
  const base = read(root, 'public/llms.txt').trim();
  const lines = [
    base,
    '',
    `# Design System ${registry.version} — referência completa para agentes`,
    '',
  ];
  lines.push(
    `Manifesto JSON: ${registry.site}/brand/registry.json (schema ${registry.schemaVersion}: ${registry.$schema}) · Tokens DTCG: ${registry.tokens.url}`,
    '',
    '## Rotas',
  );
  for (const r of registry.routes) {
    lines.push('', `### ${r.title} (${r.path})`, `${r.url}`, r.description);
    if (r.budget)
      lines.push(
        `Orçamento HTML + CSS: ${kb(r.budget.htmlCssRawBytes)} raw / ${kb(r.budget.htmlCssGzipBytes)} gzip.`,
      );
    if (r.webVitals)
      lines.push(
        `Web Vitals de laboratório: LCP ≤ ${r.webVitals.lcpMs} ms, CLS ≤ ${r.webVitals.cls}, INP ≤ ${r.webVitals.inpMs} ms.`,
      );
    for (const s of r.sections) lines.push(`- ${s.title}: ${r.url}#${s.id}`);
  }
  lines.push('', `## Tokens CSS (${registry.tokens.source})`, '');
  const css = read(root, registry.tokens.source);
  for (const [, name, value] of css.matchAll(/^\s*(--cd-[\w-]+):\s*([^;]+);/gm)) {
    lines.push(`- ${name}: ${value.replace(/\s+/g, ' ').trim()}`);
  }
  lines.push('', 'Contraste auditado (WCAG):');
  for (const c of registry.tokens.contrastAudit)
    lines.push(`- ${c.pair}: ${c.ratio}:1 (${c.level})`);
  lines.push('');
  lines.push('## Componentes nativos', '');
  for (const c of registry.components)
    lines.push(`- ${c.element}: ${c.note} Rotas: ${c.routes.join(', ')}.`);
  lines.push('', '## Tratamentos tipográficos (Kinetic Typography)', '');
  for (const t of registry.typographyTreatments) lines.push(`- ${t.label} (${t.id})`);
  lines.push('', '## Shaders WGSL e GLSL (VFX Bench e compute)', '');
  for (const s of registry.shaders) {
    const chain = s.backends.map((b) => `${b.language} (${b.backend})`).join(' → ');
    lines.push(`- ${s.name} (${s.id}, ${s.stage}, ${s.route}): ${chain}`);
  }
  lines.push('', '## Direções de arte e modelos de IA (AI Studio)', '');
  for (const d of registry.artDirection.directions) lines.push(`- Direção: ${d.label}`);
  for (const m of registry.artDirection.models) lines.push(`- Modelo: ${m.label} (${m.output})`);
  const a = registry.contracts.accessibility;
  const js = registry.contracts.budgets.js;
  lines.push(
    '',
    '## Contratos',
    '',
    `- Acessibilidade: ${a.standard}, ${a.axeViolations} violações axe, ${a.horizontalOverflowPx} px de overflow em ${a.minViewportPx} px (fonte ${a.fallbackFont}). ${a.reducedMotion} ${a.noJavaScript} ${a.keyboard}`,
    `- JS inicial do Hub: ${kb(js.initialHubRawBytes)} raw / ${kb(js.initialHubGzipBytes)} gzip; sub-rotas: ${kb(js.initialSubrouteRawBytes)}; módulos sob demanda: ${kb(js.lazyModuleRawBytes)} raw / ${kb(js.lazyModuleGzipBytes)} gzip.`,
    `- Web Vitals de laboratório: padrão LCP ≤ ${registry.contracts.budgets.webVitals.default.lcpMs} ms, CLS ≤ ${registry.contracts.budgets.webVitals.default.cls}, INP ≤ ${registry.contracts.budgets.webVitals.default.inpMs} ms em toda rota e na landing, medidos por ${registry.contracts.budgets.webVitals.measuredBy}.`,
    `- Mídia: fotos até ${kib(registry.contracts.media.photoMaxBytes)}, vídeos até ${kib(registry.contracts.media.videoMaxBytes)}, larguras ${registry.contracts.media.widths.join(', ')}w.`,
    `- ${registry.contracts.dependencies}`,
    '',
    '## CLIs',
    '',
  );
  for (const c of registry.cli) lines.push(`- \`${c.usage}\`: ${c.purpose}`);
  lines.push('', '## Skills de agente (.agents/skills/)', '');
  for (const s of registry.agentSkills) lines.push(`- ${s.name}: ${s.description}`);
  return `${lines.join('\n')}\n`;
}

export function render(root = process.cwd()) {
  const registry = buildRegistry(root);
  const errors = validate(readSchema(root), registry);
  if (errors.length) {
    throw new Error(`registry.json não segue ${SCHEMA_PATH}:\n- ${errors.join('\n- ')}`);
  }
  return {
    'public/brand/registry.json': `${JSON.stringify(registry, null, 2)}\n`,
    'public/llms-full.txt': buildLlmsFull(registry, root),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const outputs = render();
  if (process.argv.includes('--check')) {
    const stale = Object.entries(outputs).filter(
      ([path, content]) => !existsSync(path) || readFileSync(path, 'utf8') !== content,
    );
    if (stale.length) {
      console.error(
        `Desatualizado: ${stale.map(([p]) => p).join(', ')}. Rode npm run registry:export.`,
      );
      process.exit(1);
    }
    console.log('✓ registry.json e llms-full.txt sincronizados com o código.');
  } else {
    for (const [path, content] of Object.entries(outputs)) writeFileSync(path, content);
    console.log(`✓ ${Object.keys(outputs).join(' e ')} atualizados.`);
  }
}
