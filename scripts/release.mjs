#!/usr/bin/env node
/**
 * Releases e changelog a partir das entregas verificadas (#122).
 *
 *   npm run release:prepare -- --version 3.1 [--candidate <sha>] [--out dist/release]
 *     Simulação: só lê o Git e a API do GitHub. Monta o rascunho das notas do último ponto de
 *     publicação confirmado até o SHA candidato, sem criar tag nem release.
 *
 *   node scripts/release.mjs publish --plan dist/release/3.1/plan.json --candidate <sha>
 *     Publicação: só no job "publish" do workflow release.yml, depois da aprovação do ambiente
 *     `release`. Cria a tag v<versão> e a release a partir do plano já preparado.
 *
 * Três versões diferentes:
 *   - servida: a que o Design System responde no ar (registry.json do domínio);
 *   - último ponto confirmado: a tag v* mais recente com release publicada (ou `initial` em
 *     release.config.json, antes da primeira tag);
 *   - candidata: a versão pedida, que precisa estar escrita igual em documentação, páginas,
 *     registry, tokens e nomes de artefatos (VERSION_SOURCES) antes do rascunho.
 *
 * O rascunho só sai quando:
 *   - a versão candidata bate em todas as fontes;
 *   - o candidato está na main e cada workflow de produção que rodou no intervalo terminou com
 *     sucesso na execução mais recente (deploy e testes pós-deploy). Execução falha, cancelada ou
 *     em andamento é "deploy incompleto".
 *
 * Saída determinística (nada de data ou hora geradas aqui): reexecutar com as mesmas entradas
 * produz os mesmos bytes e não muda arquivo nenhum.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO = 'cafeinadev/br.dev.cafeina';
export const CONFIG_FILE = 'release.config.json';

/** Ordem das seções nas notas. */
export const CATEGORIES = [
  { id: 'breaking', title: 'Mudanças incompatíveis' },
  { id: 'migration', title: 'Migrações' },
  { id: 'feature', title: 'Novidades' },
  { id: 'fix', title: 'Correções' },
];
const CATEGORY_IDS = CATEGORIES.map((c) => c.id);

/** Rótulos que tiram um item das notas (cancelado, duplicado, inválido). */
const CANCELLED_LABELS = new Set(['wontfix', 'duplicate', 'invalid']);

/**
 * Onde a versão aparece. Cada fonte devolve as versões encontradas; a candidata precisa ser a
 * única em todas.
 */
export const VERSION_SOURCES = [
  {
    label: 'Título da página inicial do Design System',
    file: 'apps/design-system/index.html',
    pattern: /<h1>Design System (\d+\.\d+(?:\.\d+)?)<\/h1>/g,
  },
  {
    label: 'Metatags do Design System (title, og:title, twitter:title)',
    file: 'apps/design-system/index.html',
    pattern: /Design System (\d+\.\d+(?:\.\d+)?) \| Cafeína Dev/g,
  },
  {
    label: 'Kicker do Engineering',
    file: 'apps/design-system/engineering/index.html',
    pattern: /experience-kicker">Design System (\d+\.\d+(?:\.\d+)?)</g,
  },
  {
    label: 'Kicker de Film',
    file: 'apps/lab/film/index.html',
    pattern: /experience-kicker">Design System (\d+\.\d+(?:\.\d+)?)/g,
  },
  {
    label: 'Peças do Creative Automation',
    file: 'apps/lab/automation-studio.ts',
    pattern: /DS_VERSION = '(\d+\.\d+(?:\.\d+)?)'/g,
  },
  {
    label: 'Página do Creative Automation (peça inicial e preset)',
    file: 'apps/lab/automation/index.html',
    pattern: /\b(?:DS|DESIGN SYSTEM) (\d+\.\d+(?:\.\d+)?)/g,
  },
  {
    label: 'Fonte dos tokens (scripts/export-tokens.mjs)',
    file: 'scripts/export-tokens.mjs',
    pattern: /version: '(\d+\.\d+(?:\.\d+)?)'/g,
  },
  {
    label: 'tokens.json ($extensions br.dev.cafeina.meta)',
    file: 'public/brand/tokens.json',
    json: (data) => [data?.$extensions?.['br.dev.cafeina.meta']?.version],
  },
  {
    label: 'registry.json (version)',
    file: 'public/brand/registry.json',
    json: (data) => [data?.version],
  },
  {
    label: 'README (versão do Design System)',
    file: 'README.md',
    pattern: /O Design System \(versão (\d+\.\d+(?:\.\d+)?)\)/g,
  },
  {
    label: 'Artefato de referências visuais da CI',
    file: '.github/workflows/site-production.yml',
    pattern: /name: visual-references-(\d+\.\d+(?:\.\d+)?)/g,
  },
];

export function readVersions(root) {
  return VERSION_SOURCES.map((source) => {
    const path = join(root, source.file);
    if (!existsSync(path)) return { ...source, found: [] };
    const text = readFileSync(path, 'utf8');
    const found = source.json
      ? source.json(JSON.parse(text)).filter(Boolean)
      : [...text.matchAll(source.pattern)].map((match) => match[1]);
    return { label: source.label, file: source.file, found: [...new Set(found)] };
  });
}

/** Fontes em que a versão candidata não é a única encontrada (ou nem aparece). */
export function versionDivergences(versions, candidate) {
  return versions
    .filter(({ found }) => found.length !== 1 || found[0] !== candidate)
    .map(({ label, file, found }) => ({
      label,
      file,
      found,
      problem: found.length ? `encontrado ${found.join(', ')}` : 'versão não encontrada',
    }));
}

// ---------- Git ----------

export function gitRunner(root) {
  return (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
}

/** Commits do intervalo na ordem da main (mais antigo primeiro), com PR e issues citados. */
export function parseCommits(log) {
  return log
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha, ...rest] = line.split('\t');
      const subject = rest.join('\t');
      const refs = [...subject.matchAll(/\(#(\d+)\)/g)].map((m) => Number(m[1]));
      const pr = refs.at(-1) ?? null;
      return { sha, subject, pr, issues: refs.slice(0, -1) };
    })
    .reverse();
}

/** Commits revertidos dentro do intervalo: tanto o original quanto o revert saem das notas. */
export function revertedShas(git, commits) {
  const out = new Set();
  for (const commit of commits) {
    if (!/^Revert "/.test(commit.subject)) continue;
    const body = git('log', '-1', '--format=%B', commit.sha);
    const target = body.match(/This reverts commit ([0-9a-f]{7,40})/)?.[1];
    if (!target) continue;
    const original = commits.find((c) => c.sha.startsWith(target) || target.startsWith(c.sha));
    if (original) out.add(original.sha);
    out.add(commit.sha);
  }
  return out;
}

const semver = (tag) =>
  tag
    .replace(/^v/, '')
    .split('.')
    .map((n) => Number(n) || 0);
const compareVersions = (a, b) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  }
  return 0;
};

/**
 * Último ponto de publicação confirmado: a tag v* com release publicada (não rascunho) mais
 * recente entre as que são ancestrais do candidato. Sem nenhuma, vale `initial` do config.
 */
export function lastPublication({ git, releases, config, candidate }) {
  const published = releases
    .filter((r) => !r.draft && !r.prerelease && /^v\d/.test(r.tag))
    .sort((a, b) => compareVersions(b.tag, a.tag));
  for (const release of published) {
    let sha;
    try {
      sha = git('rev-list', '-n', '1', release.tag);
    } catch {
      continue;
    }
    if (isAncestor(git, sha, candidate))
      return { version: release.tag.replace(/^v/, ''), sha, source: `release ${release.tag}` };
  }
  if (!config.initial?.sha)
    throw new Error(`${CONFIG_FILE} precisa de initial.version e initial.sha.`);
  return {
    version: config.initial.version,
    sha: git('rev-parse', config.initial.sha),
    source: `${CONFIG_FILE} (initial)`,
    evidence: config.initial.evidence ?? null,
  };
}

function isAncestor(git, a, b) {
  try {
    git('merge-base', '--is-ancestor', a, b);
    return true;
  } catch {
    return false;
  }
}

// ---------- Classificação ----------

const labelsOf = (item) => (item?.labels ?? []).map((l) => (typeof l === 'string' ? l : l.name));

/** Issues que o PR fecha ("Closes #N", "Fecha #N", "Fecha a #N") e as citadas no título. */
export function linkedIssues(commit, pr) {
  const body = pr?.body ?? '';
  const closing = [
    ...body.matchAll(/\b(?:closes|fixes|resolves|fecha(?: a)?|corrige(?: a)?)\s+#(\d+)/gi),
  ].map((m) => Number(m[1]));
  return [...new Set([...commit.issues, ...closing])]
    .filter((n) => n !== commit.pr)
    .sort((a, b) => a - b);
}

/**
 * Categoria de um item. Ordem: override do config, cancelado, incompatível, migração, correção,
 * novidade. Rótulos valem no PR e nas issues ligadas.
 */
export function classify({ commit, pr, issues, override }) {
  if (override?.exclude)
    return { category: 'excluded', reason: override.reason ?? 'excluído no config' };
  const cancelled = issues.find(
    (issue) =>
      issue.state_reason === 'not_planned' ||
      labelsOf(issue).some((label) => CANCELLED_LABELS.has(label)),
  );
  if (
    cancelled &&
    issues.every((issue) => issue === cancelled || issue.state_reason === 'not_planned')
  )
    return { category: 'excluded', reason: `issue #${cancelled.number} cancelada` };
  if (labelsOf(pr).some((label) => CANCELLED_LABELS.has(label)))
    return { category: 'excluded', reason: 'PR marcado como cancelado' };
  if (override?.category) {
    if (!CATEGORY_IDS.includes(override.category))
      throw new Error(`Categoria desconhecida no config: ${override.category}`);
    return { category: override.category, reason: override.reason ?? 'definido no config' };
  }
  const labels = new Set([labelsOf(pr), ...issues.map(labelsOf)].flat());
  const body = pr?.body ?? '';
  if (
    labels.has('breaking') ||
    /^\w+(\(.+\))?!:/.test(commit.subject) ||
    /^#+\s*(mudanças? incompatíve|breaking)/im.test(body)
  )
    return { category: 'breaking', reason: 'mudança incompatível' };
  if (labels.has('migration') || /^#+\s*migra/im.test(body))
    return { category: 'migration', reason: 'traz migração' };
  if (labels.has('bug') || /^fix(\(.+\))?:/.test(commit.subject))
    return { category: 'fix', reason: labels.has('bug') ? 'rótulo bug' : 'prefixo fix' };
  return { category: 'feature', reason: 'entrega' };
}

// ---------- Deploys ----------

/** Workflows que publicam (nome do arquivo → nome legível). */
export const PRODUCTION_WORKFLOWS = {
  'site-production.yml': 'Landing e Design System',
  'creative-lab-production.yml': 'Creative Lab',
  'tech-creator-production.yml': 'Tech Creator',
  'hub-production.yml': 'Cafeína HUB',
};

/**
 * Para cada workflow de produção, a execução de push mais recente entre os commits do intervalo
 * é a que está no ar. Ela precisa ter terminado com sucesso (deploy e verificação pós-deploy
 * fazem parte do mesmo job). Workflow sem execução no intervalo não tinha o que publicar.
 */
export function deployStatus(runs, commits) {
  const order = new Map(commits.map((commit, index) => [commit.sha, index]));
  const results = [];
  for (const [file, name] of Object.entries(PRODUCTION_WORKFLOWS)) {
    const own = runs
      .filter((run) => run.workflow === file && order.has(run.sha))
      .sort((a, b) => order.get(b.sha) - order.get(a.sha) || b.attempt - a.attempt || b.id - a.id);
    if (!own.length) {
      results.push({ workflow: file, name, state: 'not-triggered' });
      continue;
    }
    const latest = own[0];
    const ok = latest.status === 'completed' && latest.conclusion === 'success';
    results.push({
      workflow: file,
      name,
      state: ok ? 'deployed' : 'incomplete',
      run: latest,
      problem: ok
        ? null
        : latest.status !== 'completed'
          ? `execução ${latest.id} ainda ${latest.status}`
          : `execução ${latest.id} terminou com ${latest.conclusion}`,
    });
  }
  return results;
}

// ---------- Provedor (somente leitura) ----------

/** Lê a API do GitHub pelo `gh api` (REST). Nenhum método escreve. */
export function githubProvider(repo = REPO, run = ghApi) {
  const page = (path) => JSON.parse(run(['api', path]));
  return {
    releases: () =>
      page(`repos/${repo}/releases?per_page=100`).map((r) => ({
        tag: r.tag_name,
        draft: r.draft,
        prerelease: r.prerelease,
      })),
    pull: (n) => {
      try {
        return page(`repos/${repo}/pulls/${n}`);
      } catch {
        return null;
      }
    },
    issue: (n) => {
      try {
        const issue = page(`repos/${repo}/issues/${n}`);
        return issue.pull_request ? null : issue;
      } catch {
        return null;
      }
    },
    checkRuns: (sha) =>
      page(`repos/${repo}/commits/${sha}/check-runs?per_page=100`).check_runs.map((c) => ({
        name: c.name,
        conclusion: c.conclusion,
        url: c.html_url,
      })),
    pushRuns: (shas) => {
      const wanted = new Set(shas);
      const out = [];
      for (const file of Object.keys(PRODUCTION_WORKFLOWS)) {
        for (let p = 1; p <= 5; p += 1) {
          const { workflow_runs: runs } = page(
            `repos/${repo}/actions/workflows/${file}/runs?branch=main&event=push&per_page=100&page=${p}`,
          );
          for (const r of runs)
            if (wanted.has(r.head_sha))
              out.push({
                workflow: file,
                id: r.id,
                attempt: r.run_attempt ?? 1,
                sha: r.head_sha,
                status: r.status,
                conclusion: r.conclusion,
                url: r.html_url,
              });
          if (runs.length < 100) break;
        }
      }
      return out;
    },
    served: async (url) => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
        if (!response.ok) return { url, version: null, error: `HTTP ${response.status}` };
        return { url, version: (await response.json()).version ?? null };
      } catch (error) {
        return { url, version: null, error: error.message };
      }
    },
  };
}

function ghApi(args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// ---------- Preparação ----------

export const REQUIRED_CHECKS = [
  'Verify (doctor, budgets & E2E)',
  'Visual diff (390/1440 px)',
  'HUB verify (npm ci, test & build)',
];

export async function prepare({ root, provider, version, candidate, git = gitRunner(root) }) {
  const config = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
  const head = git('rev-parse', candidate);
  const problems = [];

  // 1. Versão candidata escrita igual em todas as fontes do candidato.
  const versions = readVersions(root);
  const divergences = versionDivergences(versions, version);
  for (const d of divergences) problems.push(`versão: ${d.label} (${d.file}): ${d.problem}`);

  // 2. Candidato na main e último ponto confirmado.
  const mainRef = config.mainRef ?? 'origin/main';
  if (!isAncestor(git, head, git('rev-parse', mainRef)))
    problems.push(`candidato ${head.slice(0, 7)} não está em ${mainRef}`);
  const since = lastPublication({ git, releases: provider.releases(), config, candidate: head });
  if (compareVersions(version, since.version) <= 0)
    problems.push(`versão ${version} não é maior que a última publicada (${since.version})`);

  // 3. Entregas do intervalo.
  const commits = parseCommits(
    git('log', '--first-parent', '--format=%H\t%s', `${since.sha}..${head}`),
  );
  const reverted = revertedShas(git, commits);
  const items = [];
  for (const commit of commits) {
    if (reverted.has(commit.sha)) {
      items.push({ ...commitInfo(commit), category: 'excluded', reason: 'revertido no intervalo' });
      continue;
    }
    const pr = commit.pr ? provider.pull(commit.pr) : null;
    const issueNumbers = linkedIssues(commit, pr);
    const issues = issueNumbers.map((n) => provider.issue(n)).filter(Boolean);
    const { category, reason } = classify({
      commit,
      pr,
      issues,
      override: config.overrides?.[String(commit.pr)],
    });
    const checks = pr?.head?.sha ? provider.checkRuns(pr.head.sha) : [];
    items.push({
      ...commitInfo(commit),
      title: displayTitle(pr?.title ?? commit.subject.replace(/\s*\(#\d+\)\s*$/, '')),
      url: pr?.html_url ?? null,
      issues: issues.map((i) => ({ number: i.number, title: i.title, url: i.html_url })),
      category,
      reason,
      checks: REQUIRED_CHECKS.map((name) => {
        const run = checks.find((c) => c.name === name);
        return { name, conclusion: run?.conclusion ?? null, url: run?.url ?? null };
      }),
      migration: config.overrides?.[String(commit.pr)]?.migration ?? null,
    });
  }

  // 4. Deploys do intervalo e testes pós-deploy.
  const deploys = deployStatus(provider.pushRuns(commits.map((c) => c.sha)), commits);
  for (const d of deploys.filter((d) => d.state === 'incomplete'))
    problems.push(`deploy incompleto: ${d.name}: ${d.problem}`);

  // 5. Versão servida (só informa: o domínio responde o último deploy, não a release).
  const served = await provider.served(config.servedVersionUrl);
  const warnings = [];
  if (!served.version)
    warnings.push(`versão servida não verificada (${served.error ?? 'sem resposta'})`);
  else if (served.version !== since.version && served.version !== version)
    warnings.push(
      `o domínio serve ${served.version}, diferente do último ponto (${since.version}) e da candidata (${version})`,
    );

  return {
    plan: {
      repo: config.repo ?? REPO,
      version,
      tag: `v${version}`,
      candidate: head,
      since,
      served,
      versions,
      divergences,
      deploys,
      items,
      warnings,
      problems,
    },
  };
}

/** Tira o prefixo convencional ("feat(lab): ") e põe a primeira letra em maiúscula. */
export function displayTitle(title) {
  const bare = title.replace(/^\w+(\([^)]*\))?!?:\s*/, '');
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

const commitInfo = (commit) => ({ sha: commit.sha, pr: commit.pr, subject: commit.subject });

// ---------- Notas ----------

const short = (sha) => sha.slice(0, 7);
const checkMark = (conclusion) =>
  conclusion === 'success' ? '✓' : conclusion ? `✗ ${conclusion}` : '— sem registro';

export function renderNotes(plan) {
  const repoUrl = `https://github.com/${plan.repo}`;
  const lines = [
    `# Design System ${plan.version}`,
    '',
    `Rascunho gerado de \`${short(plan.since.sha)}\` (${plan.since.version}, ${plan.since.source}) até \`${short(plan.candidate)}\`. [Comparar](${repoUrl}/compare/${plan.since.sha}...${plan.candidate}).`,
    '',
    `- Versão servida: ${plan.served.version ?? `não verificada (${plan.served.error ?? '?'})`}`,
    `- Último ponto confirmado: ${plan.since.version}`,
    `- Versão candidata: ${plan.version} (tag \`${plan.tag}\` ainda não criada)`,
    '',
  ];
  for (const { id, title } of CATEGORIES) {
    const items = plan.items.filter((item) => item.category === id);
    if (!items.length) continue;
    lines.push(`## ${title}`, '');
    for (const item of items) {
      const pr = item.url
        ? `[#${item.pr}](${item.url})`
        : item.pr
          ? `#${item.pr}`
          : short(item.sha);
      const issues = item.issues.length
        ? ` · ${item.issues.map((i) => `[#${i.number}](${i.url})`).join(', ')}`
        : '';
      lines.push(`- ${item.title} (${pr}${issues})`);
      if (item.migration) lines.push(`  - Migração: ${item.migration}`);
    }
    lines.push('');
  }
  const excluded = plan.items.filter((item) => item.category === 'excluded');
  if (excluded.length) {
    lines.push('<details><summary>Fora das notas</summary>', '');
    for (const item of excluded) lines.push(`- ${item.subject} (${item.reason})`);
    lines.push('', '</details>', '');
  }
  lines.push(
    '## Verificações',
    '',
    '| PR | ' + REQUIRED_CHECKS.join(' | ') + ' |',
    '| :--- |' + ' :---: |'.repeat(REQUIRED_CHECKS.length),
  );
  for (const item of plan.items.filter((i) => i.category !== 'excluded' && i.pr)) {
    const cells = item.checks.map((c) =>
      c.url ? `[${checkMark(c.conclusion)}](${c.url})` : checkMark(c.conclusion),
    );
    lines.push(`| #${item.pr} | ${cells.join(' | ')} |`);
  }
  lines.push('', '## Deploy e testes pós-deploy', '');
  for (const d of plan.deploys) {
    if (d.state === 'not-triggered') lines.push(`- ${d.name}: sem mudanças no intervalo`);
    else
      lines.push(
        `- ${d.name}: ${d.state === 'deployed' ? '✓ publicado e verificado' : `✗ ${d.problem}`} em \`${short(d.run.sha)}\` ([execução ${d.run.id}](${d.run.url}))`,
      );
  }
  if (plan.warnings.length) lines.push('', '## Avisos', '', ...plan.warnings.map((w) => `- ${w}`));
  return `${lines.join('\n')}\n`;
}

export function renderBlocked(plan) {
  return [
    `# Release ${plan.version} bloqueada`,
    '',
    'Corrija antes de gerar o rascunho:',
    '',
    ...plan.problems.map((p) => `- ${p}`),
    '',
  ].join('\n');
}

/** Grava só o que mudou; devolve os arquivos alterados (vazio na reexecução idempotente). */
export function writeOutputs(dir, files) {
  mkdirSync(dir, { recursive: true });
  const changed = [];
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    if (existsSync(path) && readFileSync(path, 'utf8') === content) continue;
    writeFileSync(path, content);
    changed.push(path);
  }
  return changed;
}

// ---------- Publicação (só com autorização) ----------

/**
 * Cria a tag e a release do plano. Só roda com RELEASE_AUTHORIZED=1 (job "publish", depois da
 * aprovação do ambiente `release`) e com o SHA confirmado igual ao do plano. Idempotente: tag
 * no mesmo SHA e release existente são mantidas; tag em outro SHA é erro.
 */
export function publish({ plan, notes, confirm, env = process.env, run = ghApi }) {
  if (env.RELEASE_AUTHORIZED !== '1')
    throw new Error('Publicação sem autorização (RELEASE_AUTHORIZED=1 só no job aprovado).');
  if (plan.problems.length) throw new Error('O plano tem bloqueios; prepare de novo.');
  if (confirm !== plan.candidate)
    throw new Error(`SHA confirmado (${confirm}) difere do plano (${plan.candidate}).`);
  const api = (args) => JSON.parse(run(['api', ...args]) || 'null');
  const actions = [];
  let tagSha = null;
  try {
    tagSha = api([`repos/${plan.repo}/git/ref/tags/${plan.tag}`]).object.sha;
  } catch {
    tagSha = null;
  }
  if (tagSha && tagSha !== plan.candidate)
    throw new Error(`A tag ${plan.tag} já aponta para ${tagSha}.`);
  if (!tagSha) {
    api([
      '-X',
      'POST',
      `repos/${plan.repo}/git/refs`,
      '-f',
      `ref=refs/tags/${plan.tag}`,
      '-f',
      `sha=${plan.candidate}`,
    ]);
    actions.push(`tag ${plan.tag} criada`);
  }
  let release = null;
  try {
    release = api([`repos/${plan.repo}/releases/tags/${plan.tag}`]);
  } catch {
    release = null;
  }
  if (!release) {
    api([
      '-X',
      'POST',
      `repos/${plan.repo}/releases`,
      '-f',
      `tag_name=${plan.tag}`,
      '-f',
      `name=Design System ${plan.version}`,
      '-f',
      `body=${notes}`,
    ]);
    actions.push(`release ${plan.tag} publicada`);
  }
  return actions.length ? actions : [`${plan.tag} já publicada; nada a fazer`];
}

// ---------- CLI ----------

function option(args, name) {
  const index = args.indexOf(name);
  return index < 0 ? null : args[index + 1];
}

async function main(args) {
  const root = resolve(import.meta.dirname, '..');
  if (args[0] === 'publish') {
    const planFile = option(args, '--plan');
    const plan = JSON.parse(readFileSync(planFile, 'utf8'));
    const notes = readFileSync(join(planFile, '..', 'notes.md'), 'utf8');
    for (const line of publish({ plan, notes, confirm: option(args, '--candidate') }))
      console.log(`✓ ${line}`);
    return 0;
  }
  const version = option(args, '--version');
  if (!version || !/^\d+\.\d+(\.\d+)?$/.test(version)) {
    console.error('Use --version <x.y> (ex.: --version 3.1).');
    return 2;
  }
  const out = resolve(root, option(args, '--out') ?? 'dist/release', version);
  const { plan } = await prepare({
    root,
    provider: githubProvider(),
    version,
    candidate: option(args, '--candidate') ?? 'origin/main',
  });
  const summary = (text) => {
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY)
      writeFileSync(process.env.GITHUB_STEP_SUMMARY, text, { flag: 'a' });
  };
  if (plan.problems.length) {
    // A prévia mostra como as notas ficariam, marcada como não publicável; sem plan.json, o
    // publish não tem o que usar.
    const changed = writeOutputs(out, {
      'blocked.md': renderBlocked(plan),
      'preview.md': `> Prévia não publicável: a release está bloqueada (blocked.md).\n\n${renderNotes(plan)}`,
    });
    summary(renderBlocked(plan));
    console.error(
      changed.length
        ? `✗ Bloqueios em ${changed[0]}.`
        : '✗ Bloqueios sem mudança desde a última execução.',
    );
    return 1;
  }
  const notes = renderNotes(plan);
  const changed = writeOutputs(out, {
    'notes.md': notes,
    'plan.json': `${JSON.stringify(plan, null, 2)}\n`,
  });
  summary(notes);
  console.log(
    changed.length
      ? `✓ Rascunho em ${out} (${changed.length} arquivo(s)). Nenhuma tag ou release foi criada.`
      : `✓ Rascunho em ${out} já estava atualizado. Nenhuma tag ou release foi criada.`,
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`✗ ${error.message}`);
      process.exit(1);
    },
  );
}
