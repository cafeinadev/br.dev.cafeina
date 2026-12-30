/**
 * Métricas de campo do Lab (#207): LCP, CLS e INP de quem visita, mais o backend gráfico em que as
 * cenas abriram. Um único envio, na primeira vez que a página sai da tela, sem cookie, sem
 * identificador e sem repetição. O Worker em worker/index.ts valida e grava.
 *
 * Não envia nada com Do Not Track, Global Privacy Control ou navegador automatizado.
 */
import type { GpuReport } from './gpu-support';

/** O que vai no POST /_vitals. Todo texto sai de uma lista fechada. */
export interface FieldVitals {
  app: 'creative-lab';
  route: string;
  viewport: 'mobile' | 'desktop';
  lcp: number | null;
  cls: number | null;
  inp: number | null;
  inpStatus: 'measured' | 'below-threshold' | 'no-input' | 'unsupported';
  reducedMotion: boolean;
  /** O pior backend entre as cenas da página; `none` quando nenhuma cena abriu. */
  gpu: 'none' | 'WebGPU' | 'WebGL2' | 'software' | 'poster';
  reason: string;
  variant?: string;
  cta?: boolean;
  pdf?: boolean;
}

const BACKENDS = ['none', 'WebGPU', 'WebGL2', 'software', 'poster'] as const;

function collect() {
  const flush: (() => void)[] = [];
  const watch = (type: string, read: (entry: any) => void) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return false;
    const observer = new PerformanceObserver((list) => list.getEntries().forEach(read));
    observer.observe({ type, buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
    flush.push(() => observer.takeRecords().forEach(read));
    return true;
  };

  // Página aberta em segundo plano: o LCP contaria o tempo em que ninguém olhava.
  const background = document.hidden;
  let lcp: number | null = null;
  watch('largest-contentful-paint', (entry) => {
    if (!background) lcp = Math.round(entry.startTime);
  });

  // CLS: maior janela de sessão (intervalo de até 1 s entre mudanças, janela de até 5 s).
  let cls = 0;
  let session = 0;
  let first = 0;
  let previous = 0;
  const hasCls = watch('layout-shift', (entry) => {
    if (entry.hadRecentInput) return;
    const at = entry.startTime;
    if (at - previous >= 1000 || at - first >= 5000) {
      session = 0;
      first = at;
    }
    session += entry.value;
    previous = at;
    cls = Math.max(cls, session);
  });

  // INP: a pior interação, descartando uma a cada 50, como na definição da métrica.
  const interactions = new Map<number, number>();
  let firstInput: number | null = null;
  const hasInp =
    'PerformanceEventTiming' in window &&
    'interactionId' in PerformanceEventTiming.prototype &&
    watch('event', ({ interactionId: id, duration }) => {
      if (id) interactions.set(id, Math.max(interactions.get(id) ?? 0, duration));
    });
  // Sem limiar de duração: separa quem interagiu rápido de quem não interagiu.
  watch('first-input', (entry) => {
    firstInput = entry.duration;
  });

  let gpu = 0;
  let reason = '';
  const read = (report: () => GpuReport) => {
    const [backend, why] = report();
    const rank = BACKENDS.indexOf(backend);
    if (rank > gpu) [gpu, reason] = [rank, why];
  };
  // As cenas podem ter avisado antes de este módulo carregar.
  const queue = window.labGpu as (() => GpuReport)[] | undefined;
  window.labGpu = { push: read };
  queue?.forEach(read);

  // O CTA 0-JS marca a chegada ao destino. O Worker injeta a variante antes do JS.
  const variant = document.documentElement.dataset.edgeVariant;
  const cta = new URLSearchParams(location.search).get('from') === 'cta';
  let pdf = false;
  document.addEventListener('cafeina:pdf', () => {
    pdf = true;
  });
  let sent = false;
  const send = () => {
    if (sent) return;
    sent = true;
    for (const drain of flush) drain();
    const worst = [...interactions.values()].sort((a, b) => b - a);
    const total =
      (performance as Performance & { interactionCount?: number }).interactionCount ?? worst.length;
    const measured = worst[Math.min(worst.length - 1, Math.floor(total / 50))];
    const inp = hasInp ? (measured ?? firstInput) : null;
    const data: FieldVitals = {
      app: 'creative-lab',
      route: location.pathname,
      viewport: innerWidth < 768 ? 'mobile' : 'desktop',
      lcp,
      cls: hasCls ? Math.round(cls * 1000) / 1000 : null,
      inp: inp === null ? null : Math.round(inp),
      inpStatus: !hasInp
        ? 'unsupported'
        : worst.length
          ? 'measured'
          : inp === null
            ? 'no-input'
            : 'below-threshold',
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      gpu: BACKENDS[gpu]!,
      reason,
      ...(variant && { variant, cta, pdf }),
    };
    navigator.sendBeacon('/_vitals', JSON.stringify(data));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) send();
  });
  addEventListener('pagehide', send);
}

const { doNotTrack, globalPrivacyControl, webdriver } = navigator as Navigator & {
  doNotTrack?: string | null;
  globalPrivacyControl?: boolean;
};
if (doNotTrack !== '1' && !globalPrivacyControl && !webdriver) collect();
