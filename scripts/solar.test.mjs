// Testes do dimensionamento fotovoltaico (/lab/solar/), URL helpers, paridade HTML e PDF vetorial.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { generateProposalPdf } from '../apps/lab/proposal-pdf.ts';
import {
  buildSolarQuote,
  DEFAULT_SOLAR_INPUT,
  drawSolarSketch,
  formatBrl,
  formatNum,
  ORIENTATIONS,
  parseSolarParams,
  planSolar,
  serializeSolarParams,
  solarProposalCode,
} from '../apps/lab/solar-math.ts';

test('exemplo padrão de Nordeste/PE calcula 10 módulos, 5,50 kWp e 12 meses consistentes', () => {
  const p = planSolar(DEFAULT_SOLAR_INPUT);
  assert.equal(p.maxCols, 6);
  assert.equal(p.maxRows, 2);
  assert.equal(p.maxModules, 12);
  assert.equal(p.modules, 10);
  assert.equal(p.roofLimited, false);
  assert.equal(p.kwp, 5.5);
  assert.equal(p.inverterKw, 5);
  assert.equal(p.slots.length, 10);
  assert.equal(p.months.length, 12);
  const sumKwh = p.months.reduce((s, m) => s + m.kwh, 0);
  assert.equal(sumKwh, p.annualKwh);
  assert.ok(p.paybackYears > 1 && p.paybackYears < 10);
  assert.ok(p.savings25yBrl > p.investmentBrl * 5);

  const quote = buildSolarQuote(p);
  assert.equal(quote.lines.length, 4);
  const sumQuote = quote.lines.reduce((s, l) => s + l.subtotalValue, 0);
  assert.equal(sumQuote, p.investmentBrl);
});

test('telhado pequeno aciona roofLimited e limita ao máximo físico', () => {
  const p = planSolar({
    ...DEFAULT_SOLAR_INPUT,
    billBrl: 3500,
    roofWidth: 4.5,
    roofLength: 4.0,
  });
  assert.equal(p.roofLimited, true);
  assert.equal(p.modules, p.maxModules);
  assert.equal(p.slots.length, p.maxModules);
  assert.ok(p.modules < p.requiredModules);
});

test('fatores de orientação reduzem geração de Norte para Leste/Oeste', () => {
  const norte = planSolar({ ...DEFAULT_SOLAR_INPUT, orientation: 'norte', billBrl: 900, roofWidth: 14, roofLength: 10 });
  const ne = planSolar({ ...DEFAULT_SOLAR_INPUT, orientation: 'nordeste', billBrl: 900, roofWidth: 14, roofLength: 10 });
  const leste = planSolar({ ...DEFAULT_SOLAR_INPUT, orientation: 'leste', billBrl: 900, roofWidth: 14, roofLength: 10 });
  const oeste = planSolar({ ...DEFAULT_SOLAR_INPUT, orientation: 'oeste', billBrl: 900, roofWidth: 14, roofLength: 10 });
  assert.ok(norte.orientationFactor > ne.orientationFactor);
  assert.ok(ne.orientationFactor > leste.orientationFactor);
  assert.ok(leste.orientationFactor >= oeste.orientationFactor);
  assert.ok(leste.requiredModules >= norte.requiredModules);
});

test('parseSolarParams e serializeSolarParams fazem roundtrip e clamp seguro', () => {
  const q = serializeSolarParams({
    billBrl: 1200,
    tariffBrl: 1.05,
    orientation: 'nordeste',
    tiltDeg: 22,
    roofWidth: 10.5,
    roofLength: 8,
    hsp: 4.8,
  });
  assert.equal(q, '?conta=1200&tarifa=1.05&orientacao=nordeste&inclinacao=22&largura=10.5&comprimento=8.0&hsp=4.8');
  assert.deepEqual(parseSolarParams(q), {
    billBrl: 1200,
    tariffBrl: 1.05,
    orientation: 'nordeste',
    tiltDeg: 22,
    roofWidth: 10.5,
    roofLength: 8,
    hsp: 4.8,
  });

  const clamped = parseSolarParams('?conta=99999&tarifa=0.1&orientacao=sul&inclinacao=90&largura=1&comprimento=50&hsp=9');
  assert.deepEqual(clamped, {
    billBrl: 5000,
    tariffBrl: 0.5,
    orientation: 'norte',
    tiltDeg: 30,
    roofWidth: 4,
    roofLength: 16,
    hsp: 6.2,
  });
});

test('solarProposalCode é determinístico por dia e entrada', () => {
  const a = solarProposalCode(DEFAULT_SOLAR_INPUT, '2026-06-15T10:00:00Z');
  const b = solarProposalCode(DEFAULT_SOLAR_INPUT, '2026-06-15T23:59:59Z');
  const c = solarProposalCode({ ...DEFAULT_SOLAR_INPUT, billBrl: 900 }, '2026-06-15T10:00:00Z');
  assert.match(a, /^CF-2026-[0-9A-F]{4}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('HTML estático em apps/lab/solar/index.html espelha exatamente os KPIs e tabela padrão', () => {
  const html = readFileSync(new URL('../apps/lab/solar/index.html', import.meta.url), 'utf8');
  const p = planSolar(DEFAULT_SOLAR_INPUT);
  assert.ok(html.includes(`${formatNum(p.kwp, 2)} kWp`));
  assert.ok(html.includes(`${p.modules} módulos de 550 Wp (${p.usedCols} × ${p.usedRows})`));
  assert.ok(html.includes(`${p.monthlyAvgKwh.toLocaleString('pt-BR')} kWh/mês`));
  assert.ok(html.includes(formatBrl(p.annualSavingsBrl, 0)));
  assert.ok(html.includes(formatBrl(p.investmentBrl, 0)));
  assert.ok(html.includes(`${formatNum(p.paybackYears, 1)} anos`));
  assert.ok(html.includes(formatBrl(p.savings25yBrl, 0)));

  for (const m of p.months) {
    assert.ok(
      html.includes(`<tr><th scope="row">${m.label}</th><td>${m.kwh.toLocaleString('pt-BR')} kWh</td><td>${formatBrl(m.savingsBrl, 2)}</td></tr>`),
      `Linha mensal ausente ou divergente para ${m.label}`,
    );
  }
});

test('generateProposalPdf gera PDF 1.4 válido com croqui vetorial solar e assinatura', () => {
  const p = planSolar(DEFAULT_SOLAR_INPUT);
  const quote = buildSolarQuote(p);
  const issuedAt = new Date('2026-06-15T12:00:00Z');
  const code = solarProposalCode(p.input, issuedAt.toISOString());

  const pdf = generateProposalPdf({
    filename: `proposta-solar-${code.toLowerCase()}.pdf`,
    code,
    title: 'PROPOSTA TECNICA E COMERCIAL — ENERGIA SOLAR',
    subtitle: 'Cafeina Dev · Vertical Construcao & Energia (Piloto)',
    issuedAt,
    lead: {
      name: 'Mariana Silva',
      city: 'Recife / PE',
      contact: '(81) 99999-0000',
    },
    summaryPairs: [
      ['Potencia', `${formatNum(p.kwp, 2)} kWp`],
      ['Orientacao', ORIENTATIONS[p.input.orientation].label],
      ['Payback', `${formatNum(p.paybackYears, 1)} anos`],
    ],
    rows: quote.lines.map(({ item, amount, detail, unit, subtotal }) => ({
      item,
      amount,
      detail,
      unit,
      subtotal,
    })),
    totalLabel: 'INVESTIMENTO ESTIMADO',
    totalValue: formatBrl(quote.totalBrl, 0),
    disclaimer: 'Estimativa preliminar NBR 16690 / ANEEL 1.000/2021.',
    shareUrl: `https://design-system.cafeina.dev.br/lab/solar/${serializeSolarParams(p.input)}`,
    signature: [[[0.1, 0.7], [0.5, 0.2], [0.9, 0.6]]],
    drawSketch: (box, ops) => drawSolarSketch(p, box, ops),
  });

  assert.ok(pdf instanceof Uint8Array);
  const raw = new TextDecoder('latin1').decode(pdf);
  assert.ok(raw.startsWith('%PDF-1.4\n'));
  assert.ok(raw.trimEnd().endsWith('%%EOF'));
  assert.ok(raw.includes(code));
  assert.ok(raw.includes('PLANTA DO TELHADO'));
  assert.ok(raw.includes('[3 2] 0 d'), 'margem tracejada do croqui ausente');
  assert.ok(raw.includes('1 J 1 j'), 'assinatura vetorial ausente');
});
