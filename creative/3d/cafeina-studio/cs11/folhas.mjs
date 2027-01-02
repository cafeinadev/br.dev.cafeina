// Folhas de contato das provas do Blender. Uso: node folhas.mjs <pasta de studio_presets_check.py>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../../../../', import.meta.url)));
const out = realpathSync(process.argv[2]);
assert(relative(root, out).startsWith('..' + sep), 'Provas fora do Git.');
const { color } = JSON.parse(readFileSync(join(root, 'public/brand/tokens.json')));
const bg = color['background-page'].$value.hex;
const ink = color['brand-energy'].$value.hex;
const font = 'public/brand/fonts/Friends-SemiBold.ttf';
const { renders } = JSON.parse(readFileSync(join(out, 'checagem.json')));
const { cameras, horarios } = JSON.parse(
  readFileSync(join(root, 'creative/3d/cafeina-studio/presets.json')),
);
const W = 720;
const H = 405;
const GAP = 24;
const LABEL = 52;

function sheet(name, title, columns, cells) {
  const rows = Math.ceil(cells.length / columns);
  const width = columns * (W + GAP) + GAP;
  const height = 88 + rows * (H + LABEL);
  const text = (value, x, y, size) =>
    `drawtext=fontfile=${font}:text='${value}':x=${x}:y=${y}:fontsize=${size}:fontcolor=${ink}`;
  const at = (i) => [GAP + (i % columns) * (W + GAP), 80 + Math.floor(i / columns) * (H + LABEL)];
  const chain = cells.map(
    (_, i) => `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease[i${i}]`,
  );
  chain.push(`color=${bg}:s=${width}x${height}:d=1[b0]`);
  cells.forEach((_, i) => {
    const [x, y] = at(i);
    chain.push(`[b${i}][i${i}]overlay=${x}:${y}[b${i + 1}]`);
  });
  const labels = cells.map(([, label], i) => text(label, at(i)[0], at(i)[1] + H + 10, 26));
  chain.push(`[b${cells.length}]${[text(title, GAP, 22, 34), ...labels].join(',')}`);
  for (const [file] of cells) {
    const sha = createHash('sha256')
      .update(readFileSync(join(out, file + '.png')))
      .digest('hex');
    assert.equal(sha, renders[file], file);
  }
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
      join(out, name + '.png'),
    ],
    { cwd: root, stdio: 'inherit' },
  );
}

const title = (value) => 'Cafeína Studio    /    CS11    /    ' + value;
sheet(
  'folha-horarios',
  title('Uma câmera, quatro horários'),
  2,
  Object.entries(horarios).map(([id, { nome }]) => ['horario-' + id, nome]),
);
sheet(
  'folha-cameras',
  title('Sete câmeras na hora azul'),
  3,
  Object.entries(cameras).map(([id, { nome }]) => [
    id === 'geral' ? 'horario-hora-azul' : 'camera-' + id,
    nome,
  ]),
);
sheet('folha-chuva', title('Chuva estática'), 2, [
  ['chuva-geral-None', 'Hora azul, seco'],
  ['chuva-geral-estatica', 'Hora azul, chuva'],
  ...Object.entries(horarios).map(([id, { nome }]) => ['chuva-janela-' + id, 'Janela, ' + nome]),
]);
