// Critérios de merge da SPEC (#115): os checks que precisam ficar verdes existem, rodam em todo PR
// e nenhum PR publica.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const WORKFLOWS = resolve(ROOT, '.github/workflows');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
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

const required = [
  'Verify (doctor, budgets & E2E)',
  'Visual diff (390/1440 px)',
  'HUB verify (npm ci, test & build)',
];

function owner(context) {
  const found = [];
  for (const [file, source] of Object.entries(workflows)) {
    for (const job of Object.values(jobs(source)))
      if (job.name === context) found.push({ file, job });
  }
  return found;
}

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
    const guard = found[0].job.lines.find((l) => /^ {4}if:/.test(l));
    if (!guard) continue;
    // Única exceção: um agregador que sempre roda e reprova se algum job de que depende não passou.
    assert.match(
      guard,
      /^ {4}if: \$\{\{ always\(\) \}\}\s*$/,
      `"${context}" não pode ser pulado por if`,
    );
    const text = found[0].job.lines.join('\n');
    const needs = (text.match(/^ {4}needs: \[([^\]]+)\]/m)?.[1] ?? '')
      .split(',')
      .map((need) => need.trim())
      .filter(Boolean);
    assert.ok(needs.length > 0, `"${context}" com always() precisa agregar jobs em needs`);
    for (const need of needs) {
      assert.match(
        text,
        new RegExp(`needs\\.${need}\\.result`),
        `"${context}" precisa reprovar quando ${need} não passa`,
      );
    }
  }
});

test('o E2E roda em shards paralelos que o Verify agrega', () => {
  const site = jobs(workflows['site-production.yml']);
  const e2e = site.e2e?.lines.join('\n') ?? '';
  const shards = e2e
    .match(/^ {8}shard: \[([^\]]+)\]/m)?.[1]
    .split(',')
    .map((s) => Number(s));
  assert.ok(shards?.length, 'site-production.yml: job e2e sem matriz de shards');
  assert.deepEqual(
    shards,
    shards.map((_, i) => i + 1),
    'shards numerados de 1 a N',
  );
  assert.match(e2e, new RegExp(`--shard=\\$\\{\\{ matrix\\.shard \\}\\}/${shards.length}`));
  assert.match(e2e, /fail-fast: false/, 'uma falha não pode cancelar os outros shards');
  const verify = site.verify.lines.join('\n');
  assert.match(verify, /^ {4}needs: \[[^\]]*\be2e\b[^\]]*\]/m, 'o Verify precisa esperar o e2e');
  assert.match(
    verify,
    /^ {4}needs: \[[^\]]*\bdoctor\b[^\]]*\]/m,
    'o Verify precisa esperar o doctor',
  );
  const deploy = site.deploy.lines.join('\n');
  assert.match(deploy, /^ {4}needs: \[[^\]]*\bverify\b[^\]]*\]/m, 'o deploy precisa do Verify');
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
