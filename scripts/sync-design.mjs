import { readFileSync, writeFileSync } from 'node:fs';

const tokensFile = new URL('../src/shared/tokens.css', import.meta.url);
const designFile = new URL('../DESIGN.md', import.meta.url);
const tokens = new Map(
  Array.from(
    readFileSync(tokensFile, 'utf8').matchAll(/^\s*(--cd-[\w-]+):\s*([^;]+);/gm),
    ([, name, value]) => [name, value.trim()],
  ),
);

function token(name) {
  const value = tokens.get('--cd-' + name);
  if (!value) throw new Error('Token ausente: --cd-' + name);
  const alias = value.match(/^var\(--cd-([\w-]+)\)$/);
  return alias ? token(alias[1]) : value;
}

const font = token('font-family-brand')
  .split(',')[0]
  .replace(/^['"]|['"]$/g, '');
const generated = `colors:
  primary: '${token('color-brand-energy')}'
  graphite: '${token('color-brand-graphite')}'
  background: '${token('color-background-page')}'
  surface: '${token('color-surface-elevated-dark')}'
  on-background: '${token('color-text-primary')}'
  on-primary: '${token('color-neutral-black')}'
typography:
  body:
    fontFamily: '${font}'
    fontWeight: ${token('font-weight-regular')}
    lineHeight: ${token('line-height-normal')}
  label:
    fontFamily: '${font}'
    fontWeight: ${token('font-weight-semibold')}
  heading:
    fontFamily: '${font}'
    fontWeight: ${token('font-weight-ultrabold')}
    lineHeight: ${token('line-height-tight')}
spacing:
  xs: ${token('space-4')}
  sm: ${token('space-8')}
  md: ${token('space-16')}
  lg: ${token('space-24')}
  xl: ${token('space-32')}
rounded:
  sm: ${token('radius-sm')}
  md: ${token('radius-md')}
  lg: ${token('radius-lg')}
  full: ${token('radius-pill')}
`;

const current = readFileSync(designFile, 'utf8');
const frontmatter = /^(---\r?\n[\s\S]*?)^colors:\r?\n[\s\S]*?(?=^components:)/m;
if (!frontmatter.test(current))
  throw new Error('O bloco de tokens do DESIGN.md não foi encontrado.');
const updated = current.replace(frontmatter, (_, prefix) => prefix + generated);

if (process.argv.includes('--check')) {
  if (current !== updated) {
    console.error('DESIGN.md está fora de sincronia. Execute npm run sync:design.');
    process.exitCode = 1;
  }
} else if (current !== updated) {
  writeFileSync(designFile, updated);
}
