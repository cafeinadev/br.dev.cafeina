/**
 * Contrato compartilhado da Landing 4.0 ("Vaca Roxa") — tipos, metadados e cálculo de orçamento.
 * Zero dependências externas, 100% determinístico.
 */

export type ProtoSegment =
  | 'locacao'
  | 'construcao'
  | 'imobiliario'
  | 'solar'
  | 'comercio'
  | 'servicos';

export type ProtoMotor = 'pdf' | 'cotacao' | 'simulador' | 'whatsapp';

export type ProtoStyle = 'noturno' | 'arquitetonico' | 'industrial';

export type ProtoExtra = 'fachada-ia' | 'voz-audio' | 'agentes-edge';

export type FacadeTreatment = 'natural' | 'editorial' | 'contraste';

export interface FacadeCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  primaryHex: string;
  accentHex: string;
  ctaTextHex: '#000000' | '#ffffff';
  contrastRatio: number;
  treatment: FacadeTreatment;
  sourceLabel: string;
}

export interface ParsedLandingVoice {
  businessName?: string;
  city?: string;
  segment?: ProtoSegment;
  motor?: ProtoMotor;
  style?: ProtoStyle;
  extras?: ProtoExtra[];
  offerSummary?: string;
  matchedSummary: string;
  unmatchedHint?: string;
  raw: string;
}

export interface VoiceRecordingResult {
  blob: Blob;
  file: File;
  mimeType: string;
  durationSec: number;
  url: string;
}

export interface LandingProtoState {
  businessName: string;
  city: string;
  headline: string;
  offer: string;
  contact: string;
  segment: ProtoSegment;
  motor: ProtoMotor;
  style: ProtoStyle;
  extras: ProtoExtra[];
  facade: FacadeCaptureResult | null;
  voiceNote: VoiceRecordingResult | null;
  voiceTranscript: string;
}

export interface ProtoQuoteItem {
  id: string;
  label: string;
  detail: string;
  days: number;
  priceBrl: number;
  formatted: string;
}

export interface ProtoQuoteSummary {
  code: string;
  days: number;
  totalBrl: number;
  totalFormatted: string;
  items: ProtoQuoteItem[];
  shareUrl: string;
}

export interface ProtoController {
  root: HTMLElement;
  getState(): LandingProtoState;
  getQuote(): ProtoQuoteSummary;
  applyVoice(parsed: ParsedLandingVoice): void;
  setFacade(facade: FacadeCaptureResult | null): void;
  setVoiceNote(note: VoiceRecordingResult | null): void;
  announce(msg: string): void;
  withTransition(mutate: () => void): void;
}

export interface SegmentMeta {
  label: string;
  shortLabel: string;
  defaultCompany: string;
  defaultCity: string;
  defaultHeadline: string;
  defaultOffer: string;
  ctaLabel: string;
  baseDays: number;
  basePriceBrl: number;
  proofLine: string;
}

export interface MotorMeta {
  label: string;
  shortLabel: string;
  detail: string;
  badge: string;
  extraDays: number;
  priceBrl: number;
}

export interface StyleMeta {
  label: string;
  detail: string;
  bgHex: string;
  surfaceHex: string;
  textHex: string;
  accentHex: string;
}

export interface ExtraMeta {
  label: string;
  detail: string;
  extraDays: number;
  priceBrl: number;
}

export const SEGMENT_META: Record<ProtoSegment, SegmentMeta> = {
  locacao: {
    label: 'Locação & Obras',
    shortLabel: 'Locação',
    defaultCompany: 'Sua Locadora',
    defaultCity: 'Caruaru, PE',
    defaultHeadline: 'Equipamentos prontos para sua obra.',
    defaultOffer: 'Andaimes, escoras, betoneiras e geradores com entrega rápida e cotação na hora.',
    ctaLabel: 'Solicitar orçamento',
    baseDays: 6,
    basePriceBrl: 3800,
    proofLine: 'Catálogo rápido no 4G · Cotação em segundos',
  },
  construcao: {
    label: 'Construção & Engenharia',
    shortLabel: 'Construção',
    defaultCompany: 'Sua Construtora',
    defaultCity: 'Recife, PE',
    defaultHeadline: 'Calcule e feche sua obra na tela.',
    defaultOffer: 'Simulação técnica instantânea com quantitativo transparente e proposta pronta.',
    ctaLabel: 'Gerar proposta técnica',
    baseDays: 7,
    basePriceBrl: 4200,
    proofLine: 'Engenharia sob medida · Zero planilha manual',
  },
  imobiliario: {
    label: 'Imobiliário',
    shortLabel: 'Imóveis',
    defaultCompany: 'Sua Imobiliária',
    defaultCity: 'Recife, PE',
    defaultHeadline: 'Imóveis que vendem na primeira visita.',
    defaultOffer: 'Comparativo de plantas, estudo de sol e ventos e agendamento direto com corretor.',
    ctaLabel: 'Agendar visita',
    baseDays: 7,
    basePriceBrl: 4500,
    proofLine: 'Experiência fluida no celular · Leads qualificados',
  },
  solar: {
    label: 'Energia Solar',
    shortLabel: 'Solar',
    defaultCompany: 'Sua Integradora Solar',
    defaultCity: 'Olinda, PE',
    defaultHeadline: 'Reduza sua conta de luz com precisão.',
    defaultOffer: 'Dimensionamento rápido a partir da fatura mensal com payback estimado na hora.',
    ctaLabel: 'Simular economia',
    baseDays: 6,
    basePriceBrl: 4000,
    proofLine: 'Payback claro · Proposta comercial imediata',
  },
  comercio: {
    label: 'Loja Física & Comércio',
    shortLabel: 'Comércio',
    defaultCompany: 'Sua Loja',
    defaultCity: 'Recife, PE',
    defaultHeadline: 'Sua vitrine aberta 24 horas por dia.',
    defaultOffer: 'Apresentação autoral da loja e produtos com atendimento imediato no WhatsApp.',
    ctaLabel: 'Pedir agora no WhatsApp',
    baseDays: 5,
    basePriceBrl: 3200,
    proofLine: 'Identidade real da fachada · Abertura instantânea',
  },
  servicos: {
    label: 'Serviços & Saúde',
    shortLabel: 'Serviços',
    defaultCompany: 'Sua Clínica ou Escritório',
    defaultCity: 'Recife, PE',
    defaultHeadline: 'Autoridade que transforma busca em agenda.',
    defaultOffer: 'Página clara, acessível e rápida para converter visitantes em atendimentos reais.',
    ctaLabel: 'Marcar atendimento',
    baseDays: 5,
    basePriceBrl: 3400,
    proofLine: 'Confiança desde a primeira dobra · WCAG AA',
  },
};

export const MOTOR_META: Record<ProtoMotor, MotorMeta> = {
  pdf: {
    label: 'Orçamento PDF instantâneo',
    shortLabel: 'PDF na hora',
    detail: 'Proposta A4 gerada no navegador com resumo técnico e assinatura digital.',
    badge: 'Proposta A4 pronta',
    extraDays: 3,
    priceBrl: 1800,
  },
  cotacao: {
    label: 'Carrinho / Cotação B2B',
    shortLabel: 'Cotação B2B',
    detail: 'Seleção de itens, prazos e escopo com resumo pronto para envio comercial.',
    badge: 'Cotação itemizada',
    extraDays: 3,
    priceBrl: 1600,
  },
  simulador: {
    label: 'Simulador / Calculadora',
    shortLabel: 'Simulador',
    detail: 'Cálculo interativo de medidas, economia ou retorno em tempo real.',
    badge: 'Cálculo ao vivo',
    extraDays: 4,
    priceBrl: 2200,
  },
  whatsapp: {
    label: 'WhatsApp qualificado',
    shortLabel: 'WhatsApp',
    detail: 'Triagem rápida que envia contexto completo direto para a equipe comercial.',
    badge: 'Lead qualificado',
    extraDays: 1,
    priceBrl: 650,
  },
};

export const STYLE_META: Record<ProtoStyle, StyleMeta> = {
  noturno: {
    label: 'Noturno Editorial',
    detail: 'Fundo escuro atmosférico, contraste alto e destaque âmbar/amarelo.',
    bgHex: '#111209',
    surfaceHex: '#1f211d',
    textHex: '#f7f7f2',
    accentHex: '#fdda0d',
  },
  arquitetonico: {
    label: 'Claro Arquitetônico',
    detail: 'Papel claro limpo, linhas finas e leitura editorial serena.',
    bgHex: '#f7f7f2',
    surfaceHex: '#ffffff',
    textHex: '#191b16',
    accentHex: '#333530',
  },
  industrial: {
    label: 'Industrial Alto Contraste',
    detail: 'Grafite sólido, faixas de energia e hierarquia direta para obras e B2B.',
    bgHex: '#191b16',
    surfaceHex: '#272a25',
    textHex: '#ffffff',
    accentHex: '#ebc900',
  },
};

export const EXTRA_META: Record<ProtoExtra, ExtraMeta> = {
  'fachada-ia': {
    label: 'Direção de arte da fachada/produto',
    detail: 'Tratamento visual e paleta extraída da foto real da loja ou equipamento.',
    extraDays: 2,
    priceBrl: 900,
  },
  'voz-audio': {
    label: 'Entrada e recado por voz pt-BR',
    detail: 'Preenchimento por ditado e gravação de áudio local para acelerar o atendimento.',
    extraDays: 2,
    priceBrl: 850,
  },
  'agentes-edge': {
    label: 'Personalização de borda & SEO para IA',
    detail: 'A/B em Cloudflare Workers, negociação Markdown e Schema.org transacional.',
    extraDays: 2,
    priceBrl: 1100,
  },
};

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});

export function formatBrl(value: number): string {
  return brlFormatter.format(value);
}

/** Mesmo algoritmo FNV-1a 32-bit de `createProposalCode` em `apps/lab/proposal-pdf.ts`. */
export function buildProtoCode(seed: string, dateIso: string): string {
  const day = dateIso.slice(0, 10);
  const year = /^\d{4}/.test(day) ? day.slice(0, 4) : '2026';
  const payload = `${day}|${seed}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const suffix = ((hash >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `CF-${year}-${suffix}`;
}

export function buildProtoShareUrl(
  state: Pick<LandingProtoState, 'businessName' | 'city' | 'segment' | 'motor' | 'style' | 'extras'>,
  origin = 'https://cafeina.dev.br',
): string {
  const url = new URL('/', origin);
  const name = state.businessName.trim();
  const city = state.city.trim();
  if (name) url.searchParams.set('empresa', name.slice(0, 64));
  if (city) url.searchParams.set('cidade', city.slice(0, 48));
  url.searchParams.set('segmento', state.segment);
  url.searchParams.set('motor', state.motor);
  url.searchParams.set('estilo', state.style);
  if (state.extras.length > 0) url.searchParams.set('extras', state.extras.join(','));
  url.hash = 'prototipador';
  return url.toString();
}

export function computeProtoQuote(
  state: LandingProtoState,
  origin = 'https://cafeina.dev.br',
  dateIso = new Date().toISOString(),
): ProtoQuoteSummary {
  const seg = SEGMENT_META[state.segment];
  const motor = MOTOR_META[state.motor];
  const style = STYLE_META[state.style];

  const items: ProtoQuoteItem[] = [
    {
      id: `base-${state.segment}`,
      label: `Landing Page ${seg.label}`,
      detail: `Direção ${style.label}, dobra Vaca Roxa, paridade 0-JS e publicação na borda.`,
      days: seg.baseDays,
      priceBrl: seg.basePriceBrl,
      formatted: formatBrl(seg.basePriceBrl),
    },
    {
      id: `motor-${state.motor}`,
      label: motor.label,
      detail: motor.detail,
      days: motor.extraDays,
      priceBrl: motor.priceBrl,
      formatted: formatBrl(motor.priceBrl),
    },
  ];

  const uniqueExtras = [...new Set(state.extras)];
  for (const extraKey of uniqueExtras) {
    const extra = EXTRA_META[extraKey];
    if (!extra) continue;
    items.push({
      id: `extra-${extraKey}`,
      label: extra.label,
      detail: extra.detail,
      days: extra.extraDays,
      priceBrl: extra.priceBrl,
      formatted: formatBrl(extra.priceBrl),
    });
  }

  const totalBrl = items.reduce((sum, item) => sum + item.priceBrl, 0);
  const days = items.reduce((sum, item) => sum + item.days, 0);
  const seed = [
    state.businessName.trim() || seg.defaultCompany,
    state.city.trim() || seg.defaultCity,
    state.segment,
    state.motor,
    state.style,
    uniqueExtras.sort().join(','),
  ].join('|');

  return {
    code: buildProtoCode(seed, dateIso),
    days,
    totalBrl,
    totalFormatted: formatBrl(totalBrl),
    items,
    shareUrl: buildProtoShareUrl(state, origin),
  };
}
