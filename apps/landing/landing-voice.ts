/**
 * Briefing por voz em pt-BR (Web Speech API) e recado local via MediaRecorder.
 * Zero dependências externas, parser puro testável em Node e limpeza estrita de mídia.
 */
import {
  EXTRA_META,
  MOTOR_META,
  SEGMENT_META,
  STYLE_META,
  type ParsedLandingVoice,
  type ProtoController,
  type ProtoExtra,
  type ProtoMotor,
  type ProtoSegment,
  type ProtoStyle,
} from './landing-types.ts';

const MAX_RECORDING_SECONDS = 60;

interface SpeechAlternativeLike {
  readonly transcript: string;
}

interface SpeechResultLike {
  readonly 0?: SpeechAlternativeLike;
}

interface SpeechEventLike {
  readonly results?: ArrayLike<SpeechResultLike>;
}

interface SpeechErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: SpeechErrorEventLike) => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type VoiceWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
  webkitAudioContext?: typeof AudioContext;
};

const DICTATION_ERRORS: Record<string, string> = {
  'not-allowed': 'Permissão de microfone negada. Ajuste os campos manualmente ou tente novamente.',
  'service-not-allowed': 'Reconhecimento de voz bloqueado neste navegador.',
  'no-speech': 'Não detectei fala. Tente novamente falando perto do microfone.',
  'audio-capture': 'Nenhum microfone encontrado neste dispositivo.',
  network: 'Falha de rede no reconhecimento de voz. Tente novamente.',
};

const SEGMENT_RULES: ReadonlyArray<{ segment: ProtoSegment; pattern: RegExp }> = [
  {
    segment: 'locacao',
    pattern:
      /\b(?:locadora(?:s)?|locacoes|locacao|aluguel\s+de\s+(?:equipamentos?|maquinas?|andaimes?|gerador(?:es)?|ferramentas?)|equipamentos?|andaimes?|gerador(?:es)?|betoneiras?|escoras?|marteletes?|compactador(?:es)?|plataforma(?:s)?\s+elevatoria(?:s)?|caminhao\s+munck|ferramentas?|maquinas?\s+pesadas?)\b/,
  },
  {
    segment: 'solar',
    pattern:
      /\b(?:energia\s+solar|fotovoltaic[ao]s?|paineis?\s+solares?|painel\s+solar|placas?\s+solares?|usina\s+solar|integradora\s+solar|conta\s+de\s+luz|payback|solar)\b/,
  },
  {
    segment: 'imobiliario',
    pattern:
      /\b(?:imobiliaria(?:s)?|imovel|imoveis|apartamentos?|aptos?|corretor(?:a|es)?|loteamentos?|terrenos?|condominios?|coberturas?|incorporadora(?:s)?|alugar\s+apartamento|venda\s+de\s+imoveis)\b/,
  },
  {
    segment: 'construcao',
    pattern:
      /\b(?:construtora(?:s)?|construcao|obras?|lajes?|engenharia|engenheir[ao]s?|arquitet[ao]s?|arquitetura|reformas?|empreiteira(?:s)?|serralheria|vidracaria|marcenaria|pre\s*moldados?)\b/,
  },
  {
    segment: 'servicos',
    pattern:
      /\b(?:clinica(?:s)?|consultorio(?:s)?|escritorio(?:s)?|advocacia|advogad[ao]s?|contabilidade|contador(?:a)?|odontologi[ao]|dentista(?:s)?|medic[ao]s?|saude|estetica|salao|barbearia|academia|escola|psicologia|fisioterapia|veterinaria|consultoria|servicos?)\b/,
  },
  {
    segment: 'comercio',
    pattern:
      /\b(?:loja(?:s)?|cafeteria(?:s)?|cafe|padaria|restaurante|lanchonete|hamburgueria|pizzaria|doceria|confeitaria|comercio|boutique|otica|farmacia|drogaria|pet\s*shop|supermercado|mercado|autopecas|distribuidora|vitrine|showroom|e-?commerce|ecommerce)\b/,
  },
];

// Cidades conhecidas de PE/BR ("*" exige preposição/UF para evitar falsos positivos).
const RAW_CITIES =
  'Jaboatão dos Guararapes|Santa Cruz do Capibaribe|Vitória de Santo Antão|Cabo de Santo Agostinho|São Bernardo do Campo|Vitória da Conquista|Porto de Galinhas|Feira de Santana|Ribeirão Preto|Rio de Janeiro|Belo Horizonte|Campina Grande|Serra Talhada|Abreu e Lima|Florianópolis|Campo Grande|Porto Alegre|Porto Velho|Juiz de Fora|Belo Jardim|João Pessoa|Santo André|São Paulo|São Luís|Boa Vista|Petrolina|Garanhuns|Camaragibe|Fortaleza|Guarulhos|Uberlândia|Joinville|Arcoverde|Pesqueira|Araripina|Salgueiro|Igarassu|Jaboatão|*Paulista|Salvador|Curitiba|Brasília|Campinas|Sorocaba|Londrina|Teresina|Ouricuri|Caruaru|Gravatá|Carpina|Surubim|Ipojuca|Goiana|Goiânia|Aracaju|*Vitória|Niterói|Maceió|Olinda|Recife|Cuiabá|Manaus|Palmas|Macapá|*Santos|Osasco|*Natal|Belém|*Cabo';

// Palavras que nunca devem ser extraídas como cidade no padrão livre "em <Cidade>".
const CITY_STOPWORDS = new Set(
  'o a os as um uma uns umas de do da dos das em no na nos nas para pra pro com sem por que se e ou eu meu minha seu sua nosso nossa isso isto aquilo aqui ali la pdf a4 b2b b2c ia ai seo html css whatsapp whats wpp zap zapzap excel word google instagram facebook tiktok youtube chrome safari cloudflare workers tempo real alta baixa breve geral dobro foco linha dia conta estoque promocao oferta contato obra casa loja empresa negocio site landing pagina tela portugues ingles espanhol dinheiro cartao pix audio voz video foto imagem fachada estilo modo tema formato visual noturno claro escuro industrial arquitetonico preto branco orcamento proposta cotacao simulador calculadora carrinho lista sistema planilha nuvem borda segundos minutos horas dias vez parte torno frente meio cima baixo troca maos especie vendas pagamento destaque aco produtos equipamentos servicos janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(
    ' ',
  ),
);

const BUSINESS_NAME_STOPWORDS = new Set(
  'a o as os um uma uns umas de do da dos das em no na nos nas para pra pro com sem por e ou que se fisica fisico online virtual propria proprio nova novo pequena pequeno grande local minha meu aqui agora muito mais quero preciso gostaria especializada especializado'.split(
    ' ',
  ),
);

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[,;:!?()[\]{}"“”'‘’/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const KNOWN_CITIES: ReadonlyArray<{ normalized: string; canonical: string; requirePrep: boolean }> =
  RAW_CITIES.split('|').map((entry) => {
    const requirePrep = entry.startsWith('*');
    const canonical = requirePrep ? entry.slice(1) : entry;
    return { normalized: normalizeText(canonical), canonical, requirePrep };
  });

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectSegment(normalized: string): ProtoSegment | undefined {
  for (const rule of SEGMENT_RULES) {
    if (rule.pattern.test(normalized)) return rule.segment;
  }
  return undefined;
}

function detectFallbackCity(raw: string): string | undefined {
  // Fallback para cidades fora da lista: exige inicial maiúscula após "em" e rejeita preposições/termos do domínio.
  const isAllCaps = raw === raw.toUpperCase() && /[A-ZÀ-Ú]/.test(raw);
  if (isAllCaps) return undefined;

  const fallbackRe =
    /\bem\s+([A-ZÀ-Ú][a-zà-ú]+(?:\s+(?:d[aoe]s?|e)\s+[A-ZÀ-Ú][a-zà-ú]+|\s+[A-ZÀ-Ú][a-zà-ú]+){0,3})/gu;
  let match: RegExpExecArray | null;
  while ((match = fallbackRe.exec(raw)) !== null) {
    const candidate = match[1]?.trim() ?? '';
    if (!candidate) continue;
    const cleanedWords = candidate.split(/\s+/);
    while (cleanedWords.length > 0) {
      const last = normalizeText(cleanedWords[cleanedWords.length - 1] ?? '');
      if (CITY_STOPWORDS.has(last)) {
        cleanedWords.pop();
      } else {
        break;
      }
    }
    if (cleanedWords.length === 0) continue;
    const firstNorm = normalizeText(cleanedWords[0] ?? '');
    if (!firstNorm || firstNorm.length < 3 || CITY_STOPWORDS.has(firstNorm)) continue;
    const fullNorm = normalizeText(cleanedWords.join(' '));
    if (CITY_STOPWORDS.has(fullNorm)) continue;
    return cleanedWords.join(' ');
  }

  return undefined;
}

function detectCity(raw: string, normalized: string): string | undefined {
  const fallback = detectFallbackCity(raw);
  for (const entry of KNOWN_CITIES) {
    const cityPattern = escapeRegex(entry.normalized);
    if (entry.requirePrep) {
      const prepRe = new RegExp(`\\b(?:em|na|no|cidade\\s+de)\\s+${cityPattern}\\b`);
      const ufRe = new RegExp(`\\b${cityPattern}\\s*(?:-\\s*)?(?:pe|rn|sp|es)\\b`);
      if (prepRe.test(normalized) || ufRe.test(normalized)) {
        if (
          fallback &&
          fallback.length > entry.canonical.length &&
          normalizeText(fallback).startsWith(`${entry.normalized} `)
        ) {
          return fallback;
        }
        return entry.canonical;
      }
    } else {
      const re = new RegExp(`\\b${cityPattern}\\b`);
      if (re.test(normalized)) return entry.canonical;
    }
  }

  return fallback;
}

function detectMotor(normalized: string): ProtoMotor | undefined {
  // Prioridade explícita: pdf -> simulador -> cotacao -> whatsapp.
  if (
    /\b(?:pdf|a4|assinar|assinatura|proposta\s+(?:digital|em\s+pdf|instantanea|formal))\b/.test(
      normalized,
    )
  ) {
    return 'pdf';
  }
  if (
    /\b(?:simulador|simular|simulacao|calculadora|calcular|calculo|dimensionar|dimensionamento|payback)\b/.test(
      normalized,
    )
  ) {
    return 'simulador';
  }
  if (
    /\b(?:carrinho|cotacao|cotar|lista\s+de\s+(?:itens|pecas|produtos|materiais|equipamentos)|lista|b2b|itemizad[ao])\b/.test(
      normalized,
    )
  ) {
    return 'cotacao';
  }
  if (/\b(?:whatsapp|whats\s*app|whats|wpp|zap|zapzap)\b/.test(normalized)) {
    return 'whatsapp';
  }
  return undefined;
}

function detectStyle(normalized: string): ProtoStyle | undefined {
  if (/\b(?:noturno|escuro|dark|preto|noite|ambar)\b/.test(normalized)) {
    return 'noturno';
  }
  if (/\b(?:industrial|alto\s+contraste|grafite|robusto|pesado)\b/.test(normalized)) {
    return 'industrial';
  }
  const hasLightKeyword = /\b(?:arquitetonico|claro|light|branco|minimalista|limpo|papel)\b/.test(
    normalized,
  );
  if (hasLightKeyword) {
    // Evita falso positivo em expressões conversacionais como "deixar claro" ou "claro que".
    const onlyConversationalClaro =
      !/\b(?:arquitetonico|light|branco|minimalista|limpo|papel)\b/.test(normalized) &&
      /\b(?:deixar|ficar|bem|mais)\s+claro\b|\bclaro\s+que\b/.test(normalized);
    if (!onlyConversationalClaro) return 'arquitetonico';
  }
  return undefined;
}

function detectExtras(normalized: string): ProtoExtra[] | undefined {
  const extras: ProtoExtra[] = [];
  if (
    /\b(?:fachada|foto\s+da\s+(?:loja|fachada|empresa|obra)|direcao\s+de\s+arte|paleta\s+da\s+(?:foto|fachada)|extrair\s+cor|camera|ia\s+visual|nano\s*banana)\b/.test(
      normalized,
    )
  ) {
    extras.push('fachada-ia');
  }
  if (/\b(?:voz|audio|recado|microfone|gravar|ditado|falar)\b/.test(normalized)) {
    extras.push('voz-audio');
  }
  if (
    /\b(?:agentes?|edge|borda|cloudflare|workers?|seo\s+para\s+ia|seo|teste\s+a\s*\/?\s*b|a\/b|markdown|schema\.org|llms)\b/.test(
      normalized,
    )
  ) {
    extras.push('agentes-edge');
  }
  return extras.length > 0 ? extras : undefined;
}

const BUSINESS_NAME_PATTERNS: ReadonlyArray<{ re: RegExp; explicit: boolean }> = [
  {
    re: /\b(?:empresa|negocio|locadora|construtora|imobiliaria|loja|clinica|consultorio|escritorio|integradora|cafeteria|restaurante|marca)\s+(?:se\s+chama|chamad[ao](?:\s+de)?|com\s+(?:o\s+)?nome(?:\s+de)?)\s+([^.,;!?]+)/i,
    explicit: true,
  },
  {
    re: /\b(?:meu\s+negocio|minha\s+empresa|minha\s+locadora|minha\s+construtora|minha\s+imobiliaria|minha\s+loja|minha\s+clinica|meu\s+escritorio|meu\s+consultorio|minha\s+marca)\s+(?:e|eh|se\s+chama|chama)\s+([^.,;!?]+)/i,
    explicit: true,
  },
  {
    re: /\b(?:se\s+chama|chamad[ao](?:\s+de)?)\s+([^.,;!?]+)/i,
    explicit: true,
  },
  {
    re: /\b(?:minha\s+(?:locadora|construtora|imobiliaria|loja|clinica|integradora|cafeteria|empresa)|meu\s+(?:negocio|escritorio|consultorio|restaurante))\s+([^.,;!?]+)/i,
    explicit: false,
  },
  {
    re: /\bloja\s+([^.,;!?]+)/i,
    explicit: false,
  },
];

const NAME_CLAUSE_CUT_RE =
  /\s+\b(?:em|na|no|para|pra|pro|que|quero|preciso|gostaria|tenho|vendo|alugo|trabalho|atendo|estilo|visual|no\s+estilo|e\s+(?:quero|preciso|gostaria|que|com|fa[cç]o|vendo|alugo|trabalho|atendo|tenho|usando|no\s+estilo|estilo)|com\s+(?:or[cç]amento|pdf|whatsapp|zap|simulador|calculadora|cota[cç][aã]o|carrinho|lista|foto|fachada|voz|[aá]udio|estilo|agentes?|foco|entrega))\b.*$/i;

function foldKeepingLength(text: string): string {
  // Normaliza apenas caracteres latinos acentuados para preservar 1:1 os índices com `raw`.
  return text
    .normalize('NFC')
    .replace(/[áàâãäÁÀÂÃÄ]/g, 'a')
    .replace(/[éèêëÉÈÊË]/g, 'e')
    .replace(/[íìîïÍÌÎÏ]/g, 'i')
    .replace(/[óòôõöÓÒÔÕÖ]/g, 'o')
    .replace(/[úùûüÚÙÛÜ]/g, 'u')
    .replace(/[çÇ]/g, 'c')
    .toLowerCase();
}

function cleanBusinessName(rawFragment: string, explicit: boolean): string | undefined {
  let fragment = rawFragment.trim().replace(/^["“”'‘’]+/, '');
  // Se estiver entre aspas, extrai somente o conteúdo citado.
  const quotedMatch = rawFragment.trim().match(/^["“”'‘’]([^"“”'‘’]{2,64})["“”'‘’]/);
  if (quotedMatch) {
    fragment = quotedMatch[1]!.trim();
  } else {
    fragment = fragment.replace(NAME_CLAUSE_CUT_RE, '').trim();
  }

  // Remove conectores iniciais apenas se não for nome explícito (ou artigos soltos).
  fragment = fragment.replace(/^(?:a|o|um|uma)\s+/i, '').trim();
  fragment = fragment.replace(/["“”'‘’.,;:!?]+$/g, '').trim();

  if (!fragment || fragment.length < 2) return undefined;

  const normWords = normalizeText(fragment).split(' ').filter(Boolean);
  if (normWords.length === 0) return undefined;

  const first = normWords[0]!;
  if (BUSINESS_NAME_STOPWORDS.has(first)) return undefined;
  if (!explicit && (first === 'de' || first === 'do' || first === 'da' || first === 'dos' || first === 'das')) {
    return undefined;
  }
  // Remove preposições/conjunções pendentes no final (ex.: "LocaForte e" -> "LocaForte").
  const rawWords = fragment.split(/\s+/);
  while (rawWords.length > 0) {
    const tail = normalizeText(rawWords[rawWords.length - 1] ?? '');
    if (BUSINESS_NAME_STOPWORDS.has(tail) || tail === 'de' || tail === 'da' || tail === 'do') {
      rawWords.pop();
    } else {
      break;
    }
  }
  const cleaned = rawWords.join(' ').trim();
  if (cleaned.length < 2 || cleaned.length > 64) return undefined;
  const cleanedNorm = normalizeText(cleaned);
  if (CITY_STOPWORDS.has(cleanedNorm)) return undefined;
  return cleaned;
}

function detectBusinessName(raw: string): string | undefined {
  const folded = foldKeepingLength(raw);
  for (const { re, explicit } of BUSINESS_NAME_PATTERNS) {
    const match = re.exec(folded);
    if (!match || match[1] === undefined) continue;
    const captureStart = match.index + match[0].indexOf(match[1]);
    const originalFragment = raw.slice(captureStart, captureStart + match[1].length);
    const cleaned = cleanBusinessName(originalFragment, explicit);
    if (cleaned) return cleaned;
  }
  return undefined;
}

export function parseLandingVoiceBrief(text: string): ParsedLandingVoice {
  const raw = typeof text === 'string' ? text.trim() : '';
  if (!raw) {
    return {
      matchedSummary: '',
      unmatchedHint:
        'Diga o tipo de negócio, a cidade e o motor desejado (ex.: “Tenho uma locadora em Caruaru e quero orçamento em PDF”).',
      raw: '',
    };
  }

  const normalized = normalizeText(raw);
  const segment = detectSegment(normalized);
  const city = detectCity(raw, normalized);
  const motor = detectMotor(normalized);
  const style = detectStyle(normalized);
  const extras = detectExtras(normalized);
  const businessName = detectBusinessName(raw);

  const summaryParts: string[] = [];
  if (businessName) summaryParts.push(`Empresa: ${businessName}`);
  if (segment) summaryParts.push(`Segmento: ${SEGMENT_META[segment].shortLabel}`);
  if (city) summaryParts.push(`Cidade: ${city}`);
  if (motor) summaryParts.push(`Motor: ${MOTOR_META[motor].shortLabel}`);
  if (style) summaryParts.push(`Estilo: ${STYLE_META[style].label}`);
  if (extras && extras.length > 0) {
    summaryParts.push(`Extras: ${extras.map((extra) => EXTRA_META[extra].label).join(', ')}`);
  }

  const missing: string[] = [];
  if (!segment) missing.push('segmento');
  if (!city) missing.push('cidade');
  if (!motor) missing.push('motor (PDF, cotação, simulador ou WhatsApp)');

  let unmatchedHint: string | undefined;
  if (summaryParts.length === 0) {
    unmatchedHint =
      'Não identifiquei detalhes do projeto. Diga seu segmento, cidade e se prefere PDF, cotação, simulador ou WhatsApp.';
  } else if (missing.length > 0) {
    unmatchedHint = `Você ainda pode dizer: ${missing.join(', ')}.`;
  }

  const parsed: ParsedLandingVoice = {
    matchedSummary: summaryParts.join(' · '),
    raw,
  };
  if (businessName) parsed.businessName = businessName;
  if (city) parsed.city = city;
  if (segment) parsed.segment = segment;
  if (motor) parsed.motor = motor;
  if (style) parsed.style = style;
  if (extras) parsed.extras = extras;
  if (unmatchedHint) parsed.unmatchedHint = unmatchedHint;

  return parsed;
}

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignora mime inválido em navegadores mais restritos.
    }
  }
  return '';
}

function extensionForMime(mimeType: string): string {
  const lower = mimeType.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('wav')) return 'wav';
  return 'webm';
}

function formatTimer(seconds: number): string {
  const clamped = Math.max(0, Math.min(MAX_RECORDING_SECONDS, Math.floor(seconds)));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss} / 01:00`;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function mediaErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Permissão de microfone negada. Libere o acesso ou descreva seu projeto por texto.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhum microfone encontrado neste dispositivo.';
  }
  return 'Não foi possível iniciar a gravação de áudio neste navegador.';
}

export function mountLandingVoice(controller: ProtoController): void {
  const { root } = controller;
  if (root.dataset.voiceMounted === 'true') return;
  root.dataset.voiceMounted = 'true';

  const dictateBtn = root.querySelector<HTMLButtonElement>('#proto-voice-dictate');
  const summaryEl = root.querySelector<HTMLElement>('#proto-voice-summary');
  const recordBtn = root.querySelector<HTMLButtonElement>('#proto-voice-record');
  const stopBtn = root.querySelector<HTMLButtonElement>('#proto-voice-stop');
  const timerEl = root.querySelector<HTMLElement>('#proto-voice-timer');
  const meterEl = root.querySelector<HTMLElement>('#proto-voice-meter');
  const meterFill = meterEl?.querySelector<HTMLElement>('span') ?? null;
  const audioEl = root.querySelector<HTMLAudioElement>('#proto-voice-audio');
  const downloadEl = root.querySelector<HTMLAnchorElement>('#proto-voice-download');
  const resetBtn = root.querySelector<HTMLButtonElement>('#proto-voice-reset');

  const showSummary = (text: string): void => {
    if (!summaryEl) return;
    summaryEl.textContent = text;
    summaryEl.hidden = !text.trim();
  };

  // --- 1. Ditado pt-BR via Web Speech API ---
  let recognition: SpeechRecognitionLike | null = null;
  const stopDictation = (abort = false): void => {
    const active = recognition;
    recognition = null;
    if (!active) return;
    try {
      if (abort && typeof active.abort === 'function') active.abort();
      else active.stop();
    } catch {
      // Ignora erro de encerramento tardio.
    }
  };

  if (dictateBtn) {
    const SpeechCtor =
      typeof window !== 'undefined'
        ? ((window as VoiceWindow).SpeechRecognition ??
          (window as VoiceWindow).webkitSpeechRecognition)
        : undefined;

    if (!SpeechCtor) {
      dictateBtn.hidden = true;
    } else {
      const defaultLabel = dictateBtn.textContent?.trim() || 'Ditar briefing';
      dictateBtn.hidden = false;
      dictateBtn.setAttribute('aria-pressed', 'false');

      const resetDictateBtn = (): void => {
        recognition = null;
        dictateBtn.setAttribute('aria-pressed', 'false');
        dictateBtn.textContent = defaultLabel;
      };

      dictateBtn.addEventListener('click', () => {
        if (recognition) {
          try {
            recognition.stop();
          } catch {
            resetDictateBtn();
            controller.announce('Não foi possível encerrar o ditado.');
          }
          return;
        }

        let rec: SpeechRecognitionLike;
        try {
          rec = new SpeechCtor();
        } catch {
          controller.announce('Não foi possível iniciar o reconhecimento de voz.');
          return;
        }

        recognition = rec;
        rec.lang = 'pt-BR';
        rec.interimResults = false;
        rec.maxAlternatives = 1;

        rec.onstart = () => {
          if (recognition !== rec) return;
          dictateBtn.setAttribute('aria-pressed', 'true');
          dictateBtn.textContent = 'Ouvindo…';
          controller.announce('Ouvindo em português… diga seu segmento, cidade e motor desejado.');
        };

        rec.onend = () => {
          if (recognition === rec) resetDictateBtn();
        };

        rec.onresult = (event) => {
          if (recognition !== rec) return;
          const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
          if (!transcript) {
            controller.announce('Não entendi a fala. Tente novamente.');
            return;
          }
          const parsed = parseLandingVoiceBrief(transcript);
          const feedback = parsed.matchedSummary
            ? `${parsed.matchedSummary}${parsed.unmatchedHint ? ` — ${parsed.unmatchedHint}` : ''}`
            : (parsed.unmatchedHint ?? 'Não reconheci campos do briefing.');
          showSummary(feedback);
          controller.applyVoice(parsed);
          controller.announce(
            parsed.matchedSummary
              ? `Ditado aplicado: ${parsed.matchedSummary}.`
              : (parsed.unmatchedHint ?? 'Nenhum campo alterado pelo ditado.'),
          );
        };

        rec.onerror = (event) => {
          if (recognition !== rec) return;
          resetDictateBtn();
          const code = event.error ?? '';
          if (code === 'aborted') {
            controller.announce('Ditado cancelado.');
            return;
          }
          const msg = DICTATION_ERRORS[code] ?? 'Não foi possível usar o microfone agora.';
          showSummary(msg);
          controller.announce(msg);
        };

        try {
          rec.start();
        } catch {
          resetDictateBtn();
          const msg = 'Não foi possível iniciar o reconhecimento de voz.';
          showSummary(msg);
          controller.announce(msg);
        }
      });
    }
  }

  // --- 2. Recado de voz local via MediaRecorder (máx. 60 s) ---
  let activeRecorder: MediaRecorder | null = null;
  let activeStream: MediaStream | null = null;
  let activeAudioCtx: AudioContext | null = null;
  let timerIntervalId: number | null = null;
  let maxTimeoutId: number | null = null;
  let meterRafId: number | null = null;
  let currentUrl: string | null = null;
  let startedAt = 0;
  let isStarting = false;
  let discardRecording = false;
  let selectedMime = '';
  let chunks: Blob[] = [];

  const setMeterScale = (scale: number): void => {
    if (!meterFill) return;
    const clamped = Math.max(0, Math.min(1, scale));
    meterFill.style.transform = `scaleX(${clamped.toFixed(3)})`;
  };

  const releaseMediaResources = (): void => {
    if (timerIntervalId !== null) {
      window.clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
    if (maxTimeoutId !== null) {
      window.clearTimeout(maxTimeoutId);
      maxTimeoutId = null;
    }
    if (meterRafId !== null) {
      window.cancelAnimationFrame(meterRafId);
      meterRafId = null;
    }
    if (activeStream) {
      for (const track of activeStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignora faixa já encerrada.
        }
      }
      activeStream = null;
    }
    if (activeAudioCtx) {
      const ctx = activeAudioCtx;
      activeAudioCtx = null;
      void ctx.close().catch(() => undefined);
    }
    setMeterScale(0);
  };

  const revokeCurrentUrl = (): void => {
    if (!currentUrl) return;
    try {
      URL.revokeObjectURL(currentUrl);
    } catch {
      // Ignora URL inválida ou já revogada.
    }
    currentUrl = null;
  };

  const setRecordingButtons = (recording: boolean): void => {
    if (recordBtn) {
      recordBtn.disabled = recording;
      recordBtn.hidden = recording;
    }
    if (stopBtn) {
      stopBtn.disabled = !recording;
      stopBtn.hidden = !recording;
    }
  };

  const stopActiveRecorder = (): void => {
    const rec = activeRecorder;
    if (!rec) return;
    if (rec.state === 'recording' || rec.state === 'paused') {
      try {
        rec.stop();
      } catch {
        activeRecorder = null;
        releaseMediaResources();
        setRecordingButtons(false);
      }
    }
  };

  const startMeterLoop = (stream: MediaStream): void => {
    if (!meterFill || prefersReducedMotion()) {
      setMeterScale(0);
      return;
    }
    const AudioCtxCtor =
      typeof window !== 'undefined'
        ? (window.AudioContext ?? (window as VoiceWindow).webkitAudioContext)
        : undefined;
    if (!AudioCtxCtor) return;

    try {
      const ctx = new AudioCtxCtor();
      activeAudioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.frequencyBinCount);

      const tick = (): void => {
        if (!activeAudioCtx || activeAudioCtx !== ctx) return;
        analyser.getByteTimeDomainData(buffer);
        let sumSq = 0;
        for (let i = 0; i < buffer.length; i++) {
          const sample = (buffer[i]! - 128) / 128;
          sumSq += sample * sample;
        }
        const rms = Math.sqrt(sumSq / buffer.length);
        setMeterScale(Math.min(1, Math.max(0.04, rms * 3.2)));
        meterRafId = window.requestAnimationFrame(tick);
      };
      meterRafId = window.requestAnimationFrame(tick);
    } catch {
      // Sem Web Audio: gravação continua normalmente com medidor estático.
      setMeterScale(0);
    }
  };

  const startRecording = async (): Promise<void> => {
    if (activeRecorder || isStarting) return;

    const hasSupport =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined';

    if (!hasSupport) {
      const msg = 'Gravação de áudio não suportada neste navegador. Use texto ou ditado.';
      showSummary(msg);
      controller.announce(msg);
      return;
    }

    isStarting = true;
    discardRecording = false;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      isStarting = false;
      const msg = mediaErrorMessage(error);
      showSummary(msg);
      controller.announce(msg);
      return;
    }

    isStarting = false;
    if (discardRecording) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignora faixa já encerrada.
        }
      }
      return;
    }

    activeStream = stream;
    selectedMime = pickSupportedMimeType();
    chunks = [];

    let recorder: MediaRecorder;
    try {
      recorder = selectedMime
        ? new MediaRecorder(stream, { mimeType: selectedMime })
        : new MediaRecorder(stream);
    } catch (error) {
      releaseMediaResources();
      const msg = mediaErrorMessage(error);
      showSummary(msg);
      controller.announce(msg);
      return;
    }

    activeRecorder = recorder;

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) chunks.push(event.data);
    };

    recorder.onerror = () => {
      activeRecorder = null;
      releaseMediaResources();
      setRecordingButtons(false);
      const msg = 'Erro durante a gravação de áudio. Tente novamente.';
      showSummary(msg);
      controller.announce(msg);
    };

    recorder.onstop = () => {
      const elapsedMs = Date.now() - startedAt;
      const shouldDiscard = discardRecording;
      const capturedChunks = chunks;
      chunks = [];
      activeRecorder = null;
      releaseMediaResources();
      setRecordingButtons(false);

      if (shouldDiscard || capturedChunks.length === 0) return;

      const durationSec = Math.min(MAX_RECORDING_SECONDS, Math.max(1, Math.round(elapsedMs / 1000)));
      const finalMime =
        recorder.mimeType || selectedMime || capturedChunks[0]?.type || 'audio/webm';
      const ext = extensionForMime(finalMime);
      const blob = new Blob(capturedChunks, { type: finalMime });
      const file = new File([blob], `briefing-cafeina.${ext}`, { type: finalMime });

      revokeCurrentUrl();
      const url = URL.createObjectURL(blob);
      currentUrl = url;

      if (audioEl) {
        audioEl.src = url;
        audioEl.hidden = false;
      }
      if (downloadEl) {
        downloadEl.href = url;
        downloadEl.download = file.name;
        downloadEl.hidden = false;
      }
      if (resetBtn) resetBtn.hidden = false;
      if (timerEl) timerEl.textContent = formatTimer(durationSec);

      controller.setVoiceNote({
        blob,
        file,
        mimeType: finalMime,
        durationSec,
        url,
      });

      const msg = `Recado salvo localmente (${formatTimer(durationSec)}). Nenhum áudio foi enviado.`;
      if (summaryEl && !summaryEl.textContent?.trim()) showSummary(msg);
      controller.announce(msg);
    };

    try {
      recorder.start();
    } catch (error) {
      activeRecorder = null;
      releaseMediaResources();
      const msg = mediaErrorMessage(error);
      showSummary(msg);
      controller.announce(msg);
      return;
    }

    startedAt = Date.now();
    if (timerEl) timerEl.textContent = formatTimer(0);
    setRecordingButtons(true);
    startMeterLoop(stream);
    controller.announce('Gravando recado de voz local (máximo 1 minuto)…');

    timerIntervalId = window.setInterval(() => {
      const elapsedSec = (Date.now() - startedAt) / 1000;
      if (timerEl) timerEl.textContent = formatTimer(elapsedSec);
      if (elapsedSec >= MAX_RECORDING_SECONDS) {
        stopActiveRecorder();
      }
    }, 250);

    maxTimeoutId = window.setTimeout(() => {
      if (timerEl) timerEl.textContent = formatTimer(MAX_RECORDING_SECONDS);
      stopActiveRecorder();
    }, MAX_RECORDING_SECONDS * 1000);
  };

  const resetRecording = (): void => {
    discardRecording = true;
    stopActiveRecorder();
    releaseMediaResources();
    revokeCurrentUrl();
    chunks = [];

    if (audioEl) {
      audioEl.pause?.();
      audioEl.removeAttribute('src');
      audioEl.load?.();
      audioEl.hidden = true;
    }
    if (downloadEl) {
      downloadEl.removeAttribute('href');
      downloadEl.hidden = true;
    }
    if (resetBtn) resetBtn.hidden = true;
    if (timerEl) timerEl.textContent = formatTimer(0);
    setRecordingButtons(false);
    controller.setVoiceNote(null);
    controller.announce('Recado de voz removido.');
  };

  if (recordBtn) {
    recordBtn.addEventListener('click', () => {
      void startRecording();
    });
  }
  if (stopBtn) {
    stopBtn.addEventListener('click', () => {
      stopActiveRecorder();
    });
  }
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      resetRecording();
    });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      discardRecording = true;
      stopDictation(true);
      stopActiveRecorder();
      releaseMediaResources();
      revokeCurrentUrl();
    });
  }
}
