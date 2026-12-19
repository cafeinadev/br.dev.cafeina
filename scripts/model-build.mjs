// model:build — pipeline Blender → glTF → meshopt → apps/lab/media (2.9 / #71).
// Uso: npm run model:build            (usa `blender` do PATH ou BLENDER=/caminho/blender)
//      BLENDER_PYTHON=python3 npm run model:build   (módulo bpy do PyPI, sem interface)
// Gera caneca.glb, caneca-conica.glb e copo-termico.glb (comprimidos com gltfpack -cc, EXT_meshopt_compression), o pôster
// caneca-poster.webp e os quadros narrativa-<cena>.webp do storyboard da narrativa de
// rolagem (#73), todos renderizados no Cycles a partir do próprio modelo.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRoutes } from './routes.mjs';

export const MAX_MODEL_BYTES = loadRoutes().bundles.modelBytes;
export const MAX_POSTER_BYTES = 90 * 1024;
const OUT_DIR = resolve('apps/lab/media');
const SCRIPT = resolve('scripts/blender/caneca.py');
const STUDIO_SCRIPT = resolve('scripts/blender/estudio.py');
const CONICA_SCRIPT = resolve('scripts/blender/caneca_conica.py');
const TERMICO_SCRIPT = resolve('scripts/blender/copo_termico.py');

const work = mkdtempSync(join(tmpdir(), 'cafeina-model-'));
const rawGlb = join(work, 'caneca.glb');
const posterPng = join(work, 'caneca-poster.png');
const storyboard = join(work, 'storyboard');
const rawStudio = join(work, 'estudio.glb');
const studioPng = join(work, 'estudio-poster.png');
const rawConica = join(work, 'caneca-conica.glb');
const rawTermico = join(work, 'copo-termico.glb');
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

  // Estúdio virtual (#74): importa a caneca bruta e monta os pedestais com os projetos.
  if (process.env.BLENDER_PYTHON) {
    run(process.env.BLENDER_PYTHON, [STUDIO_SCRIPT, rawGlb, rawStudio, studioPng]);
  } else {
    run(process.env.BLENDER || 'blender', [
      '-b',
      '-P',
      STUDIO_SCRIPT,
      '--',
      rawGlb,
      rawStudio,
      studioPng,
    ]);
  }

  // Caneca cônica de sublimação e copo térmico: outras opções do Produto 3D, com a estampa
  // e a gravação em WebP.
  for (const [script, out] of [
    [CONICA_SCRIPT, rawConica],
    [TERMICO_SCRIPT, rawTermico],
  ]) {
    if (process.env.BLENDER_PYTHON) {
      run(process.env.BLENDER_PYTHON, [script, out]);
    } else {
      run(process.env.BLENDER || 'blender', ['-b', '-P', script, '--', out]);
    }
  }

  mkdirSync(OUT_DIR, { recursive: true });
  // -kn mantém os nós obj-<id> que o visualizador do estúdio procura.
  const studioGlb = join(OUT_DIR, 'estudio.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawStudio, '-o', studioGlb, '-cc', '-kn']);
  const glb = join(OUT_DIR, 'caneca.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawGlb, '-o', glb, '-cc']);
  const conicaGlb = join(OUT_DIR, 'caneca-conica.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawConica, '-o', conicaGlb, '-cc']);
  const termicoGlb = join(OUT_DIR, 'copo-termico.glb');
  run(resolve('node_modules/.bin/gltfpack'), ['-i', rawTermico, '-o', termicoGlb, '-cc']);

  const toWebp = (png, webp, alpha = false) => {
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
        ...(alpha ? ['-pix_fmt', 'yuva420p'] : []),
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
  // O pôster da caneca tem fundo transparente: o gradiente do palco (#p3d-stage) fica atrás.
  const size = toWebp(posterPng, join(OUT_DIR, 'caneca-poster.webp'), true);
  toWebp(studioPng, join(OUT_DIR, 'estudio-poster.webp'));
  const frames = readdirSync(storyboard).filter((file) => file.endsWith('.png'));
  for (const frame of frames) {
    toWebp(join(storyboard, frame), join(OUT_DIR, frame.replace(/\.png$/, '.webp')));
  }

  const glbSize = statSync(glb).size;
  for (const file of [glb, studioGlb, conicaGlb, termicoGlb]) {
    const bytes = statSync(file).size;
    if (bytes > MAX_MODEL_BYTES) {
      throw new Error(`${file} com ${bytes} B passa do teto de ${MAX_MODEL_BYTES} B.`);
    }
  }
  console.log(
    `✓ caneca.glb ${(glbSize / 1024).toFixed(1)} KiB · caneca-poster.webp ${(size / 1024).toFixed(1)} KiB · estudio.glb ${(statSync(studioGlb).size / 1024).toFixed(1)} KiB · caneca-conica.glb ${(statSync(conicaGlb).size / 1024).toFixed(1)} KiB · copo-termico.glb ${(statSync(termicoGlb).size / 1024).toFixed(1)} KiB · ${frames.length} quadros de storyboard`,
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
