/**
 * Worker do Lab (#207, #263, #264):
 * - POST /_vitals: métricas de campo no Workers Analytics Engine (listas fechadas, zero PII).
 * - Accept: text/markdown: resposta estruturada para agentes nas rotas suportadas.
 * - ?utm_campaign= / ?setor= / ?v=: personalização e A/B na borda via HTMLRewriter (0-JS).
 * - POST /api/agent/laje e POST /api/agent/solar: APIs stateless JSON para ChatGPT Business / MCP.
 */
import api from '../../../public/openapi.json' with { type: 'json' };
import blueprint from '../../../creative/3d/blueprint.json' with { type: 'json' };
import manifest from '../../../routes.json' with { type: 'json' };
import type { FieldVitals } from '../field-vitals';
import {
  estimateCommercial,
  estimateSlab,
  heightHint,
  planSlab,
  serializeSlabParams,
  type Filling,
  type SlabInput,
} from '../laje-math.ts';
import {
  buildSolarQuote,
  DEFAULT_SOLAR_INPUT,
  ORIENTATIONS,
  planSolar,
  serializeSolarParams,
  SOLAR_LIMITS,
  type Orientation,
  type SolarInput,
} from '../solar-math.ts';
import { createMarkdownResponse, markdownForPath, wantsMarkdown } from './agent-negotiate.ts';
import {
  personalizeHtml,
  pickVariant,
  resolveCampaignCopy,
  sanitizeVariant,
  shouldPersonalize,
  withAcceptVary,
} from './edge-personalize.ts';

export { sanitizeVariant };

interface DataPoint {
  indexes: string[];
  blobs: string[];
  doubles: number[];
}

export interface Env {
  VITALS?: { writeDataPoint(point: DataPoint): void };
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

type CfRequest = Request & { cf?: { city?: unknown } };

const MAX_BYTES = 1024;
const MAX_AGENT_BYTES = 4096;
/** Valor gravado quando a métrica não existe: o Analytics Engine não aceita nulo. */
const MISSING = -1;

const SITE_ORIGIN = manifest.apps['creative-lab'].origin;
const OPENAPI_URL = `${SITE_ORIGIN}/openapi.json`;

// Rotas internas (prévias) não são publicadas, então o site não conta visitas delas.
const ROUTES = new Set(
  manifest.apps['creative-lab'].routes
    .filter((route) => !('internal' in route))
    .map((route) => route.path),
);
const VIEWPORTS = ['mobile', 'desktop'];
const INP_STATUS = ['measured', 'below-threshold', 'no-input', 'unsupported'];
const BACKENDS = ['none', 'WebGPU', 'WebGL2', 'software', 'poster'];
const REASONS = ['', 'no-api', 'no-adapter', 'no-device', 'lost', 'probe', 'other'];

const LAJE_SPEC = blueprint.laje;
const LAJE_MIN_SPAN = (LAJE_SPEC.limites.vao[0] ?? 200) / 100;
const LAJE_MAX_SPAN = (LAJE_SPEC.limites.vao[1] ?? 600) / 100;
const LAJE_MIN_WIDTH = (LAJE_SPEC.limites.largura[0] ?? 200) / 100;
const LAJE_MAX_WIDTH = (LAJE_SPEC.limites.largura[1] ?? 800) / 100;
const LAJE_HEIGHTS = new Set(LAJE_SPEC.alturas.map((item) => item.total));

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, MCP-Protocol-Version',
};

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
  const variant = sanitizeVariant(data.variant);
  if (data.variant !== undefined && (!variant || variant !== data.variant)) return null;
  if (
    (data.cta !== undefined && typeof data.cta !== 'boolean') ||
    (data.pdf !== undefined && typeof data.pdf !== 'boolean')
  )
    return null;
  // A ordem é lida por scripts/vitals-rum.mjs: mudar aqui exige mudar lá.
  return {
    indexes: [`${app} ${route}`],
    blobs: [
      app,
      route,
      viewport,
      inpStatus,
      gpu,
      reason,
      reducedMotion ? 'reduce' : 'full',
      variant,
    ],
    doubles: [
      lcp ?? MISSING,
      cls ?? MISSING,
      inp ?? MISSING,
      Number(!!data.cta),
      Number(gpu !== 'none' && gpu !== 'poster'),
      Number(!!data.pdf),
    ],
  };
}

const empty = (status: number, headers?: Record<string, string>) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

const json = (body: unknown, status: number, extraHeaders?: Record<string, string>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBoundedNumber(
  raw: unknown,
  field: string,
  min: number,
  max: number,
): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return { ok: false, error: `Campo "${field}" deve ser um número válido.` };
  }
  if (raw < min || raw > max) {
    return { ok: false, error: `Campo "${field}" deve estar entre ${min} e ${max}.` };
  }
  return { ok: true, value: raw };
}

function validateLajeInput(
  body: Record<string, unknown>,
): { ok: true; input: SlabInput } | { ok: false; error: string } {
  const span = readBoundedNumber(body.span, 'span', LAJE_MIN_SPAN, LAJE_MAX_SPAN);
  if (!span.ok) return span;
  const width = readBoundedNumber(body.width, 'width', LAJE_MIN_WIDTH, LAJE_MAX_WIDTH);
  if (!width.ok) return width;

  const heightRaw = body.height === undefined ? 12 : body.height;
  if (
    typeof heightRaw !== 'number' ||
    !Number.isInteger(heightRaw) ||
    !LAJE_HEIGHTS.has(heightRaw)
  ) {
    return { ok: false, error: 'Campo "height" deve ser 12, 16 ou 20 (cm).' };
  }

  const fillingRaw = body.filling === undefined ? 'ceramica' : body.filling;
  if (fillingRaw !== 'ceramica' && fillingRaw !== 'eps') {
    return { ok: false, error: 'Campo "filling" deve ser "ceramica" ou "eps".' };
  }

  return {
    ok: true,
    input: {
      span: Math.round(span.value * 10) / 10,
      width: Math.round(width.value * 10) / 10,
      height: heightRaw,
      filling: fillingRaw as Filling,
    },
  };
}

function validateSolarInput(
  body: Record<string, unknown>,
): { ok: true; input: SolarInput } | { ok: false; error: string } {
  const bill = readBoundedNumber(
    body.billBrl,
    'billBrl',
    SOLAR_LIMITS.billBrl[0],
    SOLAR_LIMITS.billBrl[1],
  );
  if (!bill.ok) return bill;

  const tariff =
    body.tariffBrl === undefined
      ? { ok: true as const, value: DEFAULT_SOLAR_INPUT.tariffBrl }
      : readBoundedNumber(
          body.tariffBrl,
          'tariffBrl',
          SOLAR_LIMITS.tariffBrl[0],
          SOLAR_LIMITS.tariffBrl[1],
        );
  if (!tariff.ok) return tariff;

  const tilt =
    body.tiltDeg === undefined
      ? { ok: true as const, value: DEFAULT_SOLAR_INPUT.tiltDeg }
      : readBoundedNumber(
          body.tiltDeg,
          'tiltDeg',
          SOLAR_LIMITS.tiltDeg[0],
          SOLAR_LIMITS.tiltDeg[1],
        );
  if (!tilt.ok) return tilt;

  const roofW =
    body.roofWidth === undefined
      ? { ok: true as const, value: DEFAULT_SOLAR_INPUT.roofWidth }
      : readBoundedNumber(
          body.roofWidth,
          'roofWidth',
          SOLAR_LIMITS.roofWidth[0],
          SOLAR_LIMITS.roofWidth[1],
        );
  if (!roofW.ok) return roofW;

  const roofL =
    body.roofLength === undefined
      ? { ok: true as const, value: DEFAULT_SOLAR_INPUT.roofLength }
      : readBoundedNumber(
          body.roofLength,
          'roofLength',
          SOLAR_LIMITS.roofLength[0],
          SOLAR_LIMITS.roofLength[1],
        );
  if (!roofL.ok) return roofL;

  const hsp =
    body.hsp === undefined
      ? { ok: true as const, value: DEFAULT_SOLAR_INPUT.hsp }
      : readBoundedNumber(body.hsp, 'hsp', SOLAR_LIMITS.hsp[0], SOLAR_LIMITS.hsp[1]);
  if (!hsp.ok) return hsp;

  const oriRaw =
    body.orientation === undefined ? DEFAULT_SOLAR_INPUT.orientation : body.orientation;
  if (typeof oriRaw !== 'string' || !Object.prototype.hasOwnProperty.call(ORIENTATIONS, oriRaw)) {
    return {
      ok: false,
      error: 'Campo "orientation" deve ser norte, nordeste, noroeste, leste ou oeste.',
    };
  }

  return {
    ok: true,
    input: {
      billBrl: Math.round(bill.value),
      tariffBrl: Math.round(tariff.value * 100) / 100,
      orientation: oriRaw as Orientation,
      tiltDeg: Math.round(tilt.value),
      roofWidth: Math.round(roofW.value * 10) / 10,
      roofLength: Math.round(roofL.value * 10) / 10,
      hsp: Math.round(hsp.value * 10) / 10,
    },
  };
}

async function handleAgentRequest(request: Request, pathname: string): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store' },
    });
  }
  if (request.method !== 'POST') {
    return json({ error: 'Método não permitido. Use POST.' }, 405, { Allow: 'POST, OPTIONS' });
  }
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null && Number(contentLength) > MAX_AGENT_BYTES) {
    return json({ error: `Corpo excede o limite de ${MAX_AGENT_BYTES} bytes.` }, 413);
  }
  // Limite em bytes inclusive com Transfer-Encoding chunked e texto multibyte.
  const rawText = await readAgentBody(request);
  if (rawText === null) {
    return json({ error: `Corpo excede o limite de ${MAX_AGENT_BYTES} bytes.` }, 413);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return json({ error: 'Corpo JSON inválido.' }, 400);
  }
  if (!isPlainObject(parsed)) {
    return json({ error: 'Corpo deve ser um objeto JSON.' }, 400);
  }

  if (pathname === '/api/agent/mcp') return handleMcp(parsed);
  return calculate(pathname, parsed);
}

async function readAgentBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const bytes = new Uint8Array(MAX_AGENT_BYTES);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return new TextDecoder().decode(bytes.subarray(0, length));
    if (length + value.length > MAX_AGENT_BYTES) {
      void reader.cancel();
      return null;
    }
    bytes.set(value, length);
    length += value.length;
  }
}

// Um contrato de entrada para Actions e MCP, sem duplicar limites ou cálculos.
const tools = [
  {
    operation: api.paths['/api/agent/laje'].post,
    schema: api.components.schemas.LajeRequest,
    path: '/api/agent/laje',
  },
  {
    operation: api.paths['/api/agent/solar'].post,
    schema: api.components.schemas.SolarRequest,
    path: '/api/agent/solar',
  },
];
async function handleMcp(message: Record<string, unknown>): Promise<Response> {
  const { id, method, params } = message;
  const error = (code: number, message: string) =>
    json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } }, 200);
  const reply = (result: unknown) => json({ jsonrpc: '2.0', id, result }, 200);
  if (message.jsonrpc !== '2.0' || typeof method !== 'string')
    return error(-32600, 'Requisição inválida');
  if (id === undefined) return empty(202);
  if (typeof id !== 'string' && typeof id !== 'number') return error(-32600, 'ID inválido');
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: api['x-chatgpt-business'].mcp.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'cafeina', version: api.info.version },
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({
        tools: tools.map(({ operation, schema }) => ({
          name: operation.operationId,
          description: operation.summary,
          inputSchema: schema,
          annotations: { readOnlyHint: true, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      if (!isPlainObject(params) || !isPlainObject(params.arguments))
        return error(-32602, 'Argumentos inválidos');
      const tool = tools.find(({ operation }) => operation.operationId === params.name);
      if (!tool) return error(-32602, 'Ferramenta desconhecida');
      const response = calculate(tool.path, params.arguments);
      return reply({
        isError: !response.ok,
        content: [{ type: 'text', text: await response.text() }],
      });
    }
    default:
      return error(-32601, 'Método desconhecido');
  }
}

function calculate(pathname: string, parsed: Record<string, unknown>): Response {
  const tool = tools.find((tool) => tool.path === pathname);
  if (!tool || Object.keys(parsed).some((key) => !Object.hasOwn(tool.schema.properties, key))) {
    return json({ error: 'Parâmetro desconhecido.' }, 400);
  }
  if (pathname === '/api/agent/laje') {
    const validated = validateLajeInput(parsed);
    if (!validated.ok) return json({ error: validated.error }, 400);
    const plan = planSlab(LAJE_SPEC, validated.input);
    const estimate = estimateSlab(LAJE_SPEC, plan);
    const quote = estimateCommercial(LAJE_SPEC, [
      { id: 'principal', name: 'Laje principal', plan },
    ]);
    return json(
      {
        input: validated.input,
        disclaimer:
          'Estimativa demonstrativa de compra para piloto comercial; não substitui projeto estrutural, cálculo de armadura ou ART.',
        technical: {
          ...estimate,
          trussCm: plan.truss,
          heightHintCm: heightHint(plan),
        },
        quote: {
          totalBrl: Math.round(quote.total * 100) / 100,
          perSqmBrl: Math.round(quote.perSqm * 100) / 100,
          area: quote.area,
          lines: quote.lines,
        },
        shareUrl: `${SITE_ORIGIN}/laje/${serializeSlabParams(validated.input)}`,
        openapiUrl: OPENAPI_URL,
      },
      200,
    );
  }

  const validated = validateSolarInput(parsed);
  if (!validated.ok) return json({ error: validated.error }, 400);
  const plan = planSolar(validated.input);
  const quote = buildSolarQuote(plan);
  return json(
    {
      input: plan.input,
      disclaimer:
        'Estimativa demonstrativa preliminar (turnkey R$/Wp); sujeita a vistoria técnica, sombreamento local e homologação na distribuidora.',
      sizing: {
        modules: plan.modules,
        maxModules: plan.maxModules,
        roofLimited: plan.roofLimited,
        kwp: plan.kwp,
        inverterKw: plan.inverterKw,
        inverterLabel: plan.inverterLabel,
        roofAreaM2: plan.roofAreaM2,
        arrayAreaM2: plan.arrayAreaM2,
        monthlyAvgKwh: plan.monthlyAvgKwh,
        annualKwh: plan.annualKwh,
        coveragePct: plan.coveragePct,
        co2KgYear: plan.co2KgYear,
      },
      financial: {
        pricePerWp: plan.pricePerWp,
        investmentBrl: plan.investmentBrl,
        monthlySavingsBrl: plan.monthlySavingsBrl,
        annualSavingsBrl: plan.annualSavingsBrl,
        paybackYears: plan.paybackYears,
        savings25yBrl: plan.savings25yBrl,
        net25yBrl: plan.net25yBrl,
      },
      months: plan.months,
      quote,
      shareUrl: `${SITE_ORIGIN}/solar/${serializeSolarParams(plan.input)}`,
      openapiUrl: OPENAPI_URL,
    },
    200,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/_vitals') {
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
    }

    if (url.pathname === '/api/agent/mcp') {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin && origin !== 'https://chatgpt.com') return empty(403);
      const version = request.headers.get('MCP-Protocol-Version');
      if (version && version !== api['x-chatgpt-business'].mcp.protocolVersion) return empty(400);
      return handleAgentRequest(request, url.pathname);
    }
    if (tools.some((tool) => tool.path === url.pathname)) {
      return handleAgentRequest(request, url.pathname);
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      if (url.pathname === '/openapi.json') {
        return env.ASSETS ? env.ASSETS.fetch(request) : empty(404);
      }

      // Mesmo conteúdo nos caminhos do Worker independente e da montagem de integração.
      const path = url.pathname.startsWith('/lab/') ? url.pathname : '/lab' + url.pathname;
      const markdown = markdownForPath(path);
      if (wantsMarkdown(request)) {
        if (markdown !== null) return createMarkdownResponse(markdown, request.method);
      }

      if (env.ASSETS) {
        const assetResponse = await env.ASSETS.fetch(request);
        if (markdown !== null && request.method === 'GET' && shouldPersonalize(url)) {
          const cf = (request as CfRequest).cf;
          const city = typeof cf?.city === 'string' ? cf.city : undefined;
          const variant = pickVariant(request);
          const copy = resolveCampaignCopy(url, city);
          return personalizeHtml(assetResponse, copy, variant);
        }
        return markdown === null ? assetResponse : withAcceptVary(assetResponse);
      }
    }

    return empty(404);
  },
};
