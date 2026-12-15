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
