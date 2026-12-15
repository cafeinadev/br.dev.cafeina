// model:build — pipeline Blender → glTF → meshopt → src/design-system/lab/media (2.9 / #71).
// Uso: npm run model:build            (usa `blender` do PATH ou BLENDER=/caminho/blender)
//      BLENDER_PYTHON=python3 npm run model:build   (módulo bpy do PyPI, sem interface)
// Gera caneca.glb (comprimido com gltfpack -cc, EXT_meshopt_compression) e o pôster
// caneca-poster.webp renderizado no Cycles a partir do próprio modelo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const MAX_MODEL_BYTES = 120 * 1024;
export const MAX_POSTER_BYTES = 90 * 1024;
const OUT_DIR = resolve('src/design-system/lab/media');
const SCRIPT = resolve('scripts/blender/caneca.py');

const work = mkdtempSync(join(tmpdir(), 'cafeina-model-'));
const rawGlb = join(work, 'caneca.glb');
const posterPng = join(work, 'caneca-poster.png');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });

try {
  if (process.env.BLENDER_PYTHON) {
    run(process.env.BLENDER_PYTHON, [SCRIPT, rawGlb, posterPng]);
  } else {
    run(process.env.BLENDER || 'blender', ['-b', '-P', SCRIPT, '--', rawGlb, posterPng]);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const glb = join(OUT_DIR, 'caneca.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawGlb, '-o', glb, '-cc']);

  const poster = join(OUT_DIR, 'caneca-poster.webp');
  let size = Infinity;
  for (const quality of [82, 74, 66, 58, 50]) {
    run('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      posterPng,
      '-c:v',
      'libwebp',
      '-quality',
      String(quality),
      poster,
    ]);
    size = statSync(poster).size;
    if (size <= MAX_POSTER_BYTES) break;
  }

  const glbSize = statSync(glb).size;
  if (glbSize > MAX_MODEL_BYTES)
    throw new Error(`caneca.glb com ${glbSize} B passa do teto de ${MAX_MODEL_BYTES} B.`);
  if (size > MAX_POSTER_BYTES)
    throw new Error(`Pôster com ${size} B passa do teto de ${MAX_POSTER_BYTES} B.`);
  console.log(
    `✓ caneca.glb ${(glbSize / 1024).toFixed(1)} KiB · caneca-poster.webp ${(size / 1024).toFixed(1)} KiB`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
