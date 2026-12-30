/**
 * Personalização e teste A/B na borda (#263) com Cloudflare Workers + HTMLRewriter.
 * Zero JavaScript no cliente, CLS 0, sem banco de dados e sem leitura de PII/IP.
 */

export const ALLOWED_VARIANTS = ['A', 'B'] as const;
export type Variant = (typeof ALLOWED_VARIANTS)[number];

export type SectorKey = 'construcao' | 'imobiliario' | 'solar' | 'default';

export interface CampaignCopy {
  sector: SectorKey;
  kicker: string;
  headline: string;
  headlineB: string;
  subheadline: string;
  ctaLabel: string;
  ctaLabelB: string;
  regionalNote: string | null;
}

interface HtmlRewriterElement {
  setAttribute(name: string, value: string): HtmlRewriterElement;
  setInnerContent(content: string, options?: { html?: boolean }): HtmlRewriterElement;
}

interface HtmlRewriterInstance {
  on(selector: string, handler: { element(element: HtmlRewriterElement): void }): HtmlRewriterInstance;
  transform(response: Response): Response;
}

type HtmlRewriterCtor = new () => HtmlRewriterInstance;

const VARIANT_COOKIE = 'cd_var';
const MAX_CITY_LENGTH = 48;

/** Normaliza variante para lista fechada (`'A' | 'B' | ''`), pronta para Analytics Engine. */
export function sanitizeVariant(value: unknown): Variant | '' {
  if (typeof value !== 'string') return '';
  const normalized = value.trim().toUpperCase();
  if (normalized === 'A' || normalized === 'B') return normalized;
  return '';
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

/**
 * Escolhe variante A/B de forma determinística e sem PII:
 * 1) `?v=a|b` explícito na URL
 * 2) cookie `cd_var` existente
 * 3) hash de `cf-ray` ou balde diário + User-Agent
 * 4) fallback `'A'`
 */
export function pickVariant(request: Request, now: Date = new Date()): Variant {
  const url = new URL(request.url);
  const queryVariant = sanitizeVariant(url.searchParams.get('v'));
  if (queryVariant) return queryVariant;

  const cookieVariant = sanitizeVariant(readCookie(request.headers.get('Cookie'), VARIANT_COOKIE));
  if (cookieVariant) return cookieVariant;

  const cfRay = request.headers.get('cf-ray')?.trim();
  if (cfRay) return fnv1a32(cfRay) % 2 === 0 ? 'A' : 'B';

  const ua = request.headers.get('user-agent')?.trim();
  if (ua) {
    const dayBucket = now.toISOString().slice(0, 10);
    return fnv1a32(`${dayBucket}|${ua}`) % 2 === 0 ? 'A' : 'B';
  }

  return 'A';
}

function sanitizeCity(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .replace(/[<>"'`\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_CITY_LENGTH);
}

function detectSector(url: URL): SectorKey {
  const setor = url.searchParams.get('setor')?.trim().toLowerCase() ?? '';
  const campaign = url.searchParams.get('utm_campaign')?.trim().toLowerCase() ?? '';
  const source = `${setor} ${campaign}`;

  if (setor === 'construcao' || /(^|[^a-z])(constru\w*|laje\w*|obra\w*|premold\w*|engenh\w*)/.test(source)) {
    return 'construcao';
  }
  if (setor === 'imobiliario' || /(^|[^a-z])(imob\w*|real[-_ ]?estate|apto\w*|lancamento\w*|varanda\w*)/.test(source)) {
    return 'imobiliario';
  }
  if (setor === 'solar' || /(^|[^a-z])(solar|fotovolt\w*|energia|telhado\w*|kwp)/.test(source)) {
    return 'solar';
  }
  return 'default';
}

const SECTOR_COPY: Record<SectorKey, Omit<CampaignCopy, 'sector' | 'regionalNote'>> = {
  construcao: {
    kicker: 'Construção · Configurador 3D + PDF A4',
    headline: 'Orçamento de laje em segundos, direto no 3D.',
    headlineB: 'Monte sua laje em 3D e feche com proposta em PDF.',
    subheadline:
      'Vigotas, enchimento cerâmico ou EPS, tela Q61 e concreto calculados pela mesma regra que desenha a cena.',
    ctaLabel: 'Montar minha laje',
    ctaLabelB: 'Gerar proposta agora',
  },
  imobiliario: {
    kicker: 'Imobiliário · Maquete 3D & Estudo Solar',
    headline: 'Do catálogo à decisão sem carregar mapa antes da hora.',
    headlineB: 'Mostre plantas, sol e fachada em 3D antes da visita.',
    subheadline:
      'Busca por região, plantas comparáveis e insolação real nas varandas com carregamento rápido no celular.',
    ctaLabel: 'Explorar imóveis',
    ctaLabelB: 'Ver maquete e sol',
  },
  solar: {
    kicker: 'Energia Solar · Dimensionamento 3D',
    headline: 'Dimensione seu telhado e simule o payback em 25 anos.',
    headlineB: 'Descubra quantos módulos cabem no seu telhado em 3D.',
    subheadline:
      'Encaixe de módulos 550 Wp, insolação de 7h às 17h e proposta comercial demonstrativa pronta para assinar.',
    ctaLabel: 'Dimensionar meu telhado',
    ctaLabelB: 'Calcular minha economia',
  },
  default: {
    kicker: 'Cafeína Dev · Creative Lab',
    headline: 'Experiências 3D rápidas e propostas técnicas sob demanda.',
    headlineB: 'Web de alta performance com simuladores que vendem.',
    subheadline:
      'HTML semântico, zero JS desnecessário na carga inicial e ferramentas interativas para decisão comercial.',
    ctaLabel: 'Ver os estúdios',
    ctaLabelB: 'Testar simuladores',
  },
};

/** Resolve textos de campanha para `setor` / `utm_campaign` e cidade opcional (`request.cf.city`). */
export function resolveCampaignCopy(url: URL, city?: string): CampaignCopy {
  const sector = detectSector(url);
  const safeCity = sanitizeCity(city);
  const base = SECTOR_COPY[sector];
  const regionalNote = safeCity ? `Atendimento e referência técnica para ${safeCity}.` : null;
  return {
    sector,
    ...base,
    regionalNote,
  };
}

/** Ativa personalização apenas quando há sinal explícito de campanha ou variante na URL. */
export function shouldPersonalize(url: URL): boolean {
  return (
    url.searchParams.has('utm_campaign') ||
    url.searchParams.has('setor') ||
    url.searchParams.has('v')
  );
}

function appendVary(headers: Headers, tokens: string[]): void {
  const current = new Set(
    (headers.get('Vary') ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => item.toLowerCase()),
  );
  const parts = (headers.get('Vary') ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const token of tokens) {
    if (!current.has(token.toLowerCase())) {
      current.add(token.toLowerCase());
      parts.push(token);
    }
  }
  if (parts.length > 0) headers.set('Vary', parts.join(', '));
}

/**
 * Reescreve pontos `data-edge-*` no HTML sem JavaScript no cliente.
 * Mantém a resposta original intacta se não for `text/html` ou se `HTMLRewriter` não existir.
 */
export function personalizeHtml(response: Response, copy: CampaignCopy, variant: Variant): Response {
  const contentType = response.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().includes('text/html')) return response;

  const Rewriter = (globalThis as { HTMLRewriter?: HtmlRewriterCtor }).HTMLRewriter;
  if (typeof Rewriter !== 'function') return response;

  const headers = new Headers(response.headers);
  appendVary(headers, ['Accept', 'Cookie']);
  const cloned = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  const kicker = copy.regionalNote ? `${copy.kicker} · ${copy.regionalNote}` : copy.kicker;
  const headline = variant === 'B' ? copy.headlineB : copy.headline;
  const ctaLabel = variant === 'B' ? copy.ctaLabelB : copy.ctaLabel;

  return new Rewriter()
    .on('html', {
      element(el) {
        el.setAttribute('data-edge-variant', variant);
        el.setAttribute('data-edge-sector', copy.sector);
      },
    })
    .on('[data-edge-kicker]', {
      element(el) {
        el.setInnerContent(kicker, { html: false });
      },
    })
    .on('[data-edge-headline]', {
      element(el) {
        el.setInnerContent(headline, { html: false });
      },
    })
    .on('[data-edge-subheadline]', {
      element(el) {
        el.setInnerContent(copy.subheadline, { html: false });
      },
    })
    .on('[data-edge-cta]', {
      element(el) {
        el.setInnerContent(ctaLabel, { html: false });
      },
    })
    .on('[data-edge-region]', {
      element(el) {
        if (copy.regionalNote) el.setInnerContent(copy.regionalNote, { html: false });
      },
    })
    .transform(cloned);
}
