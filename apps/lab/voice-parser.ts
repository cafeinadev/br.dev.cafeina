/**
 * Entrada por voz em pt-BR (Web Speech API) com parser determinístico e zero dependências.
 * Carregado sob demanda apenas quando o navegador expõe SpeechRecognition / webkitSpeechRecognition.
 */

export type SlabHeight = 12 | 16 | 20;
export type SlabFilling = 'ceramica' | 'eps';
export type SolarOrientation = 'norte' | 'nordeste' | 'noroeste' | 'leste' | 'oeste';
export type EstateDeal = 'comprar' | 'alugar';
export type EstateRegion = 'rmr' | 'litoral-sul' | 'agreste' | 'sertao';
export type EstateType = 'apartamento' | 'casa' | 'terreno' | 'comercial';

interface VoiceResult {
  matchedSummary: string;
  raw: string;
  unrecognizedFields: string[];
}

export function voiceFeedback(result: VoiceResult): string {
  const pending = result.unrecognizedFields.length
    ? ` Não reconheci: ${result.unrecognizedFields.join(', ')}.`
    : '';
  const applied = result.matchedSummary ? `Aplicado: ${result.matchedSummary}.` : '';
  return `Voz: “${result.raw}”. ${applied}${pending}`.trim();
}

export interface VoiceSlabResult extends VoiceResult {
  span?: number;
  width?: number;
  height?: SlabHeight;
  filling?: SlabFilling;
}

export interface VoiceSolarResult extends VoiceResult {
  billBrl?: number;
  orientation?: SolarOrientation;
  tiltDeg?: number;
  roofWidth?: number;
  roofLength?: number;
}

export interface VoiceEstateResult extends VoiceResult {
  finalidade?: EstateDeal;
  regiao?: EstateRegion;
  tipo?: EstateType;
  quartos?: number;
}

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
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

type SpeechWindow = Window & {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
};

const UNITS: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezasseis: 16,
  dezessete: 17,
  dezassete: 17,
  dezoito: 18,
  dezenove: 19,
  dezanove: 19,
};

const TENS: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
};

const HUNDREDS: Record<string, number> = {
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
};

const DIGIT_RE = /^\d+(?:\.\d+)?$/;

const clampRound = (value: number, min: number, max: number, decimals = 0): number => {
  const clamped = Math.min(max, Math.max(min, value));
  if (decimals <= 0) return Math.round(clamped);
  const f = 10 ** decimals;
  return Math.round(clamped * f) / f;
};

const fmtDec = (value: number): string =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const fmtBrl = (value: number): string => `R$ ${Math.round(value).toLocaleString('pt-BR')}`;

function normalizeBase(text: string): string {
  let s = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/r\$\s*/g, 'r$ ');
  // Converte formatos brasileiros de milhar e decimal antes de remover pontuação solta.
  s = s.replace(/\b\d{1,3}(?:\.\d{3})+(?:,\d+)?\b/g, (m) => m.replace(/\./g, '').replace(',', '.'));
  s = s.replace(/(\d+),(\d+)/g, '$1.$2');
  // Trata "×" ou "x" entre números/palavras como separador "por".
  s = s.replace(/(\d|\s)[x×](\d|\s)/g, '$1 por $2');
  s = s.replace(/(\d)(cm|m|graus?|°)\b/g, '$1 $2');
  s = s.replace(/[°]/g, ' graus ');
  // Remove pontuação que não faça parte de números decimais nem de "r$".
  s = s.replace(/(?<!\d)\.|\.(?!\d)/g, ' ');
  s = s.replace(/[,;:!?()[\]{}"']/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function wordValue(tok: string): number | null {
  if (DIGIT_RE.test(tok)) return Number(tok);
  if (Object.hasOwn(UNITS, tok)) return UNITS[tok]!;
  if (Object.hasOwn(TENS, tok)) return TENS[tok]!;
  if (Object.hasOwn(HUNDREDS, tok)) return HUNDREDS[tok]!;
  return null;
}

function isHalf(tok: string | undefined): boolean {
  return tok === 'meio' || tok === 'meia';
}

function canJoinWithE(left: number, right: number): boolean {
  if (!Number.isInteger(left) || !Number.isInteger(right) || right <= 0) return false;
  if (left >= 1000 && left % 1000 === 0 && right < 1000) return true;
  if (left >= 1000) left %= 1000;
  if (left >= 100 && left < 1000 && left % 100 === 0 && right < 100) return true;
  if (left >= 20 && left < 100 && left % 10 === 0 && right < 10) return true;
  return false;
}

/**
 * Converte números por extenso e composições com "e", "e meio", "vírgula" e "ponto" em dígitos.
 */
function normalizeNumbers(text: string): string {
  const tokens = normalizeBase(text).split(' ').filter(Boolean);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (tok === 'mil') {
      let val = 1000;
      i++;
      const consumed = consumeRemainder(tokens, i, val);
      val = consumed.value;
      i = consumed.index;
      out.push(String(val));
      continue;
    }

    const start = wordValue(tok);
    if (start === null) {
      out.push(tok);
      i++;
      continue;
    }

    let val = start;
    i++;

    // Multiplica por mil (ex.: "dois mil", "2 mil e quinhentos").
    if (tokens[i] === 'mil' && val > 0 && val < 1000) {
      val *= 1000;
      i++;
    }

    const consumed = consumeRemainder(tokens, i, val);
    val = consumed.value;
    i = consumed.index;

    // Parte decimal falada: "tres virgula cinco", "quatro ponto 2".
    if (
      (tokens[i] === 'virgula' || tokens[i] === 'ponto') &&
      Number.isInteger(val) &&
      i + 1 < tokens.length
    ) {
      const decTok = tokens[i + 1]!;
      let decVal = wordValue(decTok);
      let nextI = i + 2;
      if (decVal !== null && Number.isInteger(decVal) && decVal >= 0 && decVal < 100) {
        if (tokens[nextI] === 'e' && nextI + 1 < tokens.length) {
          const d2 = wordValue(tokens[nextI + 1]!);
          if (d2 !== null && canJoinWithE(decVal, d2)) {
            decVal += d2;
            nextI += 2;
          }
        }
        const frac = decTok.startsWith('0') && /^\d+$/.test(decTok) ? decTok : String(decVal);
        out.push(`${val}.${frac}`);
        i = nextI;
        continue;
      }
    }

    out.push(String(val));
  }

  return out.join(' ');
}

function consumeRemainder(
  tokens: string[],
  startIndex: number,
  initial: number,
): { value: number; index: number } {
  let val = initial;
  let i = startIndex;

  while (i < tokens.length) {
    if (tokens[i] === 'e' && i + 1 < tokens.length) {
      const next = tokens[i + 1]!;
      if (isHalf(next) && Number.isInteger(val)) {
        val += val >= 1000 && val % 1000 === 0 ? 500 : 0.5;
        i += 2;
        break;
      }
      const nVal = wordValue(next);
      if (nVal !== null) {
        // Suporta "mil e cento e cinquenta", "mil e duzentos", "vinte e cinco".
        if (canJoinWithE(val, nVal)) {
          val += nVal;
          i += 2;
          continue;
        }
      }
      break;
    }

    const nVal = wordValue(tokens[i]!);
    if (nVal !== null && canJoinWithE(val, nVal)) {
      val += nVal;
      i++;
      continue;
    }
    break;
  }

  return { value: val, index: i };
}

function snapHeight(value: number): SlabHeight {
  if (value <= 14) return 12;
  if (value <= 18) return 16;
  return 20;
}

export function parseVoiceSlab(text: string): VoiceSlabResult {
  const raw = text.trim();
  const s = normalizeNumbers(raw);
  const result: VoiceSlabResult = { matchedSummary: '', raw, unrecognizedFields: [] };
  if (!s) return result;

  const summary: string[] = [];

  const expSpan = s.match(
    /(?:\bvao\s+(?:de\s+)?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s+de\s+vao\b)/,
  );
  const expWidth = s.match(
    /(?:\blargura\s+(?:de\s+)?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s+de\s+largura\b)/,
  );

  let rawSpan = expSpan ? Number(expSpan[1] ?? expSpan[2]) : undefined;
  let rawWidth = expWidth ? Number(expWidth[1] ?? expWidth[2]) : undefined;

  if (rawSpan === undefined || rawWidth === undefined) {
    const pair = s.match(
      /\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s*por\s*(\d+(?:\.\d+)?)\s*(?:m|metros?)?(?:\b|$)/,
    );
    if (pair) {
      if (rawSpan === undefined) rawSpan = Number(pair[1]);
      if (rawWidth === undefined) rawWidth = Number(pair[2]);
    }
  }

  if (rawSpan !== undefined && Number.isFinite(rawSpan)) {
    result.span = clampRound(rawSpan, 2, 6, 1);
    summary.push(`vão ${fmtDec(result.span)} m`);
  }
  if (rawWidth !== undefined && Number.isFinite(rawWidth)) {
    result.width = clampRound(rawWidth, 2, 8, 1);
    summary.push(`largura ${fmtDec(result.width)} m`);
  }

  const hMatch =
    s.match(
      /\baltura\s*(?:de\s+|da\s+laje\s*(?:de\s+)?)?(\d+(?:\.\d+)?)(?:\s*(?:cm|centimetros?))?\b/,
    ) ??
    s.match(/\b(\d+(?:\.\d+)?)\s*(?:cm|centimetros?)\b/) ??
    s.match(/\bh\s*(\d+(?:\.\d+)?)\b/);
  if (hMatch) {
    const hVal = Number(hMatch[1]);
    if (Number.isFinite(hVal) && hVal >= 8 && hVal <= 30) {
      result.height = snapHeight(hVal);
      summary.push(`altura ${result.height} cm`);
    }
  }

  if (/\b(?:isopor|eps|poliestireno)\b/.test(s)) {
    result.filling = 'eps';
    summary.push('enchimento EPS');
  } else if (/\b(?:lajotas?|ceramicas?|tijolos?|barro)\b/.test(s)) {
    result.filling = 'ceramica';
    summary.push('lajota cerâmica');
  }

  if (result.span === undefined && /\bvao\b/.test(s)) result.unrecognizedFields.push('vão');
  if (result.width === undefined && /\blargura\b/.test(s))
    result.unrecognizedFields.push('largura');
  if (result.height === undefined && /\b(?:altura|cm|centimetros?)\b/.test(s))
    result.unrecognizedFields.push('altura');
  if (!result.filling && /\benchimento\b/.test(s)) result.unrecognizedFields.push('enchimento');
  result.matchedSummary = summary.join(', ');
  return result;
}

const ORIENTATION_LABELS: Record<SolarOrientation, string> = {
  norte: 'Norte',
  nordeste: 'Nordeste',
  noroeste: 'Noroeste',
  leste: 'Leste',
  oeste: 'Oeste',
};

export function parseVoiceSolar(text: string): VoiceSolarResult {
  const raw = text.trim();
  const s = normalizeNumbers(raw);
  const result: VoiceSolarResult = { matchedSummary: '', raw, unrecognizedFields: [] };
  if (!s) return result;

  const summary: string[] = [];

  const billMatch =
    s.match(
      /\b(?:conta(?:\s+de\s+(?:luz|energia))?|fatura|gasto|energia|luz)(?:\s+(?:mensal|no\s+valor|fica|por\s+volta|em|de|uns)){0,3}\s*(?:r\$\s*)?(\d+(?:\.\d+)?)\b/,
    ) ??
    s.match(/\b(\d+(?:\.\d+)?)\s*(?:reais|r\$)\b/) ??
    s.match(/r\$\s*(\d+(?:\.\d+)?)\b/);
  if (billMatch) {
    const billVal = Number(billMatch[1]);
    if (Number.isFinite(billVal) && billVal > 0) {
      result.billBrl = clampRound(billVal / 50, 3, 100) * 50;
      summary.push(`conta ${fmtBrl(result.billBrl)}`);
    }
  }

  // Checa direções compostas antes das simples; evita confundir preposição "no" com noroeste.
  if (/\b(?:nordeste|ne)\b/.test(s)) result.orientation = 'nordeste';
  else if (/\bnoroeste\b/.test(s)) result.orientation = 'noroeste';
  else if (/\bnorte\b/.test(s)) result.orientation = 'norte';
  else if (/\b(?:leste|nascente)\b/.test(s)) result.orientation = 'leste';
  else if (/\b(?:oeste|poente)\b/.test(s)) result.orientation = 'oeste';
  if (result.orientation) {
    summary.push(`face ${ORIENTATION_LABELS[result.orientation]}`);
  }

  const tiltMatch =
    s.match(/\b(?:inclinacao|inclina|angulo|caimento|queda)\s*(?:de|em)?\s*(\d+(?:\.\d+)?)\b/) ??
    s.match(/\b(\d+(?:\.\d+)?)\s*graus?\b/);
  if (tiltMatch) {
    const tiltVal = Number(tiltMatch[1]);
    if (Number.isFinite(tiltVal) && tiltVal >= 0 && tiltVal <= 90) {
      result.tiltDeg = clampRound(tiltVal, 10, 30, 0);
      summary.push(`inclinação ${result.tiltDeg}°`);
    }
  }

  const expWidth = s.match(
    /(?:\blargura\s+(?:do\s+telhado\s+)?(?:de\s+)?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s+de\s+largura\b)/,
  );
  const expLength = s.match(
    /(?:\bcomprimento\s+(?:do\s+telhado\s+)?(?:de\s+)?(\d+(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s+de\s+comprimento\b)/,
  );
  let rawW = expWidth ? Number(expWidth[1] ?? expWidth[2]) : undefined;
  let rawL = expLength ? Number(expLength[1] ?? expLength[2]) : undefined;

  if (rawW === undefined || rawL === undefined) {
    const pair = s.match(
      /\b(\d+(?:\.\d+)?)\s*(?:m|metros?)?\s*por\s*(\d+(?:\.\d+)?)\s*(?:m|metros?)?(?:\b|$)/,
    );
    if (pair) {
      if (rawW === undefined) rawW = Number(pair[1]);
      if (rawL === undefined) rawL = Number(pair[2]);
    }
  }

  if (rawW !== undefined && Number.isFinite(rawW)) {
    result.roofWidth = clampRound(rawW * 2, 8, 40) / 2;
    summary.push(`largura ${fmtDec(result.roofWidth)} m`);
  }
  if (rawL !== undefined && Number.isFinite(rawL)) {
    result.roofLength = clampRound(rawL * 2, 8, 32) / 2;
    summary.push(`comprimento ${fmtDec(result.roofLength)} m`);
  }

  if (result.billBrl === undefined && /\b(?:conta|fatura|reais)\b/.test(s))
    result.unrecognizedFields.push('conta');
  if (!result.orientation && /\b(?:face|orientacao|sul|sudeste|sudoeste)\b/.test(s))
    result.unrecognizedFields.push('orientação');
  if (result.tiltDeg === undefined && /\b(?:inclinacao|graus?)\b/.test(s))
    result.unrecognizedFields.push('inclinação');
  if (result.roofWidth === undefined && /\blargura\b/.test(s))
    result.unrecognizedFields.push('largura');
  if (result.roofLength === undefined && /\bcomprimento\b/.test(s))
    result.unrecognizedFields.push('comprimento');
  result.matchedSummary = summary.join(', ');
  return result;
}

const REGION_LABELS: Record<EstateRegion, string> = {
  rmr: 'Recife e litoral norte',
  'litoral-sul': 'Litoral sul',
  agreste: 'Agreste',
  sertao: 'Sertão',
};

const TYPE_LABELS: Record<EstateType, string> = {
  apartamento: 'apartamento',
  casa: 'casa',
  terreno: 'terreno',
  comercial: 'comercial',
};

export function parseVoiceEstate(text: string): VoiceEstateResult {
  const raw = text.trim();
  const s = normalizeNumbers(raw);
  const result: VoiceEstateResult = { matchedSummary: '', raw, unrecognizedFields: [] };
  if (!s) return result;

  const summary: string[] = [];

  if (/\b(?:alugar|aluguel|locacao|locar)\b/.test(s)) {
    result.finalidade = 'alugar';
    summary.push('alugar');
  } else if (/\b(?:comprar|compra|venda|adquirir)\b/.test(s)) {
    result.finalidade = 'comprar';
    summary.push('comprar');
  }

  if (/\b(?:apartamentos?|aptos?|ap|flats?|studios?|cobertura)\b/.test(s)) {
    result.tipo = 'apartamento';
  } else if (/\b(?:casas?(?!\s+forte)|sobrados?)\b/.test(s)) {
    result.tipo = 'casa';
  } else if (/\b(?:terrenos?|lotes?)\b/.test(s)) {
    result.tipo = 'terreno';
  } else if (/\b(?:comercial|lojas?|salas?|galpoes|galpao)\b/.test(s)) {
    result.tipo = 'comercial';
  }
  if (result.tipo) summary.push(TYPE_LABELS[result.tipo]);

  if (/\b(?:litoral\s*sul|ipojuca|porto\s+de\s+galinhas|muro\s+alto|tamandare)\b/.test(s)) {
    result.regiao = 'litoral-sul';
  } else if (
    /\b(?:rmr|recife|olinda|litoral\s*norte|boa\s+viagem|casa\s+forte|jaboatao)\b/.test(s)
  ) {
    result.regiao = 'rmr';
  } else if (/\b(?:agreste|caruaru|gravata|garanhuns)\b/.test(s)) {
    result.regiao = 'agreste';
  } else if (/\b(?:sertao|petrolina|serra\s+talhada)\b/.test(s)) {
    result.regiao = 'sertao';
  }
  if (result.regiao) summary.push(REGION_LABELS[result.regiao]);

  const bedsMatch = s.match(/\b(\d+)\s*(?:ou\s+mais\s+)?(?:quartos?|dormitorios?|dorms?|qts?)\b/);
  if (bedsMatch) {
    const n = Number(bedsMatch[1]);
    if (Number.isFinite(n)) {
      result.quartos = n >= 4 ? 4 : n === 3 ? 3 : n === 2 ? 2 : 0;
      summary.push(
        result.quartos === 0 ? 'qualquer número de quartos' : `${result.quartos}+ quartos`,
      );
    }
  }

  if (result.quartos === undefined && /\b(?:quartos?|dormitorios?)\b/.test(s))
    result.unrecognizedFields.push('quartos');
  if (!result.regiao && /\b(?:regiao|bairro|litoral)\b/.test(s))
    result.unrecognizedFields.push('região');
  if (!result.tipo && /\btipo\b/.test(s)) result.unrecognizedFields.push('tipo');
  if (!result.finalidade && /\bfinalidade\b/.test(s)) result.unrecognizedFields.push('finalidade');
  result.matchedSummary = summary.join(', ');
  return result;
}

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': 'Permissão de microfone negada. Ajuste os campos manualmente.',
  'service-not-allowed': 'Reconhecimento de voz bloqueado neste navegador.',
  'no-speech': 'Não detectei fala. Tente novamente falando perto do microfone.',
  'audio-capture': 'Nenhum microfone encontrado.',
  network: 'Falha de rede no reconhecimento de voz. Tente novamente.',
};

export function attachVoiceInput(
  button: HTMLButtonElement | null,
  onTranscript: (text: string) => void,
  onStatus: (msg: string) => void,
): boolean {
  if (!button) return false;
  const Ctor =
    typeof window !== 'undefined'
      ? ((window as SpeechWindow).SpeechRecognition ??
        (window as SpeechWindow).webkitSpeechRecognition)
      : undefined;

  if (!Ctor) {
    button.hidden = true;
    return false;
  }

  const defaultLabel = button.textContent?.trim() || 'Falar';
  let recognition: SpeechRecognitionLike | null = null;

  button.hidden = false;
  button.setAttribute('aria-pressed', 'false');

  const reset = () => {
    recognition = null;
    button.setAttribute('aria-pressed', 'false');
    button.textContent = defaultLabel;
  };

  button.addEventListener('click', () => {
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        reset();
        onStatus('Não foi possível encerrar o reconhecimento de voz.');
      }
      return;
    }

    let rec: SpeechRecognitionLike;
    try {
      rec = new Ctor();
    } catch {
      onStatus('Não foi possível iniciar o reconhecimento de voz.');
      return;
    }
    recognition = rec;
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      if (recognition !== rec) return;
      button.setAttribute('aria-pressed', 'true');
      button.textContent = 'Ouvindo…';
      onStatus('Ouvindo em português… diga os dados desejados.');
    };

    rec.onend = () => {
      if (recognition === rec) reset();
    };

    rec.onresult = (event) => {
      if (recognition !== rec) return;
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        onTranscript(transcript);
      } else {
        onStatus('Não entendi a fala. Tente novamente.');
      }
    };

    rec.onerror = (event) => {
      if (recognition !== rec) return;
      reset();
      const code = event.error ?? '';
      if (code === 'aborted') return onStatus('Ditado cancelado.');
      onStatus(ERROR_MESSAGES[code] ?? 'Não foi possível usar o microfone agora.');
    };

    try {
      rec.start();
    } catch {
      reset();
      onStatus('Não foi possível iniciar o reconhecimento de voz.');
    }
  });

  return true;
}
