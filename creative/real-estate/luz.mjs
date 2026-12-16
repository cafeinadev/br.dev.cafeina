// Ensaio local. Nunca escreve nas cinco texturas do shader.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dimensions, execute } from '../../scripts/real-estate.mjs';
const [, , server, mask, ratioArg, output = 'tmp/luz-candidata.png'] = process.argv;
const ratio = ratioArg === undefined ? 1 : Number(ratioArg);
if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1 || (ratioArg !== undefined && !mask))
  throw Error('Informe uma máscara e uma intensidade entre 0 e 1.');
const files = {
  1: execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      'src/design-system/lab/media/depth/luz-fg.webp',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-',
    ],
    { maxBuffer: 8 * 1024 * 1024 },
  ),
};
if (mask) files[2] = await readFile(mask);
const graph = {
  1: { class_type: 'LoadImage', inputs: {} },
  ...(mask
    ? {
        2: { class_type: 'LoadImageMask', inputs: { channel: 'red' } },
        3: { class_type: 'InvertMask', inputs: { mask: ['2', 0] } },
      }
    : { 3: { class_type: 'ThresholdMask', inputs: { mask: ['1', 1], value: 0.5 } } }),
  4: { class_type: 'JoinImageWithAlpha', inputs: { image: ['1', 0], alpha: ['3', 0] } },
  7: { class_type: 'SaveImage', inputs: { images: ['4', 0] } },
};
if (mask && ratio !== 1) {
  const [width, height] = dimensions(files[1]).split('×').map(Number);
  const solid = (value) => ({ class_type: 'SolidMask', inputs: { value, width, height } });
  const combine = (operation, destination, source) => ({
    class_type: 'MaskComposite',
    inputs: { operation, destination, source, x: 0, y: 0 },
  });
  graph['10'] = solid(1 - ratio);
  graph['11'] = solid(ratio);
  graph['12'] = combine('multiply', ['1', 1], ['10', 0]);
  graph['13'] = combine('multiply', ['3', 0], ['11', 0]);
  graph['14'] = combine('add', ['12', 0], ['13', 0]);
  graph['4'].inputs.alpha = ['14', 0];
}

const { data } = await execute(graph, files, { server });
await writeFile(output, data, { flag: 'wx' });
