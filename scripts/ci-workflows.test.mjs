// Regras de merge da main (#115): a regra versionada em .github/rulesets/main.json só funciona
// se os checks obrigatórios existirem, rodarem em todo PR e nunca publicarem a partir de um PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const WORKFLOWS = resolve(ROOT, '.github/workflows');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const ruleset = JSON.parse(read('.github/rulesets/main.json'));
const workflows = Object.fromEntries(
  readdirSync(WORKFLOWS)
    .filter((f) => f.endsWith('.yml'))
    .map((f) => [f, readFileSync(resolve(WORKFLOWS, f), 'utf8')]),
);

const indentOf = (line) => line.length - line.trimStart().length;
const meaningful = (line) => line.trim() !== '' && !line.trim().startsWith('#');

// Linhas filhas de `key:` no nível `indent` (YAML com recuo de 2 espaços, como os workflows daqui).
function block(lines, key, indent = 0) {
  const start = lines.findIndex((l) => indentOf(l) === indent && l.trim() === `${key}:`);
  if (start < 0) return null;
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (meaningful(line) && indentOf(line) <= indent) break;
    out.push(line);
  }
  return out;
}

// Jobs de um workflow: { id: { name, lines } }.
function jobs(source) {
  const lines = block(source.split('\n'), 'jobs') ?? [];
  const result = {};
  let current = null;
  for (const line of lines) {
    if (meaningful(line) && indentOf(line) === 2) {
      current = line.trim().replace(/:$/, '');
      result[current] = { name: current, lines: [] };
    } else if (current) {
      result[current].lines.push(line);
      const name = line.match(/^ {4}name:\s*(.+)$/);
      if (name) result[current].name = name[1].trim().replace(/^['"]|['"]$/g, '');
    }
  }
  return result;
}

const required = ruleset.rules
  .find((r) => r.type === 'required_status_checks')
  .parameters.required_status_checks.map((c) => c.context);

function owner(context) {
  const found = [];
  for (const [file, source] of Object.entries(workflows)) {
    for (const job of Object.values(jobs(source)))
      if (job.name === context) found.push({ file, job });
  }
  return found;
}

test('a regra da main exige PR, squash e sem autoaprovação nem bypass', () => {
  assert.equal(ruleset.enforcement, 'active');
  assert.deepEqual(ruleset.conditions.ref_name.include, ['~DEFAULT_BRANCH']);
  assert.deepEqual(ruleset.bypass_actors, []);
  const pr = ruleset.rules.find((r) => r.type === 'pull_request').parameters;
  assert.deepEqual(pr.allowed_merge_methods, ['squash']);
  assert.equal(pr.required_approving_review_count, 0, 'o mantenedor não pode aprovar o próprio PR');
  for (const type of ['deletion', 'non_fast_forward'])
    assert.ok(
      ruleset.rules.some((r) => r.type === type),
      type,
    );
  assert.ok(required.some((c) => c.startsWith('Verify')));
  assert.ok(required.some((c) => c.startsWith('Visual diff')));
  assert.ok(required.some((c) => c.startsWith('HUB verify')));
});

test('cada check obrigatório é um job único que roda em todo PR, sem filtro de caminhos', () => {
  for (const context of required) {
    const found = owner(context);
    assert.equal(found.length, 1, `"${context}" precisa ser o nome de exatamente um job`);
    const on = block(workflows[found[0].file].split('\n'), 'on');
    const pr = block(on, 'pull_request', 2);
    assert.ok(pr, `${found[0].file} precisa rodar em pull_request`);
    assert.ok(
      !pr.some((l) => /^\s+paths(-ignore)?:/.test(l)),
      `${found[0].file}: filtro de caminhos deixaria "${context}" pendente`,
    );
    assert.ok(
      !found[0].job.lines.some((l) => /^ {4}if:/.test(l)),
      `"${context}" não pode ser pulado por if`,
    );
  }
});

test('PRs não publicam e verificações não recebem credenciais', () => {
  for (const [file, source] of Object.entries(workflows)) {
    for (const [id, job] of Object.entries(jobs(source))) {
      const text = job.lines.join('\n');
      const usesSecrets = /secrets\.|^ {4}environment:/m.test(text);
      if (!usesSecrets) continue;
      const cond = job.lines.find((l) => /^ {4}if:/.test(l)) ?? '';
      assert.match(cond, /github\.event_name != 'pull_request'/, `${file}#${id} publica em PR`);
      assert.match(cond, /refs\/heads\/main/, `${file}#${id} publica fora da main`);
      assert.ok(
        !required.includes(job.name),
        `${file}#${id}: deploy não pode ser check obrigatório`,
      );
    }
  }
});

test('o deploy usa o Wrangler exato do lockfile', () => {
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const version = lock.packages['node_modules/wrangler'].version;
  assert.equal(
    pkg.devDependencies.wrangler,
    version,
    'fixe a versão exata do wrangler no package.json',
  );
  for (const [file, source] of Object.entries(workflows)) {
    assert.doesNotMatch(source, /wrangler@/, `${file}: não resolva o Wrangler na hora do job`);
    for (const line of source.split('\n').filter((l) => /npx .*wrangler/.test(l))) {
      assert.match(line, /npx --no-install wrangler/, `${file}: ${line.trim()}`);
    }
  }
});

test('a validação da main dispara com os arquivos de configuração que a afetam', () => {
  const on = block(workflows['site-production.yml'].split('\n'), 'on');
  const paths = (block(block(on, 'push', 2), 'paths', 4) ?? []).map((l) =>
    l.trim().replace(/^- '(.+)'$/, '$1'),
  );
  for (const file of [
    '.node-version',
    'tsconfig.design-system.json',
    'SPEC.md',
    'DESIGN.md',
    'routes.json',
    'package-lock.json',
    '.github/workflows/site-production.yml',
  ]) {
    assert.ok(paths.includes(file), `site-production.yml: push.paths sem ${file}`);
  }
});
