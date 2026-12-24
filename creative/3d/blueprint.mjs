/**
 * Pranchas do blueprint 3D do Lab: lê blueprint.json (as mesmas medidas que os scripts do
 * Blender usam) e desenha uma prancha SVG por cena, com vistas cotadas, materiais, luz e câmera.
 *
 * Uso: node creative/3d/blueprint.mjs   → creative/3d/prancha-*.svg
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DIR = import.meta.dirname;
const data = JSON.parse(readFileSync(resolve(DIR, 'blueprint.json'), 'utf8'));
const W = 1600;
const H = 1000;
const INK = '#e9e7de';
const DIM = '#fdda0d';
const SOFT = '#8d9184';
const n = (v) => Math.round(v * 100) / 100;
const br = (v, digits = 2) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const line = (x1, y1, x2, y2, cls = 'l') =>
  `<line class="${cls}" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"/>`;
const rect = (x, y, w, h, cls = 'l', rx = 0) =>
  `<rect class="${cls}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${rx}"/>`;
const circle = (x, y, r, cls = 'l') =>
  `<circle class="${cls}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;
const path = (d, cls = 'l') => `<path class="${cls}" d="${d}"/>`;
const text = (x, y, s, cls = 't', anchor = 'start') =>
  `<text class="${cls}" x="${n(x)}" y="${n(y)}" text-anchor="${anchor}">${esc(s)}</text>`;
const poly = (points, cls = 'l') =>
  `<polygon class="${cls}" points="${points.map((p) => p.map(n).join(',')).join(' ')}"/>`;
const hexagon = (cx, cy, r, turn = 0) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3 + turn;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

/** Cota horizontal ou vertical, com traços nas pontas e o valor no meio. */
function dimH(x1, x2, y, label) {
  return [
    line(x1, y, x2, y, 'd'),
    line(x1, y - 7, x1, y + 7, 'd'),
    line(x2, y - 7, x2, y + 7, 'd'),
    text((x1 + x2) / 2, y - 9, label, 'c', 'middle'),
  ].join('');
}
function dimV(x, y1, y2, label) {
  const mid = (y1 + y2) / 2;
  return [
    line(x, y1, x, y2, 'd'),
    line(x - 7, y1, x + 7, y1, 'd'),
    line(x - 7, y2, x + 7, y2, 'd'),
    `<text class="c" text-anchor="middle" transform="translate(${n(x - 10)} ${n(mid)}) rotate(-90)">${esc(label)}</text>`,
  ].join('');
}
const view = (x, y, label) => text(x, y, label, 'v');

/** Quebra o texto em linhas de até `max` letras. */
function wrap(s, max) {
  const lines = [''];
  for (const word of s.split(' ')) {
    if (`${lines.at(-1)} ${word}`.trim().length > max) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  return lines;
}

function sheet(number, spec, drawing, camera) {
  const x = 1190;
  let y = 150;
  const side = [];
  side.push(text(x, y, 'Materiais', 'h'));
  y += 34;
  for (const [name, color, note] of spec.materiais) {
    side.push(`<rect x="${x}" y="${y - 15}" width="22" height="22" rx="4" fill="${color}"/>`);
    side.push(text(x + 34, y + 2, name, 'b'));
    for (const l of wrap(note, 42)) {
      y += 23;
      side.push(text(x + 34, y, l));
    }
    y += 34;
  }
  y += 14;
  side.push(text(x, y, 'Luz', 'h'));
  for (const item of spec.luz) {
    y += 29;
    for (const [i, l] of wrap(item, 44).entries()) {
      if (i) y += 23;
      side.push(text(x, y, l));
    }
  }
  y += 48;
  side.push(text(x, y, 'Câmera', 'h'));
  for (const l of wrap(camera, 44)) {
    y += 28;
    side.push(text(x, y, l));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Blueprint ${number}: ${esc(spec.titulo)}">
<defs><pattern id="g" width="25" height="25" patternUnits="userSpaceOnUse"><path d="M25 0H0V25" fill="none" stroke="#23261f"/></pattern></defs>
<style>
.l{fill:none;stroke:${INK};stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.f{fill:#262922;stroke:${INK};stroke-width:2;stroke-linejoin:round}
.y{fill:${DIM};stroke:none}.s{fill:none;stroke:${SOFT};stroke-width:1.4}
.h2{fill:none;stroke:${SOFT};stroke-width:1.4;stroke-dasharray:7 6}
.d{stroke:${DIM};stroke-width:1.4}
text{font-family:Friends,'Helvetica Neue',Arial,sans-serif;fill:${INK}}
.t{font-size:17px;fill:#c3c5ba}.b{font-size:18px;font-weight:600}.h{font-size:21px;font-weight:700}
.c{font-size:16px;fill:${DIM}}.v{font-size:18px;font-weight:600}.title{font-size:34px;font-weight:700}
</style>
<rect width="${W}" height="${H}" fill="#191b16"/><rect width="1150" height="${H}" fill="url(#g)"/>
${text(50, 66, spec.titulo, 'title')}
${text(x, 66, `Prancha ${number} de 4 · medidas em ${spec.unidade}`)}
${line(1150, 0, 1150, H, 's')}
${drawing.join('\n')}
${side.join('\n')}
</svg>
`;
}

function caneca(c) {
  const k = 48;
  const base = 760;
  const cx = 310;
  const y = (cm) => base - cm * k;
  const out = [];
  const rb = c.raioBaseCm * k;
  const rt = c.raioBocaCm * k;
  const profile = `M${cx - rt} ${y(c.alturaCm)}L${cx - rb} ${y(0.5)}Q${cx - rb + 4} ${base} ${cx - rb + 26} ${base}H${cx + rb - 26}Q${cx + rb - 4} ${base} ${cx + rb} ${y(0.5)}L${cx + rt} ${y(c.alturaCm)}Z`;
  const hx = cx + rt + c.alcaCm * k;
  const handle = (inset) =>
    `M${cx + rt - 6} ${y(c.alcaTopoCm) + inset}C${hx - inset} ${y(c.alcaTopoCm) + inset} ${hx - inset} ${y(6.4)} ${hx - inset} ${y(5)}C${hx - inset} ${y(3.4)} ${cx + rb + 60} ${y(c.alcaBaseCm) - inset} ${cx + rb + 2} ${y(c.alcaBaseCm) - inset}`;
  out.push(path(handle(-12)), path(handle(12)), path(profile, 'f'));
  out.push(path(`M${cx - rt} ${y(c.alturaCm)}A${rt} 14 0 0 0 ${cx + rt} ${y(c.alturaCm)}`, 's'));
  const er = (c.emblemaCm / 2) * k;
  out.push(poly(hexagon(cx, y(c.emblemaAlturaCm), er), 'y'));
  out.push(dimV(cx - rt - 50, y(c.alturaCm), base, br(c.alturaCm)));
  out.push(dimH(cx - rt, cx + rt, y(c.alturaCm) - 26, `Ø ${br(c.raioBocaCm * 2)}`));
  out.push(dimH(cx - rb, cx + rb, base + 50, `Ø ${br(c.raioBaseCm * 2)}`));
  out.push(dimH(cx - er, cx + er, y(c.emblemaAlturaCm) + er + 34, br(c.emblemaCm)));
  out.push(view(cx - rt, 880, 'Vista frontal'));
  // Corte: parede, café e fundo.
  const sx = 850;
  const w = c.paredeCm * k;
  out.push(
    path(
      `M${sx - rt} ${y(c.alturaCm)}L${sx - rb} ${y(0.4)}V${base}H${sx - rb + 34}V${base - 7}H${sx + rb - 34}V${base}H${sx + rb}V${y(0.4)}L${sx + rt} ${y(c.alturaCm)}H${sx + rt - w}L${sx + rb - w} ${y(1.5)}Q${sx + rb - w - 4} ${y(1)} ${sx + rb - w - 26} ${y(1)}H${sx - rb + w + 26}Q${sx - rb + w + 4} ${y(1)} ${sx - rb + w} ${y(1.5)}L${sx - rt + w} ${y(c.alturaCm)}Z`,
      'f',
    ),
  );
  out.push(line(sx - rt + w + 4, y(c.cafeCm), sx + rt - w - 4, y(c.cafeCm)));
  out.push(text(sx, y(c.cafeCm) + 28, 'café', 't', 'middle'));
  out.push(dimV(sx + rt + 46, y(c.cafeCm), base, br(c.cafeCm)));
  out.push(dimH(sx + rt - w, sx + rt, y(c.alturaCm) - 26, `parede ${br(c.paredeCm)}`));
  out.push(view(sx - rt, 880, 'Corte'));
  return sheet(1, c, out, c.camera);
}

function estudio(e) {
  const out = [];
  const k = 205;
  const cx = 560;
  const cy = 500;
  const zFront = 0.9;
  const spots = e.objetos.map(([id, name], i) => {
    const a = ((-e.abertura / 2 + (e.abertura * i) / (e.objetos.length - 1)) * Math.PI) / 180;
    const x = Math.sin(a) * e.raioArco;
    const depth = Math.cos(a) * e.raioArco - e.raioArco + zFront;
    return { id, name, x, depth, h: e.plinto.alturas[i % 2 ? 1 : 0] };
  });
  // Planta: a câmera embaixo, o fundo em cima.
  const camY = cy + 200;
  for (const s of spots) {
    const [px, py] = [cx + s.x * k, cy - s.depth * k];
    out.push(line(cx, camY, px, py, 'h2'));
    out.push(poly(hexagon(px, py, e.plinto.raio * k), 'f'));
    out.push(circle(px, py, (e.objeto / 2) * k * 0.62, 'y'));
    out.push(text(px, py + e.plinto.raio * k + 24, s.id, 't', 'middle'));
  }
  out.push(
    path(
      `M${cx - 500} ${cy - 90}Q${cx - 470} ${cy - 390} ${cx} ${cy - 400}T${cx + 500} ${cy - 90}`,
      's',
    ),
  );
  out.push(text(cx, cy - 412, 'fundo infinito', 't', 'middle'));
  out.push(
    poly(
      [
        [cx - 16, camY + 26],
        [cx + 16, camY + 26],
        [cx, camY],
      ],
      'y',
    ),
  );
  out.push(text(cx + 30, camY + 24, `câmera a ${br(e.camera.distancia)} m do alvo`));
  out.push(
    dimH(
      cx + spots[0].x * k,
      cx + spots.at(-1).x * k,
      cy - 130 + 190,
      `${br(spots.at(-1).x * 2)} entre os plintos das pontas`,
    ),
  );
  out.push(view(50, 130, 'Planta'));
  // Plinto em elevação.
  const px = 940;
  const base = 720;
  const pk = 260;
  for (const [i, h] of e.plinto.alturas.entries()) {
    out.push(
      rect(px - 60 + i * 0, base - h * pk, e.plinto.raio * 2 * pk, h * pk, i ? 'h2' : 'f', 4),
    );
  }
  out.push(
    dimH(px - 60, px - 60 + e.plinto.raio * 2 * pk, base + 44, `plinto ${br(e.plinto.raio * 2)}`),
  );
  out.push(dimV(px - 80, base - e.plinto.alturas[1] * pk, base, br(e.plinto.alturas[1])));
  let y = 800;
  for (const [, name, note] of e.objetos) {
    out.push(text(50, y, name, 'b'));
    out.push(text(290, y, wrap(note, 80)[0]));
    y += 0;
    y += 31;
  }
  const cam = e.camera;
  return sheet(
    2,
    e,
    out.filter(Boolean),
    `${cam.abertura}° vertical · ${br(cam.distancia)} m · inclinação ${br(cam.inclinacao)}°`,
  );
}

function maquete(m) {
  const out = [];
  // Corte de uma parede com porta e janela.
  const k = 88;
  const base = 420;
  const x0 = 110;
  out.push(rect(x0, base - m.peDireito * k, 8.2 * k, m.peDireito * k, 'f'));
  const door = x0 + 0.9 * k;
  out.push(rect(door, base - m.porta.altura * k, m.porta.largura * k, m.porta.altura * k));
  out.push(dimH(door, door + m.porta.largura * k, base + 36, br(m.porta.largura)));
  out.push(dimV(door - 14, base - m.porta.altura * k, base, br(m.porta.altura)));
  const win = x0 + 2.9 * k;
  const j = m.janela;
  out.push(rect(win, base - (j.peitoril + j.altura) * k, j.largura * k, j.altura * k));
  out.push(
    line(
      win + (j.largura * k) / 2,
      base - (j.peitoril + j.altura) * k,
      win + (j.largura * k) / 2,
      base - j.peitoril * k,
    ),
  );
  out.push(dimH(win, win + j.largura * k, base + 36, br(j.largura)));
  out.push(dimV(win - 14, base - j.peitoril * k, base, br(j.peitoril)));
  out.push(dimV(win - 14, base - (j.peitoril + j.altura) * k, base - j.peitoril * k, br(j.altura)));
  const rail = x0 + 5.4 * k;
  out.push(rect(rail, base - m.portaCorrer.altura * k, 2.2 * k, m.portaCorrer.altura * k));
  out.push(line(rail + 1.1 * k, base - m.portaCorrer.altura * k, rail + 1.1 * k, base));
  out.push(rect(rail - 10, base - m.guardaCorpo * k, 2.2 * k + 20, m.guardaCorpo * k, 'h2'));
  out.push(dimV(rail + 2.2 * k + 44, base - m.guardaCorpo * k, base, br(m.guardaCorpo)));
  out.push(dimV(x0 - 24, base - m.peDireito * k, base, br(m.peDireito)));
  out.push(text(rail, base + 36, 'porta de correr e guarda-corpo'));
  out.push(view(50, 130, 'Elevação das paredes: porta, janela e varanda'));
  // Móveis: planta de cada peça, na mesma escala.
  out.push(view(50, 520, 'Móveis modelados no Blender (largura × profundidade × altura)'));
  const s = 43;
  m.moveis.forEach(([id, w, d, h], i) => {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const x = 60 + col * 182;
    const y = 640 + row * 145;
    out.push(rect(x, y - d * s, w * s, d * s, 'f', 4));
    out.push(text(x, y + 20, id));
    out.push(text(x, y + 39, `${br(w)} × ${br(d)} × ${br(h)}`, 'c'));
  });
  return sheet(3, m, out, m.camera);
}

function predio(p) {
  const out = [];
  const k = 25;
  const base = 620;
  const total = p.pavimentos * p.peDireito;
  const v = p.varandas;
  // Fachada leste.
  const x0 = 110;
  const mid = x0 + (p.largura * k) / 2;
  out.push(
    rect(x0, base - (total + p.platibanda) * k, p.largura * k, (total + p.platibanda) * k, 'f'),
  );
  for (let f = 0; f < p.pavimentos; f++) {
    for (let i = 0; i < v.porAndar; i++) {
      const vx = mid + (i - (v.porAndar - 1) / 2) * v.eixo * k - (v.vao * k) / 2;
      const floor = base - f * p.peDireito * k - 0.3 * k;
      out.push(rect(vx, floor - v.altura * k, v.vao * k, v.altura * k));
      out.push(rect(vx, floor - v.guardaCorpo * k, v.vao * k, v.guardaCorpo * k, 's'));
      out.push(
        `<rect class="y" x="${n(vx)}" y="${n(floor - 3)}" width="${n(v.vao * k)}" height="4"/>`,
      );
    }
  }
  out.push(dimV(x0 - 24, base - total * k, base, `${total} (${p.pavimentos} × ${p.peDireito})`));
  out.push(dimH(x0, x0 + p.largura * k, base + 40, br(p.largura)));
  const first = mid - v.eixo * k - (v.vao * k) / 2;
  out.push(
    dimH(first, first + v.vao * k, base - (total + p.platibanda) * k - 14, `vão ${br(v.vao)}`),
  );
  out.push(view(50, 710, 'Fachada leste (mar)'));
  // Corte de uma varanda.
  const cxs = 450;
  const kk = 52;
  const by = 600;
  out.push(
    path(
      `M${cxs} ${by}H${cxs + 5 * kk}V${by - 0.3 * kk}H${cxs + 5 * kk - v.profundidade * kk}V${by - 0.3 * kk}H${cxs}Z`,
      'f',
    ),
  );
  out.push(
    path(
      `M${cxs} ${by - p.peDireito * kk}H${cxs + 5 * kk}V${by - p.peDireito * kk - 0.3 * kk}H${cxs}Z`,
      'f',
    ),
  );
  const edge = cxs + 5 * kk;
  const doorX = edge - v.profundidade * kk;
  out.push(line(doorX, by - 0.3 * kk, doorX, by - p.peDireito * kk));
  out.push(line(edge - 4, by - 0.3 * kk, edge - 4, by - (0.3 + v.guardaCorpo) * kk));
  out.push(
    `<rect class="y" x="${doorX}" y="${by - 0.3 * kk - 5}" width="${v.profundidade * kk}" height="5"/>`,
  );
  out.push(line(edge + 44, by - 4.6 * kk, doorX + 30, by - 0.3 * kk, 'h2'));
  out.push(circle(edge + 50, by - 4.7 * kk, 12, 'y'));
  out.push(text(edge + 26, by - 5.15 * kk, 'sol'));
  out.push(dimH(doorX, edge, by + 40, br(v.profundidade)));
  out.push(dimV(edge + 50, by - (0.3 + v.guardaCorpo) * kk, by - 0.3 * kk, br(v.guardaCorpo)));
  out.push(dimV(cxs - 14, by - p.peDireito * kk, by, br(p.peDireito)));
  out.push(text(cxs + 14, by - 1.4 * kk, 'sala'));
  out.push(view(cxs, 710, 'Corte da varanda'));
  // Implantação: norte à esquerda, mar embaixo.
  const s = 7.4;
  const ox = 950;
  const oy = 330;
  const at = (east, north) => [ox - north * s, oy + east * s];
  const plan = (east, north, de, dn, cls) => {
    const [px, py] = at(east - de / 2, north + dn / 2);
    return rect(px, py, dn * s, de * s, cls);
  };
  out.push(plan(0, 0, p.profundidade, p.largura, 'f'));
  out.push(
    plan(p.vizinho.centro[0], p.vizinho.centro[1], p.vizinho.largura, p.vizinho.profundidade, 'h2'),
  );
  out.push(
    plan(p.piscina.centro[0], p.piscina.centro[1], p.piscina.largura, p.piscina.comprimento, 's'),
  );
  for (const [e, nn] of p.coqueiros) out.push(circle(...at(e, nn), 2.4 * s));
  out.push(
    text(...at(0.8, 0), 'prédio', 't', 'middle'),
    text(...at(-9.4, 13), 'vizinho', 't', 'middle'),
  );
  out.push(text(...at(17.5, -3), 'piscina', 't', 'middle'));
  const [ce, , cn] = p.camera.posicao;
  const [camX, camY] = at(ce, cn);
  out.push(
    line(camX, camY, ...at(p.camera.alvo[0], p.camera.alvo[2]), 'h2'),
    circle(camX, camY, 9, 'y'),
  );
  out.push(text(camX - 16, camY + 6, 'câmera', 't', 'end'));
  out.push(view(850, 710, 'Implantação (norte à esquerda)'));
  out.push(
    text(
      50,
      800,
      'Fora do volume principal: platibanda, casa de máquinas, brises de madeira na lateral, janelas nas',
      't',
    ),
  );
  out.push(
    text(
      50,
      826,
      'fachadas norte e sul, térreo com deck e piscina, coqueiros com folhas modeladas e vizinho com janelas.',
      't',
    ),
  );
  const c = p.camera;
  return sheet(
    4,
    p,
    out,
    `${br(c.abertura)}° vertical · a ${br(Math.hypot(c.posicao[0] - c.alvo[0], c.posicao[1] - c.alvo[1], c.posicao[2] - c.alvo[2]), 0)} m do prédio, a sudeste, 20 m de altura`,
  );
}

const sheets = {
  'prancha-1-caneca': caneca(data.caneca),
  'prancha-2-estudio': estudio(data.estudio),
  'prancha-3-maquete': maquete(data.maquete),
  'prancha-4-predio': predio(data.predio),
};
for (const [name, svg] of Object.entries(sheets)) writeFileSync(resolve(DIR, `${name}.svg`), svg);
console.log(`Pranchas: ${Object.keys(sheets).join(', ')}`);
