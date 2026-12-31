/**
 * Motor genérico de propostas comerciais/técnicas em PDF 1.4 puro, sem dependências externas.
 * Monta documento binário A4 com fontes Type1 WinAnsi, tabela de itens, resumo técnico,
 * croqui vetorial opcional, aviso normativo/demonstrativo e bloco de assinatura vetorial.
 */

import { type LeadAlertSource, publishLeadAlert } from './live-alert.ts';

/** Traços normalizados [0..1, 0..1] capturados no campo de assinatura. */
export type SignatureStrokes = Array<Array<[number, number]>>;

export interface ProposalLead {
  name: string;
  document?: string;
  city?: string;
  contact: string;
  notes?: string;
}

export interface ProposalTableRow {
  item: string;
  amount: string;
  detail: string;
  unit: string;
  subtotal: string;
}

export interface ProposalPdfConfig {
  source: Exclude<LeadAlertSource, 'simulado'>;
  filename: string;
  code: string;
  title: string;
  subtitle: string;
  issuedAt?: Date;
  validDays?: number;
  lead: ProposalLead;
  summaryPairs: Array<[string, string]>;
  rows: ProposalTableRow[];
  totalLabel: string;
  totalValue: string;
  totalSubtext?: string;
  disclaimer: string;
  shareUrl: string;
  signature?: SignatureStrokes;
  drawSketch?: (box: { x: number; y: number; w: number; h: number }, ops: string[]) => void;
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
export function encodeWinAnsi(text: string): string {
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

/** Gera código determinístico curto da proposta (CF-YYYY-XXXX) via FNV-1a 32-bit. */
export function createProposalCode(seed: string, dateIso: string): string {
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

const pt = (n: number) => Number(n.toFixed(2)).toString();
const yAt = (top: number) => PAGE_H - top;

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

/** Estimativa leve de largura de texto em Helvetica para alinhamento à direita/centro. */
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
    `<< /Title (${encodeWinAnsi(title)}) /Author (Cafeina Dev) /Creator (Cafeina Dev Lab - proposal-pdf) /CreationDate (${fmtPdfDate(issuedAt)}) >>`,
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

function drawSummaryCard(
  c: PdfCanvas,
  pairs: Array<[string, string]>,
  x: number,
  top: number,
  w: number,
  h: number,
  twoColumns: boolean,
) {
  c.fillColor(0.98, 0.975, 0.96);
  c.strokeColor(0.84, 0.83, 0.78);
  c.lineWidth(0.75);
  c.rect(x, top, w, h, 'B');

  c.fillColor(0.94, 0.93, 0.89);
  c.rect(x + 0.5, top + 0.5, w - 1, 18, 'f');
  c.fillColor(0.15, 0.16, 0.13);
  c.text('RESUMO DA PROPOSTA', x + 8, top + 12.5, 7.5, { bold: true });

  if (twoColumns) {
    const half = (w - 24) / 2;
    const rowsCount = Math.ceil(pairs.length / 2);
    for (let i = 0; i < pairs.length; i++) {
      const [label, value] = pairs[i]!;
      const col = i < rowsCount ? 0 : 1;
      const row = col === 0 ? i : i - rowsCount;
      const rx = x + 10 + col * (half + 12);
      const ry = top + 31 + row * 15;
      c.fillColor(0.42, 0.41, 0.37);
      c.text(truncate(label, 24), rx, ry, 7.3);
      c.fillColor(0.12, 0.13, 0.1);
      c.text(truncate(value, 32), rx + half, ry, 7.3, { bold: true, align: 'right' });
    }
  } else {
    let ry = top + 31;
    for (const [label, value] of pairs.slice(0, 9)) {
      c.fillColor(0.42, 0.41, 0.37);
      c.text(truncate(label, 18), x + 8, ry, 7.1);
      c.fillColor(0.12, 0.13, 0.1);
      c.text(truncate(value, 26), x + w - 8, ry, 7.1, { bold: true, align: 'right' });
      ry += 14.5;
    }
  }
}

export function generateProposalPdf(config: ProposalPdfConfig): Uint8Array {
  const issuedAt = config.issuedAt ?? new Date();
  const validDays = config.validDays ?? 15;
  const c = new PdfCanvas();

  // 1. Cabeçalho escuro com filete amarelo da marca
  c.fillColor(0.098, 0.106, 0.086);
  c.rect(0, 0, PAGE_W, 82, 'f');
  c.fillColor(0.992, 0.855, 0.051);
  c.rect(0, 82, PAGE_W, 3.5, 'f');

  c.fillColor(1, 1, 1);
  c.text(truncate(config.title, 54), MARGIN, 36, 12, { bold: true });
  c.fillColor(0.79, 0.78, 0.74);
  c.text(truncate(config.subtitle, 64), MARGIN, 54, 8.5);
  c.text(
    `Emissão: ${fmtDateShort(issuedAt)} · Validade: ${validDays} dias`,
    PAGE_W - MARGIN,
    54,
    8,
    { align: 'right' },
  );
  c.fillColor(0.992, 0.855, 0.051);
  c.text(config.code, PAGE_W - MARGIN, 36, 11.5, { bold: true, align: 'right' });

  // 2. Quadro de dados do cliente
  const clientTop = 96;
  const hasNotes = Boolean(config.lead.notes?.trim());
  const clientH = hasNotes ? 76 : 62;
  c.fillColor(0.965, 0.957, 0.933);
  c.strokeColor(0.843, 0.827, 0.784);
  c.lineWidth(0.75);
  c.rect(MARGIN, clientTop, CONTENT_W, clientH, 'B');

  c.fillColor(0.38, 0.37, 0.33);
  c.text('DADOS DO CLIENTE', MARGIN + 10, clientTop + 14, 7.3, { bold: true });

  const col2 = MARGIN + 278;
  c.fillColor(0.12, 0.13, 0.1);
  c.text(
    `Cliente: ${truncate(config.lead.name || 'Não informado', 42)}`,
    MARGIN + 10,
    clientTop + 29,
    8.2,
    { bold: true },
  );
  const docText = config.lead.document?.trim()
    ? `Doc./Empresa: ${truncate(config.lead.document, 24)} · Contato: ${truncate(config.lead.contact || 'Não informado', 24)}`
    : `Contato: ${truncate(config.lead.contact || 'Não informado', 44)}`;
  c.text(docText, MARGIN + 10, clientTop + 43, 7.8);

  if (config.lead.city?.trim()) {
    c.text(`Cidade/UF: ${truncate(config.lead.city, 34)}`, col2, clientTop + 29, 8);
  }
  c.text(
    `Proposta: ${config.code} · Validade ${validDays} dias`,
    col2,
    config.lead.city?.trim() ? clientTop + 43 : clientTop + 29,
    7.8,
  );

  if (hasNotes && config.lead.notes) {
    c.fillColor(0.32, 0.32, 0.28);
    c.text(`Observações: ${truncate(config.lead.notes, 96)}`, MARGIN + 10, clientTop + 62, 7.4);
  }

  // 3. Croqui técnico opcional + cartão de resumo
  let curTop = clientTop + clientH + 10;
  if (config.drawSketch) {
    const sketchH = 166;
    const sketchW = 318;
    config.drawSketch(
      { x: MARGIN, y: yAt(curTop + sketchH), w: sketchW, h: sketchH },
      c.ops,
    );
    drawSummaryCard(
      c,
      config.summaryPairs,
      MARGIN + sketchW + 10,
      curTop,
      CONTENT_W - sketchW - 10,
      sketchH,
      false,
    );
    curTop += sketchH + 14;
  } else if (config.summaryPairs.length > 0) {
    const rowsCount = Math.ceil(Math.min(config.summaryPairs.length, 8) / 2);
    const cardH = 26 + rowsCount * 15 + 6;
    drawSummaryCard(c, config.summaryPairs.slice(0, 8), MARGIN, curTop, CONTENT_W, cardH, true);
    curTop += cardH + 14;
  } else {
    curTop += 6;
  }

  // 4. Tabela quantitativa e comercial consolidada
  c.fillColor(0.14, 0.15, 0.12);
  c.text('ITENS E ORÇAMENTO ESTIMADO', MARGIN, curTop, 8.2, { bold: true });
  curTop += 6;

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

  const rowH = config.rows.length > 6 ? 17 : 20;
  for (let i = 0; i < config.rows.length; i++) {
    const row = config.rows[i]!;
    if (i % 2 === 1) {
      c.fillColor(0.972, 0.968, 0.955);
      c.rect(MARGIN, curTop, CONTENT_W, rowH, 'f');
    }
    c.strokeColor(0.88, 0.87, 0.84);
    c.lineWidth(0.4);
    c.line(MARGIN, curTop + rowH, MARGIN + CONTENT_W, curTop + rowH);

    const ty = curTop + rowH * 0.65;
    c.fillColor(0.12, 0.13, 0.1);
    c.text(truncate(row.item, 25), colItem, ty, 7.6, { bold: true });
    c.text(truncate(row.amount, 14), colQty, ty, 7.6);
    c.fillColor(0.35, 0.35, 0.31);
    c.text(truncate(row.detail, 40), colSpec, ty, 7.1);
    c.fillColor(0.22, 0.22, 0.19);
    c.text(truncate(row.unit, 18), colUnit, ty, 7.2, { align: 'right' });
    c.fillColor(0.1, 0.11, 0.08);
    c.text(truncate(row.subtotal, 18), colSub, ty, 7.8, { bold: true, align: 'right' });
    curTop += rowH;
  }

  // Barra destacada de total
  curTop += 3;
  c.fillColor(0.098, 0.106, 0.086);
  c.rect(MARGIN, curTop, CONTENT_W, 25, 'f');
  c.fillColor(0.992, 0.855, 0.051);
  c.rect(MARGIN, curTop, 4, 25, 'f');
  if (config.totalSubtext) {
    c.fillColor(0.88, 0.87, 0.83);
    c.text(truncate(config.totalSubtext, 58), MARGIN + 12, curTop + 15.5, 8);
  }
  c.fillColor(0.992, 0.855, 0.051);
  c.text(`${config.totalLabel}: ${config.totalValue}`, colSub, curTop + 16, 10.2, {
    bold: true,
    align: 'right',
  });
  curTop += 35;

  // 5. Aviso técnico / demonstrativo
  const noteH = 48;
  c.fillColor(0.992, 0.976, 0.906);
  c.strokeColor(0.88, 0.82, 0.56);
  c.lineWidth(0.6);
  c.rect(MARGIN, curTop, CONTENT_W, noteH, 'B');
  c.fillColor(0.91, 0.75, 0.08);
  c.rect(MARGIN, curTop, 3.5, noteH, 'f');

  c.fillColor(0.24, 0.21, 0.08);
  c.text('AVISO TÉCNICO E CONDIÇÕES PRELIMINARES', MARGIN + 10, curTop + 13, 7.3, { bold: true });
  const dLines = wrapText(config.disclaimer, 108, 3);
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
    'Declaro ciência do escopo, quantitativos estimados e condições preliminares acima descritas, autorizando o prosseguimento para conferência técnica e formalização definitiva.';
  const cLines = wrapText(clause, 106, 2);
  c.fillColor(0.32, 0.32, 0.28);
  for (let i = 0; i < cLines.length; i++) {
    c.text(cLines[i]!, MARGIN + 10, sigTop + 27 + i * 9.5, 7.2);
  }

  const cityLabel = config.lead.city?.trim() || 'Local';
  c.fillColor(0.2, 0.21, 0.18);
  c.text(`${truncate(cityLabel, 36)}, ${fmtDateLong(issuedAt)}.`, MARGIN + 10, sigTop + 54, 7.8);

  const lineY = sigTop + sigH - 28;
  const sigBoxX = MARGIN + 18;
  const sigBoxW = 216;
  const sigBoxTop = sigTop + 62;
  const sigBoxH = Math.max(24, lineY - sigBoxTop - 4);

  // Traços vetoriais da assinatura do comprador (quando fornecidos)
  if (config.signature && config.signature.length > 0) {
    c.strokeColor(0.09, 0.12, 0.22);
    c.lineWidth(1.2);
    c.ops.push('1 J 1 j');
    for (const stroke of config.signature) {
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

  // Linhas de assinatura (Contratante e Fornecedor)
  const rightSigX = MARGIN + CONTENT_W - 18 - sigBoxW;
  c.strokeColor(0.45, 0.45, 0.4);
  c.lineWidth(0.7);
  c.line(sigBoxX, lineY, sigBoxX + sigBoxW, lineY);
  c.line(rightSigX, lineY, rightSigX + sigBoxW, lineY);

  c.fillColor(0.14, 0.15, 0.12);
  c.text(truncate(config.lead.name || 'Contratante', 34), sigBoxX + sigBoxW / 2, lineY + 11, 7.5, {
    bold: true,
    align: 'center',
  });
  c.fillColor(0.42, 0.41, 0.37);
  const buyerSub = config.lead.document?.trim()
    ? `Contratante · ${truncate(config.lead.document, 22)}`
    : 'Contratante / Comprador';
  c.text(buyerSub, sigBoxX + sigBoxW / 2, lineY + 20, 6.8, { align: 'center' });

  c.fillColor(0.14, 0.15, 0.12);
  c.text(truncate(config.subtitle, 34), rightSigX + sigBoxW / 2, lineY + 11, 7.5, {
    bold: true,
    align: 'center',
  });
  c.fillColor(0.42, 0.41, 0.37);
  c.text('Responsável Comercial / Fornecedor', rightSigX + sigBoxW / 2, lineY + 20, 6.8, {
    align: 'center',
  });

  // 7. Rodapé com link compartilhável
  const footTop = PAGE_H - 28;
  c.strokeColor(0.84, 0.83, 0.78);
  c.lineWidth(0.5);
  c.line(MARGIN, footTop - 6, PAGE_W - MARGIN, footTop - 6);
  c.fillColor(0.38, 0.38, 0.34);
  c.text(`Referência: ${truncate(config.shareUrl, 78)}`, MARGIN, footTop + 4, 6.8);
  c.text(`Página 1/1 · ${config.code}`, PAGE_W - MARGIN, footTop + 4, 6.8, { align: 'right' });

  return buildPdfBinary(c.ops.join('\n'), `${config.title} ${config.code}`, issuedAt);
}

const VALID_PROPOSAL_SOURCES = new Set<Exclude<LeadAlertSource, 'simulado'>>([
  'laje',
  'solar',
  'commerce',
  'real-estate',
  'landing',
]);

/** Identifica a origem do alerta priorizando `config.source` sobre heurística de nome do arquivo. */
export function detectSource(
  config: Pick<ProposalPdfConfig, 'filename'> & { source?: ProposalPdfConfig['source'] },
): Exclude<LeadAlertSource, 'simulado'> {
  if (config.source && VALID_PROPOSAL_SOURCES.has(config.source)) {
    return config.source;
  }
  const name = config.filename.toLowerCase();
  if (name.includes('landing')) return 'landing';
  if (name.includes('laje')) return 'laje';
  if (name.includes('solar')) return 'solar';
  if (name.includes('real-estate') || name.includes('imovel') || name.includes('imoveis')) {
    return 'real-estate';
  }
  return 'commerce';
}

export function downloadProposalPdf(config: ProposalPdfConfig): {
  filename: string;
  code: string;
  bytes: number;
} {
  const pdf = generateProposalPdf(config);
  if (typeof document !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    const blob = new Blob([new Uint8Array(pdf)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = config.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    // O publicador chega junto com este módulo sob demanda, sem nova espera após o clique.
    publishLeadAlert({
      id: `${config.code}-${Date.now()}`,
      source: detectSource(config),
      code: config.code,
      client: config.lead.name,
      contact: config.lead.contact,
      summary: config.title,
      total: config.totalValue,
      url: config.shareUrl,
      issuedAt: (config.issuedAt ?? new Date()).toISOString(),
    });
    document.dispatchEvent(new Event('cafeina:pdf'));
  }
  return { filename: config.filename, code: config.code, bytes: pdf.byteLength };
}
