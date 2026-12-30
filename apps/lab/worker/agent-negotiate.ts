/**
 * Negociação de conteúdo para agentes (#264): responde em Markdown estruturado quando o cliente
 * solicita `Accept: text/markdown`, e fornece templates Schema.org transacionais para validação.
 */

const SITE_ORIGIN = 'https://design-system.cafeina.dev.br';
const LAB_ORIGIN = 'https://lab.cafeina.dev.br';
const OPENAPI_URL = `${SITE_ORIGIN}/openapi.json`;
const REGISTRY_URL = `${SITE_ORIGIN}/brand/registry.json`;

function parseQuality(params: string[]): number {
  for (const param of params) {
    const [rawKey, rawVal] = param.split('=');
    if (rawKey?.trim().toLowerCase() !== 'q') continue;
    const value = Number(rawVal?.trim());
    if (!Number.isFinite(value) || value < 0 || value > 1) return 0;
    return value;
  }
  return 1;
}

/**
 * Avalia o cabeçalho `Accept` com rigor de quality-factor (`q=0` recusa).
 * Só ativa Markdown quando `text/markdown` aparece explicitamente e vence ou empata `text/html`.
 */
export function wantsMarkdown(request: Request): boolean {
  const accept = request.headers.get('Accept');
  if (!accept) return false;

  let markdownQ: number | null = null;
  let htmlQ = 0;

  for (const entry of accept.split(',')) {
    const parts = entry.split(';').map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) continue;
    const type = parts[0]!.toLowerCase();
    const q = parseQuality(parts.slice(1));
    if (type === 'text/markdown') {
      markdownQ = markdownQ === null ? q : Math.max(markdownQ, q);
    } else if (type === 'text/html') {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  return markdownQ !== null && markdownQ > 0 && markdownQ >= htmlQ;
}

function normalizePath(pathname: string): string {
  const clean = pathname.trim() || '/';
  if (clean === '/') return '/';
  return clean.endsWith('/') ? clean : `${clean}/`;
}

const MARKDOWN_PAGES: Record<string, string> = {
  '/': `# Cafeína Dev

> Engenharia frontend, design systems nativos e simuladores comerciais 3D de alta performance.

## Proposta de valor
- Sites e landing pages B2B em HTML semântico e CSS puro (zero JavaScript inicial na landing).
- Simuladores técnicos interativos em WebGPU/WebGL2 com proposta comercial em PDF A4 gerada no navegador.
- Arquitetura pronta para agentes: OpenAPI 3.1, manifest de tokens/rotas e negociação \`Accept: text/markdown\`.

## Faixas de referência demonstrativas
- Landing page / institucional: consulte o configurador interativo em ${SITE_ORIGIN}/lab/commerce/
- Laje pré-moldada treliçada (2–6 m × 2–8 m): API stateless \`POST ${LAB_ORIGIN}/api/agent/laje\`
- Energia solar fotovoltaica (550 Wp, conta R$ 150–5.000): API stateless \`POST ${LAB_ORIGIN}/api/agent/solar\`

## Links úteis
- Creative Lab: ${SITE_ORIGIN}/lab/
- Registry (JSON): ${REGISTRY_URL}
- OpenAPI 3.1: ${OPENAPI_URL}
- Contato: contato@cafeina.dev.br | https://wa.me/5581997070825
`,
  '/lab/': `# Creative Lab — Cafeína Dev

> Coleção de 18 estúdios interativos em 3D WebGL/WebGPU, tipografia cinética, automação criativa e pilotos comerciais.

## Pilotos comerciais principais
- **Laje em camadas** (${SITE_ORIGIN}/lab/laje/): configurador 3D de laje pré-moldada com lista de materiais e PDF A4.
- **Energia Solar 3D** (${SITE_ORIGIN}/lab/solar/): encaixe de módulos 550 Wp, insolação 7h–17h, payback 25 anos e PDF A4.
- **Real Estate** (${SITE_ORIGIN}/lab/real-estate/): busca com mapa, plantas, maquete 3D e estudo solar nas varandas.
- **Commerce Studio** (${SITE_ORIGIN}/lab/commerce/): configurador B2B de escopo/cotação e simulador de ROI em SVG.

## APIs stateless para agentes (OpenAPI 3.1)
- \`POST ${LAB_ORIGIN}/api/agent/laje\` — quantitativo técnico e orçamento demonstrativo de laje.
- \`POST ${LAB_ORIGIN}/api/agent/solar\` — dimensionamento fotovoltaico, geração mensal e payback.
- Especificação completa: ${OPENAPI_URL}
- Registry de tokens e rotas: ${REGISTRY_URL}
`,
  '/lab/laje/': `# Laje em camadas — Configurador 3D e Proposta PDF

> Configure uma laje pré-moldada treliçada em 3D, compare cerâmica vs. EPS e gere proposta técnica em PDF A4.

## Capacidades
- Conta única compartilhada entre cena 3D, lista de materiais e API stateless.
- Limites físicos: vão de 2,0 m a 6,0 m; largura de 2,0 m a 8,0 m; altura total de 12, 16 ou 20 cm.
- Enchimento: lajota cerâmica (\`ceramica\`) ou bloco de EPS (\`eps\`).
- Múltiplos cômodos, compartilhamento por URL e exportação de proposta em PDF A4 com assinatura.

## Faixas de referência demonstrativas (piloto Brasil, R$)
- Vigotas treliçadas: R$ 26/m (TR8), R$ 34/m (TR12), R$ 44/m (TR16).
- Lajota cerâmica: R$ 2,60 a R$ 4,30/un · Bloco EPS: R$ 16,50 a R$ 28,00/un.
- Tela soldada Q61: R$ 19,50/m² · Concreto fck 25 MPa: R$ 540/m³ · Escoramento: R$ 18/un.
- **Aviso**: estimativa demonstrativa de compra; não substitui projeto estrutural nem ART.

## API stateless e demos
- Demo interativa 3D + PDF: ${SITE_ORIGIN}/lab/laje/
- Endpoint JSON: \`POST ${LAB_ORIGIN}/api/agent/laje\`
- Contrato OpenAPI 3.1: ${OPENAPI_URL}
- Registry: ${REGISTRY_URL}
`,
  '/lab/solar/': `# Energia Solar 3D — Dimensionamento e Payback

> Dimensione módulos fotovoltaicos de 550 Wp no telhado em 3D, simule insolação de 7h às 17h e emita proposta PDF A4.

## Capacidades
- Encaixe físico no telhado (módulo 550 Wp de 1,13 × 2,28 m, folga 0,04 m, margem 0,35 m).
- Orientações suportadas: \`norte\`, \`nordeste\`, \`noroeste\`, \`leste\`, \`oeste\`.
- Curva de geração mensal (12 meses), CO₂ evitado, payback e projeção líquida em 25 anos.
- Proposta técnica em PDF A4 com planta vetorial CAD do telhado.

## Faixas de referência demonstrativas (turnkey, R$/Wp)
- Até 3,3 kWp: R$ 4,60/Wp · 3,3–6,6 kWp: R$ 4,10/Wp · 6,6–11,0 kWp: R$ 3,75/Wp · acima de 11,0 kWp: R$ 3,45/Wp.
- Limites de entrada: conta R$ 150–5.000 · tarifa R$ 0,50–1,80/kWh · inclinação 10°–30° · telhado 4–20 m × 4–16 m · HSP 3,8–6,2.
- **Aviso**: estimativa preliminar demonstrativa; sujeita a vistoria técnica e homologação na distribuidora.

## API stateless e demos
- Demo interativa 3D + PDF: ${SITE_ORIGIN}/lab/solar/
- Endpoint JSON: \`POST ${LAB_ORIGIN}/api/agent/solar\`
- Contrato OpenAPI 3.1: ${OPENAPI_URL}
- Registry: ${REGISTRY_URL}
`,
  '/lab/real-estate/': `# Real Estate — Maquete 3D, Plantas e Estudo Solar

> Experiência imobiliária com busca por região de Pernambuco, plantas lado a lado e estudo de insolação nas varandas.

## Capacidades
- Busca por região com mapa sob demanda (sem carregar tiles/vídeo antes da interação).
- Ficha com galeria, comparação de plantas e maquete 3D leve.
- Simulação de luz solar nas varandas (latitude real 8,42° S) e resumo de ventos sazonais.
- Suporte a alternativa estática e \`prefers-reduced-motion\`.

## Faixas e contexto
- Referência regional piloto: Jaboatão dos Guararapes, Recife e Região Metropolitana do Recife (PE).
- Dados de empreendimentos e insolação demonstrativos para avaliação técnica e comercial.

## Links
- Demo interativa 3D: ${SITE_ORIGIN}/lab/real-estate/
- Creative Lab: ${SITE_ORIGIN}/lab/
- OpenAPI 3.1: ${OPENAPI_URL}
- Registry: ${REGISTRY_URL}
`,
  '/lab/commerce/': `# Commerce Studio B2B — Escopo, Cotação e ROI

> Ferramentas de decisão comercial B2B sem backend: configurador de escopo, simulador de ROI e Case Theater nativo.

## Capacidades
- Configurador interativo de escopo e estimativa de investimento/prazo no navegador.
- Simulador executivo de ROI e impacto de Web Vitals em SVG com tabela acessível.
- Case Study Conversion Theater com \`<dialog>\` comercial nativo e foco acessível.

## Referência técnica
- 100% client-side, HTML semântico, APIs nativas do navegador e contraste WCAG AA.
- Os valores exibidos no configurador são referências demonstrativas de planejamento.

## Links
- Demo interativa: ${SITE_ORIGIN}/lab/commerce/
- Creative Lab: ${SITE_ORIGIN}/lab/
- OpenAPI 3.1: ${OPENAPI_URL}
- Registry: ${REGISTRY_URL}
`,
};

/** Devolve Markdown estruturado para as rotas suportadas, ou `null` caso contrário. */
export function markdownForPath(pathname: string): string | null {
  return MARKDOWN_PAGES[normalizePath(pathname)] ?? null;
}

/** Cria resposta HTTP com `Content-Type: text/markdown; charset=utf-8` e cabeçalhos de cache/vary. */
export function createMarkdownResponse(markdown: string, method = 'GET'): Response {
  const headers = {
    'Content-Type': 'text/markdown; charset=utf-8',
    Vary: 'Accept',
    'Cache-Control': 'public, max-age=300',
  };
  return new Response(method === 'HEAD' ? null : markdown, { status: 200, headers });
}

export interface SchemaOrgTemplateSet {
  Service: Record<string, unknown>;
  Offer: Record<string, unknown>;
  FAQPage: Record<string, unknown>;
  HowTo: Record<string, unknown>;
}

/** Templates Schema.org transacionais (`Service`, `Offer`, `FAQPage`, `HowTo`) para páginas e agentes. */
export function buildSchemaOrgTemplates(): SchemaOrgTemplateSet {
  return {
    Service: {
      '@context': 'https://schema.org',
      '@type': 'Service',
      name: 'Desenvolvimento de Simuladores 3D e Landing Pages de Alta Performance',
      provider: {
        '@type': 'Organization',
        name: 'Cafeína Dev',
        url: 'https://cafeina.dev.br/',
      },
      areaServed: 'BR',
      serviceType: 'Creative Development & Web Engineering',
      url: `${SITE_ORIGIN}/lab/`,
    },
    Offer: {
      '@context': 'https://schema.org',
      '@type': 'Offer',
      name: 'Estimativa Demonstrativa de Laje Pré-Moldada',
      priceCurrency: 'BRL',
      priceSpecification: {
        '@type': 'PriceSpecification',
        priceCurrency: 'BRL',
        minPrice: 26,
        maxPrice: 540,
      },
      availability: 'https://schema.org/InStock',
      url: `${SITE_ORIGIN}/lab/laje/`,
    },
    FAQPage: {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'As estimativas de laje e energia solar substituem projeto técnico?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Não. Os cálculos são referências demonstrativas preliminares para compra e decisão comercial; não substituem projeto estrutural, vistoria ou ART.',
          },
        },
        {
          '@type': 'Question',
          name: 'Como agentes de IA consultam o cálculo sem navegar na interface?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Via OpenAPI 3.1 em /openapi.json usando os endpoints stateless POST /api/agent/laje e POST /api/agent/solar, ou enviando Accept: text/markdown nas rotas suportadas.',
          },
        },
      ],
    },
    HowTo: {
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: 'Como gerar uma estimativa de laje pré-moldada ou energia solar',
      step: [
        {
          '@type': 'HowToStep',
          position: 1,
          name: 'Definir medidas e premissas',
          text: 'Informe vão/largura/altura/enchimento (laje) ou conta/tarifa/telhado/orientação (solar).',
        },
        {
          '@type': 'HowToStep',
          position: 2,
          name: 'Revisar quantitativo e referência financeira',
          text: 'Confira materiais, potência em kWp, economia estimada e aviso demonstrativo retornados pela API ou cena 3D.',
        },
        {
          '@type': 'HowToStep',
          position: 3,
          name: 'Abrir link compartilhável e emitir PDF A4',
          text: 'Use o campo shareUrl para abrir a cena 3D já configurada e exportar a proposta técnica em PDF A4.',
        },
      ],
    },
  };
}
