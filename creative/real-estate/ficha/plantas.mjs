// Gera as plantas ilustrativas da ficha de /lab/real-estate/ (SVG + tabelas com as mesmas áreas).
// Uso: node creative/real-estate/ficha/plantas.mjs > /tmp/plantas.html
// As plantas são fictícias e sem escala de projeto: cada cômodo é um retângulo em metros, e a
// área privativa é a soma do apartamento com a varanda. A tabela sai das mesmas medidas do SVG.
const VARANDA = 1.6;
const CORREDOR = 1.0;
const TOPO = 3.3;

/** Colunas da faixa dos quartos: [id, nome, fração da largura, banheiro empilhado?]. */
const OPCOES = [
  {
    n: 1,
    alvo: 79,
    altura: 7.0,
    quartos: [
      ['suite', 'Suíte', 0.34],
      [
        'banhos',
        null,
        0.16,
        [
          ['banho-suite', 'Banho da suíte', 0.6],
          ['banho-social', 'Banho social', 0.4],
        ],
      ],
      ['quarto2', 'Quarto 2', 0.25],
      ['quarto3', 'Quarto 3', 0.25],
    ],
  },
  {
    n: 2,
    alvo: 89,
    altura: 7.4,
    quartos: [
      ['suite', 'Suíte', 0.35],
      [
        'banhos',
        null,
        0.15,
        [
          ['banho-suite', 'Banho da suíte', 0.6],
          ['banho-social', 'Banho social', 0.4],
        ],
      ],
      ['quarto2', 'Quarto 2', 0.25],
      ['quarto3', 'Quarto 3', 0.25],
    ],
  },
  {
    n: 3,
    alvo: 92,
    altura: 7.4,
    quartos: [
      ['suite', 'Suíte 1', 0.28],
      [
        'banhos',
        null,
        0.13,
        [
          ['banho-suite', 'Banho da suíte 1', 0.6],
          ['banho-social', 'Banho social', 0.4],
        ],
      ],
      ['suite2', 'Suíte 2', 0.27],
      ['banho2', 'Banho da suíte 2', 0.11],
      ['quarto3', 'Quarto 3', 0.21],
    ],
  },
  {
    n: 4,
    alvo: 109,
    altura: 7.8,
    quartos: [
      ['suite', 'Suíte 1', 0.3],
      [
        'banhos',
        null,
        0.12,
        [
          ['banho-suite', 'Banho da suíte 1', 0.6],
          ['banho-social', 'Banho social', 0.4],
        ],
      ],
      ['suite2', 'Suíte 2', 0.26],
      ['banho2', 'Banho da suíte 2', 0.1],
      ['quarto3', 'Quarto 3', 0.22],
    ],
  },
];
const BASE = [
  ['sala', 'Sala para 2 ambientes', 0.55],
  ['cozinha', 'Cozinha', 0.25],
  ['servico', 'Área de serviço', 0.2],
];
const FRACAO_VARANDA = 0.55;

const r2 = (v) => Math.round(v * 100) / 100;
const br = (v, d = 1) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

function planta(o) {
  const H = o.altura;
  const W = r2(o.alvo / (H + FRACAO_VARANDA * VARANDA));
  const rooms = [];
  let x = 0;
  for (const [id, nome, f, pilha] of o.quartos) {
    const w = W * f;
    if (pilha) {
      let y = 0;
      for (const [pid, pnome, pf] of pilha) {
        rooms.push({ id: pid, nome: pnome, x, y, w, h: TOPO * pf });
        y += TOPO * pf;
      }
    } else rooms.push({ id, nome, x, y: 0, w, h: TOPO });
    x += w;
  }
  rooms.push({ id: 'circulacao', nome: 'Circulação', x: 0, y: TOPO, w: W, h: CORREDOR });
  const yb = TOPO + CORREDOR;
  x = 0;
  for (const [id, nome, f] of BASE) {
    rooms.push({ id, nome, x, y: yb, w: W * f, h: H - yb });
    x += W * f;
  }
  rooms.push({
    id: 'varanda',
    nome: 'Varanda gourmet',
    x: 0,
    y: H,
    w: W * FRACAO_VARANDA,
    h: VARANDA,
  });
  for (const r of rooms) r.area = r.w * r.h;
  const total = W * H + W * FRACAO_VARANDA * VARANDA;
  return { W, H, rooms, total };
}

const S = 40; // px por metro
const out = [];
const resumo = [];
for (const o of OPCOES) {
  const p = planta(o);
  const suites = p.rooms.filter((r) => r.id.startsWith('suite')).length;
  resumo.push({
    n: o.n,
    total: p.total,
    suites,
    sala: p.rooms.find((r) => r.id === 'sala').area,
    varanda: p.rooms.find((r) => r.id === 'varanda').area,
    banhos: p.rooms.filter((r) => r.id.startsWith('banho')).length,
  });
  const vbW = Math.round(p.W * S) + 4;
  const vbH = Math.round((p.H + VARANDA) * S) + 4;
  const rects = p.rooms
    .map((r) => {
      const cx = (r.x + r.w / 2) * S + 2;
      const cy = (r.y + r.h / 2) * S + 2;
      const label =
        r.id === 'circulacao'
          ? ''
          : `<text x="${cx.toFixed(0)}" y="${cy.toFixed(0)}">${r.nome
              .replace(/^Banho.*/, 'WC')
              .replace('Sala para 2 ambientes', 'Sala')
              .replace('Área de serviço', 'Serviço')
              .replace('Varanda gourmet', 'Varanda')}</text>`;
      return `<rect data-room="${r.id}" x="${(r.x * S + 2).toFixed(0)}" y="${(r.y * S + 2).toFixed(0)}" width="${(r.w * S).toFixed(0)}" height="${(r.h * S).toFixed(0)}" />${label}`;
    })
    .join('');
  const linhas = p.rooms
    .filter((r) => r.id !== 'circulacao')
    .map(
      (r) => `<tr data-room="${r.id}"><th scope="row">${r.nome}</th><td>${br(r.area)} m²</td></tr>`,
    )
    .join('');
  out.push(`<figure class="plan" data-plan="${o.n}">
  <svg viewBox="0 0 ${vbW} ${vbH}" aria-hidden="true" focusable="false">${rects}</svg>
  <figcaption>
    <table>
      <caption>Opção ${o.n} · ${br(p.total, 0)} m² de área privativa</caption>
      <thead><tr><th scope="col">Cômodo</th><th scope="col">Área</th></tr></thead>
      <tbody>${linhas}</tbody>
    </table>
  </figcaption>
</figure>`);
}
const col = (f) => resumo.map((r) => `<td>${f(r)}</td>`).join('');
out.push(`<table class="compare">
  <caption>Comparar tipologias</caption>
  <thead><tr><th scope="col">Item</th>${resumo.map((r) => `<th scope="col">Opção ${r.n}</th>`).join('')}</tr></thead>
  <tbody>
    <tr><th scope="row">Área privativa</th>${col((r) => `${br(r.total, 0)} m²`)}</tr>
    <tr><th scope="row">Quartos</th>${col(() => '3')}</tr>
    <tr><th scope="row">Suítes</th>${col((r) => r.suites)}</tr>
    <tr><th scope="row">Banheiros</th>${col((r) => r.banhos)}</tr>
    <tr><th scope="row">Sala</th>${col((r) => `${br(r.sala)} m²`)}</tr>
    <tr><th scope="row">Varanda gourmet</th>${col((r) => `${br(r.varanda)} m²`)}</tr>
  </tbody>
</table>`);
console.log(out.join('\n'));
