// Gera a narrativa de lançamento de /lab/real-estate/ (#172): o panorama em SVG (praia, orla,
// prédio e varanda), os quadros de cada cena, os keyframes da câmera e a tabela de insolação.
// Uso: node creative/real-estate/ficha/lancamento.mjs > /tmp/lancamento.html
// O empreendimento é fictício. A tabela usa a mesma latitude, a mesma declinação e as mesmas
// medidas de varanda (vão de 2,7 m e 1,6 m de profundidade) do shader do estudo de luz.
export const LATITUDE = -8.42; // litoral sul de Pernambuco
export const DATES = [
  { id: 'jun', label: '21 de junho', declination: 23.44 },
  { id: 'equinocio', label: '20 de março e 22 de setembro', declination: 0 },
  { id: 'dez', label: '21 de dezembro', declination: -23.44 },
];
export const BALCONY = { opening: 2.7, depth: 1.6 };

const rad = Math.PI / 180;

/** Direção do sol (x leste, y para cima, z norte) na hora solar h. */
export function sunDirection(hour, declination, latitude = LATITUDE) {
  const H = (hour - 12) * 15 * rad;
  const d = declination * rad;
  const f = latitude * rad;
  return {
    x: -Math.cos(d) * Math.sin(H),
    y: Math.sin(d) * Math.sin(f) + Math.cos(d) * Math.cos(f) * Math.cos(H),
    z: Math.sin(d) * Math.cos(f) - Math.cos(d) * Math.sin(f) * Math.cos(H),
  };
}

const fmt = (h) => {
  const m = Math.round(h * 60);
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
};

/** Primeiro e último instante (em minutos) em que a condição vale, entre 4h e 20h. */
function window(test) {
  let first = null;
  let last = null;
  for (let m = 240; m <= 1200; m++) {
    if (test(m / 60)) {
      first ??= m / 60;
      last = m / 60;
    }
  }
  return [first, last];
}

export function sunTable() {
  return DATES.map((date) => {
    const up = (h) => sunDirection(h, date.declination).y > 0;
    const [rise, set] = window(up);
    // Na varanda leste, o sol cobre pelo menos metade do piso quando o ângulo de perfil
    // (altura projetada no plano perpendicular à fachada) deixa o vão iluminar 0,8 m.
    const half = window((h) => {
      const s = sunDirection(h, date.declination);
      if (s.y <= 0 || s.x <= 0) return false;
      return BALCONY.opening / (s.y / s.x) >= BALCONY.depth / 2;
    });
    const noon = sunDirection(12, date.declination);
    const altitude = Math.round(Math.asin(noon.y) / rad);
    const side = noon.z > 0 ? 'norte' : 'sul';
    return { ...date, rise, set, half, altitude, side };
  });
}

// ---------------------------------------------------------------- panorama (1600 × 300)
const GROUND = 230;
const B = { x: 420, top: 50, w: 280, floors: 6, cols: 3 };
const floorH = (GROUND - B.top) / B.floors;

function building() {
  // Uma varanda desenhada uma vez (vão, vidro, guarda-corpo e a luz da manhã no piso, que entra
  // pela esquerda como no estudo de luz) e repetida com <use> nos 6 pavimentos.
  const parts = [
    `<rect class="lw-bld" x="${B.x}" y="${B.top}" width="${B.w}" height="${GROUND - B.top}"/>`,
    `<rect class="lw-roof" x="${B.x - 6}" y="${B.top - 6}" width="${B.w + 12}" height="8"/>`,
    `<g id="lw-b"><rect class="lw-recess" y="6" width="72" height="22"/><path class="lw-sunlit" d="M0 28h46l-12-9H0z"/><rect class="lw-glass" x="8" y="9" width="56" height="12"/><path class="lw-rail" d="M0 19h72"/></g>`,
  ];
  for (let k = 0; k < B.floors; k++) {
    for (let c = 0; c < B.cols; c++) {
      if (k === 0 && c === 0) continue;
      parts.push(`<use href="#lw-b" x="${c * 90}" y="${k * floorH}"/>`);
    }
  }
  return `<g transform="translate(${B.x + 20} ${B.top})">${parts.slice(2).join('')}</g>`.replace(
    /^/,
    parts.slice(0, 2).join(''),
  );
}

function palm(x, h, lean) {
  const top = GROUND - h;
  const tx = x + lean;
  const fronds = [-60, -25, 15, 55, 95]
    .map((a) => {
      const ex = tx + Math.cos((a - 90) * rad) * 26;
      const ey = top + Math.sin((a - 90) * rad) * 14 + 12;
      return `M${tx} ${top}Q${(tx + ex) / 2} ${top - 10} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
    })
    .join('');
  return `<path class="lw-trunk" d="M${x} ${GROUND}Q${x + lean * 0.2} ${GROUND - h / 2} ${tx} ${top}"/><path class="lw-frond" d="${fronds}"/>`;
}

function waves() {
  const rows = [];
  for (let i = 0; i < 6; i++) {
    const y = 168 + i * 22;
    const x0 = 1230 - i * 8;
    let d = `M${x0} ${y}`;
    for (let x = x0; x < 1600; x += 40) d += `q10 -5 20 0t20 0`;
    rows.push(d);
  }
  return `<path class="lw-wave" d="${rows.join('')}"/>`;
}

export function world() {
  const houses = [
    [60, 70, 50],
    [140, 90, 70],
    [250, 80, 60],
    [330, 60, 40],
  ]
    .map(
      ([x, w, h]) =>
        `<rect class="lw-house" x="${x}" y="${GROUND - h}" width="${w}" height="${h}"/>`,
    )
    .join('');
  return [
    `<rect class="lw-sky" width="1600" height="300"/>`,
    `<circle class="lw-sun" cx="1450" cy="70" r="22"/>`,
    `<path class="lw-hill" d="M0 175Q160 140 330 170T700 165T1000 172L1000 ${GROUND}H0Z"/>`,
    houses,
    building(),
    `<path class="lw-sea" d="M1120 150H1600V300H1240Q1190 250 1120 236Z"/>`,
    `<path class="lw-sand" d="M960 ${GROUND}Q1060 226 1120 236Q1190 250 1240 300H960Z"/>`,
    `<ellipse class="lw-reef" cx="1330" cy="262" rx="70" ry="9"/><ellipse class="lw-reef" cx="1470" cy="240" rx="50" ry="6"/>`,
    waves(),
    `<path class="lw-land" d="M0 ${GROUND}H1000Q1016 262 990 300H0Z"/>`,
    `<rect class="lw-walk" x="700" y="${GROUND}" width="300" height="10"/>`,
    palm(760, 70, 6),
    palm(850, 84, -8),
    palm(940, 76, 10),
    palm(1050, 90, 14),
    `<path class="lw-route" d="M700 ${GROUND + 24}H1180"/>`,
    `<text class="lw-label" x="940" y="${GROUND + 50}" text-anchor="middle">300 m a pé</text>`,
  ].join('');
}

/** Quadro de cada cena: retângulo do mundo (x, y, largura) mostrado na janela 400 × 300. */
export const SCENES = [
  { id: 'praia', x: 1200, y: 0, w: 400 },
  { id: 'caminho', x: 740, y: 0, w: 400 },
  { id: 'predio', x: 360, y: 0, w: 400 },
  { id: 'varanda', x: 591, y: 48, w: 130 },
];

const cam = ({ x, y, w }) => {
  const s = 400 / w;
  return `transform: translate(${-(x * s).toFixed(1)}px, ${-(y * s).toFixed(1)}px) scale(${s.toFixed(3)});`;
};

export function keyframes() {
  const stops = [
    [0, 12],
    [30, 42],
    [60, 72],
    [90, 100],
  ];
  return `@keyframes launch-camera {\n${SCENES.map(
    (s, i) => `  ${stops[i][0]}%,\n  ${stops[i][1]}% {\n    ${cam(s)}\n  }`,
  ).join('\n')}\n}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('<!-- mundo -->');
  console.log(world());
  console.log('<!-- quadros -->');
  for (const s of SCENES)
    console.log(s.id, `viewBox="${s.x} ${s.y} ${s.w} ${(s.w * 0.75).toFixed(1)}"`);
  console.log('/* css */');
  console.log(keyframes());
  console.log('<!-- tabela -->');
  for (const r of sunTable()) {
    console.log(
      `<tr><th scope="row">${r.label}</th><td>${fmt(r.rise)} às 12h00</td><td>${fmt(r.half[0])} às ${fmt(r.half[1])}</td><td>12h00 às ${fmt(r.set)}</td><td>${r.altitude}°, ao ${r.side}</td></tr>`,
    );
  }
}
