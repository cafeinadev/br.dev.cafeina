/**
 * Gerador de proposta técnica e comercial em PDF 1.4 puro, sem dependências externas.
 * Monta o documento binário com fontes Type1 WinAnsi, croqui vetorial da laje,
 * tabela consolidada, aviso normativo e bloco de assinatura vetorial.
 */
import {
  estimateCommercial,
  estimateSlab,
  proposalCode,
  type SlabPlan,
  type SlabRoom,
  type SlabSpec,
} from './laje-math.ts';

export interface LeadInfo {
  name: string;
  document?: string;
  city: string;
  contact: string;
  pourDate?: string;
  notes?: string;
}

/** Traços normalizados [0..1, 0..1] capturados no campo de assinatura. */
export type SignatureStrokes = Array<Array<[number, number]>>;

export interface PdfProposalInput {
  spec: SlabSpec;
  rooms: SlabRoom[];
  lead: LeadInfo;
  shareUrl: string;
  issuedAt?: Date;
  signature?: SignatureStrokes;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 36;
const CONTENT_W = PAGE_W - MARGIN * 2;

const WIN_ANSI_EXT: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86,
  0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
  0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Converte texto UTF-8 para literal PDF em WinAnsiEncoding usando escapes octais. */
function encodeWinAnsi(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0x20;
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      out += '\\' + ch;
    } else if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code >= 0xa0 && code <= 0xff) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else {
      const mapped = WIN_ANSI_EXT[code];
      if (mapped !== undefined) {
        out += '\\' + mapped.toString(8).padStart(3, '0');
      } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
        out += ' ';
      } else {
        const ascii = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const first = ascii.codePointAt(0);
        out += first && first >= 0x20 && first <= 0x7e ? ascii[0] : '?';
      }
    }
  }
  return out;
}

const pt = (n: number) => Number(n.toFixed(2)).toString();
const yAt = (top: number) => PAGE_H - top;

const fmtNum = (value: number, digits: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const fmtBrl = (value: number) => `R$ ${fmtNum(value, 2)}`;

const MONTHS_PT = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

function fmtDateShort(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function fmtDateLong(d: Date): string {
  const month = MONTHS_PT[d.getUTCMonth()] ?? 'janeiro';
  return `${d.getUTCDate()} de ${month} de ${d.getUTCFullYear()}`;
}

function fmtPdfDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `D:${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxChars ? clean.slice(0, maxChars - 1).trimEnd() + '…' : clean;
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= maxChars) {
      cur = next;
    } else {
      if (cur) lines.push(cur);
      cur = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (last && last.length > maxChars) lines[maxLines - 1] = truncate(last, maxChars);
  }
  return lines;
}

/** Estimativa leve de largura de texto em Helvetica para alinhamento à direita. */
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

class PdfCanvas {
  readonly ops: string[] = [];

  fillColor(r: number, g: number, b: number) {
    this.ops.push(`${pt(r)} ${pt(g)} ${pt(b)} rg`);
  }

  strokeColor(r: number, g: number, b: number) {
    this.ops.push(`${pt(r)} ${pt(g)} ${pt(b)} RG`);
  }

  lineWidth(w: number) {
    this.ops.push(`${pt(w)} w`);
  }

  dash(pattern: number[] = []) {
    this.ops.push(`[${pattern.map(pt).join(' ')}] 0 d`);
  }

  rect(x: number, top: number, w: number, h: number, op: 'f' | 'S' | 'B' = 'f') {
    this.ops.push(`${pt(x)} ${pt(yAt(top + h))} ${pt(w)} ${pt(h)} re ${op}`);
  }

  line(x1: number, top1: number, x2: number, top2: number) {
    this.ops.push(`${pt(x1)} ${pt(yAt(top1))} m ${pt(x2)} ${pt(yAt(top2))} l S`);
  }

  text(
    str: string,
    x: number,
    top: number,
    size: number,
    opts?: { bold?: boolean; align?: 'left' | 'right' | 'center' },
  ) {
    const bold = opts?.bold ?? false;
    const align = opts?.align ?? 'left';
    let tx = x;
    if (align === 'right') tx = x - approxWidth(str, size, bold);
    else if (align === 'center') tx = x - approxWidth(str, size, bold) / 2;
    this.ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${pt(size)} Tf 1 0 0 1 ${pt(tx)} ${pt(yAt(top))} Tm (${encodeWinAnsi(str)}) Tj ET`,
    );
  }
}

function drawSlabSketch(
  c: PdfCanvas,
  spec: SlabSpec,
  room: SlabRoom,
  x: number,
  top: number,
  w: number,
  h: number,
) {
  const plan: SlabPlan = room.plan;
  // Moldura do croqui
  c.fillColor(1, 1, 1);
  c.strokeColor(0.84, 0.83, 0.78);
  c.lineWidth(0.75);
  c.rect(x, top, w, h, 'B');

  // Cabeçalho do croqui
  c.fillColor(0.96, 0.95, 0.93);
  c.rect(x + 0.5, top + 0.5, w - 1, 18, 'f');
  c.fillColor(0.15, 0.16, 0.13);
  c.text(
    `PLANTA ESQUEMÁTICA — ${truncate(room.name.toUpperCase(), 26)}`,
    x + 8,
    top + 12.5,
    7.5,
    { bold: true },
  );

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
  c.fillColor(0.88, 0.87, 0.83);
  c.strokeColor(0.35, 0.36, 0.31);
  c.lineWidth(0.8);
  c.rect(ox, oy, outerW, outerH, 'B');

  // Vão interno (enchimento)
  if (plan.filling === 'ceramica') {
    c.fillColor(0.96, 0.91, 0.87);
  } else {
    c.fillColor(0.96, 0.96, 0.95);
  }
  c.strokeColor(0.45, 0.45, 0.4);
  c.lineWidth(0.6);
  c.rect(innerX, innerY, innerW, innerH, 'B');

  // Vigotas treliçadas (com apoio sobre as paredes)
  const joistW = Math.max(1.8, spec.vigota.largura * 0.01 * scale);
  const supportPx = spec.vigota.apoio * 0.01 * scale;
  c.fillColor(0.62, 0.61, 0.57);
  c.strokeColor(0.34, 0.34, 0.3);
  c.lineWidth(0.4);
  for (const jx of plan.joists.x) {
    const cx = innerX + (jx + plan.width / 2) * scale;
    c.rect(cx - joistW / 2, innerY - supportPx, joistW, innerH + 2 * supportPx, 'B');
  }

  // Nervura(s) transversal(is) de travamento
  if (plan.ribs.length > 0) {
    const ribH = Math.max(2.2, spec.nervura * 0.01 * scale);
    c.fillColor(0.24, 0.25, 0.21);
    c.strokeColor(0.14, 0.15, 0.12);
    c.lineWidth(0.5);
    for (const rz of plan.ribs) {
      const cy = innerY + (rz + plan.span / 2) * scale;
      c.rect(innerX, cy - ribH / 2, innerW, ribH, 'B');
    }
  }

  // Linhas de escoramento (tracejadas)
  c.strokeColor(0.76, 0.36, 0.14);
  c.lineWidth(0.9);
  c.dash([4, 2.5]);
  for (const pz of plan.props) {
    const cy = innerY + (pz + plan.span / 2) * scale;
    c.line(innerX - 3, cy, innerX + innerW + 3, cy);
  }
  c.dash([]);

  // Cota superior: Largura
  const dimTop = oy - 6;
  c.strokeColor(0.35, 0.35, 0.32);
  c.lineWidth(0.5);
  c.line(innerX, dimTop, innerX + innerW, dimTop);
  c.line(innerX, dimTop - 2.5, innerX, dimTop + 2.5);
  c.line(innerX + innerW, dimTop - 2.5, innerX + innerW, dimTop + 2.5);
  c.fillColor(0.2, 0.21, 0.18);
  c.text(`Largura ${fmtNum(plan.width, 1)} m`, innerX + innerW / 2, dimTop - 3, 7, {
    bold: true,
    align: 'center',
  });

  // Cota esquerda: Vão
  const dimLeft = ox - 7;
  c.line(dimLeft, innerY, dimLeft, innerY + innerH);
  c.line(dimLeft - 2.5, innerY, dimLeft + 2.5, innerY);
  c.line(dimLeft - 2.5, innerY + innerH, dimLeft + 2.5, innerY + innerH);
  c.text(`Vão`, dimLeft - 4, innerY + innerH / 2 - 2, 6.8, { bold: true, align: 'right' });
  c.text(`${fmtNum(plan.span, 1)} m`, dimLeft - 4, innerY + innerH / 2 + 7, 6.8, {
    align: 'right',
  });

  // Legenda inferior do croqui
  const legY = top + h - 9;
  const fillLabel = plan.filling === 'ceramica' ? 'Cerâmica' : 'EPS';
  const ribNote = plan.ribs.length > 0 ? ' · Nervura (faixa escura)' : '';
  c.fillColor(0.38, 0.38, 0.34);
  c.text(
    `H=${plan.height} cm · ${fillLabel} · Vigotas (cheio) · Escoras (tracejado)${ribNote}`,
    x + 8,
    legY,
    6.7,
  );
}

function drawRoomSummaryCard(
  c: PdfCanvas,
  spec: SlabSpec,
  rooms: SlabRoom[],
  x: number,
  top: number,
  w: number,
  h: number,
) {
  c.fillColor(0.98, 0.975, 0.96);
  c.strokeColor(0.84, 0.83, 0.78);
  c.lineWidth(0.75);
  c.rect(x, top, w, h, 'B');

  c.fillColor(0.94, 0.93, 0.89);
  c.rect(x + 0.5, top + 0.5, w - 1, 18, 'f');
  c.fillColor(0.15, 0.16, 0.13);

  if (rooms.length === 1 && rooms[0]) {
    const r = rooms[0];
    const e = estimateSlab(spec, r.plan);
    c.text('ESPECIFICAÇÃO TÉCNICA', x + 8, top + 12.5, 7.5, { bold: true });
    const rows: [string, string][] = [
      ['Ambiente', truncate(r.name, 18)],
      ['Vão livre', `${fmtNum(r.plan.span, 1)} m`],
      ['Largura', `${fmtNum(r.plan.width, 1)} m`],
      ['Área útil', `${fmtNum(e.area, 1)} m²`],
      ['Altura total', `${r.plan.height} cm (TR${r.plan.truss})`],
      ['Enchimento', r.plan.filling === 'ceramica' ? 'Lajota cerâmica' : 'Bloco EPS'],
      ['Vigotas', `${e.joists} un (${fmtNum(e.joistLength, 2)} m)`],
      ['Recortes de borda', `${e.edgePieces} peças`],
      ['Escoramento', `${e.props} un (${e.propLines} lin.)`],
    ];
    let ry = top + 31;
    for (const [label, val] of rows) {
      c.fillColor(0.42, 0.41, 0.37);
      c.text(label, x + 8, ry, 7.2);
      c.fillColor(0.12, 0.13, 0.1);
      c.text(val, x + w - 8, ry, 7.2, { bold: true, align: 'right' });
      ry += 14.5;
    }
  } else {
    c.text(`AMBIENTES CONSOLIDADOS (${rooms.length})`, x + 8, top + 12.5, 7.5, { bold: true });
    let ry = top + 30;
    c.fillColor(0.45, 0.44, 0.4);
    c.text('Ambiente', x + 8, ry, 6.8, { bold: true });
    c.text('Dimensões', x + 98, ry, 6.8, { bold: true });
    c.text('Área', x + w - 8, ry, 6.8, { bold: true, align: 'right' });
    ry += 5;
    c.strokeColor(0.84, 0.83, 0.78);
    c.lineWidth(0.5);
    c.line(x + 6, ry, x + w - 6, ry);
    ry += 11;

    const visible = rooms.slice(0, 7);
    for (const r of visible) {
      const f = r.plan.filling === 'ceramica' ? 'Cer.' : 'EPS';
      c.fillColor(0.14, 0.15, 0.12);
      c.text(truncate(r.name, 15), x + 8, ry, 7.1, { bold: true });
      c.fillColor(0.35, 0.35, 0.31);
      c.text(`${fmtNum(r.plan.span, 1)}×${fmtNum(r.plan.width, 1)}m · H${r.plan.height} ${f}`, x + 98, ry, 6.6);
      c.fillColor(0.14, 0.15, 0.12);
      c.text(`${fmtNum(r.plan.span * r.plan.width, 1)} m²`, x + w - 8, ry, 7.1, {
        bold: true,
        align: 'right',
      });
      ry += 16;
    }
    if (rooms.length > 7) {
      c.fillColor(0.45, 0.44, 0.4);
      c.text(`+ ${rooms.length - 7} ambiente(s) incluído(s) no total`, x + 8, ry + 2, 6.8);
    }
  }
}

function buildPdfBinary(content: string, title: string, issuedAt: Date): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.byteLength;
  };
  const pushStr = (str: string) => pushBytes(enc.encode(str));

  // Header PDF 1.4 + marcador binário
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const contentBytes = enc.encode(content);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(PAGE_W)} ${pt(PAGE_H)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${contentBytes.byteLength} >>\nstream\n${content}\nendstream`,
    `<< /Title (${encodeWinAnsi(title)}) /Author (Cafeina Dev) /Creator (Cafeina Dev Lab - laje-pdf) /CreationDate (${fmtPdfDate(issuedAt)}) >>`,
  ];

  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(offset);
    pushStr(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${objects.length + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (const off of offsets) {
    pushStr(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

export function generateSlabPdf(input: PdfProposalInput): Uint8Array {
  const issuedAt = input.issuedAt ?? new Date();
  const dateIso = issuedAt.toISOString();
  const code = proposalCode(input.rooms, dateIso);
  const quote = estimateCommercial(input.spec, input.rooms);
  const c = new PdfCanvas();

  // 1. Cabeçalho escuro com filete amarelo da marca
  c.fillColor(0.098, 0.106, 0.086);
  c.rect(0, 0, PAGE_W, 82, 'f');
  c.fillColor(0.992, 0.855, 0.051);
  c.rect(0, 82, PAGE_W, 3.5, 'f');

  c.fillColor(1, 1, 1);
  c.text('PROPOSTA TÉCNICA E COMERCIAL — LAJE PRÉ-MOLDADA', MARGIN, 36, 12.2, { bold: true });
  c.fillColor(0.79, 0.78, 0.74);
  c.text('Cafeína Dev · Vertical Construção (Piloto Demonstrativo)', MARGIN, 54, 8.5);
  c.text(
    `Emissão: ${fmtDateShort(issuedAt)} · Validade: 15 dias`,
    PAGE_W - MARGIN,
    54,
    8,
    { align: 'right' },
  );
  c.fillColor(0.992, 0.855, 0.051);
  c.text(code, PAGE_W - MARGIN, 36, 11.5, { bold: true, align: 'right' });

  // 2. Quadro de dados do cliente e da obra
  const clientTop = 96;
  const hasNotes = Boolean(input.lead.notes?.trim());
  const clientH = hasNotes ? 76 : 62;
  c.fillColor(0.965, 0.957, 0.933);
  c.strokeColor(0.843, 0.827, 0.784);
  c.lineWidth(0.75);
  c.rect(MARGIN, clientTop, CONTENT_W, clientH, 'B');

  c.fillColor(0.38, 0.37, 0.33);
  c.text('DADOS DO CLIENTE E DA OBRA', MARGIN + 10, clientTop + 14, 7.3, { bold: true });

  const col2 = MARGIN + 278;
  c.fillColor(0.12, 0.13, 0.1);
  c.text(`Cliente: ${truncate(input.lead.name || 'Não informado', 42)}`, MARGIN + 10, clientTop + 29, 8.2, {
    bold: true,
  });
  const docText = input.lead.document?.trim()
    ? `CPF/CNPJ: ${truncate(input.lead.document, 24)} · Contato: ${truncate(input.lead.contact, 24)}`
    : `Contato: ${truncate(input.lead.contact || 'Não informado', 42)}`;
  c.text(docText, MARGIN + 10, clientTop + 43, 7.8);

  c.text(`Cidade/UF: ${truncate(input.lead.city || 'Não informada', 34)}`, col2, clientTop + 29, 8);
  const pour = input.lead.pourDate?.trim() || 'A definir';
  c.text(
    `Concretagem: ${truncate(pour, 18)} · ${quote.rooms} ${quote.rooms === 1 ? 'ambiente' : 'ambientes'} (${fmtNum(quote.area, 1)} m²)`,
    col2,
    clientTop + 43,
    7.8,
  );

  if (hasNotes && input.lead.notes) {
    c.fillColor(0.32, 0.32, 0.28);
    c.text(`Observações: ${truncate(input.lead.notes, 96)}`, MARGIN + 10, clientTop + 62, 7.4);
  }

  // 3. Croqui técnico vetorial + especificação/ambientes
  const sketchTop = clientTop + clientH + 10;
  const sketchH = 166;
  const sketchW = 318;
  const firstRoom = input.rooms[0];
  if (firstRoom) {
    drawSlabSketch(c, input.spec, firstRoom, MARGIN, sketchTop, sketchW, sketchH);
    drawRoomSummaryCard(
      c,
      input.spec,
      input.rooms,
      MARGIN + sketchW + 10,
      sketchTop,
      CONTENT_W - sketchW - 10,
      sketchH,
    );
  }

  // 4. Tabela quantitativa e comercial consolidada
  let curTop = sketchTop + sketchH + 14;
  c.fillColor(0.14, 0.15, 0.12);
  c.text('QUANTITATIVO E ORÇAMENTO ESTIMADO (REFERÊNCIA PILOTO)', MARGIN, curTop, 8.2, {
    bold: true,
  });
  curTop += 6;

  // Cabeçalho da tabela
  c.fillColor(0.14, 0.15, 0.12);
  c.rect(MARGIN, curTop, CONTENT_W, 19, 'f');
  c.fillColor(1, 1, 1);
  const colItem = MARGIN + 7;
  const colQty = MARGIN + 142;
  const colSpec = MARGIN + 216;
  const colUnit = MARGIN + 448;
  const colSub = MARGIN + CONTENT_W - 7;

  c.text('Item', colItem, curTop + 12.5, 7.5, { bold: true });
  c.text('Quantidade', colQty, curTop + 12.5, 7.5, { bold: true });
  c.text('Especificação', colSpec, curTop + 12.5, 7.5, { bold: true });
  c.text('Unit. (ref.)', colUnit, curTop + 12.5, 7.5, { bold: true, align: 'right' });
  c.text('Subtotal', colSub, curTop + 12.5, 7.5, { bold: true, align: 'right' });
  curTop += 19;

  const rowH = quote.lines.length > 6 ? 17 : 20;
  for (let i = 0; i < quote.lines.length; i++) {
    const line = quote.lines[i]!;
    if (i % 2 === 1) {
      c.fillColor(0.972, 0.968, 0.955);
      c.rect(MARGIN, curTop, CONTENT_W, rowH, 'f');
    }
    c.strokeColor(0.88, 0.87, 0.84);
    c.lineWidth(0.4);
    c.line(MARGIN, curTop + rowH, MARGIN + CONTENT_W, curTop + rowH);

    const ty = curTop + rowH * 0.65;
    c.fillColor(0.12, 0.13, 0.1);
    c.text(truncate(line.item, 25), colItem, ty, 7.6, { bold: true });
    c.text(truncate(line.amount, 14), colQty, ty, 7.6);
    c.fillColor(0.35, 0.35, 0.31);
    c.text(truncate(line.detail, 40), colSpec, ty, 7.1);
    c.fillColor(0.22, 0.22, 0.19);
    c.text(`${fmtNum(line.unitPrice, 2)} ${line.unitLabel.replace('R$', '')}`, colUnit, ty, 7.2, {
      align: 'right',
    });
    c.fillColor(0.1, 0.11, 0.08);
    c.text(fmtBrl(line.subtotal), colSub, ty, 7.8, { bold: true, align: 'right' });
    curTop += rowH;
  }

  // Barra destacada de total
  curTop += 3;
  c.fillColor(0.098, 0.106, 0.086);
  c.rect(MARGIN, curTop, CONTENT_W, 25, 'f');
  c.fillColor(0.992, 0.855, 0.051);
  c.rect(MARGIN, curTop, 4, 25, 'f');
  c.fillColor(0.88, 0.87, 0.83);
  c.text(
    `Área total: ${fmtNum(quote.area, 1)} m²  ·  Referência por m²: ${fmtBrl(quote.perSqm)}/m²`,
    MARGIN + 12,
    curTop + 15.5,
    8,
  );
  c.fillColor(0.992, 0.855, 0.051);
  c.text(`TOTAL ESTIMADO: ${fmtBrl(quote.total)}`, colSub, curTop + 16, 10.2, {
    bold: true,
    align: 'right',
  });
  curTop += 35;

  // 5. Aviso técnico normativo (NBR 6118 / NBR 14859)
  const noteH = 48;
  c.fillColor(0.992, 0.976, 0.906);
  c.strokeColor(0.88, 0.82, 0.56);
  c.lineWidth(0.6);
  c.rect(MARGIN, curTop, CONTENT_W, noteH, 'B');
  c.fillColor(0.91, 0.75, 0.08);
  c.rect(MARGIN, curTop, 3.5, noteH, 'f');

  c.fillColor(0.24, 0.21, 0.08);
  c.text('AVISO TÉCNICO E NORMATIVO (ABNT NBR 6118 / NBR 14859)', MARGIN + 10, curTop + 13, 7.3, {
    bold: true,
  });
  const disclaimer =
    'Estimativa quantitativa e comercial demonstrativa para orçamento preliminar. Não substitui projeto estrutural, cálculo de sobrecargas, armadura negativa/complementar nem ART/RRT de profissional habilitado. Valores unitários de referência sujeitos a confirmação de frete, bombeamento e disponibilidade.';
  const dLines = wrapText(disclaimer, 108, 3);
  c.fillColor(0.28, 0.26, 0.16);
  for (let i = 0; i < dLines.length; i++) {
    c.text(dLines[i]!, MARGIN + 10, curTop + 24 + i * 9.5, 6.9);
  }
  curTop += noteH + 10;

  // 6. Bloco "Pronto para Assinar"
  const sigTop = Math.min(curTop, PAGE_H - 180);
  const sigH = PAGE_H - 42 - sigTop;
  c.fillColor(1, 1, 1);
  c.strokeColor(0.78, 0.77, 0.72);
  c.lineWidth(0.75);
  c.rect(MARGIN, sigTop, CONTENT_W, sigH, 'B');

  c.fillColor(0.14, 0.15, 0.12);
  c.text('ACEITE E AUTORIZAÇÃO DE PEDIDO — PRONTO PARA ASSINAR', MARGIN + 10, sigTop + 15, 7.8, {
    bold: true,
  });
  const clause =
    'Declaro ciência das medidas, quantitativos estimados e condições preliminares acima descritas, autorizando o prosseguimento para conferência técnica em obra e emissão do pedido definitivo.';
  const cLines = wrapText(clause, 106, 2);
  c.fillColor(0.32, 0.32, 0.28);
  for (let i = 0; i < cLines.length; i++) {
    c.text(cLines[i]!, MARGIN + 10, sigTop + 27 + i * 9.5, 7.2);
  }

  const cityLabel = input.lead.city.trim() || 'Local';
  c.fillColor(0.2, 0.21, 0.18);
  c.text(`${truncate(cityLabel, 36)}, ${fmtDateLong(issuedAt)}.`, MARGIN + 10, sigTop + 54, 7.8);

  const lineY = sigTop + sigH - 28;
  const sigBoxX = MARGIN + 18;
  const sigBoxW = 216;
  const sigBoxTop = sigTop + 62;
  const sigBoxH = Math.max(24, lineY - sigBoxTop - 4);

  // Traços vetoriais da assinatura do comprador (quando fornecidos)
  if (input.signature && input.signature.length > 0) {
    c.strokeColor(0.09, 0.12, 0.22);
    c.lineWidth(1.2);
    c.ops.push('1 J 1 j');
    for (const stroke of input.signature) {
      if (stroke.length === 0) continue;
      const first = stroke[0]!;
      const sx = sigBoxX + first[0] * sigBoxW;
      const sy = yAt(sigBoxTop + first[1] * sigBoxH);
      if (stroke.length === 1) {
        c.ops.push(`${pt(sx)} ${pt(sy)} m ${pt(sx + 0.5)} ${pt(sy)} l S`);
      } else {
        let path = `${pt(sx)} ${pt(sy)} m`;
        for (let i = 1; i < stroke.length; i++) {
          const p = stroke[i]!;
          const px = sigBoxX + p[0] * sigBoxW;
          const py = yAt(sigBoxTop + p[1] * sigBoxH);
          path += ` ${pt(px)} ${pt(py)} l`;
        }
        c.ops.push(`${path} S`);
      }
    }
  }

  // Linhas de assinatura (Comprador e Fornecedor)
  const rightSigX = MARGIN + CONTENT_W - 18 - sigBoxW;
  c.strokeColor(0.45, 0.45, 0.4);
  c.lineWidth(0.7);
  c.line(sigBoxX, lineY, sigBoxX + sigBoxW, lineY);
  c.line(rightSigX, lineY, rightSigX + sigBoxW, lineY);

  c.fillColor(0.14, 0.15, 0.12);
  c.text(truncate(input.lead.name || 'Contratante', 34), sigBoxX + sigBoxW / 2, lineY + 11, 7.5, {
    bold: true,
    align: 'center',
  });
  c.fillColor(0.42, 0.41, 0.37);
  const buyerSub = input.lead.document?.trim()
    ? `Contratante · ${truncate(input.lead.document, 22)}`
    : 'Contratante / Comprador';
  c.text(buyerSub, sigBoxX + sigBoxW / 2, lineY + 20, 6.8, { align: 'center' });

  c.fillColor(0.14, 0.15, 0.12);
  c.text('Cafeína Dev · Vertical Construção', rightSigX + sigBoxW / 2, lineY + 11, 7.5, {
    bold: true,
    align: 'center',
  });
  c.fillColor(0.42, 0.41, 0.37);
  c.text('Consultor Técnico / Fornecedor', rightSigX + sigBoxW / 2, lineY + 20, 6.8, {
    align: 'center',
  });

  // 7. Rodapé com link 3D compartilhável
  const footTop = PAGE_H - 28;
  c.strokeColor(0.84, 0.83, 0.78);
  c.lineWidth(0.5);
  c.line(MARGIN, footTop - 6, PAGE_W - MARGIN, footTop - 6);
  c.fillColor(0.38, 0.38, 0.34);
  c.text(`Visualização 3D: ${truncate(input.shareUrl, 78)}`, MARGIN, footTop + 4, 6.8);
  c.text(`Página 1/1 · ${code}`, PAGE_W - MARGIN, footTop + 4, 6.8, { align: 'right' });

  return buildPdfBinary(c.ops.join('\n'), `Proposta Técnica e Comercial ${code}`, issuedAt);
}

export function downloadSlabPdf(input: PdfProposalInput): {
  filename: string;
  code: string;
  bytes: number;
} {
  const issuedAt = input.issuedAt ?? new Date();
  const code = proposalCode(input.rooms, issuedAt.toISOString());
  const pdf = generateSlabPdf({ ...input, issuedAt });
  const filename = `proposta-laje-${code.toLowerCase()}.pdf`;

  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([new Uint8Array(pdf)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return { filename, code, bytes: pdf.byteLength };
}
