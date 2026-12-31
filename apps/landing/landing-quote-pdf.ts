/**
 * Proposta comercial em PDF A4 assinável, Web Share Kit e links de contato dinâmicos
 * para o Prototipador da Landing 4.0 ("Vaca Roxa").
 * Reaproveita o motor PDF 1.4 puro de `apps/lab/proposal-pdf.ts` (zero dependências externas).
 */

import {
  downloadProposalPdf,
  encodeWinAnsi,
  generateProposalPdf,
  type ProposalPdfConfig,
  type SignatureStrokes,
} from '../lab/proposal-pdf.ts';
import {
  MOTOR_META,
  SEGMENT_META,
  STYLE_META,
  type LandingProtoState,
  type ProtoController,
  type ProtoQuoteSummary,
} from './landing-types.ts';

type RgbTuple = [number, number, number];

const WA_PHONE = '5581997070825';
const CONTACT_EMAIL = 'contato@cafeina.dev.br';

const pt = (n: number): string => Number(n.toFixed(2)).toString();

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1).trimEnd()}…` : clean;
}

/** Converte cor hexadecimal (`#RGB` ou `#RRGGBB`) para tupla RGB PDF em `0..1` com fallback seguro. */
function parseHexToRgb(hex: string, fallback: RgbTuple): RgbTuple {
  const clean = hex.trim().replace(/^#/, '');
  let full = '';
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    full = clean
      .split('')
      .map((ch) => ch + ch)
      .join('');
  } else if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    full = clean;
  } else {
    return fallback;
  }
  const r = Number.parseInt(full.slice(0, 2), 16) / 255;
  const g = Number.parseInt(full.slice(2, 4), 16) / 255;
  const b = Number.parseInt(full.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance([r, g, b]: RgbTuple): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function safeDurationSec(durationSec: number): number {
  return Number.isFinite(durationSec) && durationSec > 0 ? Math.max(1, Math.round(durationSec)) : 1;
}

/** Desenha wireframe vetorial da landing configurada dentro de `box` (coordenadas PDF bottom-left). */
export function drawLandingWireframeSketch(
  state: LandingProtoState,
  box: { x: number; y: number; w: number; h: number },
  ops: string[],
): void {
  const { x, y, w, h } = box;
  const seg = SEGMENT_META[state.segment];
  const motor = MOTOR_META[state.motor];
  const style = STYLE_META[state.style];

  const bgRgb = parseHexToRgb(style.bgHex, [0.07, 0.07, 0.04]);
  const surfaceRgb = parseHexToRgb(style.surfaceHex, [0.14, 0.15, 0.12]);
  const textRgb = parseHexToRgb(style.textHex, [0.97, 0.97, 0.95]);
  const defaultAccent = parseHexToRgb(style.accentHex, [0.99, 0.85, 0.05]);
  const accentRgb = state.facade ? parseHexToRgb(state.facade.accentHex, defaultAccent) : defaultAccent;
  const primaryRgb = state.facade ? parseHexToRgb(state.facade.primaryHex, surfaceRgb) : surfaceRgb;
  const accentInk: RgbTuple = relativeLuminance(accentRgb) > 0.55 ? [0.08, 0.09, 0.06] : [1, 1, 1];

  const yFromTop = (offsetTop: number) => y + h - offsetTop;
  const fill = ([r, g, b]: RgbTuple) => ops.push(`${pt(r)} ${pt(g)} ${pt(b)} rg`);
  const stroke = ([r, g, b]: RgbTuple) => ops.push(`${pt(r)} ${pt(g)} ${pt(b)} RG`);
  const lw = (width: number) => ops.push(`${pt(width)} w`);
  const rect = (rx: number, top: number, rw: number, rh: number, op: 'f' | 'S' | 'B' = 'f') =>
    ops.push(`${pt(rx)} ${pt(yFromTop(top + rh))} ${pt(rw)} ${pt(rh)} re ${op}`);
  const text = (str: string, tx: number, top: number, size: number, bold = false) => {
    ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${pt(size)} Tf 1 0 0 1 ${pt(tx)} ${pt(yFromTop(top))} Tm (${encodeWinAnsi(str)}) Tj ET`,
    );
  };

  // Moldura externa e cabeçalho do croqui
  fill([1, 1, 1]);
  stroke([0.84, 0.83, 0.78]);
  lw(0.75);
  rect(x, 0, w, h, 'B');

  fill([0.94, 0.93, 0.89]);
  rect(x + 0.5, 0.5, w - 1, 18, 'f');
  fill([0.15, 0.16, 0.13]);
  text(
    `WIREFRAME DA LANDING — ${truncate(seg.shortLabel.toUpperCase(), 18)}`,
    x + 8,
    12.5,
    7.2,
    true,
  );

  // Viewport simulado da página configurada
  const badgeRows = (state.facade ? 1 : 0) + (state.voiceNote ? 1 : 0);
  const footH = badgeRows > 0 ? 11 + badgeRows * 11 : 12;
  const frameX = x + 12;
  const frameTop = 25;
  const frameW = w - 24;
  const frameH = Math.max(82, h - frameTop - footH - 6);

  fill(bgRgb);
  stroke([0.55, 0.54, 0.5]);
  lw(0.6);
  rect(frameX, frameTop, frameW, frameH, 'B');

  // Top bar
  const barH = 14;
  fill(surfaceRgb);
  rect(frameX + 0.5, frameTop + 0.5, frameW - 1, barH, 'f');
  fill(accentRgb);
  rect(frameX + 6, frameTop + 4.5, 18, 5, 'f');
  fill(textRgb);
  rect(frameX + frameW - 76, frameTop + 5.5, 16, 3, 'f');
  rect(frameX + frameW - 56, frameTop + 5.5, 16, 3, 'f');
  rect(frameX + frameW - 36, frameTop + 5.5, 28, 4, 'f');

  // Bloco Hero com faixa/destaque da paleta configurada (estilo ou fachada capturada)
  const heroX = frameX + 8;
  const heroTop = frameTop + barH + 6;
  const heroW = frameW - 16;
  const heroH = Math.max(36, Math.round(frameH * 0.48));

  fill(primaryRgb);
  stroke(accentRgb);
  lw(0.9);
  rect(heroX, heroTop, heroW, heroH, 'B');

  // Swatch lateral de acento (cor do estilo ou paleta da fachada)
  fill(accentRgb);
  rect(heroX + heroW - 76, heroTop + 6, 70, heroH - 12, 'f');
  fill(accentInk);
  text(
    truncate(state.facade ? state.facade.accentHex.toUpperCase() : style.accentHex.toUpperCase(), 8),
    heroX + heroW - 70,
    heroTop + heroH / 2 + 2.5,
    6.4,
    true,
  );

  // Esqueleto de título, subtítulo e botão principal dentro do Hero
  const companyLabel = truncate(state.businessName.trim() || seg.defaultCompany, 26);
  fill(relativeLuminance(primaryRgb) > 0.55 ? [0.1, 0.11, 0.08] : [0.98, 0.98, 0.96]);
  text(companyLabel, heroX + 8, heroTop + 14, 7.2, true);
  rect(heroX + 8, heroTop + 19, Math.min(130, heroW - 96), 4, 'f');
  rect(heroX + 8, heroTop + 26, Math.min(96, heroW - 110), 3, 'f');

  fill(accentRgb);
  rect(heroX + 8, heroTop + heroH - 14, 58, 9, 'f');
  fill(accentInk);
  text(truncate(seg.ctaLabel, 12), heroX + 12, heroTop + heroH - 7.5, 5.2, true);

  // Módulo do motor de conversão abaixo do Hero
  const modTop = heroTop + heroH + 6;
  const modH = Math.max(20, frameTop + frameH - modTop - 6);
  fill(surfaceRgb);
  stroke([0.45, 0.45, 0.4]);
  lw(0.5);
  rect(heroX, modTop, heroW, modH, 'B');

  fill(accentRgb);
  rect(heroX, modTop, 3.5, modH, 'f');
  fill(textRgb);
  text(`MOTOR: ${truncate(motor.shortLabel.toUpperCase(), 18)}`, heroX + 9, modTop + 10.5, 6.2, true);
  text(truncate(motor.badge, 24), heroX + 9, modTop + 19, 5.6, false);

  // Indicadores compactos de direção visual e anexos no rodapé do croqui
  let infoTop = frameTop + frameH + 10;
  fill([0.34, 0.34, 0.3]);
  text(`Direção: ${truncate(style.label, 28)} · ${truncate(state.city.trim() || seg.defaultCity, 20)}`, x + 12, infoTop, 6.2);

  if (state.facade) {
    infoTop += 10.5;
    fill(primaryRgb);
    stroke([0.4, 0.4, 0.36]);
    lw(0.4);
    rect(x + 12, infoTop - 6.5, 7, 7, 'B');
    fill(accentRgb);
    rect(x + 21, infoTop - 6.5, 7, 7, 'B');
    fill([0.16, 0.24, 0.14]);
    text('Fachada capturada (paleta WCAG AA)', x + 32, infoTop - 0.5, 6.3, true);
  }

  if (state.voiceNote) {
    infoTop += 10.5;
    fill(accentRgb);
    rect(x + 12, infoTop - 6.5, 7, 7, 'f');
    fill([0.18, 0.18, 0.15]);
    text(`Recado de voz anexado (${safeDurationSec(state.voiceNote.durationSec)}s)`, x + 23, infoTop - 0.5, 6.3, true);
  }
}

/** Gera assinatura vetorial limpa (visto + sublinhado) para aceite eletrônico por teclado. */
export function createTypedAcceptanceStrokes(): SignatureStrokes {
  return [
    [
      [0.08, 0.54],
      [0.16, 0.72],
      [0.28, 0.28],
    ],
    [
      [0.34, 0.62],
      [0.52, 0.56],
      [0.72, 0.6],
      [0.9, 0.54],
    ],
  ];
}

/** Monta o resumo comercial estruturado em português para WhatsApp, e-mail e Web Share. */
export function buildLandingContactSummary(
  state: LandingProtoState,
  quote: ProtoQuoteSummary,
): string {
  const seg = SEGMENT_META[state.segment];
  const motor = MOTOR_META[state.motor];
  const style = STYLE_META[state.style];
  const company = state.businessName.trim() || seg.defaultCompany;
  const city = state.city.trim() || seg.defaultCity;

  const lines = [
    `Proposta preliminar ${quote.code} — Landing 4.0`,
    `Empresa: ${company}`,
    `Cidade: ${city}`,
    `Segmento: ${seg.label}`,
    `Motor: ${motor.label}`,
    `Direção visual: ${style.label}`,
    `Prazo estimado: ${quote.days} dias úteis`,
    `Investimento ref.: ${quote.totalFormatted} (valores ilustrativos)`,
  ];

  if (state.facade) {
    lines.push(
      `Fachada capturada: paleta ${state.facade.primaryHex} / ${state.facade.accentHex} (contraste WCAG AA ${state.facade.contrastRatio.toFixed(1)}:1)`,
    );
  }
  if (state.voiceNote) {
    lines.push(`Recado de voz: áudio anexado (${safeDurationSec(state.voiceNote.durationSec)}s)`);
  }
  if (state.voiceTranscript.trim()) {
    lines.push(`Nota por voz: "${truncate(state.voiceTranscript.trim(), 140)}"`);
  }
  lines.push(`Abrir configuração: ${quote.shareUrl}`);
  return lines.join('\n');
}

/** Constrói a configuração completa do PDF A4 da Landing 4.0 para `generateProposalPdf` / `downloadProposalPdf`. */
export function buildLandingProposalConfig(
  state: LandingProtoState,
  quote: ProtoQuoteSummary,
  signature?: SignatureStrokes,
): ProposalPdfConfig {
  const seg = SEGMENT_META[state.segment];
  const motor = MOTOR_META[state.motor];
  const style = STYLE_META[state.style];
  const company = state.businessName.trim() || seg.defaultCompany;
  const city = state.city.trim() || seg.defaultCity;

  const noteParts: string[] = [];
  if (state.facade) {
    noteParts.push(
      `Fachada capturada (${state.facade.sourceLabel}, AA ${state.facade.contrastRatio.toFixed(1)}:1)`,
    );
  }
  if (state.voiceNote) {
    noteParts.push(`Recado de voz anexado (${safeDurationSec(state.voiceNote.durationSec)}s)`);
  }
  if (state.voiceTranscript.trim()) {
    noteParts.push(`Ditado: "${truncate(state.voiceTranscript.trim(), 80)}"`);
  }

  const facadeValue = state.facade
    ? `${state.facade.accentHex} (AA ${state.facade.contrastRatio.toFixed(1)}:1)`
    : 'Paleta padrão';
  const voiceValue = state.voiceNote
    ? `Áudio (${safeDurationSec(state.voiceNote.durationSec)}s)`
    : state.voiceTranscript.trim()
      ? 'Ditado pt-BR'
      : 'Não anexado';

  return {
    source: 'landing',
    filename: 'proposta-landing-cafeina.pdf',
    code: quote.code,
    title: 'PROPOSTA PRELIMINAR — LANDING PAGE 4.0',
    subtitle: 'Cafeína Dev · Landing 4.0 ("Vaca Roxa")',
    validDays: 15,
    lead: {
      name: company,
      city,
      contact: state.contact.trim() || 'A confirmar via WhatsApp ou e-mail',
      notes: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
    },
    summaryPairs: [
      ['Segmento', seg.shortLabel],
      ['Motor', motor.shortLabel],
      ['Direção', style.label],
      ['Prazo estimado', `${quote.days} dias úteis`],
      ['Fachada/Paleta', facadeValue],
      ['Recado de voz', voiceValue],
    ],
    rows: quote.items.map((item) => ({
      item: item.label,
      amount: `${item.days} d úteis`,
      detail: item.detail,
      unit: item.formatted,
      subtotal: item.formatted,
    })),
    totalLabel: 'TOTAL REF.',
    totalValue: quote.totalFormatted,
    totalSubtext: `${quote.items.length} item(ns) · prazo estimado: ${quote.days} dias úteis`,
    disclaimer:
      'Os valores e prazos apresentados são referências ilustrativas preliminares para planejamento comercial e não constituem proposta vinculante ou contrato definitivo. Escopo, integrações, direção de arte e cronograma serão confirmados em reunião de alinhamento.',
    shareUrl: quote.shareUrl,
    signature: signature && signature.length > 0 ? signature : undefined,
    drawSketch: (box, ops) => drawLandingWireframeSketch(state, box, ops),
  };
}

function makePdfFile(config: ProposalPdfConfig): File {
  const bytes = generateProposalPdf(config);
  return new File([new Uint8Array(bytes)], config.filename, { type: 'application/pdf' });
}

function canShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

/** Conecta assinatura vetorial, geração de PDF A4, Web Share Kit e links de contato dinâmicos. */
export function mountLandingQuotePdf(controller: ProtoController): void {
  const { root } = controller;
  if (root.dataset.quotePdfMounted === 'true') return;
  root.dataset.quotePdfMounted = 'true';

  const sigCanvas = root.querySelector<HTMLCanvasElement>('#proto-sig-canvas');
  const sigClearBtn = root.querySelector<HTMLButtonElement>('#proto-sig-clear');
  const sigTyped = root.querySelector<HTMLInputElement>('#proto-sig-typed');
  const pdfBtn = root.querySelector<HTMLButtonElement>('#proto-pdf-btn');
  const shareBtn = root.querySelector<HTMLButtonElement>('#proto-share-btn');
  const waLink = root.querySelector<HTMLAnchorElement>('#proto-wa-link');
  const mailLink = root.querySelector<HTMLAnchorElement>('#proto-mail-link');

  const drawnStrokes: SignatureStrokes = [];
  let activeStroke: Array<[number, number]> | null = null;
  let cachedPdfFile: File | null = null;

  const activeSignature = (): SignatureStrokes | undefined => {
    if (drawnStrokes.length > 0) return drawnStrokes;
    if (sigTyped?.checked) return createTypedAcceptanceStrokes();
    return undefined;
  };

  const syncContactLinks = () => {
    const state = controller.getState();
    const quote = controller.getQuote();
    const summary = buildLandingContactSummary(state, quote);
    const company = state.businessName.trim() || SEGMENT_META[state.segment].defaultCompany;
    if (waLink) {
      waLink.href = `https://wa.me/${WA_PHONE}?text=${encodeURIComponent(summary)}`;
    }
    if (mailLink) {
      const subject = `Proposta ${quote.code} — ${company}`;
      mailLink.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(summary)}`;
    }
  };

  const renderCanvas = () => {
    if (!sigCanvas) return;
    const ctx = sigCanvas.getContext('2d');
    if (!ctx) return;
    const rect = sigCanvas.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width || sigCanvas.width || 320));
    const height = Math.max(80, Math.round(rect.height || sigCanvas.height || 120));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (sigCanvas.width !== width * dpr || sigCanvas.height !== height * dpr) {
      sigCanvas.width = width * dpr;
      sigCanvas.height = height * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const strokes = activeSignature();
    if (!strokes || strokes.length === 0) return;

    ctx.strokeStyle = drawnStrokes.length > 0 ? '#191b16' : '#4a4c45';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes) {
      if (stroke.length === 0) continue;
      const first = stroke[0]!;
      ctx.beginPath();
      ctx.moveTo(first[0] * width, first[1] * height);
      if (stroke.length === 1) {
        ctx.lineTo(first[0] * width + 0.5, first[1] * height);
      } else {
        for (let i = 1; i < stroke.length; i++) {
          const p = stroke[i]!;
          ctx.lineTo(p[0] * width, p[1] * height);
        }
      }
      ctx.stroke();
    }
  };

  const normalizedPoint = (event: PointerEvent): [number, number] | null => {
    if (!sigCanvas) return null;
    const rect = sigCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    return [nx, ny];
  };

  if (sigCanvas) {
    sigCanvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const p = normalizedPoint(event);
      if (!p) return;
      activeStroke = [p];
      drawnStrokes.push(activeStroke);
      try {
        sigCanvas.setPointerCapture(event.pointerId);
      } catch {
        /* ignore synthetic pointer events */
      }
      renderCanvas();
    });

    sigCanvas.addEventListener('pointermove', (event) => {
      if (!activeStroke) return;
      const p = normalizedPoint(event);
      if (!p) return;
      activeStroke.push(p);
      renderCanvas();
    });

    const endStroke = (event: PointerEvent) => {
      if (!activeStroke) return;
      activeStroke = null;
      try {
        sigCanvas.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore release errors */
      }
      controller.announce('Assinatura capturada.');
    };

    sigCanvas.addEventListener('pointerup', endStroke);
    sigCanvas.addEventListener('pointercancel', endStroke);
  }

  sigTyped?.addEventListener('change', () => {
    renderCanvas();
    controller.announce(
      sigTyped.checked ? 'Aceite eletrônico por teclado ativado.' : 'Aceite eletrônico desmarcado.',
    );
  });

  sigClearBtn?.addEventListener('click', () => {
    drawnStrokes.length = 0;
    activeStroke = null;
    if (sigTyped) sigTyped.checked = false;
    cachedPdfFile = null;
    renderCanvas();
    controller.announce('Assinatura limpa.');
  });

  pdfBtn?.addEventListener('click', () => {
    const state = controller.getState();
    const quote = controller.getQuote();
    const config = buildLandingProposalConfig(state, quote, activeSignature());
    const result = downloadProposalPdf(config);
    if (typeof File !== 'undefined') {
      cachedPdfFile = makePdfFile(config);
    }
    syncContactLinks();
    controller.announce(
      `Proposta PDF ${result.code} gerada (${result.filename}, ${Math.round(result.bytes / 1024)} KB).`,
    );
  });

  if (shareBtn && typeof navigator !== 'undefined' && typeof navigator.canShare === 'function') {
    const probe =
      typeof File !== 'undefined'
        ? new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'proposta-landing-cafeina.pdf', {
            type: 'application/pdf',
          })
        : null;
    if (probe && canShareFiles([probe])) {
      shareBtn.hidden = false;
    }

    shareBtn.addEventListener('click', async () => {
      const state = controller.getState();
      const quote = controller.getQuote();
      const config = buildLandingProposalConfig(state, quote, activeSignature());
      const pdfFile = makePdfFile(config);
      cachedPdfFile = pdfFile;
      syncContactLinks();

      const files: File[] =
        state.voiceNote?.file && canShareFiles([pdfFile, state.voiceNote.file])
          ? [pdfFile, state.voiceNote.file]
          : [pdfFile];

      if (typeof navigator.share !== 'function' || !canShareFiles(files)) {
        controller.announce(
          'Compartilhamento direto de arquivos indisponível. Baixe o PDF ou use o link de WhatsApp.',
        );
        return;
      }

      try {
        await navigator.share({
          files,
          title: `Proposta ${quote.code} — Cafeína Dev`,
          text: buildLandingContactSummary(state, quote),
        });
        controller.announce(
          files.length > 1
            ? `Proposta ${quote.code} e recado de voz compartilhados.`
            : `Proposta ${quote.code} compartilhada.`,
        );
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') {
          controller.announce('Compartilhamento cancelado.');
        } else {
          controller.announce(
            'Não foi possível compartilhar agora. Você pode baixar o PDF e enviar pelo WhatsApp.',
          );
        }
      }
    });
  }

  root.addEventListener('input', syncContactLinks);
  root.addEventListener('change', syncContactLinks);
  root.addEventListener('cafeina:proto-change', syncContactLinks);
  waLink?.addEventListener('click', syncContactLinks);
  waLink?.addEventListener('focus', syncContactLinks);
  mailLink?.addEventListener('click', syncContactLinks);
  mailLink?.addEventListener('focus', syncContactLinks);

  // Mantém referência do arquivo gerado mais recente acessível se o usuário compartilhar após baixar
  void cachedPdfFile;
  renderCanvas();
  syncContactLinks();
}
