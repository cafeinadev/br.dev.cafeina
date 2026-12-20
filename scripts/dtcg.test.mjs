// Contrato DTCG 2025.10 dos tokens publicados (#119). Os exemplos válidos e inválidos são escritos
// à mão a partir da especificação, sem passar pelo gerador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { validateTokens } from './dtcg.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const published = JSON.parse(readFileSync(resolve(ROOT, 'public/brand/tokens.json'), 'utf8'));

const VALID = {
  $description: 'Exemplos da especificação',
  color: {
    $type: 'color',
    red: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } },
    veil: { $value: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.5, hex: '#000000' } },
    alias: { $value: '{color.red}' },
  },
  size: {
    gap: { $type: 'dimension', $value: { value: 0.5, unit: 'rem' } },
    zero: { $type: 'dimension', $value: { value: 0, unit: 'px' } },
  },
  motion: {
    quick: { $type: 'duration', $value: { value: 200, unit: 'ms' } },
    slow: { $type: 'duration', $value: { value: 1.5, unit: 's' } },
    ease: { $type: 'cubicBezier', $value: [0.5, 0, 1, 1] },
    back: { $type: 'cubicBezier', $value: [0.34, 1.56, 0.64, 1] },
    $extensions: { 'org.example.css': { spring: 'linear(0, 1)' } },
  },
  type: {
    family: { $type: 'fontFamily', $value: ['Helvetica', 'Arial', 'sans-serif'] },
    single: { $type: 'fontFamily', $value: 'Comic Sans MS' },
    weight: { $type: 'fontWeight', $value: 350 },
    named: { $type: 'fontWeight', $value: 'extra-bold' },
    ratio: { $type: 'number', $value: 1.45, $deprecated: 'use outra entrelinha' },
  },
};

const INVALID = [
  ['duração como CSS', { $type: 'duration', $value: '160ms' }, /duration precisa ser objeto/],
  [
    'duração com unidade fora',
    { $type: 'duration', $value: { value: 1, unit: 'min' } },
    /unit "min"/,
  ],
  ['curva como CSS', { $type: 'cubicBezier', $value: 'cubic-bezier(0.4, 0, 0.2, 1)' }, /4 números/],
  [
    'curva com x fora de [0, 1]',
    { $type: 'cubicBezier', $value: [1.2, 0, 0.2, 1] },
    /x de cubicBezier/,
  ],
  ['curva com 3 números', { $type: 'cubicBezier', $value: [0.4, 0, 1] }, /4 números/],
  ['dimensão como CSS', { $type: 'dimension', $value: '0.25rem' }, /dimension precisa ser objeto/],
  ['dimensão em em', { $type: 'dimension', $value: { value: 1, unit: 'em' } }, /unit "em"/],
  ['dimensão sem unidade', { $type: 'dimension', $value: { value: 0 } }, /unit "undefined"/],
  ['cor como hex', { $type: 'color', $value: '#fdda0d' }, /cor precisa ser objeto/],
  [
    'cor em 0–255',
    { $type: 'color', $value: { colorSpace: 'srgb', components: [253, 218, 13] } },
    /entre 0 e 1/,
  ],
  [
    'cor com alpha > 1',
    { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 1, 1], alpha: 72 } },
    /alpha/,
  ],
  ['peso como texto numérico', { $type: 'fontWeight', $value: '400' }, /fontWeight/],
  ['peso com caixa diferente', { $type: 'fontWeight', $value: 'Bold' }, /fontWeight/],
  ['peso acima de 1000', { $type: 'fontWeight', $value: 1200 }, /fontWeight/],
  ['família vazia', { $type: 'fontFamily', $value: [] }, /fontFamily/],
  ['número como texto', { $type: 'number', $value: '1.45' }, /number precisa/],
  ['token sem tipo', { $value: 'linear(0, 1)' }, /sem \$type/],
  ['tipo desconhecido', { $type: 'easing', $value: 'ease' }, /desconhecido/],
];

test('exemplos válidos da especificação passam', () => {
  assert.deepEqual(validateTokens(VALID), []);
});

for (const [label, token, message] of INVALID) {
  test(`recusa ${label}`, () => {
    const errors = validateTokens({ grupo: { token } });
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], message);
    assert.match(errors[0], /^\$\.grupo\.token:/);
  });
}

test('recusa chaves soltas na raiz e nomes com ponto', () => {
  assert.match(validateTokens({ version: '2.9' })[0], /esperado grupo ou token/);
  assert.match(validateTokens({ 'a.b': { $type: 'number', $value: 1 } })[0], /não pode ter/);
});

test('o tipo herdado do grupo vale para os tokens filhos', () => {
  const doc = { motion: { $type: 'duration', fast: { $value: '120ms' } } };
  assert.match(validateTokens(doc)[0], /\$\.motion\.fast: duration precisa ser objeto/);
});

test('public/brand/tokens.json segue o DTCG 2025.10 e todo token tem $type', () => {
  assert.deepEqual(validateTokens(published), []);
  for (const [name, group] of Object.entries(published)) {
    if (name.startsWith('$')) continue;
    for (const [key, token] of Object.entries(group)) {
      if (!key.startsWith('$')) assert.ok(token.$type, `${name}.${key} sem $type`);
    }
  }
});

test('tokens:export --check recusa string CSS num token tipado', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dtcg-'));
  try {
    const broken = structuredClone(published);
    broken.motion['duration-feedback'].$value = '160ms';
    const file = join(dir, 'tokens.json');
    writeFileSync(file, JSON.stringify(broken, null, 2) + '\n');
    let stderr = '';
    try {
      execFileSync('node', ['scripts/export-tokens.mjs', '--check', '--file', file], {
        cwd: ROOT,
        stdio: 'pipe',
      });
    } catch (error) {
      stderr = String(error.stderr);
    }
    assert.match(stderr, /motion\.duration-feedback: duration precisa ser objeto/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Converte de volta para CSS sem usar o gerador e compara com a fonte: os estilos são os mesmos.
const css = new Map(
  Array.from(
    readFileSync(resolve(ROOT, 'src/shared/tokens.css'), 'utf8').matchAll(
      /^\s*(--cd-[\w-]+):\s*([^;]+);/gm,
    ),
    ([, name, value]) => [
      name,
      value.replace(/\s+/g, ' ').replace(/\(\s/g, '(').replace(/\s\)/g, ')').trim(),
    ],
  ),
);
const resolveCss = (name) => {
  const v = css.get(name);
  const alias = v?.match(/^var\((--cd-[\w-]+)\)$/);
  return alias ? resolveCss(alias[1]) : v;
};
const PREFIX = {
  color: 'color-',
  spacing: 'space-',
  radius: 'radius-',
  stroke: 'stroke-',
  motion: 'motion-',
  typography: '',
};

function toCss(token) {
  const v = token.$value;
  switch (token.$type) {
    case 'color': {
      const [r, g, b] = v.components.map((c) => Math.round(c * 255));
      assert.equal(v.hex, `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`);
      return v.alpha === undefined ? v.hex : `rgba(${r}, ${g}, ${b}, ${v.alpha})`;
    }
    case 'dimension':
    case 'duration':
      return `${v.value}${v.unit}`;
    case 'cubicBezier':
      return `cubic-bezier(${v.join(', ')})`;
    case 'fontFamily':
      return v.map((n) => (['Arial', 'sans-serif'].includes(n) ? n : `'${n}'`)).join(', ');
    default:
      return String(v);
  }
}

test('cada token publicado volta ao mesmo valor de src/shared/tokens.css', () => {
  let count = 0;
  for (const [group, prefix] of Object.entries(PREFIX)) {
    for (const [key, token] of Object.entries(published[group])) {
      if (key.startsWith('$')) continue;
      const source = resolveCss(`--cd-${prefix}${key}`);
      assert.ok(source, `--cd-${prefix}${key} ausente no CSS`);
      assert.equal(toCss(token), source, `${group}.${key}`);
      count += 1;
    }
  }
  assert.ok(count >= 50, `só ${count} tokens comparados`);
  const spring = published.motion.$extensions['br.dev.cafeina.css']['easing-spring'];
  assert.equal(spring.css, resolveCss('--cd-motion-easing-spring'));
});
