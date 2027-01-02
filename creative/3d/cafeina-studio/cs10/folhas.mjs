// Composição local das provas do Blender. Não lê os originais do filme.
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
const { testes } = JSON.parse(readFileSync(join(out, 'provas.json')));
for (const [suffix, label] of [
  ['', 'Estúdio'],
  ['-natal', 'Natal'],
]) {
  const photos = ['repouso', 'aproximacao', 'servir'].map((name) => name + suffix + '.png');
  for (const photo of photos) {
    const sha = createHash('sha256')
      .update(readFileSync(join(out, photo)))
      .digest('hex');
    assert.equal(sha, testes.find((t) => t.png === photo)?.sha256, photo);
  }
  const title = (text, x, y, size) =>
    `drawtext=fontfile=${font}:text='${text}':x=${x}:y=${y}:fontsize=${size}:fontcolor=${ink}`;
  const graph = [
    '[0:v]scale=600:400[a];[1:v]scale=600:400[b];[2:v]scale=600:400[c];[a][b][c]hstack=inputs=3',
    `pad=1848:552:24:80:${bg}`,
    title('Cafeína Studio    /    CS10    /    ' + label, 24, 24, 34),
    ...['Repouso', 'Aproximação', 'Servir'].map((name, i) => title(name, i * 600 + 24, 501, 28)),
  ];
  execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-n',
      ...photos.flatMap((p) => ['-i', join(out, p)]),
      '-filter_complex',
      graph.join(','),
      '-frames:v',
      '1',
      join(out, 'folha' + suffix + '.png'),
    ],
    { cwd: root, stdio: 'inherit' },
  );
}
