// Contrato DTCG 2025.10 do public/brand/tokens.json (#119). Os exemplos válidos e inválidos foram
// escritos à mão a partir do formato, sem passar pelo gerador.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { EXTENSION_KEY, toCss, validateDocument } from './dtcg.mjs';

const root = new URL('..', import.meta.url).pathname;
const tokens = JSON.parse(readFileSync(join(root, 'public/brand/tokens.json'), 'utf8'));

const token = ($type, $value) => ({ group: { t: { $type, $value } } });

const VALID = {
  'cor sRGB com hex': token('color', {
    colorSpace: 'srgb',
    components: [1, 0.5, 0],
    hex: '#ff8000',
  }),
  'cor com alpha': token('color', { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.4 }),
  'cor com none': token('color', { colorSpace: 'srgb', components: ['none', 0, 0] }),
  'cor OKLCH': token('color', { colorSpace: 'oklch', components: [0.7, 0.15, 90] }),
  'dimensão em rem': token('dimension', { value: 0.25, unit: 'rem' }),
  'dimensão zero': token('dimension', { value: 0, unit: 'px' }),
  'duração em ms': token('duration', { value: 160, unit: 'ms' }),
  'duração em s': token('duration', { value: 0.5, unit: 's' }),
  'curva cúbica com y fora de [0, 1]': token('cubicBezier', [0.34, 1.56, 0.64, 1]),
  'família em lista': token('fontFamily', ['Barlow Condensed', 'sans-serif']),
  'família única': token('fontFamily', 'Arial'),
  'peso numérico': token('fontWeight', 600),
  'peso por palavra-chave': token('fontWeight', 'semi-bold'),
  número: token('number', 1.45),
  alias: {
    a: { $type: 'duration', $value: { value: 1, unit: 's' } },
    b: { $value: '{a}', $type: 'duration' },
  },
  'tipo herdado do grupo': {
    motion: { $type: 'duration', fast: { $value: { value: 100, unit: 'ms' } } },
  },
  'extensão com prefixo': {
    $extensions: { 'br.dev.cafeina': { version: '2.9' } },
    ...token('number', 1),
  },
};

const INVALID = {
  'duração em texto CSS': [token('duration', '160ms'), /duration espera/],
  'curva cúbica em texto CSS': [
    token('cubicBezier', 'cubic-bezier(0.4, 0, 0.2, 1)'),
    /cubicBezier espera/,
  ],
  'curva cúbica com três números': [token('cubicBezier', [0.4, 0, 1]), /quatro números/],
  'curva cúbica com x fora de [0, 1]': [token('cubicBezier', [1.2, 0, 0.2, 1]), /coordenadas x/],
  'dimensão em texto CSS': [token('dimension', '1rem'), /dimension espera/],
  'dimensão em em': [token('dimension', { value: 1, unit: 'em' }), /"px" ou "rem"/],
  'dimensão sem unit': [token('dimension', { value: 0 }), /falta "unit"/],
  'duração em minutos': [token('duration', { value: 1, unit: 'min' }), /"ms" ou "s"/],
  'duração com value em texto': [
    token('duration', { value: '160', unit: 'ms' }),
    /value deve ser número/,
  ],
  'cor em hex CSS': [token('color', '#fdda0d'), /color espera objeto/],
  'cor rgba CSS': [token('color', 'rgba(0, 0, 0, 0.5)'), /color espera objeto/],
  'componente fora de [0, 1]': [
    token('color', { colorSpace: 'srgb', components: [255, 0, 0] }),
    /fora de \[0, 1\]/,
  ],
  'hex divergente': [
    token('color', { colorSpace: 'srgb', components: [1, 1, 1], hex: '#000000' }),
    /não corresponde/,
  ],
  'hex curto': [
    token('color', { colorSpace: 'srgb', components: [1, 1, 1], hex: '#fff' }),
    /6 dígitos/,
  ],
  'espaço de cor desconhecido': [
    token('color', { colorSpace: 'cmyk', components: [0, 0, 0] }),
    /colorSpace/,
  ],
  'família em texto CSS': [token('fontFamily', "'Friends', Arial, sans-serif"), /um só nome/],
  'peso em texto': [token('fontWeight', '400'), /fontWeight espera/],
  'peso fora da faixa': [token('fontWeight', 1200), /fora de \[1, 1000\]/],
  'palavra-chave em maiúsculas': [token('fontWeight', 'Bold'), /fontWeight espera/],
  'número em texto': [token('number', '1.45'), /number espera/],
  'token sem tipo': [{ motion: { spring: { $value: 'linear(0, 1)' } } }, /sem \$type/],
  'tipo desconhecido': [token('easing', 'linear(0, 1)'), /não suportado/],
  'texto solto na raiz': [{ version: '2.9' }, /esperado token ou grupo/],
  'nome com ponto': [{ 'a.b': { $type: 'number', $value: 1 } }, /ponto/],
  'extensão sem prefixo': [{ $extensions: { contrast: [] } }, /sem prefixo/],
};

for (const [name, doc] of Object.entries(VALID)) {
  test(`válido: ${name}`, () => assert.deepEqual(validateDocument(doc), []));
}

for (const [name, [doc, message]] of Object.entries(INVALID)) {
  test(`inválido: ${name}`, () => {
    const errors = validateDocument(doc);
    assert.ok(
      errors.some((e) => message.test(e)),
      `esperado ${message}, recebido ${JSON.stringify(errors)}`,
    );
  });
}

test('tokens.json publicado segue o DTCG 2025.10', () => {
  assert.deepEqual(validateDocument(tokens), []);
});

// Valores do CSS-fonte, resolvendo aliases var(--cd-*), para comparar com o JSON.
const css = readFileSync(join(root, 'src/shared/tokens.css'), 'utf8');
const raw = new Map(
  Array.from(css.matchAll(/^\s*(--cd-[\w-]+):\s*([^;]+);/gm), ([, n, v]) => [n, v.trim()]),
);
const resolve = (name) => {
  const value = raw.get(name);
  const alias = value.match(/^var\((--cd-[\w-]+)\)$/);
  return alias
    ? resolve(alias[1])
    : value.replace(/\s+/g, ' ').replace(/\(\s/g, '(').replace(/\s\)/g, ')');
};
const PREFIX = {
  color: 'color-',
  spacing: 'space-',
  radius: 'radius-',
  stroke: 'stroke-',
  motion: 'motion-',
  typography: '',
};
const normalize = (type, value) => {
  if (type === 'fontFamily')
    return value.split(',').map((n) => n.trim().replace(/^['"]|['"]$/g, ''));
  if (type === 'cubicBezier' || type === 'color') return value.replace(/\s+/g, '').toLowerCase();
  if (type === 'dimension' || type === 'duration') return value.replace(/^0\./, '.');
  return Number.isNaN(Number(value)) ? value : Number(value);
};

test('cada token do JSON volta ao mesmo valor do tokens.css', () => {
  let count = 0;
  for (const [group, entries] of Object.entries(tokens)) {
    if (group.startsWith('$')) continue;
    for (const [key, { $type, $value }] of Object.entries(entries)) {
      const property = `--cd-${PREFIX[group]}${key}`;
      assert.ok(raw.has(property), `${property} não existe em tokens.css`);
      assert.deepEqual(
        normalize($type, toCss($type, $value)),
        normalize($type, resolve(property)),
        property,
      );
      count++;
    }
  }
  assert.ok(count >= 50, `poucos tokens conferidos: ${count}`);
});

test('a curva linear() fica explícita na extensão, com o CSS original', () => {
  const ext = tokens.$extensions[EXTENSION_KEY];
  assert.equal(ext.format, 'DTCG 2025.10');
  assert.equal(tokens.motion['easing-spring'], undefined);
  const spring = ext.cssOnly['motion.easing-spring'];
  assert.equal(spring.css, resolve(spring.cssProperty));
  assert.match(spring.css, /^linear\(/);
  // Todo token --cd-motion-easing-* aparece em um dos dois lugares.
  for (const name of raw.keys())
    if (name.startsWith('--cd-motion-easing-'))
      assert.ok(tokens.motion[name.slice(12)] || ext.cssOnly[`motion.${name.slice(12)}`], name);
});

test('a auditoria de contraste continua AA e bate com as cores exportadas', () => {
  const { contrast } = tokens.$extensions[EXTENSION_KEY];
  assert.ok(contrast.length >= 5);
  const colors = Object.values(tokens.color).map(({ $value }) => toCss('color', $value));
  for (const pair of contrast) {
    assert.ok(pair.ratio >= 4.5, pair.pair);
    assert.ok(colors.includes(pair.foreground) && colors.includes(pair.background), pair.pair);
  }
});

test('--check rejeita uma string CSS num token tipado', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dtcg-check-'));
  try {
    for (const path of [
      'scripts/export-tokens.mjs',
      'scripts/dtcg.mjs',
      'src/shared/tokens.css',
      'public/brand/tokens.json',
    ])
      cpSync(join(root, path), join(dir, path), { recursive: true });
    const script = join(dir, 'scripts/export-tokens.mjs');
    execFileSync(process.execPath, [script, '--check']);

    const broken = structuredClone(tokens);
    broken.motion['duration-feedback'].$value = '160ms';
    writeFileSync(join(dir, 'public/brand/tokens.json'), JSON.stringify(broken, null, 2) + '\n');
    const result = spawnSync(process.execPath, [script, '--check'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /não segue o DTCG 2025\.10/);
    assert.match(result.stderr, /duration-feedback\.\$value: duration espera \{value, unit\}/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
