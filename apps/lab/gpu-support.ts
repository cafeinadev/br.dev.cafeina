/**
 * Detecção de WebGPU compartilhada (2.9): as mesmas mensagens do VFX Bench (#57), para que o
 * motivo de cada fallback seja visível e igual em todo o Lab.
 */
export async function webGpuUnavailableReason(): Promise<string | null> {
  if (!navigator.gpu) return 'navigator.gpu ausente neste navegador';
  const adapter = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adapter) return 'requestAdapter() não encontrou um adaptador de GPU';
  return null;
}

/**
 * Espera o navegador aceitar WebGL2, por até 1,5 s. Quando o WebGPU derruba o processo da GPU, o
 * navegador o reabre em algumas dezenas de milissegundos, e até lá getContext('webgl2') devolve
 * null. Sem esta espera, a cena desistia do WebGL2 e ficava no pôster. Cada tentativa usa um canvas
 * descartável. Devolve false se o WebGL2 não vier.
 */
export async function webgl2Ready(): Promise<boolean> {
  const limit = performance.now() + 1500;
  for (;;) {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl && !gl.isContextLost()) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    }
    if (performance.now() >= limit) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * O navegador desenha sem placa de vídeo (SwiftShader, llvmpipe)? As cenas pesadas usam isso para
 * baixar a resolução e a sombra; com GPU a qualidade é sempre a cheia.
 */
export function isSoftwareGpu(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software|basic render/i.test(name);
}

type SceneBackend = 'WebGPU' | 'WebGL2' | 'poster';
export type GpuReport = [backend: SceneBackend | 'software', reason: string];

declare global {
  interface Window {
    /** Fila até a métrica de campo carregar; depois, a própria métrica recebe cada aviso. */
    labGpu?: { push(report: () => GpuReport): void };
  }
}

/** Motivos resumidos para a métrica de campo: a mensagem do driver nunca sai do navegador. */
const REASONS = [
  [/navigator\.gpu/, 'no-api'],
  [/requestAdapter/, 'no-adapter'],
  [/requestDevice/, 'no-device'],
  [/perdido/, 'lost'],
  [/desenho em WebGPU/, 'probe'],
] as const;

/**
 * Cada cena que tenta WebGPU avisa em que backend abriu, com o motivo quando caiu para WebGL2 ou
 * para o pôster (#207). Quem só tem WebGPU (partículas) ou só WebGL não avisa, porque ali a falta
 * do outro backend não é uma queda. A busca por GPU em software só roda se a métrica pedir.
 */
export function reportBackend(backend: SceneBackend, why = ''): void {
  const queue: NonNullable<Window['labGpu']> = (window.labGpu ??= []);
  queue.push(() => [
    backend !== 'poster' && isSoftwareGpu() ? 'software' : backend,
    why && (REASONS.find(([pattern]) => pattern.test(why))?.[1] ?? 'other'),
  ]);
}
