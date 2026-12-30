// Contas da laje de /lab/laje/: a lista tem de bater com as medidas do blueprint e com a tabela de um
// fabricante, e as peças têm de caber entre as paredes em qualquer vão e largura da página.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  concretePerArea,
  estimateCommercial,
  estimateSlab,
  heightHint,
  materialList,
  parseRooms,
  parseSlabParams,
  planSlab,
  proposalCode,
  serializeRooms,
  serializeSlabParams,
} from '../apps/lab/laje-math.ts';
import { generateSlabPdf } from '../apps/lab/laje-pdf.ts';

const { laje: spec } = JSON.parse(readFileSync('creative/3d/blueprint.json', 'utf8'));
const plan = (span, width, height = 12, filling = 'ceramica') =>
  planSlab(spec, { span, width, height, filling });
const near = (a, b, slack = 1e-6) => assert.ok(Math.abs(a - b) <= slack, `${a} ≠ ${b}`);

test('o exemplo da página dá a lista contada à mão', () => {
  // 3 m de largura: 7 vigotas a cada 42 cm e 8 fileiras; 4 m de vão: 20 lajotas de 20 cm.
  const e = estimateSlab(spec, plan(4, 3));
  assert.deepEqual(
    [e.joists, e.pieces, e.propLines, e.propsPerLine, e.props, e.edgePieces, e.ribBoards],
    [7, 160, 2, 3, 6, 40, 0],
  );
  near(e.joistLength, 4.2);
  near(e.joistMeters, 29.4);
  near(e.guideMeters, 6.0);
  near(e.ribBoardMeters, 0);
  near(e.mesh, 4.28 * 3.28);
  // Laje cheia até a face das paredes, menos as bases das vigotas e as lajotas, mais 5%.
  const lajotas = (3 - 7 * 0.12) / 0.3;
  const byHand = 4.28 * 3.28 * 0.12 - 7 * 4.2 * 0.0036 - lajotas * 4 * (0.009 + 0.0165 - 0.0004);
  near(e.concrete, byHand * 1.05);
});

test('o concreto por m² fica perto da tabela do fabricante', () => {
  // PRÉ-MOLD RM, m³/m², capa de 4 cm: cerâmica 16 e 20; EPS 12, 16 e 20.
  for (const [filling, height, table] of [
    ['ceramica', 16, 0.059],
    ['ceramica', 20, 0.068],
    ['eps', 12, 0.051],
    ['eps', 16, 0.059],
    ['eps', 20, 0.068],
  ]) {
    const value = concretePerArea(spec, plan(4, 3, height, filling));
    assert.ok(Math.abs(value / table - 1) < 0.08, `${filling} ${height}: ${value} contra ${table}`);
  }
});

test('em todo vão e largura as peças preenchem o espaço sem sobrar nem encavalar', () => {
  const [spanMin, spanMax] = spec.limites.vao;
  const [widthMin, widthMax] = spec.limites.largura;
  for (const filling of ['ceramica', 'eps'])
    for (let span = spanMin; span <= spanMax; span += 10)
      for (let width = widthMin; width <= widthMax; width += 10) {
        const p = plan(span / 100, width / 100, 12, filling);
        const block = spec.enchimentos[filling].largura / 100;
        const covered = p.rows.reduce((sum, row) => sum + row.scale * block, 0);
        near(covered + p.joists.x.length * 0.12, width / 100);
        for (const { scale } of p.rows) assert.ok(scale > 0.2 && scale <= 1 + 1e-6, `${scale}`);
        const long = p.pieces.reduce((sum, piece) => sum + piece.length, 0);
        near(long + p.ribs.length * 0.1, span / 100);
        for (const { length } of p.pieces)
          assert.ok(length > 1e-3 && length <= p.pieceLength + 1e-9);
        const stops = [-span / 200, ...p.props, span / 200];
        for (let i = 1; i < stops.length; i++)
          assert.ok(stops[i] - stops[i - 1] <= spec.enchimentos[filling].escoras / 100 + 1e-6);
      }
});

test('a nervura transversal entra quando o vão passa de 4 m', () => {
  assert.equal(plan(4, 3).ribs.length, 0);
  assert.equal(plan(4.1, 3).ribs.length, 1);
  assert.equal(plan(6, 3).ribs.length, 1);
});

test('a página sugere 16 cm acima de 4,5 m e 20 cm acima de 5,4 m', () => {
  assert.equal(heightHint(plan(4.5, 3)), null);
  assert.equal(heightHint(plan(4.6, 3)), 16);
  assert.equal(heightHint(plan(5.4, 3, 16)), null);
  assert.equal(heightHint(plan(5.5, 3, 16)), 20);
  assert.equal(heightHint(plan(5.5, 3, 12)), 20);
  assert.equal(heightHint(plan(6, 3, 20)), null);
});

test('a lista sai em português com escoras, recortes de borda e tábuas de nervura', () => {
  const list = materialList(spec, plan(4, 3));
  assert.deepEqual(
    list.map(([id, item, amount]) => [id, item, amount]),
    [
      ['vigotas', 'Vigotas treliçadas', '7 peças'],
      ['enchimento', 'Lajotas cerâmicas', '160 peças'],
      ['malha', 'Tela de aço Q61', '14,0 m²'],
      ['concreto', 'Concreto na obra', '0,90 m³'],
      ['escoras', 'Escoramento', '6 escoras'],
    ],
  );
  assert.equal(list[1][3], '8 × 33 × 20 cm, 40 de borda para recorte');
  assert.equal(list[4][3], '2 linhas a até 1,40 m, 6,0 m de guia');

  // Vão > 4 m adiciona tábua de nervura transversal no detalhamento do escoramento.
  const withRib = materialList(spec, plan(5, 3.6, 16, 'ceramica'));
  assert.match(withRib[4][3], /1 tábua de nervura \(3,6 m\)/);

  // EPS 2 × 2 m tem 1 linha com 2 escoras (mínimo 2 por linha).
  const smallEps = materialList(spec, plan(2, 2, 12, 'eps'));
  assert.equal(smallEps[4][2], '2 escoras');
  assert.match(smallEps[4][3], /^1 linha a até 1,60 m, 2,0 m de guia$/);
});

test('estimateCommercial consolida 1 ambiente e múltiplos ambientes', () => {
  const sala = { id: 'sala', name: 'Sala', plan: plan(4, 3, 12, 'ceramica') };
  const single = estimateCommercial(spec, [sala]);
  assert.equal(single.rooms, 1);
  near(single.area, 12);
  assert.equal(single.lines.length, 5);
  assert.ok(single.total > 0);
  near(single.perSqm, single.total / 12);

  // 2 ambientes com especificações diferentes (TR8 cerâmica + TR12 EPS)
  const quarto = { id: 'quarto', name: 'Suíte', plan: plan(5, 4, 16, 'eps') };
  const multi = estimateCommercial(spec, [sala, quarto]);
  assert.equal(multi.rooms, 2);
  near(multi.area, 32);
  assert.equal(multi.lines.length, 7); // 2 vigotas + 2 enchimentos + malha + concreto + escoras
  const sumLines = multi.lines.reduce((s, l) => s + l.subtotal, 0);
  near(multi.total, sumLines);
  assert.ok(multi.total > single.total);

  // Lista vazia
  const empty = estimateCommercial(spec, []);
  assert.deepEqual(empty, { lines: [], total: 0, perSqm: 0, area: 0, rooms: 0 });
});

test('parseSlabParams e serializeSlabParams validam e fazem clamp nos limites', () => {
  const canonical = serializeSlabParams({ span: 4, width: 3, height: 12, filling: 'ceramica' });
  assert.equal(canonical, '?vao=4.0&largura=3.0&altura=12&enchimento=ceramica');
  assert.deepEqual(parseSlabParams(spec, canonical), {
    span: 4,
    width: 3,
    height: 12,
    filling: 'ceramica',
  });

  // Valores válidos fora do padrão
  assert.deepEqual(parseSlabParams(spec, '?vao=5.2&largura=4.5&altura=16&enchimento=eps'), {
    span: 5.2,
    width: 4.5,
    height: 16,
    filling: 'eps',
  });

  // Clamp de fora dos limites e fallback para altura/enchimento inválidos
  assert.deepEqual(parseSlabParams(spec, '?vao=99&largura=0.5&altura=18&enchimento=madeira'), {
    span: 6,
    width: 2,
    height: 12,
    filling: 'ceramica',
  });

  // Query vazia cai no padrão
  assert.deepEqual(parseSlabParams(spec, ''), {
    span: 4,
    width: 3,
    height: 12,
    filling: 'ceramica',
  });
});

test('proposalCode gera código determinístico CF-YYYY-XXXX', () => {
  const rooms = [{ id: 'r1', name: 'Sala', plan: plan(4, 3) }];
  const codeA = proposalCode(rooms, '2026-05-10T12:00:00.000Z');
  const codeB = proposalCode(rooms, '2026-05-10T23:59:59.000Z');
  const codeC = proposalCode(rooms, '2026-05-11T12:00:00.000Z');
  assert.match(codeA, /^CF-2026-[0-9A-F]{4}$/);
  assert.equal(codeA, codeB);
  assert.notEqual(codeA, codeC);
});

test('generateSlabPdf produz PDF 1.4 válido com WinAnsi, croqui vetorial e assinatura', () => {
  const issuedAt = new Date('2026-05-10T14:30:00.000Z');
  const rooms = [
    { id: 'r1', name: 'Sala de Estar', plan: plan(4.8, 3.6, 16, 'ceramica') },
    { id: 'r2', name: 'Garagem', plan: plan(4.0, 3.0, 12, 'eps') },
  ];
  const code = proposalCode(rooms, issuedAt.toISOString());
  const pdf = generateSlabPdf({
    spec,
    rooms,
    lead: {
      name: 'João Conceição Construções Ltda',
      document: '12.345.678/0001-99',
      city: 'São Paulo/SP',
      contact: '(11) 99999-0000',
      pourDate: '25/05/2026',
      notes: 'Acesso por rua estreita; bomba lança.',
    },
    shareUrl: 'https://cafeina.dev.br/lab/laje/?vao=4.8&largura=3.6&altura=16&enchimento=ceramica',
    issuedAt,
    signature: [
      [
        [0.05, 0.7],
        [0.35, 0.25],
        [0.65, 0.75],
        [0.95, 0.3],
      ],
    ],
  });

  assert.ok(pdf instanceof Uint8Array);
  assert.ok(pdf.byteLength > 2500 && pdf.byteLength < 25000, `tamanho inesperado: ${pdf.byteLength}`);

  const text = new TextDecoder('latin1').decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4\n'), 'cabeçalho PDF 1.4 ausente');
  assert.ok(text.includes('\nxref\n'), 'tabela xref ausente');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'marcador %%EOF ausente');
  assert.ok(text.includes('/Encoding /WinAnsiEncoding'), 'WinAnsiEncoding ausente');

  // Código da proposta e textos acentuados em octal WinAnsi
  assert.ok(text.includes(code), 'código da proposta ausente no PDF');
  assert.ok(text.includes('Jo\\343o Concei\\347\\343o'), 'nome do cliente em WinAnsi ausente');
  assert.ok(text.includes('S\\343o Paulo/SP'), 'cidade em WinAnsi ausente');
  assert.ok(text.includes('m\\262'), 'unidade m² (\\262) ausente');
  assert.ok(text.includes('m\\263'), 'unidade m³ (\\263) ausente');

  // Operadores vetoriais do croqui (retângulos, tracejado de escoras) e assinatura (1 J 1 j)
  assert.ok(text.includes(' re B'), 'retângulos do croqui ausentes');
  assert.ok(text.includes('[4 2.5] 0 d'), 'tracejado das linhas de escora ausente');
  assert.ok(text.includes('1 J 1 j'), 'traços vetoriais de assinatura ausentes');

  // Verifica que os offsets da tabela xref apontam exatamente para cada objeto e startxref
  const startxrefMatch = text.match(/startxref\n(\d+)\n%%EOF/);
  assert.ok(startxrefMatch, 'startxref ausente');
  const xrefPos = Number(startxrefMatch[1]);
  assert.equal(text.slice(xrefPos, xrefPos + 4), 'xref');
  const objOffsets = [...text.slice(xrefPos).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
    Number(m[1]),
  );
  assert.equal(objOffsets.length, 7);
  for (let i = 0; i < objOffsets.length; i++) {
    assert.ok(
      text.slice(objOffsets[i], objOffsets[i] + 10).startsWith(`${i + 1} 0 obj\n`),
      `offset incorreto para objeto ${i + 1}`,
    );
  }
});

test('a lista escrita no HTML é a do exemplo, para quem abre sem JavaScript', () => {
  const html = readFileSync(new URL('../apps/lab/laje/index.html', import.meta.url), 'utf8');
  const cells = [
    ...html.matchAll(/data-item="(\w+)">\s*<dt>(.*?)<\/dt>\s*<dd>(.*?)<\/dd>\s*<dd>(.*?)<\/dd>/gs),
  ];
  assert.deepEqual(
    cells.map((match) => match.slice(1).map((text) => text.replace(/\s+/g, ' ').trim())),
    materialList(spec, plan(4, 3)),
  );
});

test('o link local reabre todos os panos da proposta sem alterar o preço', () => {
  const rooms = [
    { id: 'pano-1', name: 'Cozinha, sala & jantar', plan: plan(4.5, 3.6) },
    { id: 'pano-2', name: 'Suíte #2', plan: plan(5.6, 3, 20, 'eps') },
  ];
  const restored = parseRooms(spec, '#' + serializeRooms(rooms));
  assert.deepEqual(restored, rooms);
  assert.deepEqual(estimateCommercial(spec, restored), estimateCommercial(spec, rooms));
  assert.deepEqual(parseRooms(spec, '#proposta'), []);
  assert.deepEqual(parseRooms(spec, '#pano=inválido'), []);
});
