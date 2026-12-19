// lab:new — cria uma rota do Creative Lab que já passa na validação integrada (#27, #117).
//
//   npm run lab:new -- <slug> [--title "Nome"] [--specialty "Especialidade"] [--dry-run] [--no-test]
//                             [--no-derived]
//
// A rota é registrada uma única vez, no routes.json, com limites completos (HTML + CSS, JS inicial
// e Web Vitals). De lá saem sitemap, entradas do Vite e orçamentos. Em seguida o comando atualiza
// os derivados que dependem dela: registry, SPEC, metatags e capa OG da rota e as listas e a tabela
// de Web Vitals do Engineering. Tudo é conferido antes de gravar: um slug inválido, reservado ou
// repetido é recusado sem tocar em nenhum arquivo, e o --dry-run lista o plano sem gravar nada.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { format, resolveConfig } from 'prettier';
import { MANIFEST, validateManifest } from './routes.mjs';

export const SLUG_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
// Pastas de apps/lab que não são rotas (htmlRoutes as ignora) e nomes que colidiriam com o build.
export const RESERVED_SLUGS = ['assets', 'brand', 'media', 'partials', 'node_modules', 'lab'];
export const DEFAULT_LIMITS = {
  htmlCss: { rawBytes: 85_000, gzipBytes: 18_000 },
  initialJs: { rawBytes: 5_000 },
};

const escapeHtml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function titleOf(slug) {
  return slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Motivos para recusar o slug; vazio quando a rota pode ser criada. */
export function slugErrors(root, slug) {
  if (!slug) return ['informe o slug da rota'];
  if (slug.length < 2 || slug.length > 29 || !SLUG_PATTERN.test(slug))
    return [
      `slug inválido "${slug}": use de 2 a 29 letras minúsculas, dígitos e hífens, começando por letra`,
    ];
  if (RESERVED_SLUGS.includes(slug)) return [`"${slug}" é um nome reservado de apps/lab/`];
  const errors = [];
  if (existsSync(resolve(root, 'apps/lab', slug))) errors.push(`apps/lab/${slug}/ já existe`);
  const manifest = JSON.parse(readFileSync(resolve(root, MANIFEST), 'utf8'));
  if (manifest.apps['creative-lab'].routes.some((route) => route.path === `/${slug}/`))
    errors.push(`/${slug}/ já está em ${MANIFEST}`);
  return errors;
}

function htmlTemplate({ slug, title, specialty, description }) {
  const t = escapeHtml(title);
  const s = escapeHtml(specialty);
  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta
      name="description"
      content="${escapeHtml(description)}"
    />
    <meta name="theme-color" content="#191b16" />
    <meta name="color-scheme" content="dark" />
    <link rel="canonical" href="https://design-system.cafeina.dev.br/lab/${slug}/" />
    <title>${t} | Cafeína Dev Design System</title>
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <style>
      @import '../../../src/shared/experience.css';
      @import './${slug}.css';
    </style>
    <script type="module" src="./${slug}.ts"></script>
  </head>
  <body>
<!-- @include partials/experience-header-lab.html -->
    <main id="conteudo" class="experience-wrap" tabindex="-1">
      <header class="engineering-hero">
        <p class="experience-kicker">Creative Lab · ${s}</p>
        <h1>${t}<span aria-hidden="true">.</span></h1>
        <p>Descrição inicial da experiência em ${t} com carga sob demanda e fallback estático.</p>
      </header>
      <nav class="experience-index" aria-label="Navegação da rota ${t}">
        <div class="experience-index__group" role="group" aria-labelledby="${slug}-nav-hub">
          <p class="experience-index__label" id="${slug}-nav-hub">${s}</p>
          <div class="experience-index__links">
            <a href="/lab/">← Todos os estúdios (/lab/)</a>
            <a href="/engineering/#orcamentos">Orçamentos de rota</a>
          </div>
        </div>
      </nav>
      <noscript>
        <p>O conteúdo base permanece acessível sem JavaScript. Ative-o para os controles interativos.</p>
      </noscript>

      <section class="experiment experiment--${slug}" id="${slug}" aria-labelledby="${slug}-title">
        <div class="experiment__intro">
          <h2 id="${slug}-title" data-vt="${slug}">${t}</h2>
          <p>Estúdio gerado pelo scaffolder interno do Creative Lab.</p>
        </div>
        <div class="experiment__panel ${slug}-stage">
          <p class="experiment__note" id="${slug}-status" role="status" aria-live="polite">
            Estúdio pronto em modo estático.
          </p>
          <button type="button" id="${slug}-action" aria-pressed="false">Alternar estado</button>
        </div>
      </section>
    </main>
<!-- @include partials/studio-footer.html -->
  </body>
</html>
`;
}

const cssTemplate = (slug) => `.experiment--${slug} {
  grid-template-columns: minmax(0, 1fr);
  gap: var(--cd-space-24);
}

.${slug}-stage {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--cd-space-16);
}

@media (prefers-reduced-motion: reduce) {
  .${slug}-stage * {
    transition: none !important;
  }
}
`;

const tsTemplate = (slug) => `import { observeSections } from '../route-mount';

observeSections({
  '${slug}': async (section) => {
    const status = section.querySelector<HTMLElement>('#${slug}-status');
    const action = section.querySelector<HTMLButtonElement>('#${slug}-action');
    let active = false;

    action?.addEventListener('click', () => {
      active = !active;
      action.setAttribute('aria-pressed', String(active));
      if (status) {
        status.textContent = active ? 'Modo interativo ativo.' : 'Estúdio em repouso.';
      }
    });
  },
});
`;

const testTemplate = (slug, title) => `
test.describe(${JSON.stringify(`${title} (/lab/${slug}/)`)}, () => {
  test('renders cleanly across viewports with zero axe-core violations', async ({ page }) => {
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/lab/${slug}/');
      await expect(page.locator('#${slug}')).toBeVisible();
      await assertNoHorizontalOverflow(page);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
  });
});
`;

/**
 * Plano completo da rota: arquivos a gravar (caminho relativo e conteúdo) ou os erros que impedem
 * a criação. Não grava nada.
 */
export async function planRoute(root, { slug, title, specialty = 'Creative Lab', test = true }) {
  const errors = slugErrors(root, slug);
  if (errors.length) return { errors, writes: [] };
  const name = title || titleOf(slug);
  const description = `${name} — rota experimental independente do Creative Lab (${specialty}).`;

  const manifestPath = resolve(root, MANIFEST);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.apps['creative-lab'].routes.push({
    path: `/${slug}/`,
    htmlCss: { ...DEFAULT_LIMITS.htmlCss },
    initialJs: { ...DEFAULT_LIMITS.initialJs },
    webVitals: { ...manifest.webVitalsCeiling },
  });
  const manifestErrors = validateManifest(manifest);
  if (manifestErrors.length)
    return { errors: manifestErrors.map((e) => `${MANIFEST} ficaria inválido: ${e}`), writes: [] };

  const writes = [
    {
      path: `apps/lab/${slug}/index.html`,
      content: htmlTemplate({ slug, title: name, specialty, description }),
    },
    { path: `apps/lab/${slug}/${slug}.css`, content: cssTemplate(slug) },
    { path: `apps/lab/${slug}/${slug}.ts`, content: tsTemplate(slug) },
    {
      path: MANIFEST,
      content: await format(JSON.stringify(manifest, null, 2), {
        ...(await resolveConfig(manifestPath)),
        filepath: manifestPath,
      }),
    },
  ];
  if (test) {
    const testPath = 'tests/design-system.spec.ts';
    const existing = readFileSync(resolve(root, testPath), 'utf8');
    writes.push({ path: testPath, content: `${existing.trimEnd()}\n${testTemplate(slug, name)}` });
  }
  return { errors: [], writes, title: name, specialty };
}

/** Derivados atualizados depois do registro, na ordem em que dependem uns dos outros. */
export const derivedSteps = (slug) => [
  { label: 'registry.json e llms-full.txt', args: ['scripts/export-registry.mjs'] },
  { label: 'números do SPEC.md', args: ['scripts/spec-export.mjs'] },
  {
    label: 'metatags e capa OG da rota',
    args: ['scripts/og-export.mjs', '--route', `/lab/${slug}/`],
  },
  { label: 'listas de rotas do Engineering', args: ['scripts/engineering-routes.mjs'] },
  {
    label: 'linha da rota na tabela de Web Vitals (sem medição)',
    args: ['scripts/web-vitals-report.mjs', '--add-pending'],
  },
];

/** O que continua sendo curadoria humana depois do comando. */
export const curationSteps = (slug) => [
  `Escreva o conteúdo real de apps/lab/${slug}/ (título, descrição, seções) e rode de novo npm run registry:export e npm run og:export -- --route /lab/${slug}/.`,
  'Revise a capa OG gerada em public/brand/og/ antes de aceitar.',
  'Integre a rota ao Lab: card no hub, navegação por especialidade e Command Palette (skill cafeina-studio-scaffold).',
  'Gere as baselines visuais com npm run visual:update (Docker) e revise as novas PNGs antes do commit.',
  'Rode o E2E e npm run vitals:report -- --write para trocar o "—" da tabela de Web Vitals pela medição.',
  'Feche com npm run doctor.',
];

function option(args, name, fallback) {
  const index = args.indexOf(name);
  if (index !== -1 && args[index + 1] && !args[index + 1].startsWith('--')) return args[index + 1];
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : fallback;
}

async function main(args) {
  const values = new Set([option(args, '--title', ''), option(args, '--specialty', '')]);
  const slug = args.find((arg) => !arg.startsWith('-') && !values.has(arg));
  const dryRun = args.includes('--dry-run');
  const root = process.cwd();
  const plan = await planRoute(root, {
    slug,
    title: option(args, '--title', ''),
    specialty: option(args, '--specialty', 'Creative Lab'),
    test: !args.includes('--no-test'),
  });
  if (plan.errors.length) {
    console.error(
      `✗ Rota não criada (nenhum arquivo foi alterado):\n  - ${plan.errors.join('\n  - ')}`,
    );
    console.error(
      'Uso: npm run lab:new -- <slug> [--title "Nome do Estúdio"] [--specialty "Especialidade"] [--dry-run] [--no-test] [--no-derived]',
    );
    process.exit(1);
  }

  const steps = args.includes('--no-derived') ? [] : derivedSteps(slug);
  const prefix = dryRun ? '[dry-run] ' : '';
  console.log(`${prefix}Rota /lab/${slug}/ (${plan.title} · ${plan.specialty}):`);
  for (const write of plan.writes)
    console.log(`  - ${existsSync(resolve(root, write.path)) ? 'atualiza' : 'cria'} ${write.path}`);
  for (const step of steps) console.log(`  - gera ${step.label} (node ${step.args.join(' ')})`);
  if (dryRun) return;

  for (const write of plan.writes) {
    mkdirSync(dirname(resolve(root, write.path)), { recursive: true });
    writeFileSync(resolve(root, write.path), write.content);
  }
  for (const [index, step] of steps.entries()) {
    try {
      execFileSync(process.execPath, step.args, { cwd: root, stdio: 'inherit' });
    } catch {
      console.error(
        `✗ Falhou: ${step.label}. A rota já foi registrada; rode os passos que faltam:\n${steps
          .slice(index)
          .map((s) => `  node ${s.args.join(' ')}`)
          .join('\n')}`,
      );
      process.exit(1);
    }
  }
  console.log(`✓ Rota /lab/${slug}/ criada e registrada. Curadoria que fica com você:`);
  curationSteps(slug).forEach((step, index) => console.log(`  ${index + 1}. ${step}`));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  await main(process.argv.slice(2));
