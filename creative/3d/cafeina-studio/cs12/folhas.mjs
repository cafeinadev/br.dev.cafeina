// Folhas de CS12. Uso: node folhas.mjs <pasta de studio_finish_check.py com ANTES>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = realpathSync(join(here, '../../../../'));
const out = realpathSync(process.argv[2]);
assert(relative(root, out).startsWith('..' + sep), 'Provas fora do Git.');
const { color } = JSON.parse(readFileSync(join(root, 'public/brand/tokens.json')));
const bg = color['background-page'].$value.hex;
const ink = color['brand-energy'].$value.hex;
const font = 'public/brand/fonts/Friends-SemiBold.ttf';
const { cameras } = JSON.parse(
  readFileSync(join(root, 'creative/3d/cafeina-studio/presets.json'), 'utf8'),
);
const W = 720;
const H = 405;
const GAP = 24;
const LABEL = 52;

// Cada célula é [arquivo, legenda, recorte]. O recorte sai em 1:1, sem reamostrar.
function sheet(name, title, columns, cells, size = [W, H], quality = 84) {
  const [w, h] = size;
  const rows = Math.ceil(cells.length / columns);
  const width = columns * (w + GAP) + GAP;
  const height = 88 + rows * (h + LABEL);
  const text = (value, x, y, px) =>
    `drawtext=fontfile=${font}:text='${value}':x=${x}:y=${y}:fontsize=${px}:fontcolor=${ink}`;
  const at = (i) => [GAP + (i % columns) * (w + GAP), 80 + Math.floor(i / columns) * (h + LABEL)];
  const chain = cells.map(([, , crop], i) =>
    crop
      ? `[${i}:v]crop=${w}:${h}:${crop.join(':')}[i${i}]`
      : `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease[i${i}]`,
  );
  chain.push(`color=${bg}:s=${width}x${height}:d=1[b0]`);
  cells.forEach((_, i) => {
    const [x, y] = at(i);
    chain.push(`[b${i}][i${i}]overlay=${x}:${y}[b${i + 1}]`);
  });
  const labels = cells.map(([, label], i) => text(label, at(i)[0], at(i)[1] + h + 10, 26));
  chain.push(`[b${cells.length}]${[text(title, GAP, 22, 34), ...labels].join(',')}`);
  execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      ...cells.flatMap(([file]) => ['-i', join(out, file + '.png')]),
      '-filter_complex',
      chain.join(';'),
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      String(quality),
      join(here, name + '.webp'),
    ],
    { cwd: root, stdio: 'inherit' },
  );
}

const title = (value) => 'Cafeína Studio    /    CS12    /    ' + value;
const pair = (id, label, crop) => [
  ['antes-' + id, label + ', antes', crop],
  [id, label + ', depois', crop],
];
const views = ['geral', 'bancada', 'braco', 'lounge', 'mezanino'];
sheet(
  'antes-depois',
  title('Antes e depois do acabamento'),
  2,
  views.flatMap((id) => pair(id, cameras[id].nome)),
);
sheet('detalhes', title('Recortes em 1 para 1'), 2, [
  ...pair('lounge', 'Lounge', [700, 480]),
  ...pair('geral', 'Geral', [0, 560]),
  ...pair('braco', 'Oficina', [900, 640]),
  ...pair('bancada', 'Bancada', [180, 1380]),
  ...pair('mezanino', 'Mezanino', [560, 20]),
  ...pair('mezanino', 'Mezanino', [700, 675]),
]);
if (existsSync(join(out, 'previa-passes.png')))
  sheet(
    'passes',
    title('Profundidade, normal e objeto'),
    1,
    [['previa-passes', 'Vista geral. Cores só para leitura. Os valores ficam no EXR']],
    [2160, 405],
  );
