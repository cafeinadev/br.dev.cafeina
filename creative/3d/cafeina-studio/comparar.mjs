// CS08 · Gera uma revisão privada em arquivo único. Rode fora do build web.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = realpathSync(join(here, '../../..'));
const [out, movie, concepts, previous] = process.argv.slice(2);
assert(out && movie && concepts, 'Informe a pasta de renders, o reel v02 e a pasta de estudos.');
assert(relative(root, realpathSync(out)).startsWith('..' + sep), 'Guarde a prova fora do Git.');

// A tabela da direção de arte é a fonte dos nomes e hashes dos originais.
const guide = readFileSync(join(here, 'README.md'), 'utf8');
const files = [...guide.matchAll(/\x60([^\x60\n]+)\x60\s*\|\s*\x60([0-9a-f]{64})\x60/g)];
assert.equal(files.length, 4, 'Confira a tabela de referências de CS01.');
function source(i) {
  const [, path, digest] = files[i];
  const data = readFileSync(i ? join(concepts, path) : movie);
  assert.equal(createHash('sha256').update(data).digest('hex'), digest, path);
  return data;
}

function png(buffer, resolution) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const size = [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  if (resolution) assert.deepEqual(size, resolution, 'Use os renders a 100%.');
  return 'data:image/png;base64,' + buffer.toString('base64');
}

const proof = (dir) => JSON.parse(readFileSync(join(dir, 'checagem.json'), 'utf8'));
const current = proof(out);
const prior = previous && proof(previous);
if (prior) assert.deepEqual(prior.cameras, current.cameras, 'As câmeras devem coincidir.');
source(0);
const vertical = [1080, 1920];
const images = {
  filme: png(
    execFileSync(
      'ffmpeg',
      [
        '-loglevel',
        'error',
        '-i',
        realpathSync(movie),
        '-vf',
        'select=eq(n\\,120)',
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-vcodec',
        'png',
        'pipe:1',
      ],
      { maxBuffer: 16 * 1024 * 1024 },
    ),
    vertical,
  ),
  1: png(source(1)),
  2: png(source(2)),
  3: png(source(3)),
};
function view(dir, report, key) {
  const image = readFileSync(join(dir, key + '.png'));
  assert.equal(createHash('sha256').update(image).digest('hex'), report.renders[key].sha256, key);
  return png(image, key === 'A' ? vertical : [1920, 1080]);
}
for (const key of 'ABC') {
  images[key] = view(out, current, key);
  if (prior) images['antes' + key] = view(previous, prior, key);
}
const styles = readFileSync(join(root, 'src/shared/tokens.css'), 'utf8').replaceAll(
  /url\('\/brand\/fonts\/(Friends-[\w-]+\.woff2)'\)/g,
  (_, font) =>
    'url(data:font/woff2;base64,' +
    readFileSync(join(root, 'public/brand/fonts', font)).toString('base64') +
    ')',
);
const html = readFileSync(join(here, 'comparativo.html'), 'utf8')
  .replace('/* TOKENS */', () => styles)
  .replace('/* IMAGENS */ null', () => JSON.stringify(images));
writeFileSync(join(out, 'comparativo.html'), html, { flag: 'wx' });
