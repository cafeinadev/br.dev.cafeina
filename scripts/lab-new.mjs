import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const dryRun = flags.has('--dry-run');
const skipTest = flags.has('--no-test');

function getOption(name, fallback) {
  const idx = args.indexOf(name);
  if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--')) {
    return args[idx + 1];
  }
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  return inline ? inline.slice(name.length + 1) : fallback;
}

const slug = args.find(
  (arg) =>
    !arg.startsWith('-') &&
    arg !== getOption('--title', '') &&
    arg !== getOption('--specialty', ''),
);

if (!slug || !/^[a-z][a-z0-9-]{1,28}$/.test(slug)) {
  console.error(
    'Uso: npm run lab:new -- <slug> [--title "Nome do Estúdio"] [--specialty "Especialidade"] [--dry-run] [--no-test]',
  );
  console.error(
    'O slug deve usar letras minúsculas, dígitos ou hífens (ex.: showcase, vfx, ai-studio).',
  );
  process.exit(1);
}

const humanTitle =
  getOption('--title', '') ||
  slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
const specialty = getOption('--specialty', 'Creative Lab');

const dirPath = resolve(`src/design-system/lab/${slug}`);
if (existsSync(dirPath)) {
  console.error(`Erro: a rota src/design-system/lab/${slug}/ já existe.`);
  process.exit(1);
}

const htmlContent = `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta
      name="description"
      content="${humanTitle} — rota experimental independente do Creative Lab (${specialty})."
    />
    <meta name="theme-color" content="#191b16" />
    <meta name="color-scheme" content="dark" />
    <link rel="canonical" href="https://design-system.cafeina.dev.br/lab/${slug}/" />
    <title>${humanTitle} | Cafeína Dev Design System</title>
    <link rel="icon" href="/favicon.ico" sizes="any" />
    <style>
      @import '../../experience.css';
      @import './${slug}.css';
    </style>
    <script type="module" src="./${slug}.ts"></script>
  </head>
  <body>
<!-- @include partials/experience-header-lab.html -->
    <main id="conteudo" class="experience-wrap" tabindex="-1">
      <header class="engineering-hero">
        <p class="experience-kicker">Design System 2.9 · ${specialty}</p>
        <h1>${humanTitle}<span aria-hidden="true">.</span></h1>
        <p>Descrição inicial da experiência em ${humanTitle} com carga sob demanda e fallback estático.</p>
      </header>
      <nav class="experience-index" aria-label="Navegação da rota ${humanTitle}">
        <div class="experience-index__group" role="group" aria-labelledby="${slug}-nav-hub">
          <p class="experience-index__label" id="${slug}-nav-hub">${specialty}</p>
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
          <h2 id="${slug}-title" data-vt="${slug}">${humanTitle}</h2>
          <p>Estúdio gerado pelo scaffolder interno do Creative Lab.</p>
        </div>
        <div class="experiment__panel ${slug}-stage">
          <p class="experiment__note" id="${slug}-status" role="status" aria-live="polite">
            Estúdio pronto em modo estático.
          </p>
          <button type="button" id="${slug}-action">Alternar estado</button>
        </div>
      </section>
    </main>
<!-- @include partials/studio-footer.html -->
  </body>
</html>
`;

const cssContent = `.experiment--${slug} {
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

const tsContent = `import { observeSections } from '../route-mount';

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

const vitePath = resolve('vite.config.js');
const viteSource = readFileSync(vitePath, 'utf8');
const viteMarker = "            'engineering/index.html',";
if (!viteSource.includes(viteMarker)) {
  console.error('Marcador engineering/index.html não encontrado em vite.config.js.');
  process.exit(1);
}
const updatedVite = viteSource.replace(
  viteMarker,
  `            'lab/${slug}/index.html',\n${viteMarker}`,
);

const budgetsPath = resolve('scripts/check-budgets.mjs');
const budgetsSource = readFileSync(budgetsPath, 'utf8');
// A linha de /engineering/ muda quando o orçamento é recalibrado: localize-a pelo prefixo.
const budgetsMarker = budgetsSource
  .split('\n')
  .find((line) => line.startsWith("  { page: 'engineering/index.html', route: '/engineering/',"));
if (!budgetsMarker) {
  console.error(
    'Marcador engineering em ROUTE_BUDGETS não encontrado em scripts/check-budgets.mjs.',
  );
  process.exit(1);
}
const updatedBudgets = budgetsSource.replace(
  budgetsMarker,
  `  { page: 'lab/${slug}/index.html', route: '/lab/${slug}/', maxRaw: 85_000, maxGzip: 18_000 },\n${budgetsMarker}`,
);

const sitemapPath = resolve('src/design-system/sitemap.xml');
const sitemapSource = readFileSync(sitemapPath, 'utf8');
const sitemapMarker = '  <url>\n    <loc>https://design-system.cafeina.dev.br/engineering/</loc>';
if (!sitemapSource.includes(sitemapMarker)) {
  console.error('Marcador /engineering/ não encontrado em src/design-system/sitemap.xml.');
  process.exit(1);
}
const updatedSitemap = sitemapSource.replace(
  sitemapMarker,
  `  <url>\n    <loc>https://design-system.cafeina.dev.br/lab/${slug}/</loc>\n  </url>\n${sitemapMarker}`,
);

const testPath = resolve('tests/design-system.spec.ts');
const testAddition = `
test.describe('${humanTitle} (/lab/${slug}/)', () => {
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

if (dryRun) {
  console.log(`[dry-run] Criando rota MPA /lab/${slug}/ (${humanTitle} · ${specialty}):`);
  console.log(`  - src/design-system/lab/${slug}/index.html`);
  console.log(`  - src/design-system/lab/${slug}/${slug}.css`);
  console.log(`  - src/design-system/lab/${slug}/${slug}.ts`);
  console.log(
    '  - registro em vite.config.js, scripts/check-budgets.mjs e src/design-system/sitemap.xml',
  );
  if (!skipTest) console.log('  - bloco E2E + axe-core adicionado em tests/design-system.spec.ts');
  process.exit(0);
}

mkdirSync(dirPath, { recursive: true });
writeFileSync(resolve(dirPath, 'index.html'), htmlContent);
writeFileSync(resolve(dirPath, `${slug}.css`), cssContent);
writeFileSync(resolve(dirPath, `${slug}.ts`), tsContent);
writeFileSync(vitePath, updatedVite);
writeFileSync(budgetsPath, updatedBudgets);
writeFileSync(sitemapPath, updatedSitemap);
if (!skipTest) {
  const existingTests = readFileSync(testPath, 'utf8');
  writeFileSync(testPath, `${existingTests.trimEnd()}\n${testAddition}`);
}

console.log(`✓ Rota /lab/${slug}/ criada com sucesso. Rode "npm run doctor" para validar.`);
