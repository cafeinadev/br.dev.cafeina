// Testes do motor compartilhado de propostas em PDF 1.4 (apps/lab/proposal-pdf.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createProposalCode,
  detectSource,
  encodeWinAnsi,
  generateProposalPdf,
} from '../apps/lab/proposal-pdf.ts';
import {
  buildLandingContactSummary,
  buildLandingProposalConfig,
  drawLandingWireframeSketch,
} from '../apps/landing/landing-quote-pdf.ts';
import { computeProtoQuote } from '../apps/landing/landing-types.ts';

test('encodeWinAnsi escapa delimitadores PDF, acentos Latin-1 e pontuação estendida', () => {
  assert.equal(encodeWinAnsi('R$ (1.200)\\un'), 'R$ \\(1.200\\)\\\\un');
  assert.equal(encodeWinAnsi('João Conceição — São Paulo'), 'Jo\\343o Concei\\347\\343o \\227 S\\343o Paulo');
  assert.equal(encodeWinAnsi('12 m² · 1,5 m³ … €'), '12 m\\262 \\267 1,5 m\\263 \\205 \\200');
  assert.equal(encodeWinAnsi('Linha 1\nLinha 2\tOK'), 'Linha 1 Linha 2 OK');
});

test('createProposalCode gera CF-YYYY-XXXX determinístico por semente e dia', () => {
  const a = createProposalCode('software|Ana|landing:1', '2026-06-15T09:00:00.000Z');
  const b = createProposalCode('software|Ana|landing:1', '2026-06-15T22:30:00.000Z');
  const c = createProposalCode('software|Ana|landing:2', '2026-06-15T09:00:00.000Z');
  const d = createProposalCode('software|Ana|landing:1', '2026-06-16T09:00:00.000Z');
  assert.match(a, /^CF-2026-[0-9A-F]{4}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
});

test('generateProposalPdf monta PDF 1.4 válido sem croqui (Commerce / B2B)', () => {
  const issuedAt = new Date('2026-06-15T15:00:00.000Z');
  const code = createProposalCode('commerce|demo', issuedAt.toISOString());
  const pdf = generateProposalPdf({
    filename: `proposta-comercial-${code.toLowerCase()}.pdf`,
    code,
    title: 'PROPOSTA COMERCIAL — ENGENHARIA DE SOFTWARE',
    subtitle: 'Engenharia de Software · Cafeína Dev',
    issuedAt,
    validDays: 15,
    lead: {
      name: 'Maria José Tecnologia',
      document: 'ACME Ltda',
      contact: 'maria@acme.com.br',
      notes: 'Projeto prioritário para lançamento em agosto.',
    },
    summaryPairs: [
      ['Modalidade', 'Engenharia de Software · Cafeína Dev'],
      ['Itens selecionados', '2'],
      ['Duração de referência', '6 meses'],
      ['Prazo estimado', '14 dias úteis (padrão)'],
    ],
    rows: [
      {
        item: 'Landing page de conversão',
        amount: '1 un',
        detail: 'Entrega única · 10 d úteis',
        unit: 'R$ 4.800/un',
        subtotal: 'R$ 4.800',
      },
      {
        item: 'Fotografia de produto com IA',
        amount: '1 un',
        detail: 'Entrega única · 4 d úteis',
        unit: 'R$ 2.400/un',
        subtotal: 'R$ 2.400',
      },
    ],
    totalLabel: 'TOTAL ESTIMADO',
    totalValue: 'R$ 7.200',
    totalSubtext: '2 itens · entrega em 14 dias úteis',
    disclaimer: 'Proposta demonstrativa para simulação de escopo.',
    shareUrl: 'https://design-system.cafeina.dev.br/lab/commerce/',
  });

  assert.ok(pdf instanceof Uint8Array);
  assert.ok(pdf.byteLength > 2000 && pdf.byteLength < 25000);

  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/Encoding /WinAnsiEncoding'));
  assert.ok(text.includes(code));
  assert.ok(text.includes('Maria Jos\\351 Tecnologia'));
  assert.ok(text.includes('R$ 7.200'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));

  // Confere offsets exatos da tabela xref
  const match = text.match(/startxref\n(\d+)\n%%EOF/);
  assert.ok(match);
  const xrefPos = Number(match[1]);
  assert.equal(text.slice(xrefPos, xrefPos + 4), 'xref');
  const offsets = [...text.slice(xrefPos).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
    Number(m[1]),
  );
  assert.equal(offsets.length, 7);
  for (let i = 0; i < offsets.length; i++) {
    assert.ok(text.slice(offsets[i], offsets[i] + 10).startsWith(`${i + 1} 0 obj\n`));
  }
});

test('generateProposalPdf invoca drawSketch com coordenadas válidas e renderiza assinatura vetorial', () => {
  let receivedBox = null;
  const pdf = generateProposalPdf({
    filename: 'proposta-sketch.pdf',
    code: 'CF-2026-ABCD',
    title: 'PROPOSTA COM CROQUI',
    subtitle: 'Cafeína Dev · Lab',
    issuedAt: new Date('2026-06-15T15:00:00.000Z'),
    lead: {
      name: 'Carlos Pereira',
      city: 'Recife/PE',
      contact: '(81) 99999-0000',
    },
    summaryPairs: [['Área', '18,0 m²']],
    rows: [
      {
        item: 'Item de teste',
        amount: '1 un',
        detail: 'Especificação técnica',
        unit: 'R$ 100/un',
        subtotal: 'R$ 100',
      },
    ],
    totalLabel: 'TOTAL',
    totalValue: 'R$ 100',
    disclaimer: 'Aviso demonstrativo.',
    shareUrl: 'https://lab.cafeina.dev.br/',
    signature: [
      [
        [0.1, 0.8],
        [0.5, 0.2],
        [0.9, 0.7],
      ],
      [[0.4, 0.5]],
    ],
    drawSketch: (box, ops) => {
      receivedBox = box;
      ops.push(`${box.x} ${box.y} ${box.w} ${box.h} re S`);
      ops.push('0.5 w [3 2] 0 d');
    },
  });

  assert.ok(receivedBox, 'drawSketch deveria ter sido chamado');
  assert.ok(receivedBox.w > 200 && receivedBox.h > 100);
  assert.ok(receivedBox.x > 0 && receivedBox.y > 0);

  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.includes(`${receivedBox.x} ${receivedBox.y} ${receivedBox.w} ${receivedBox.h} re S`));
  assert.ok(text.includes('[3 2] 0 d'));
  assert.ok(text.includes('1 J 1 j'));
});

test('detectSource prioriza config.source e reconhece propostas da Landing 4.0', () => {
  assert.equal(detectSource({ source: 'landing', filename: 'proposta-laje.pdf' }), 'landing');
  assert.equal(detectSource({ source: 'solar', filename: 'proposta-landing.pdf' }), 'solar');
  assert.equal(detectSource({ filename: 'proposta-landing-cafeina.pdf' }), 'landing');
  assert.equal(detectSource({ filename: 'proposta-laje-cf.pdf' }), 'laje');
  assert.equal(detectSource({ filename: 'proposta-solar-cf.pdf' }), 'solar');
  assert.equal(detectSource({ filename: 'proposta-real-estate.pdf' }), 'real-estate');
  assert.equal(detectSource({ filename: 'proposta-generica.pdf' }), 'commerce');
});

test('buildLandingProposalConfig + generateProposalPdf gera PDF 1.4 com wireframe, paleta, voz e assinatura', () => {
  const voiceFile = new File([new Uint8Array([1, 2, 3, 4])], 'recado.webm', {
    type: 'audio/webm',
  });
  const state = {
    businessName: 'Mega Locações',
    city: 'Caruaru, PE',
    headline: 'Equipamentos prontos para sua obra.',
    offer: 'Andaimes e betoneiras com cotação imediata.',
    contact: '(81) 99999-1234',
    segment: 'locacao',
    motor: 'pdf',
    style: 'industrial',
    extras: ['fachada-ia', 'voz-audio'],
    facade: {
      dataUrl: 'data:image/webp;base64,AAAA',
      width: 640,
      height: 360,
      primaryHex: '#1E293B',
      accentHex: '#F59E0B',
      ctaTextHex: '#000000',
      contrastRatio: 7.4,
      treatment: 'contraste',
      sourceLabel: 'fachada.jpg',
    },
    voiceNote: {
      blob: voiceFile,
      file: voiceFile,
      mimeType: 'audio/webm',
      durationSec: 12.4,
      url: 'blob:demo',
    },
    voiceTranscript: 'Quero uma landing de locação de andaimes em Caruaru.',
  };
  const quote = computeProtoQuote(state, 'https://cafeina.dev.br', '2026-12-30T12:00:00.000Z');
  const signature = [
    [
      [0.1, 0.7],
      [0.45, 0.25],
      [0.85, 0.65],
    ],
  ];

  // Valida também chamada direta ao wireframe com cor hex inválida (fallback seguro)
  const ops = [];
  drawLandingWireframeSketch(
    { ...state, facade: { ...state.facade, accentHex: 'invalid', primaryHex: '#0F0' } },
    { x: 36, y: 500, w: 318, h: 166 },
    ops,
  );
  assert.ok(ops.length > 10);

  const config = buildLandingProposalConfig(state, quote, signature);
  assert.equal(config.source, 'landing');
  assert.equal(config.filename, 'proposta-landing-cafeina.pdf');
  assert.equal(config.shareUrl, quote.shareUrl);
  assert.equal(config.rows.length, quote.items.length);
  assert.match(config.disclaimer, /ilustrativ/i);

  const summary = buildLandingContactSummary(state, quote);
  assert.ok(summary.includes(quote.code));
  assert.ok(summary.includes('Mega Locações'));
  assert.ok(summary.includes('Caruaru, PE'));
  assert.ok(summary.includes(quote.shareUrl));

  const pdf = generateProposalPdf({ ...config, issuedAt: new Date('2026-12-30T12:00:00.000Z') });
  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes(quote.code));
  assert.ok(text.includes('WIREFRAME DA LANDING'));
  assert.ok(text.includes('Fachada capturada \\(paleta WCAG AA\\)'));
  assert.ok(text.includes('Recado de voz anexado \\(12s\\)'));
  assert.ok(text.includes('1 J 1 j'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});
