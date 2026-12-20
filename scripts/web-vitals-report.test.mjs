// Registro por commit e comparação com a main dos Web Vitals de laboratório (#121).
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  buildRecord,
  compareRecords,
  fmtInp,
  readRecord,
  renderComparison,
  renderMarkdown,
  joinResults,
} from './web-vitals-report.mjs';

const measurement = (route, extra = {}) => ({
  kind: 'lab',
  sha: 'a'.repeat(40),
  app: 'design-system',
  route,
  viewport: '1440x900',
  browser: 'chromium 150.0.0.0',
  lcpMs: 900,
  cls: 0.01,
  inpMs: 24,
  inpStatus: 'measured',
  interactions: 2,
  inputs: 3,
  action: null,
  budget: { lcpMs: 2500, cls: 0.1, inpMs: 200 },
  ...extra,
});

test('o registro guarda SHA, navegador e viewport e recusa commits misturados', () => {
  const record = buildRecord([measurement('/lab/film/'), measurement('/')], { runId: '42' });
  assert.equal(record.kind, 'lab');
  assert.equal(record.sha, 'a'.repeat(40));
  assert.deepEqual(record.browsers, ['chromium 150.0.0.0']);
  assert.deepEqual(
    record.measurements.map((m) => m.route),
    ['/', '/lab/film/'],
  );
  assert.ok(record.measurements.every((m) => m.viewport === '1440x900' && !('budget' in m)));
  assert.throws(
    () => buildRecord([measurement('/'), measurement('/lab/', { sha: 'b'.repeat(40) })]),
    /commits diferentes/,
  );
});

test('dados de usuários reais não entram na comparação de laboratório', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vitals-'));
  const field = join(dir, 'field.json');
  writeFileSync(field, JSON.stringify({ schemaVersion: 1, kind: 'field', measurements: [] }));
  assert.throws(() => readRecord(field), /não é de laboratório/);
});

test('INP sem entrada é diferente de 0 ms medido', () => {
  assert.equal(fmtInp({ inpStatus: 'measured', inpMs: 0 }), '0 ms');
  assert.equal(fmtInp({ inpStatus: 'below-threshold', inpMs: 8 }), '< 16 ms');
  assert.equal(fmtInp({ inpStatus: 'no-input', inpMs: null }), 'sem entrada');
});

test('a comparação sinaliza rota ausente, piora relevante e mudança de estado do INP', () => {
  const base = buildRecord([
    measurement('/'),
    measurement('/lab/film/'),
    measurement('/lab/vfx/'),
    measurement('/lab/spatial/'),
  ]);
  const now = buildRecord([
    measurement('/', { lcpMs: 950 }), // +50 ms: ruído, sem alerta
    measurement('/lab/film/', { lcpMs: 1400, inpMs: 120 }), // piora de LCP e INP
    measurement('/lab/spatial/', { inpStatus: 'below-threshold', inpMs: 8 }),
    measurement('/lab/cinema/'),
  ]);
  const { rows } = compareRecords(now, base);
  const flag = (route) => rows.find((row) => row.route === route).flag;
  assert.equal(flag('/'), null);
  assert.equal(flag('/lab/film/'), 'piorou: LCP, INP');
  assert.equal(flag('/lab/spatial/'), 'INP measured → below-threshold');
  assert.equal(flag('/lab/vfx/'), 'ausente nesta medição');
  assert.equal(flag('/lab/cinema/'), 'ausente na referência');
  const markdown = renderComparison(now, base, compareRecords(now, base));
  assert.match(
    markdown,
    /\| \/lab\/film\/ \| 1440x900 \| \+500 ms \| 0\.000 \| \+96 ms \| ⚠️ piorou: LCP, INP \|/,
  );
});

test('o relatório marca rota sem medição', () => {
  const budgets = [
    { app: 'design-system', route: '/lab/film/', lcpMs: 2500, cls: 0.1, inpMs: 200 },
    { app: 'design-system', route: '/lab/vfx/', lcpMs: 2500, cls: 0.1, inpMs: 200 },
  ];
  const markdown = renderMarkdown(
    joinResults(budgets, [
      measurement('/lab/film/', {
        action: { label: 'índice', status: 'below-threshold', ms: null },
      }),
    ]),
  );
  assert.match(markdown, /\| \/lab\/film\/ \| 900 ms \| 0\.01 \| 24 ms \| índice: < 16 ms \|/);
  assert.match(markdown, /\| \/lab\/vfx\/ \| ⚠️ sem medição \|/);
});
