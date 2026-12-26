// video — cria, confere e renderiza vídeos com o HyperFrames (HTML + CSS + GSAP → MP4).
// Uso: npm run video -- <comando> <projeto> [-- opções do hyperframes]
//   novo <slug>      cria creative/video/<slug>/ a partir do modelo vertical da marca
//   gravar <slug>    roda o gravar.mjs do projeto (planos gravados do próprio Lab)
//   preparar <slug>  copia fontes, logos e bibliotecas e corta os trechos de midia.json
//   ver <slug>       abre o editor do HyperFrames no navegador
//   conferir <slug>  roda as verificações do HyperFrames (estrutura, layout, contraste)
//   render <slug>    grava o MP4 em dist/video/<slug>.mp4
//
// O HyperFrames fica isolado em creative/video/ (fora dos workspaces) e é instalado no primeiro uso.
// Nada daqui entra nos sites. A telemetria da ferramenta fica desligada.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = resolve(ROOT, 'creative/video');
const COMMANDS = ['novo', 'gravar', 'preparar', 'ver', 'conferir', 'render'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED = ['modelo', 'node-modules'];

/** Arquivos da marca e bibliotecas que todo projeto recebe em assets/marca/ e assets/lib/. */
export const SHARED = {
  'marca/Friends-Regular.woff2': 'public/brand/fonts/Friends-Regular.woff2',
  'marca/Friends-SemiBold.woff2': 'public/brand/fonts/Friends-SemiBold.woff2',
  'marca/Friends-UltraBold.woff2': 'public/brand/fonts/Friends-UltraBold.woff2',
  'marca/horizontal-principal.svg': 'public/brand/logos/horizontal-principal.svg',
  'marca/abertura.riv': 'apps/lab/media/marca-motion.riv',
  'lib/gsap.min.js': 'node_modules/gsap/dist/gsap.min.js',
  'lib/rive.js': 'node_modules/@rive-app/canvas-lite/rive.js',
  'lib/rive.wasm': 'node_modules/@rive-app/canvas-lite/rive.wasm',
  'lib/rive-tempo.js': 'creative/video/rive-tempo.js',
  'lib/video.css': 'creative/video/video.css',
};

/** Valida o comando e o nome do projeto; devolve o erro em texto ou null. */
export function validate(command, slug, exists) {
  if (!COMMANDS.includes(command)) return `Comando desconhecido. Use ${COMMANDS.join(', ')}.`;
  if (!slug || !SLUG.test(slug))
    return 'Informe o projeto com letras minúsculas, números e hífens.';
  if (command === 'novo' && RESERVED.includes(slug)) return `"${slug}" é um nome reservado.`;
  if (command === 'novo' && exists) return `creative/video/${slug} já existe.`;
  if (command !== 'novo' && !exists) return `creative/video/${slug} não existe.`;
  return null;
}

/** Tokens do site com as fontes apontadas para a pasta do projeto. */
export function videoTokens(css) {
  return css.replaceAll("url('/brand/fonts/", "url('");
}

/** Argumentos do FFmpeg para um trecho de midia.json. */
export function cutArgs(cut, source, target) {
  // prettier-ignore
  return ['-v', 'error', '-y', '-ss', String(cut.inicio), '-t', String(cut.duracao), '-i', source,
    '-an', '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-pix_fmt', 'yuv420p', target];
}

function prepare(project) {
  const assets = join(project, 'assets');
  for (const [target, source] of Object.entries(SHARED)) {
    mkdirSync(dirname(join(assets, target)), { recursive: true });
    copyFileSync(resolve(ROOT, source), join(assets, target));
  }
  writeFileSync(
    join(assets, 'marca/tokens.css'),
    videoTokens(readFileSync(resolve(ROOT, 'src/shared/tokens.css'), 'utf8')),
  );
  const list = join(project, 'midia.json');
  if (!existsSync(list)) return;
  const { trechos = [], gravados = [], gerados = [] } = JSON.parse(readFileSync(list, 'utf8'));
  mkdirSync(join(assets, 'planos'), { recursive: true });
  for (const cut of trechos) {
    const source = resolve(ROOT, cut.origem);
    if (!existsSync(source)) throw new Error(`Falta o original ${cut.origem} (fica fora do Git).`);
    execFileSync('ffmpeg', cutArgs(cut, source, join(assets, 'planos', cut.arquivo)));
  }
  for (const { script } of gerados) execFileSync('node', [join(project, script)]);
  const missing = gravados.filter((file) => !existsSync(join(assets, 'planos', file)));
  if (missing.length)
    throw new Error(`Faltam os planos ${missing.join(', ')}. Rode antes o comando gravar.`);
}

async function hyperframes(args, cwd) {
  const bin = join(HOME, 'node_modules/hyperframes/bin/hyperframes.mjs');
  if (!existsSync(bin)) {
    console.log('Instalando o HyperFrames em creative/video/…');
    execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: HOME, stdio: 'inherit' });
  }
  // Usa o Chromium do Playwright, que o repositório já instala, em vez de baixar outro.
  const { chromium } = await import('@playwright/test');
  const env = { ...process.env, DO_NOT_TRACK: '1', HYPERFRAMES_NO_TELEMETRY: '1' };
  if (!env.HYPERFRAMES_BROWSER_PATH && existsSync(chromium.executablePath()))
    env.HYPERFRAMES_BROWSER_PATH = chromium.executablePath();
  const { status } = spawnSync('node', [bin, ...args], { cwd, env, stdio: 'inherit' });
  return status ?? 1;
}

async function main() {
  const [command, slug, ...rest] = process.argv.slice(2).filter((arg) => arg !== '--');
  const project = join(HOME, slug ?? '');
  const problem = validate(command, slug, Boolean(slug) && existsSync(project));
  if (problem) {
    console.error(problem);
    return 1;
  }
  if (command === 'novo') {
    cpSync(join(HOME, 'modelo'), project, {
      recursive: true,
      filter: (path) => !path.includes(join('modelo', 'assets')),
    });
    prepare(project);
    console.log(
      `Projeto criado em creative/video/${slug}/. Veja com: npm run video -- ver ${slug}`,
    );
    return 0;
  }
  if (command === 'gravar') {
    const script = join(project, 'gravar.mjs');
    if (!existsSync(script)) {
      console.error(`creative/video/${slug} não tem gravar.mjs.`);
      return 1;
    }
    return spawnSync('node', [script, ...rest], { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
  }
  prepare(project);
  if (command === 'preparar') return 0;
  if (command === 'ver') return hyperframes(['preview', ...rest], project);
  if (command === 'conferir') return hyperframes(['check', ...rest], project);
  const output = resolve(ROOT, 'dist/video', `${slug}.mp4`);
  mkdirSync(dirname(output), { recursive: true });
  const status = await hyperframes(['render', '--output', output, ...rest], project);
  if (status === 0) console.log(`Vídeo em dist/video/${slug}.mp4`);
  return status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main().catch((error) => {
    console.error(error.message);
    return 1;
  });
}
