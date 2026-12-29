/**
 * Worker do Lab (#207). Os arquivos estáticos são servidos antes dele: aqui só chegam o
 * POST /_vitals e os endereços que não existem.
 *
 * Grava no Workers Analytics Engine apenas valores de listas fechadas e três números. IP, país,
 * navegador e qualquer outro cabeçalho nunca são lidos para gravação.
 */
import type { FieldVitals } from '../field-vitals';
import manifest from '../../../routes.json' with { type: 'json' };

interface DataPoint {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}
export interface Env {
  VITALS?: { writeDataPoint(point: DataPoint): void };
}

const MAX_BYTES = 1024;
/** Valor gravado quando a métrica não existe: o Analytics Engine não aceita nulo. */
const MISSING = -1;

const ROUTES = new Set(manifest.apps['creative-lab'].routes.map((route) => route.path));
const VIEWPORTS = ['mobile', 'desktop'];
const INP_STATUS = ['measured', 'below-threshold', 'no-input', 'unsupported'];
const BACKENDS = ['none', 'WebGPU', 'WebGL2', 'software', 'poster'];
const REASONS = ['', 'no-api', 'no-adapter', 'no-device', 'lost', 'probe', 'other'];

const metric = (value: unknown, max: number) =>
  value === null || (typeof value === 'number' && value >= 0 && value <= max);

/** Converte o corpo num ponto do Analytics Engine, ou devolve null se algo fugir do contrato. */
export function toDataPoint(body: string): DataPoint | null {
  let data: FieldVitals;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { app, route, viewport, lcp, cls, inp, inpStatus, reducedMotion, gpu, reason } = data;
  const hasInp = inpStatus === 'measured' || inpStatus === 'below-threshold';
  const valid =
    app === 'creative-lab' &&
    ROUTES.has(route) &&
    VIEWPORTS.includes(viewport) &&
    INP_STATUS.includes(inpStatus) &&
    BACKENDS.includes(gpu) &&
    REASONS.includes(reason) &&
    typeof reducedMotion === 'boolean' &&
    metric(lcp, 600_000) &&
    metric(cls, 100) &&
    metric(inp, 600_000) &&
    hasInp === (inp !== null);
  if (!valid) return null;
  // A ordem é lida por scripts/vitals-rum.mjs: mudar aqui exige mudar lá.
  return {
    indexes: [`${app} ${route}`],
    blobs: [app, route, viewport, inpStatus, gpu, reason, reducedMotion ? 'reduce' : 'full'],
    doubles: [lcp ?? MISSING, cls ?? MISSING, inp ?? MISSING],
  };
}

const empty = (status: number, headers?: Record<string, string>) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/_vitals') return empty(404);
    if (request.method !== 'POST') return empty(405, { Allow: 'POST' });
    if (request.headers.get('Origin') !== url.origin) return empty(403);
    // O navegador já não envia nesses casos. Aqui é a segunda garantia.
    if (request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1')
      return empty(204);
    if (Number(request.headers.get('Content-Length') ?? Infinity) > MAX_BYTES) return empty(413);
    const point = toDataPoint(await request.text());
    if (!point) return empty(400);
    env.VITALS?.writeDataPoint(point);
    return empty(204);
  },
};
