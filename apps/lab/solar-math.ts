/**
 * Cálculos puros do dimensionamento fotovoltaico (/lab/solar/), sem dependências externas.
 * Regras físicas: módulo 550 Wp (1,13 × 2,28 m), folga de 0,04 m entre módulos e margem de
 * 0,35 m em cada borda do telhado. Os valores financeiros são referências demonstrativas de
 * piloto comercial (R$/Wp) para orçamento preliminar.
 */

export type Orientation = 'norte' | 'nordeste' | 'noroeste' | 'leste' | 'oeste';

export interface SolarInput {
  billBrl: number;
  tariffBrl: number;
  orientation: Orientation;
  tiltDeg: number;
  roofWidth: number;
  roofLength: number;
  hsp: number;
}

export interface SolarMonth {
  month: number;
  label: string;
  kwh: number;
  savingsBrl: number;
}

export interface SolarModuleSlot {
  col: number;
  row: number;
  /** Posição em metros relativa ao centro do telhado. */
  x: number;
  z: number;
}

export interface SolarPlan {
  input: SolarInput;
  monthlyConsumptionKwh: number;
  targetKwh: number;
  maxCols: number;
  maxRows: number;
  maxModules: number;
  requiredModules: number;
  modules: number;
  usedCols: number;
  usedRows: number;
  roofLimited: boolean;
  slots: SolarModuleSlot[];
  kwp: number;
  inverterKw: number;
  inverterLabel: string;
  orientationFactor: number;
  tiltFactor: number;
  performanceRatio: number;
  monthlyAvgKwh: number;
  annualKwh: number;
  coveragePct: number;
  co2KgYear: number;
  roofAreaM2: number;
  arrayAreaM2: number;
  months: SolarMonth[];
  pricePerWp: number;
  investmentBrl: number;
  annualSavingsBrl: number;
  monthlySavingsBrl: number;
  paybackYears: number;
  savings25yBrl: number;
  net25yBrl: number;
}

export interface SolarQuoteLine {
  item: string;
  amount: string;
  detail: string;
  unit: string;
  subtotal: string;
  subtotalValue: number;
}

export interface SolarQuote {
  lines: SolarQuoteLine[];
  totalBrl: number;
  pricePerWp: number;
}

export const MODULE_SPEC = {
  powerWp: 550,
  widthM: 1.13,
  lengthM: 2.28,
  gapM: 0.04,
  marginM: 0.35,
  performanceRatio: 0.78,
  targetCoverage: 0.95,
  degradationPerYear: 0.005,
  tariffEscalationPerYear: 0.04,
  co2KgPerKwh: 0.085,
} as const;

export const SOLAR_LIMITS = {
  billBrl: [150, 5000] as const,
  tariffBrl: [0.5, 1.8] as const,
  tiltDeg: [10, 30] as const,
  roofWidth: [4, 20] as const,
  roofLength: [4, 16] as const,
  hsp: [3.8, 6.2] as const,
} as const;

export const DEFAULT_SOLAR_INPUT: SolarInput = {
  billBrl: 650,
  tariffBrl: 0.92,
  orientation: 'norte',
  tiltDeg: 18,
  roofWidth: 8.0,
  roofLength: 6.0,
  hsp: 5.5,
};

export const ORIENTATIONS: Record<Orientation, { label: string; factor: number; azimuthDeg: number }> = {
  norte: { label: 'Norte', factor: 1.0, azimuthDeg: 0 },
  nordeste: { label: 'Nordeste', factor: 0.96, azimuthDeg: 45 },
  noroeste: { label: 'Noroeste', factor: 0.95, azimuthDeg: -45 },
  leste: { label: 'Leste', factor: 0.86, azimuthDeg: 90 },
  oeste: { label: 'Oeste', factor: 0.85, azimuthDeg: -90 },
};

/** Sazonalidade solar média brasileira (média = 1,000). */
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MONTH_W = [1.07, 1.06, 1.03, 0.95, 0.88, 0.84, 0.88, 0.96, 1.05, 1.1, 1.09, 1.09];

const INVERTER_STEPS_KW = [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30] as const;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

export function formatBrl(value: number, fractionDigits = 0): string {
  return `R$ ${value.toLocaleString('pt-BR', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })}`;
}

export function formatNum(value: number, digits = 1): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function sanitizeSolarInput(raw: Partial<SolarInput>): SolarInput {
  const num = (v: unknown, fallback: number, [min, max]: readonly [number, number]) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  const ori = raw.orientation;
  const orientation: Orientation =
    ori && Object.prototype.hasOwnProperty.call(ORIENTATIONS, ori)
      ? ori
      : DEFAULT_SOLAR_INPUT.orientation;

  return {
    billBrl: Math.round(num(raw.billBrl, DEFAULT_SOLAR_INPUT.billBrl, SOLAR_LIMITS.billBrl)),
    tariffBrl: round2(num(raw.tariffBrl, DEFAULT_SOLAR_INPUT.tariffBrl, SOLAR_LIMITS.tariffBrl)),
    orientation,
    tiltDeg: Math.round(num(raw.tiltDeg, DEFAULT_SOLAR_INPUT.tiltDeg, SOLAR_LIMITS.tiltDeg)),
    roofWidth:
      Math.round(num(raw.roofWidth, DEFAULT_SOLAR_INPUT.roofWidth, SOLAR_LIMITS.roofWidth) * 10) /
      10,
    roofLength:
      Math.round(
        num(raw.roofLength, DEFAULT_SOLAR_INPUT.roofLength, SOLAR_LIMITS.roofLength) * 10,
      ) / 10,
    hsp: Math.round(num(raw.hsp, DEFAULT_SOLAR_INPUT.hsp, SOLAR_LIMITS.hsp) * 10) / 10,
  };
}

/** Fator de inclinação suavizado, com ótimo próximo a 16°–18° para latitudes brasileiras. */
export function tiltEfficiencyFactor(tiltDeg: number): number {
  const diff = Math.abs(clamp(tiltDeg, 0, 45) - 18);
  return round2(Math.max(0.88, 1 - diff * 0.0022));
}

/** Tabela demonstrativa de preço turnkey (R$/Wp) por faixa de potência. */
export function referencePricePerWp(kwp: number): number {
  if (kwp <= 3.3) return 4.6;
  if (kwp <= 6.6) return 4.1;
  if (kwp <= 11.0) return 3.75;
  return 3.45;
}

function suggestInverter(kwp: number): { kw: number; label: string } {
  // Permite sobrecarga CC/CA de até ~22% (padrão comercial residencial).
  const minAc = kwp / 1.22;
  const kw = INVERTER_STEPS_KW.find((s) => s >= minAc) ?? INVERTER_STEPS_KW[INVERTER_STEPS_KW.length - 1]!;
  const phase = kw <= 6 ? 'monofásico/bifásico 220 V' : 'trifásico 220/380 V';
  return { kw, label: `Inversor string ${kw} kW (${phase})` };
}

/** Calcula o encaixe físico, geração mensal, economia, investimento e payback em 25 anos. */
export function planSolar(raw: Partial<SolarInput> = {}): SolarPlan {
  const input = sanitizeSolarInput(raw);
  const { powerWp, widthM, lengthM, gapM, marginM, performanceRatio, targetCoverage } = MODULE_SPEC;

  const usableW = Math.max(0, input.roofWidth - 2 * marginM);
  const usableL = Math.max(0, input.roofLength - 2 * marginM);
  const maxCols = Math.max(0, Math.floor((usableW + gapM + 1e-6) / (widthM + gapM)));
  const maxRows = Math.max(0, Math.floor((usableL + gapM + 1e-6) / (lengthM + gapM)));
  const maxModules = maxCols * maxRows;

  const monthlyConsumptionKwh = input.billBrl / input.tariffBrl;
  const targetKwh = monthlyConsumptionKwh * targetCoverage;

  const orientationFactor = ORIENTATIONS[input.orientation].factor;
  const tiltFactor = tiltEfficiencyFactor(input.tiltDeg);
  const kwhPerKwpDay = input.hsp * performanceRatio * orientationFactor * tiltFactor;
  const monthlyKwhPerModule = kwhPerKwpDay * 30.4 * (powerWp / 1000);

  const requiredModules =
    monthlyKwhPerModule > 0 ? Math.max(1, Math.ceil(targetKwh / monthlyKwhPerModule)) : 1;
  const modules = maxModules > 0 ? Math.min(requiredModules, maxModules) : 0;
  const roofLimited = requiredModules > maxModules;

  // Distribui os módulos em grade centralizada e simétrica no telhado.
  const usedRows = modules > 0 && maxCols > 0 ? Math.min(maxRows, Math.ceil(modules / maxCols)) : 0;
  const usedCols = modules > 0 && usedRows > 0 ? Math.min(maxCols, Math.ceil(modules / usedRows)) : 0;
  const slots: SolarModuleSlot[] = [];
  if (modules > 0 && usedCols > 0 && usedRows > 0) {
    const pitchX = widthM + gapM;
    const pitchZ = lengthM + gapM;
    const gridL = usedRows * lengthM + (usedRows - 1) * gapM;
    let placed = 0;
    for (let r = 0; r < usedRows && placed < modules; r++) {
      const remaining = modules - placed;
      const colsInRow = Math.min(usedCols, remaining);
      const rowW = colsInRow * widthM + (colsInRow - 1) * gapM;
      const startX = -rowW / 2 + widthM / 2;
      const z = -gridL / 2 + lengthM / 2 + r * pitchZ;
      for (let c = 0; c < colsInRow && placed < modules; c++) {
        slots.push({
          col: c,
          row: r,
          x: round2(startX + c * pitchX),
          z: round2(z),
        });
        placed++;
      }
    }
  }

  const kwp = round2((modules * powerWp) / 1000);
  const inverter = suggestInverter(kwp);
  const annualKwh = Math.round(kwp * kwhPerKwpDay * 365);
  const monthlyAvgKwh = Math.round(annualKwh / 12);
  const annualConsumptionKwh = monthlyConsumptionKwh * 12;
  const coveragePct =
    annualConsumptionKwh > 0 ? Math.min(100, Math.round((annualKwh / annualConsumptionKwh) * 100)) : 0;

  // Curva de 12 meses com soma exatamente igual a annualKwh.
  const months: SolarMonth[] = [];
  let distributed = 0;
  for (let i = 0; i < 12; i++) {
    const kwh =
      i === 11
        ? Math.max(0, annualKwh - distributed)
        : Math.round((annualKwh / 12) * MONTH_W[i]!);
    distributed += kwh;
    months.push({
      month: i + 1,
      label: MONTHS[i]!,
      kwh,
      savingsBrl: round2(Math.min(kwh, monthlyConsumptionKwh) * input.tariffBrl),
    });
  }

  const pricePerWp = referencePricePerWp(kwp);
  const investmentBrl = Math.round(kwp * 1000 * pricePerWp);
  const annualSavingsBrl = round2(Math.min(annualKwh, annualConsumptionKwh) * input.tariffBrl);
  const monthlySavingsBrl = round2(annualSavingsBrl / 12);
  const paybackYears =
    annualSavingsBrl > 0 ? Math.round((investmentBrl / annualSavingsBrl) * 10) / 10 : 0;

  let savings25yBrl = 0;
  for (let y = 1; y <= 25; y++) {
    const deg = Math.pow(1 - MODULE_SPEC.degradationPerYear, y - 1);
    const esc = Math.pow(1 + MODULE_SPEC.tariffEscalationPerYear, y - 1);
    savings25yBrl += annualSavingsBrl * deg * esc;
  }
  savings25yBrl = Math.round(savings25yBrl);
  const net25yBrl = savings25yBrl - investmentBrl;

  return {
    input,
    monthlyConsumptionKwh: Math.round(monthlyConsumptionKwh),
    targetKwh: Math.round(targetKwh),
    maxCols,
    maxRows,
    maxModules,
    requiredModules,
    modules,
    usedCols,
    usedRows,
    roofLimited,
    slots,
    kwp,
    inverterKw: inverter.kw,
    inverterLabel: inverter.label,
    orientationFactor,
    tiltFactor,
    performanceRatio,
    monthlyAvgKwh,
    annualKwh,
    coveragePct,
    co2KgYear: Math.round(annualKwh * MODULE_SPEC.co2KgPerKwh),
    roofAreaM2: round2(input.roofWidth * input.roofLength),
    arrayAreaM2: round2(modules * widthM * lengthM),
    months,
    pricePerWp,
    investmentBrl,
    annualSavingsBrl,
    monthlySavingsBrl,
    paybackYears,
    savings25yBrl,
    net25yBrl,
  };
}

/** Quebra comercial demonstrativa do sistema fotovoltaico turnkey. */
export function buildSolarQuote(plan: SolarPlan): SolarQuote {
  const total = plan.investmentBrl;
  const modSub = Math.round(total * 0.54);
  const invSub = Math.round(total * 0.2);
  const strSub = Math.round(total * 0.1);
  const srvSub = Math.max(0, total - modSub - invSub - strSub);

  const unitMod = plan.modules > 0 ? Math.round(modSub / plan.modules) : 0;
  const lines: SolarQuoteLine[] = [
    {
      item: 'Módulos 550 Wp',
      amount: `${plan.modules} un`,
      detail: `Monocristalino Tier 1 · ${formatNum(MODULE_SPEC.widthM, 2)}×${formatNum(MODULE_SPEC.lengthM, 2)} m`,
      unit: formatBrl(unitMod, 0),
      subtotal: formatBrl(modSub, 0),
      subtotalValue: modSub,
    },
    {
      item: 'Inversor string',
      amount: `1 un (${plan.inverterKw} kW)`,
      detail: plan.inverterLabel,
      unit: formatBrl(invSub, 0),
      subtotal: formatBrl(invSub, 0),
      subtotalValue: invSub,
    },
    {
      item: 'Estrutura alumínio',
      amount: `${plan.usedRows} fileira(s)`,
      detail: 'Trilhos, grampos e vedação para telhado',
      unit: formatBrl(strSub, 0),
      subtotal: formatBrl(strSub, 0),
      subtotalValue: strSub,
    },
    {
      item: 'Instalação e homolog.',
      amount: '1 serviço',
      detail: 'Cabos CC/CA, string box, ART e distribuidora',
      unit: formatBrl(srvSub, 0),
      subtotal: formatBrl(srvSub, 0),
      subtotalValue: srvSub,
    },
  ];

  return { lines, totalBrl: total, pricePerWp: plan.pricePerWp };
}

export function serializeSolarParams(raw: Partial<SolarInput>): string {
  const s = sanitizeSolarInput(raw);
  const params = new URLSearchParams({
    conta: String(s.billBrl),
    tarifa: s.tariffBrl.toFixed(2),
    orientacao: s.orientation,
    inclinacao: String(s.tiltDeg),
    largura: s.roofWidth.toFixed(1),
    comprimento: s.roofLength.toFixed(1),
    hsp: s.hsp.toFixed(1),
  });
  return `?${params.toString()}`;
}

export function parseSolarParams(search: string): SolarInput {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const numOrUndef = (key: string) => {
    const v = params.get(key);
    return v !== null && v.trim() !== '' ? Number(v) : undefined;
  };
  return sanitizeSolarInput({
    billBrl: numOrUndef('conta'),
    tariffBrl: numOrUndef('tarifa'),
    orientation: (params.get('orientacao') ?? undefined) as Orientation | undefined,
    tiltDeg: numOrUndef('inclinacao'),
    roofWidth: numOrUndef('largura'),
    roofLength: numOrUndef('comprimento'),
    hsp: numOrUndef('hsp'),
  });
}

/** Código determinístico curto CF-YYYY-XXXX (FNV-1a 32-bit, zero deps). */
export function solarProposalCode(input: SolarInput, dateIso: string): string {
  const day = dateIso.slice(0, 10);
  const year = /^\d{4}/.test(day) ? day.slice(0, 4) : '2026';
  const payload = `${day}|solar|${serializeSolarParams(input)}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const suffix = ((hash >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `CF-${year}-${suffix}`;
}

/**
 * Desenha croqui vetorial CAD do telhado e do arranjo fotovoltaico direto nos operadores PDF 1.4
 * do `proposal-pdf.ts` (zero dependências, testável em Node).
 */
export function drawSolarSketch(
  plan: SolarPlan,
  box: { x: number; y: number; w: number; h: number },
  ops: string[],
): void {
  const PH = 841.89;
  const p = (n: number) => Number(n.toFixed(2));
  const top = PH - (box.y + box.h);
  const yAt = (t: number) => PH - t;
  const { x, w, h } = box;
  const rct = (rx: number, rt: number, rw: number, rh: number, op: string) =>
    ops.push(`${p(rx)} ${p(yAt(rt + rh))} ${p(rw)} ${p(rh)} re ${op}`);
  const ln = (x1: number, t1: number, x2: number, t2: number) =>
    ops.push(`${p(x1)} ${p(yAt(t1))} m ${p(x2)} ${p(yAt(t2))} l S`);
  const txt = (s: string, tx: number, tt: number, sz: number, b = 0) => {
    const e = s.replace(/[()\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, (c) => {
      const k = c.codePointAt(0) ?? 32;
      return k >= 160 && k <= 255 ? `\\${k.toString(8).padStart(3, '0')}` : ' ';
    });
    ops.push(`BT /F${b ? 2 : 1} ${sz} Tf 1 0 0 1 ${p(tx)} ${p(yAt(tt))} Tm (${e}) Tj ET`);
  };

  ops.push('1 1 1 rg 0.84 0.83 0.78 RG 0.75 w');
  rct(x, top, w, h, 'B');
  ops.push('0.95 0.94 0.91 rg');
  rct(x + 0.5, top + 0.5, w - 1, 18, 'f');
  ops.push('0.14 0.15 0.12 rg');
  txt(`PLANTA DO TELHADO — ${plan.modules} MODULOS 550 Wp (${formatNum(plan.kwp, 2)} kWp)`, x + 8, top + 12.5, 7.2, 1);

  const scale = Math.min((w - 72) / plan.input.roofWidth, (h - 62) / plan.input.roofLength);
  const rw = plan.input.roofWidth * scale;
  const rl = plan.input.roofLength * scale;
  const ox = x + (w - rw) / 2;
  const oy = top + 34 + (h - 62 - rl) / 2;
  const m = MODULE_SPEC.marginM * scale;

  ops.push('0.94 0.89 0.84 rg 0.45 0.3 0.22 RG 0.8 w');
  rct(ox, oy, rw, rl, 'B');
  ops.push('[3 2] 0 d 0.65 0.56 0.48 RG 0.5 w');
  rct(ox + m, oy + m, Math.max(2, rw - 2 * m), Math.max(2, rl - 2 * m), 'S');
  ops.push('[] 0 d 0.55 0.6 0.66 RG 0.8 w');
  for (const rz of new Set(plan.slots.map((s) => s.z))) {
    const cy = oy + (rz + plan.input.roofLength / 2) * scale;
    ln(ox + m, cy - 0.55 * scale, ox + rw - m, cy - 0.55 * scale);
    ln(ox + m, cy + 0.55 * scale, ox + rw - m, cy + 0.55 * scale);
  }
  const mw = MODULE_SPEC.widthM * scale;
  const ml = MODULE_SPEC.lengthM * scale;
  ops.push('0.09 0.21 0.38 rg 0.75 0.81 0.88 RG 0.6 w');
  for (const s of plan.slots) {
    rct(
      ox + (s.x + plan.input.roofWidth / 2 - MODULE_SPEC.widthM / 2) * scale,
      oy + (s.z + plan.input.roofLength / 2 - MODULE_SPEC.lengthM / 2) * scale,
      mw,
      ml,
      'B',
    );
  }
  ops.push('0.32 0.33 0.29 RG 0.5 w');
  ln(ox, oy - 6, ox + rw, oy - 6);
  ln(ox - 7, oy, ox - 7, oy + rl);
  ops.push('0.2 0.21 0.18 rg');
  txt(`${formatNum(plan.input.roofWidth, 1)} m`, ox + rw / 2 - 12, oy - 8.5, 6.8, 1);
  txt(`${formatNum(plan.input.roofLength, 1)} m`, ox - 29, oy + rl / 2 + 2, 6.5, 1);
  ops.push('0.36 0.36 0.32 rg');
  txt(`Face ${ORIENTATIONS[plan.input.orientation].label} · Inclinacao ${plan.input.tiltDeg}° · Folga 0,04 m · Margem 0,35 m`, x + 8, top + h - 10, 6.7);
}
