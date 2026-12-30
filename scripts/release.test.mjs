// Releases e changelog a partir das entregas verificadas (#122): classificação, versão,
// deploy incompleto, reexecução idempotente e publicação só com autorização.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  VERSION_SOURCES,
  classify,
  deployStatus,
  displayTitle,
  githubProvider,
  linkedIssues,
  parseCommits,
  prepare,
  publish,
  readVersions,
  renderNotes,
  versionDivergences,
  writeOutputs,
} from './release.mjs';

const commit = (subject, extra = {}) => ({ sha: 'c1', subject, pr: 10, issues: [], ...extra });

test('classifica por override, cancelamento, incompatível, migração, correção e novidade', () => {
  const pr = (body = '', labels = []) => ({ body, labels: labels.map((name) => ({ name })) });
  const issue = (number, labels = [], state_reason = 'completed') => ({
    number,
    state_reason,
    labels: labels.map((name) => ({ name })),
  });
  const cat = (args) =>
    classify({ commit: commit('Faz algo (#10)'), pr: pr(), issues: [], ...args }).category;
  assert.equal(cat({ issues: [issue(5, [], 'not_planned')] }), 'excluded');
  assert.equal(cat({ issues: [issue(5, ['wontfix'])] }), 'excluded');
  assert.equal(cat({ pr: pr('', ['duplicate']) }), 'excluded');
  assert.equal(
    cat({ issues: [issue(5, ['bug'])], override: { category: 'breaking', reason: 'x' } }),
    'breaking',
  );
  assert.equal(cat({ override: { exclude: true, reason: 'x' } }), 'excluded');
  assert.equal(cat({ pr: pr('', ['breaking']) }), 'breaking');
  assert.equal(cat({ pr: pr('## Mudanças incompatíveis\n- algo') }), 'breaking');
  assert.equal(cat({ pr: pr('## Migração\n- rode X') }), 'migration');
  assert.equal(cat({ issues: [issue(5, ['bug', 'P0'])] }), 'fix');
  assert.equal(
    classify({ commit: commit('fix(media): x (#10)'), pr: pr(), issues: [] }).category,
    'fix',
  );
  assert.equal(cat({ issues: [issue(5, ['enhancement'])] }), 'feature');
  // Uma issue cancelada entre outras concluídas não derruba o PR inteiro.
  assert.equal(cat({ issues: [issue(5, [], 'not_planned'), issue(6, ['bug'])] }), 'fix');
  assert.throws(() => cat({ override: { category: 'outra' } }), /Categoria desconhecida/);
});

test('lê PR e issues do título e do corpo', () => {
  const [c] = parseCommits(
    'abc\tVerifica o pacote (#112, #113) (#143)'.replace('(#112, #113)', '(#112) (#113)'),
  );
  assert.equal(c.pr, 143);
  assert.deepEqual(c.issues, [112, 113]);
  assert.deepEqual(
    linkedIssues(c, { body: 'Closes #118\nFecha a #54 e corrige #7' }),
    [7, 54, 112, 113, 118],
  );
  assert.equal(displayTitle('feat(lab): vitrine com antes e depois'), 'Vitrine com antes e depois');
  assert.equal(displayTitle('Publica Reflexos'), 'Publica Reflexos');
});

test('deploy incompleto: vale a execução mais recente de cada workflow no intervalo', () => {
  const commits = [{ sha: 'a' }, { sha: 'b' }, { sha: 'c' }];
  const run = (workflow, sha, conclusion, status = 'completed', id = 1) => ({
    workflow,
    sha,
    conclusion,
    status,
    id,
    attempt: 1,
    url: `https://x/${id}`,
  });
  const ok = deployStatus(
    [
      run('site-production.yml', 'a', 'failure', 'completed', 1),
      run('site-production.yml', 'c', 'success', 'completed', 2),
    ],
    commits,
  );
  assert.equal(ok.find((d) => d.workflow === 'site-production.yml').state, 'deployed');
  assert.equal(ok.find((d) => d.workflow === 'hub-production.yml').state, 'not-triggered');
  const failed = deployStatus(
    [
      run('creative-lab-production.yml', 'a', 'success', 'completed', 1),
      run('creative-lab-production.yml', 'b', 'failure', 'completed', 2),
    ],
    commits,
  );
  assert.match(failed.find((d) => d.workflow === 'creative-lab-production.yml').problem, /failure/);
  const running = deployStatus([run('site-production.yml', 'c', null, 'in_progress', 3)], commits);
  assert.match(running[0].problem, /in_progress/);
  // Uma nova tentativa verde da mesma execução vale mais que a falha anterior.
  const retried = deployStatus(
    [
      run('site-production.yml', 'c', 'failure', 'completed', 4),
      { ...run('site-production.yml', 'c', 'success', 'completed', 4), attempt: 2 },
    ],
    commits,
  );
  assert.equal(retried[0].state, 'deployed');
});

// Repositório descartável com as fontes de versão, dois PRs e um revert.
const SAMPLE = {
  'apps/design-system/index.html': (v) =>
    `<title>Design System ${v} | Cafeína Dev</title><h1>Design System ${v}</h1>`,
  'apps/design-system/engineering/index.html': (v) =>
    `<p class="experience-kicker">Design System ${v}</p>`,
  'apps/lab/film/index.html': (v) => `<p class="experience-kicker">Design System ${v} · Film</p>`,
  'apps/lab/automation-studio.ts': (v) => `const DS_VERSION = '${v}';`,
  'apps/lab/automation/index.html': (v) => `<text>DS ${v} · Creative Automation</text>`,
  'scripts/export-tokens.mjs': (v) => `const meta = { version: '${v}' };`,
  'public/brand/tokens.json': (v) =>
    JSON.stringify({ $extensions: { 'br.dev.cafeina.meta': { version: v } } }),
  'public/brand/registry.json': (v) => JSON.stringify({ version: v }),
  'README.md': (v) => `O Design System (versão ${v}) usa TypeScript.`,
  '.github/workflows/site-production.yml': (v) => `name: visual-references-${v}`,
};

function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), 'release-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Teste');
  const write = (version) => {
    for (const [file, make] of Object.entries(SAMPLE)) {
      mkdirSync(join(root, dirname(file)), { recursive: true });
      writeFileSync(join(root, file), make(version));
    }
  };
  write('2.9');
  git('add', '-A');
  git('commit', '-q', '-m', 'Lançamento do Design System 2.9 (#103)');
  const initial = git('rev-parse', 'HEAD');
  const commitMsg = (msg) => {
    writeFileSync(join(root, 'x.txt'), msg);
    git('add', '-A');
    git('commit', '-q', '-m', msg);
    return git('rev-parse', 'HEAD');
  };
  commitMsg('Corrige o título de Film (#114) (#145)');
  const bad = commitMsg('Experimento descartado (#150)');
  git('revert', '--no-edit', bad);
  commitMsg('Publica os tokens DTCG (#119) (#153)');
  write('3.1');
  git('add', '-A');
  git('commit', '-q', '-m', 'Prepara a versão 3.1 (#170)');
  writeFileSync(
    join(root, 'release.config.json'),
    JSON.stringify({
      repo: 'o/r',
      mainRef: 'main',
      servedVersionUrl: 'https://x/registry.json',
      initial: { version: '2.9', sha: initial },
    }),
  );
  return { root, git, initial };
}

function fakeProvider(git, { runs = 'ok' } = {}) {
  const prs = {
    145: {
      title: 'Corrige o título de Film (#114)',
      body: 'Closes #114.',
      html_url: 'https://pr/145',
      head: { sha: 'h145' },
    },
    150: {
      title: 'Experimento descartado',
      body: '',
      html_url: 'https://pr/150',
      head: { sha: 'h150' },
    },
    153: {
      title: 'Publica os tokens DTCG (#119)',
      body: '## Migração\n- leia o novo formato',
      html_url: 'https://pr/153',
      head: { sha: 'h153' },
    },
    170: {
      title: 'Prepara a versão 3.1',
      body: '',
      html_url: 'https://pr/170',
      head: { sha: 'h170' },
    },
  };
  const issues = {
    114: {
      number: 114,
      title: 'Overflow de Film',
      html_url: 'https://i/114',
      state_reason: 'completed',
      labels: [{ name: 'bug' }],
    },
    119: {
      number: 119,
      title: 'Tokens DTCG',
      html_url: 'https://i/119',
      state_reason: 'completed',
      labels: [],
    },
  };
  return {
    releases: () => [],
    pull: (n) => prs[n] ?? null,
    issue: (n) => issues[n] ?? null,
    checkRuns: () => [
      { name: 'Verify (doctor, budgets & E2E)', conclusion: 'success', url: 'https://c/v' },
      { name: 'Visual diff (390/1440 px)', conclusion: 'success', url: 'https://c/d' },
    ],
    pushRuns: () => {
      const head = git('rev-parse', 'HEAD');
      return [
        {
          workflow: 'site-production.yml',
          id: 9,
          attempt: 1,
          sha: head,
          status: 'completed',
          conclusion: runs === 'ok' ? 'success' : 'failure',
          url: 'https://run/9',
        },
      ];
    },
    served: async () => ({ url: 'https://x', version: '2.9' }),
  };
}

test('prepara o rascunho sem criar nada e reexecuta sem mudar bytes', async () => {
  const { root, git } = fixtureRepo();
  const run = () =>
    prepare({ root, provider: fakeProvider(git), version: '3.1', candidate: 'HEAD', git });
  const { plan } = await run();
  assert.deepEqual(plan.problems, []);
  const notes = renderNotes(plan);
  assert.match(notes, /## Migrações\n\n- Publica os tokens DTCG \(#119\)/);
  assert.match(notes, /## Correções\n\n- Corrige o título de Film \(#114\) \(\[#145\]/);
  assert.match(notes, /## Novidades\n\n- Prepara a versão 3\.1/);
  assert.match(notes, /Experimento descartado \(#150\) \(revertido no intervalo\)/);
  assert.match(notes, /Landing e Design System: ✓ publicado e verificado/);
  assert.match(notes, /Versão servida: 2\.9/);
  assert.doesNotMatch(notes, /\d{4}-\d{2}-\d{2}T/, 'as notas não levam hora de geração');

  const out = join(root, 'dist/release/3.1');
  const files = () => ({ 'notes.md': renderNotes(plan), 'plan.json': JSON.stringify(plan) });
  assert.equal(writeOutputs(out, files()).length, 2);
  const again = (await run()).plan;
  assert.equal(JSON.stringify(again), JSON.stringify(plan));
  assert.deepEqual(
    writeOutputs(out, { 'notes.md': renderNotes(again), 'plan.json': JSON.stringify(again) }),
    [],
  );
  assert.deepEqual(git('tag', '--list'), '', 'a simulação não cria tags');
});

test('deploy incompleto e versão divergente bloqueiam o rascunho', async () => {
  const { root, git } = fixtureRepo();
  const failed = await prepare({
    root,
    provider: fakeProvider(git, { runs: 'failed' }),
    version: '3.1',
    candidate: 'HEAD',
    git,
  });
  assert.ok(
    failed.plan.problems.some((p) =>
      /deploy incompleto: Landing e Design System: execução 9 terminou com failure/.test(p),
    ),
  );

  writeFileSync(join(root, 'README.md'), 'O Design System (versão 3.0) usa TypeScript.');
  const versions = readVersions(root);
  assert.deepEqual(
    versionDivergences(versions, '3.1').map((d) => d.file),
    ['README.md'],
  );
  assert.equal(readVersions(root).length, VERSION_SOURCES.length);
  const older = await prepare({
    root,
    provider: fakeProvider(git),
    version: '2.9',
    candidate: 'HEAD',
    git,
  });
  assert.ok(older.plan.problems.some((p) => /não é maior que a última publicada/.test(p)));
});

test('o provedor do GitHub só lê', async () => {
  const calls = [];
  const provider = githubProvider('o/r', (args) => {
    calls.push(args);
    if (args[1].includes('check-runs')) return JSON.stringify({ check_runs: [] });
    if (args[1].includes('/runs?')) return JSON.stringify({ workflow_runs: [] });
    if (args[1].includes('releases')) return '[]';
    return '{}';
  });
  provider.releases();
  provider.pull(1);
  provider.issue(1);
  provider.checkRuns('abc');
  provider.pushRuns(['abc']);
  assert.ok(calls.length > 0);
  assert.ok(
    calls.every((args) => args[0] === 'api' && !args.includes('-X') && !args.includes('-f')),
  );
});

test('publicar exige autorização, confere o SHA e é idempotente', () => {
  const plan = { repo: 'o/r', tag: 'v3.1', version: '3.1', candidate: 'abc', problems: [] };
  const state = { tag: null, release: false };
  const calls = [];
  const run = (args) => {
    calls.push(args.join(' '));
    const path = args.find((a) => a.startsWith('repos/'));
    if (args.includes('POST') && path.endsWith('/git/refs')) {
      state.tag = 'abc';
      return '{}';
    }
    if (args.includes('POST') && path.endsWith('/releases')) {
      state.release = true;
      return '{}';
    }
    if (path.includes('/git/ref/tags/')) {
      if (!state.tag) throw new Error('404');
      return JSON.stringify({ object: { sha: state.tag } });
    }
    if (path.includes('/releases/tags/')) {
      if (!state.release) throw new Error('404');
      return '{}';
    }
    throw new Error(`inesperado: ${path}`);
  };
  assert.throws(
    () => publish({ plan, notes: 'n', confirm: 'abc', env: {}, run }),
    /sem autorização/,
  );
  assert.throws(
    () => publish({ plan, notes: 'n', confirm: 'def', env: { RELEASE_AUTHORIZED: '1' }, run }),
    /difere do plano/,
  );
  assert.throws(
    () =>
      publish({
        plan: { ...plan, problems: ['x'] },
        notes: 'n',
        confirm: 'abc',
        env: { RELEASE_AUTHORIZED: '1' },
        run,
      }),
    /bloqueios/,
  );
  assert.equal(calls.length, 0, 'nada é chamado antes da autorização');
  assert.deepEqual(
    publish({ plan, notes: 'n', confirm: 'abc', env: { RELEASE_AUTHORIZED: '1' }, run }),
    ['tag v3.1 criada', 'release v3.1 publicada'],
  );
  assert.deepEqual(
    publish({ plan, notes: 'n', confirm: 'abc', env: { RELEASE_AUTHORIZED: '1' }, run }),
    ['v3.1 já publicada; nada a fazer'],
  );
  state.tag = 'zzz';
  assert.throws(
    () => publish({ plan, notes: 'n', confirm: 'abc', env: { RELEASE_AUTHORIZED: '1' }, run }),
    /já aponta/,
  );
});
