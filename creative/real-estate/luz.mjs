// Ensaio local. Nunca escreve nas cinco texturas do shader.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { execute } from '../../scripts/real-estate.mjs';
const [, , server, mask] = process.argv;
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
const { data } = await execute(graph, files, { server });
await writeFile('tmp/luz-candidata.png', data, { flag: 'wx' });
