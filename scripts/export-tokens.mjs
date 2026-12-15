import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const tokensFile = new URL('../src/shared/tokens.css', import.meta.url);
const outputFile = new URL('../public/brand/tokens.json', import.meta.url);

const rawTokens = new Map(
  Array.from(
    readFileSync(tokensFile, 'utf8').matchAll(/^\s*(--cd-[\w-]+):\s*([^;]+);/gm),
    ([, name, value]) => [name, value.trim()],
  ),
);

function resolveToken(name) {
  const fullName = name.startsWith('--cd-') ? name : `--cd-${name}`;
  const value = rawTokens.get(fullName);
  if (!value) throw new Error(`Token ausente: ${fullName}`);
  const alias = value.match(/^var\((--cd-[\w-]+)\)$/);
  return alias ? resolveToken(alias[1]) : value;
}

function parseColor(value) {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const int = Number.parseInt(hex[1], 16);
    return [(int >> 16) & 255, (int >> 8) & 255, int & 255, 1];
  }

  const rgba = value.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)$/i,
  );
  if (rgba) {
    return [
      Number(rgba[1]),
      Number(rgba[2]),
      Number(rgba[3]),
      rgba[4] === undefined ? 1 : Number(rgba[4]),
    ];
  }

  throw new Error(`Cor não suportada para auditoria WCAG: ${value}`);
}

function compositeOver(fg, bg) {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function relativeLuminance([r, g, b]) {
  const linear = [r, g, b].map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(fgValue, bgValue) {
  const bg = parseColor(bgValue);
  const fgRaw = parseColor(fgValue);
  const fg = fgRaw[3] < 1 ? compositeOver(fgRaw, bg) : fgRaw;
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const AUDIT_PAIRS = [
  {
    pair: 'brand-energy-on-background-page',
    fgToken: 'color-brand-energy',
    bgToken: 'color-background-page',
  },
  {
    pair: 'neutral-black-on-brand-energy',
    fgToken: 'color-neutral-black',
    bgToken: 'color-brand-energy',
  },
  {
    pair: 'text-primary-on-surface-elevated-dark',
    fgToken: 'color-text-primary',
    bgToken: 'color-surface-elevated-dark',
  },
  {
    pair: 'text-muted-on-dark-on-background-page',
    fgToken: 'color-text-muted-on-dark',
    bgToken: 'color-background-page',
  },
  {
    pair: 'text-primary-on-background-deep',
    fgToken: 'color-text-primary',
    bgToken: 'color-background-deep',
  },
];

const contrastAudit = AUDIT_PAIRS.map(({ pair, fgToken, bgToken }) => {
  const foreground = resolveToken(fgToken);
  const background = resolveToken(bgToken);
  const ratio = Number(contrastRatio(foreground, background).toFixed(2));
  if (ratio < 4.5) {
    throw new Error(
      `Falha no critério WCAG AA (${ratio}:1 < 4.5:1) para ${pair} (${foreground} sobre ${background})`,
    );
  }
  return {
    pair,
    foreground,
    background,
    ratio,
    level: ratio >= 7 ? 'AAA' : 'AA',
  };
});

function inferType(shortName, value) {
  if (shortName.startsWith('color-'))
    return { group: 'color', key: shortName.slice(6), type: 'color' };
  if (shortName.startsWith('font-family-'))
    return { group: 'typography', key: shortName, type: 'fontFamily' };
  if (shortName.startsWith('font-weight-'))
    return { group: 'typography', key: shortName, type: 'fontWeight' };
  if (shortName.startsWith('line-height-'))
    return { group: 'typography', key: shortName, type: 'number', cast: Number };
  if (shortName.startsWith('space-'))
    return { group: 'spacing', key: shortName.slice(6), type: 'dimension' };
  if (shortName.startsWith('radius-'))
    return { group: 'radius', key: shortName.slice(7), type: 'dimension' };
  if (shortName.startsWith('stroke-'))
    return { group: 'stroke', key: shortName.slice(7), type: 'dimension' };
  if (shortName.startsWith('motion-duration-'))
    return { group: 'motion', key: shortName.slice(7), type: 'duration' };
  // DTCG only types cubic-bezier easings; a CSS linear() curve is exported untyped, as raw CSS.
  if (shortName.startsWith('motion-easing-') && value.startsWith('linear('))
    return { group: 'motion', key: shortName.slice(7), type: null };
  if (shortName.startsWith('motion-easing-'))
    return { group: 'motion', key: shortName.slice(7), type: 'cubicBezier' };
  if (shortName.startsWith('motion-'))
    return { group: 'motion', key: shortName.slice(7), type: 'number', cast: Number };
  if (value.startsWith('#') || value.startsWith('rgb'))
    return { group: 'color', key: shortName, type: 'color' };
  return null;
}

const groups = {
  color: {},
  typography: {},
  spacing: {},
  radius: {},
  stroke: {},
  motion: {},
};

for (const [fullName] of rawTokens) {
  const shortName = fullName.replace(/^--cd-/, '');
  const resolved = resolveToken(fullName);
  const info = inferType(shortName, resolved);
  if (!info) continue;
  // Collapse whitespace so multi-line values (e.g. a formatted linear() curve) export on one line.
  const flat = resolved.replace(/\s+/g, ' ').replace(/\(\s/g, '(').replace(/\s\)/g, ')');
  const finalValue = info.cast ? info.cast(flat) : flat;
  groups[info.group][info.key] = info.type
    ? { $value: finalValue, $type: info.type }
    : { $value: finalValue, $description: 'CSS linear() easing; no DTCG type equivalent.' };
}

const payload = {
  $description: 'Cafeína Dev Design System tokens in W3C DTCG format with WCAG 2.1 contrast audit.',
  version: '2.8',
  source: 'src/shared/tokens.css',
  ...groups,
  $extensions: {
    'cafeina.contrast': contrastAudit,
  },
};

const serialized = JSON.stringify(payload, null, 2) + '\n';
const existing = existsSync(outputFile) ? readFileSync(outputFile, 'utf8') : null;

if (process.argv.includes('--check')) {
  if (existing !== serialized) {
    console.error(
      'public/brand/tokens.json está fora de sincronia. Execute npm run tokens:export.',
    );
    process.exitCode = 1;
  }
} else if (existing !== serialized) {
  mkdirSync(dirname(outputFile.pathname), { recursive: true });
  writeFileSync(outputFile, serialized);
}
