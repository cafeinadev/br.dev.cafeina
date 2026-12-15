// model:build — pipeline Blender → glTF → meshopt → src/design-system/lab/media (2.9 / #71).
// Uso: npm run model:build            (usa `blender` do PATH ou BLENDER=/caminho/blender)
//      BLENDER_PYTHON=python3 npm run model:build   (módulo bpy do PyPI, sem interface)
// Gera caneca.glb (comprimido com gltfpack -cc, EXT_meshopt_compression), o pôster
// caneca-poster.webp e os quadros narrativa-<cena>.webp do storyboard da narrativa de
// rolagem (#73), todos renderizados no Cycles a partir do próprio modelo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const MAX_MODEL_BYTES = 120 * 1024;
export const MAX_POSTER_BYTES = 90 * 1024;
const OUT_DIR = resolve('src/design-system/lab/media');
const SCRIPT = resolve('scripts/blender/caneca.py');

const work = mkdtempSync(join(tmpdir(), 'cafeina-model-'));
const rawGlb = join(work, 'caneca.glb');
const posterPng = join(work, 'caneca-poster.png');
const storyboard = join(work, 'storyboard');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });

try {
  if (process.env.BLENDER_PYTHON) {
    run(process.env.BLENDER_PYTHON, [SCRIPT, rawGlb, posterPng, '--storyboard', storyboard]);
  } else {
    run(process.env.BLENDER || 'blender', [
      '-b',
      '-P',
      SCRIPT,
      '--',
      rawGlb,
      posterPng,
      '--storyboard',
      storyboard,
    ]);
  }

  mkdirSync(OUT_DIR, { recursive: true });
  const glb = join(OUT_DIR, 'caneca.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawGlb, '-o', glb, '-cc']);

  const toWebp = (png, webp) => {
    let bytes = Infinity;
    for (const quality of [82, 74, 66, 58, 50]) {
      run('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        png,
        '-c:v',
        'libwebp',
        '-quality',
        String(quality),
        webp,
      ]);
      bytes = statSync(webp).size;
      if (bytes <= MAX_POSTER_BYTES) break;
    }
    if (bytes > MAX_POSTER_BYTES) {
      throw new Error(`${webp} com ${bytes} B passa do teto de ${MAX_POSTER_BYTES} B.`);
    }
    return bytes;
  };
  const size = toWebp(posterPng, join(OUT_DIR, 'caneca-poster.webp'));
  const frames = readdirSync(storyboard).filter((file) => file.endsWith('.png'));
  for (const frame of frames) {
    toWebp(join(storyboard, frame), join(OUT_DIR, frame.replace(/\.png$/, '.webp')));
  }

  const glbSize = statSync(glb).size;
  if (glbSize > MAX_MODEL_BYTES) {
    throw new Error(`caneca.glb com ${glbSize} B passa do teto de ${MAX_MODEL_BYTES} B.`);
  }
  console.log(
    `✓ caneca.glb ${(glbSize / 1024).toFixed(1)} KiB · caneca-poster.webp ${(size / 1024).toFixed(1)} KiB · ${frames.length} quadros de storyboard`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
