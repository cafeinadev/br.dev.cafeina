/**
 * Gerador de proposta técnica e comercial de laje pré-moldada em PDF 1.4.
 * Reutiliza o motor compartilhado `proposal-pdf.ts` e injeta o croqui vetorial CAD da laje.
 */
import {
  estimateCommercial,
  estimateSlab,
  proposalCode,
  type SlabPlan,
  type SlabRoom,
  type SlabSpec,
} from './laje-math.ts';
import {
  downloadProposalPdf,
  encodeWinAnsi,
  generateProposalPdf,
  type ProposalPdfConfig,
  type SignatureStrokes,
} from './proposal-pdf.ts';

export type { SignatureStrokes };

export interface LeadInfo {
  name: string;
  document?: string;
  city: string;
  contact: string;
  pourDate?: string;
  notes?: string;
}

export interface PdfProposalInput {
  spec: SlabSpec;
  rooms: SlabRoom[];
  lead: LeadInfo;
  shareUrl: string;
  issuedAt?: Date;
  signature?: SignatureStrokes;
}

const PAGE_H = 841.89;
const pt = (n: number) => Number(n.toFixed(2)).toString();
const yAt = (top: number) => PAGE_H - top;

const fmtNum = (value: number, digits: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const fmtBrl = (value: number) => `R$ ${fmtNum(value, 2)}`;

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxChars ? clean.slice(0, maxChars - 1).trimEnd() + '…' : clean;
}

function approxWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) {
    if ('ilI.,:;|\'! '.includes(ch)) w += 0.28;
    else if ('mwMW@'.includes(ch)) w += 0.86;
    else if (ch >= 'A' && ch <= 'Z') w += 0.67;
    else w += 0.53;
  }
  return w * size * (bold ? 1.04 : 1);
}

function drawSlabSketch(
  ops: string[],
  spec: SlabSpec,
  room: SlabRoom,
  box: { x: number; y: number; w: number; h: number },
) {
  const { x, w, h } = box;
  const top = PAGE_H - (box.y + h);
  const plan: SlabPlan = room.plan;

  const fill = (r: number, g: number, b: number) => ops.push(`${pt(r)} ${pt(g)} ${pt(b)} rg`);
  const stroke = (r: number, g: number, b: number) => ops.push(`${pt(r)} ${pt(g)} ${pt(b)} RG`);
  const lw = (width: number) => ops.push(`${pt(width)} w`);
  const dash = (pattern: number[] = []) => ops.push(`[${pattern.map(pt).join(' ')}] 0 d`);
  const rect = (rx: number, rtop: number, rw: number, rh: number, op: 'f' | 'S' | 'B' = 'f') =>
    ops.push(`${pt(rx)} ${pt(yAt(rtop + rh))} ${pt(rw)} ${pt(rh)} re ${op}`);
  const line = (x1: number, t1: number, x2: number, t2: number) =>
    ops.push(`${pt(x1)} ${pt(yAt(t1))} m ${pt(x2)} ${pt(yAt(t2))} l S`);
  const text = (
    str: string,
    tx0: number,
    ttop: number,
    size: number,
    opts?: { bold?: boolean; align?: 'left' | 'right' | 'center' },
  ) => {
    const bold = opts?.bold ?? false;
    const align = opts?.align ?? 'left';
    let tx = tx0;
    if (align === 'right') tx = tx0 - approxWidth(str, size, bold);
    else if (align === 'center') tx = tx0 - approxWidth(str, size, bold) / 2;
    ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${pt(size)} Tf 1 0 0 1 ${pt(tx)} ${pt(yAt(ttop))} Tm (${encodeWinAnsi(str)}) Tj ET`,
    );
  };

  // Moldura do croqui
  fill(1, 1, 1);
  stroke(0.84, 0.83, 0.78);
  lw(0.75);
  rect(x, top, w, h, 'B');

  // Cabeçalho do croqui
  fill(0.96, 0.95, 0.93);
  rect(x + 0.5, top + 0.5, w - 1, 18, 'f');
  fill(0.15, 0.16, 0.13);
  text(`PLANTA ESQUEMÁTICA — ${truncate(room.name.toUpperCase(), 26)}`, x + 8, top + 12.5, 7.5, {
    bold: true,
  });

  // Área útil do desenho (com folga para cotas e legenda)
  const padX = 44;
  const padTop = 34;
  const padBot = 26;
  const drawW = w - padX * 2;
  const drawH = h - padTop - padBot;

  const totalW = plan.width + 2 * plan.wall;
  const totalS = plan.span + 2 * plan.wall;
  const scale = Math.min(drawW / totalW, drawH / totalS);
  const outerW = totalW * scale;
  const outerH = totalS * scale;
  const ox = x + (w - outerW) / 2;
  const oy = top + padTop + (drawH - outerH) / 2;
  const wallPx = plan.wall * scale;
  const innerX = ox + wallPx;
  const innerY = oy + wallPx;
  const innerW = plan.width * scale;
  const innerH = plan.span * scale;

  // Paredes externas (alvenaria)
  fill(0.88, 0.87, 0.83);
  stroke(0.35, 0.36, 0.31);
  lw(0.8);
  rect(ox, oy, outerW, outerH, 'B');

  // Vão interno (enchimento)
  if (plan.filling === 'ceramica') fill(0.96, 0.91, 0.87);
  else fill(0.96, 0.96, 0.95);
  stroke(0.45, 0.45, 0.4);
  lw(0.6);
  rect(innerX, innerY, innerW, innerH, 'B');

  // Vigotas treliçadas (com apoio sobre as paredes)
  const joistW = Math.max(1.8, spec.vigota.largura * 0.01 * scale);
  const supportPx = spec.vigota.apoio * 0.01 * scale;
  fill(0.62, 0.61, 0.57);
  stroke(0.34, 0.34, 0.3);
  lw(0.4);
  for (const jx of plan.joists.x) {
    const cx = innerX + (jx + plan.width / 2) * scale;
    rect(cx - joistW / 2, innerY - supportPx, joistW, innerH + 2 * supportPx, 'B');
  }

  // Nervura(s) transversal(is) de travamento
  if (plan.ribs.length > 0) {
    const ribH = Math.max(2.2, spec.nervura * 0.01 * scale);
    fill(0.24, 0.25, 0.21);
    stroke(0.14, 0.15, 0.12);
    lw(0.5);
    for (const rz of plan.ribs) {
      const cy = innerY + (rz + plan.span / 2) * scale;
      rect(innerX, cy - ribH / 2, innerW, ribH, 'B');
    }
  }

  // Linhas de escoramento (tracejadas)
  stroke(0.76, 0.36, 0.14);
  lw(0.9);
  dash([4, 2.5]);
  for (const pz of plan.props) {
    const cy = innerY + (pz + plan.span / 2) * scale;
    line(innerX - 3, cy, innerX + innerW + 3, cy);
  }
  dash([]);

  // Cota superior: Largura
  const dimTop = oy - 6;
  stroke(0.35, 0.35, 0.32);
  lw(0.5);
  line(innerX, dimTop, innerX + innerW, dimTop);
  line(innerX, dimTop - 2.5, innerX, dimTop + 2.5);
  line(innerX + innerW, dimTop - 2.5, innerX + innerW, dimTop + 2.5);
  fill(0.2, 0.21, 0.18);
  text(`Largura ${fmtNum(plan.width, 1)} m`, innerX + innerW / 2, dimTop - 3, 7, {
    bold: true,
    align: 'center',
  });

  // Cota esquerda: Vão
  const dimLeft = ox - 7;
  line(dimLeft, innerY, dimLeft, innerY + innerH);
  line(dimLeft - 2.5, innerY, dimLeft + 2.5, innerY);
  line(dimLeft - 2.5, innerY + innerH, dimLeft + 2.5, innerY + innerH);
  text('Vão', dimLeft - 4, innerY + innerH / 2 - 2, 6.8, { bold: true, align: 'right' });
  text(`${fmtNum(plan.span, 1)} m`, dimLeft - 4, innerY + innerH / 2 + 7, 6.8, {
    align: 'right',
  });

  // Legenda inferior do croqui
  const legY = top + h - 9;
  const fillLabel = plan.filling === 'ceramica' ? 'Cerâmica' : 'EPS';
  const ribNote = plan.ribs.length > 0 ? ' · Nervura (faixa escura)' : '';
  fill(0.38, 0.38, 0.34);
  text(
    `H=${plan.height} cm · ${fillLabel} · Vigotas (cheio) · Escoras (tracejado)${ribNote}`,
    x + 8,
    legY,
    6.7,
  );
}

function buildSlabSummaryPairs(spec: SlabSpec, rooms: SlabRoom[], pourDate?: string): Array<[string, string]> {
  if (rooms.length === 1 && rooms[0]) {
    const r = rooms[0];
    const e = estimateSlab(spec, r.plan);
    return [
      ['Ambiente', truncate(r.name, 18)],
      ['Vão livre', `${fmtNum(r.plan.span, 1)} m`],
      ['Largura', `${fmtNum(r.plan.width, 1)} m`],
      ['Área útil', `${fmtNum(e.area, 1)} m²`],
      ['Altura total', `${r.plan.height} cm (TR${r.plan.truss})`],
      ['Enchimento', r.plan.filling === 'ceramica' ? 'Lajota cerâmica' : 'Bloco EPS'],
      ['Vigotas', `${e.joists} un (${fmtNum(e.joistLength, 2)} m)`],
      ['Escoramento', `${e.props} un (${e.propLines} lin.)`],
      ['Concretagem', pourDate?.trim() || 'A definir'],
    ];
  }
  const pairs: Array<[string, string]> = rooms.slice(0, 7).map((r) => {
    const f = r.plan.filling === 'ceramica' ? 'Cer.' : 'EPS';
    const area = fmtNum(r.plan.span * r.plan.width, 1);
    return [
      truncate(r.name, 16),
      `${fmtNum(r.plan.span, 1)}×${fmtNum(r.plan.width, 1)}m H${r.plan.height} ${f} (${area} m²)`,
    ];
  });
  if (rooms.length > 7) {
    pairs.push(['Demais', `+ ${rooms.length - 7} ambiente(s)`]);
  }
  pairs.push(['Concretagem', pourDate?.trim() || 'A definir']);
  return pairs;
}

function buildSlabConfig(input: PdfProposalInput): ProposalPdfConfig {
  const issuedAt = input.issuedAt ?? new Date();
  const code = proposalCode(input.rooms, issuedAt.toISOString());
  const quote = estimateCommercial(input.spec, input.rooms);
  const firstRoom = input.rooms[0];

  return {
    source: 'laje',
    filename: `proposta-laje-${code.toLowerCase()}.pdf`,
    code,
    title: 'PROPOSTA TÉCNICA E COMERCIAL — LAJE PRÉ-MOLDADA',
    subtitle: 'Cafeína Dev · Vertical Construção (Piloto Demonstrativo)',
    issuedAt,
    validDays: 15,
    lead: {
      name: input.lead.name,
      document: input.lead.document,
      city: input.lead.city,
      contact: input.lead.contact,
      notes: input.lead.notes,
    },
    summaryPairs: buildSlabSummaryPairs(input.spec, input.rooms, input.lead.pourDate),
    rows: quote.lines.map((line) => ({
      item: line.item,
      amount: line.amount,
      detail: line.detail,
      unit: `${fmtNum(line.unitPrice, 2)} ${line.unitLabel.replace('R$', '')}`,
      subtotal: fmtBrl(line.subtotal),
    })),
    totalLabel: 'TOTAL ESTIMADO',
    totalValue: fmtBrl(quote.total),
    totalSubtext: `Área total: ${fmtNum(quote.area, 1)} m²  ·  Referência por m²: ${fmtBrl(quote.perSqm)}/m²`,
    disclaimer:
      'Estimativa quantitativa e comercial demonstrativa (ABNT NBR 6118 / NBR 14859) para orçamento preliminar. Não substitui projeto estrutural, cálculo de sobrecargas, armadura negativa/complementar nem ART/RRT de profissional habilitado. Valores unitários de referência sujeitos a confirmação de frete, bombeamento e disponibilidade.',
    shareUrl: input.shareUrl,
    signature: input.signature,
    drawSketch: firstRoom
      ? (box, ops) => drawSlabSketch(ops, input.spec, firstRoom, box)
      : undefined,
  };
}

export function generateSlabPdf(input: PdfProposalInput): Uint8Array {
  return generateProposalPdf(buildSlabConfig(input));
}

export function downloadSlabPdf(input: PdfProposalInput): {
  filename: string;
  code: string;
  bytes: number;
} {
  return downloadProposalPdf(buildSlabConfig(input));
}
