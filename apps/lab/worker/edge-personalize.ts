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
  on(
    selector: string,
    handler: { element(element: HtmlRewriterElement): void },
  ): HtmlRewriterInstance;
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
 * 3) balde diário + User-Agent (cf-ray muda a cada requisição)
 * 4) fallback `'A'`
 */
export function pickVariant(request: Request, now: Date = new Date()): Variant {
  const url = new URL(request.url);
  const queryVariant = sanitizeVariant(url.searchParams.get('v'));
  if (queryVariant) return queryVariant;

  const cookieVariant = sanitizeVariant(readCookie(request.headers.get('Cookie'), VARIANT_COOKIE));
  if (cookieVariant) return cookieVariant;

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

  if (
    setor === 'construcao' ||
    /(^|[^a-z])(constru\w*|laje\w*|obra\w*|premold\w*|engenh\w*)/.test(source)
  ) {
    return 'construcao';
  }
  if (
    setor === 'imobiliario' ||
    /(^|[^a-z])(imob\w*|real[-_ ]?estate|apto\w*|lancamento\w*|varanda\w*)/.test(source)
  ) {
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
    headline: 'Sua laje em 3D.',
    headlineB: 'Simule sua laje.',
    subheadline:
      'Vigotas, enchimento cerâmico ou EPS, tela Q61 e concreto calculados pela mesma regra que desenha a cena.',
    ctaLabel: 'Montar minha laje',
    ctaLabelB: 'Gerar proposta agora',
  },
  imobiliario: {
    kicker: 'Imobiliário · Maquete 3D & Estudo Solar',
    headline: 'Visite em 3D.',
    headlineB: 'Veja o imóvel.',
    subheadline:
      'Busca por região, plantas comparáveis e insolação real nas varandas com carregamento rápido no celular.',
    ctaLabel: 'Explorar imóveis',
    ctaLabelB: 'Ver maquete e sol',
  },
  solar: {
    kicker: 'Energia Solar · Dimensionamento 3D',
    headline: 'Energia solar.',
    headlineB: 'Simule o sol.',
    subheadline:
      'Encaixe de módulos 550 Wp, insolação de 7h às 17h e proposta comercial demonstrativa pronta para assinar.',
    ctaLabel: 'Dimensionar meu telhado',
    ctaLabelB: 'Calcular minha economia',
  },
  default: {
    kicker: 'Cafeína Dev · Creative Lab',
    headline: 'Simule em 3D.',
    headlineB: 'Teste em 3D.',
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

export function withAcceptVary(response: Response): Response {
  const headers = new Headers(response.headers);
  appendVary(headers, ['Accept']);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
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
export function personalizeHtml(
  response: Response,
  copy: CampaignCopy,
  variant: Variant,
): Response {
  const contentType = response.headers.get('Content-Type') ?? '';
  if (response.status !== 200 || !contentType.toLowerCase().includes('text/html')) return response;

  const Rewriter = (globalThis as { HTMLRewriter?: HtmlRewriterCtor }).HTMLRewriter;
  if (typeof Rewriter !== 'function') return response;

  const headers = new Headers(response.headers);
  appendVary(headers, ['Accept', 'Cookie']);
  headers.set('Cache-Control', 'private, no-store');
  for (const key of ['Content-Length', 'ETag', 'Last-Modified']) headers.delete(key);
  const cloned = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  const kicker = copy.regionalNote ? `${copy.kicker} · ${copy.regionalNote}` : copy.kicker;
  const headline = variant === 'B' ? copy.headlineB : copy.headline;
  const ctaLabel = variant === 'B' ? copy.ctaLabelB : copy.ctaLabel;

  const target = { construcao: 'laje/', solar: 'solar/', imobiliario: 'real-estate/', default: '' }[
    copy.sector
  ];
  return new Rewriter()
    .on(`[data-edge-case="${copy.sector}"]`, {
      element(el) {
        el.setAttribute('data-edge-featured', '');
      },
    })
    .on('html', {
      element(el) {
        el.setAttribute('data-edge-variant', variant);
        el.setAttribute('data-edge-sector', copy.sector);
      },
    })
    .on('[data-edge-kicker]', {
      element(el) {
        el.setAttribute('lang', 'pt-BR');
        el.setInnerContent(kicker, { html: false });
      },
    })
    .on('[data-edge-headline]', {
      element(el) {
        el.setAttribute('lang', 'pt-BR');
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
        el.setAttribute(
          'href',
          `https://lab.cafeina.dev.br/${target}?v=${variant}&from=cta${target ? '' : '#estudios'}`,
        );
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
