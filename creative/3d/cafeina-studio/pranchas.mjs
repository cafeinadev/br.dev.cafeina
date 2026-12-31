// O papel usa Y positivo para baixo. No desenho a origem do estúdio fica na
// frente, à esquerda. A mesma transformação serve à planta e ao plano de corte.
import {
  circle,
  dim,
  esc,
  fmt,
  layer,
  line,
  mid,
  n,
  note,
  pin,
  poly,
  rect,
  repeat,
  sheet,
  text,
} from './desenho.mjs';

const axes = '+X direita     /     +Y fundo     /     +Z acima';
const xyz = (values) => values.map(fmt).join('  ·  ');
const xy = ([w, d]) => fmt(w) + ' × ' + fmt(d);
const planScale = 46;
const planX = 180;
const planY = 1034;

function floorGrid(w, d, scale, x, y) {
  return (
    repeat(Math.floor(w) + 1, (i) => line(x + i * scale, y, x + i * scale, y - d * scale, 'grid')) +
    repeat(Math.floor(d) + 1, (i) => line(x, y - i * scale, x + w * scale, y - i * scale, 'grid'))
  );
}
function zone(id, part, content) {
  return `<g id="${esc(id)}" data-material="${esc(part.material)}"><title>${esc(part.nome)}</title>${content}</g>`;
}

function stairPlan({ escada: e }, x, y, k) {
  const run = (e.espelhos - 1) * e.piso;
  const length = e.largura * k;
  return (
    rect(x, y, length, run * k, 'solid') +
    repeat(e.espelhos, (i) => line(x, y + i * e.piso * k, x + length, y + i * e.piso * k, 'thin')) +
    line(x + length / 2, y + 15, x + length / 2, y + run * k - 10, 'yellow') +
    poly(
      [
        [x + length / 2, y + 8],
        [x + length / 2 - 6, y + 21],
        [x + length / 2 + 6, y + 21],
      ],
      'filled',
    )
  );
}

// Abertura no plano XY. A linha central termina no alvo, as laterais no
// limite da envoltória. A prova de oclusões e lente pertence a CS04.
function overlays(spec, X, Y) {
  const lights = [],
    cones = [],
    marks = [];
  for (const [
    id,
    {
      posicao: [x, y],
    },
  ] of Object.entries(spec.luzes)) {
    const a = X(x),
      b = Y(y);
    lights.push(
      layer(id, [
        circle(a, b, 11, 'solid yellow'),
        line(a - 17, b, a + 17, b, 'yellow'),
        line(a, b - 17, a, b + 17, 'yellow'),
        text(a - 18, b - 15, id, 'label halo', 'end'),
      ]),
    );
  }
  for (const [
    id,
    {
      posicao: [x, y],
      alvo: [u, v],
      abertura,
    },
  ] of Object.entries(spec.cameras)) {
    const dir = Math.atan2(v - y, u - x),
      half = (abertura * Math.PI) / 360;
    const range = Math.hypot(spec.largura, spec.profundidade) / Math.cos(half);
    const ray = (angle) => [X(x + Math.cos(angle) * range), Y(y + Math.sin(angle) * range)];
    cones.push(
      layer('cone-' + id, [
        poly([[X(x), Y(y)], ray(dir - half), ray(dir + half)], 'cone'),
        line(X(x), Y(y), X(u), Y(v), 'cut'),
      ]),
    );
    marks.push(circle(X(u), Y(v), 6, 'solid yellow'), pin(X(x), Y(y), id));
  }
  return [
    `<defs><clipPath id="limite"><rect x="${X(0)}" y="${Y(spec.profundidade)}" width="${n(X(spec.largura) - X(0))}" height="${n(Y(0) - Y(spec.profundidade))}"/></clipPath></defs>`,
    layer('cameras', ['<g clip-path="url(#limite)">', ...cones, '</g>', ...marks]),
    layer('luzes', lights),
  ];
}

function floor(s, map = false) {
  const {
    largura: w,
    profundidade: d,
    janela: j,
    entrada: door,
    mezanino: m,
    braco: arm,
    apresentador: host,
  } = s;
  const k = planScale,
    X = (x) => planX + x * k,
    Y = (y) => planY - y * k;
  const deck = d - m.profundidade;
  const shell = [
    floorGrid(w, d, k, X(0), Y(0)),
    line(X(0), Y(0), X(0), Y(d), 'wall'),
    line(X(0), Y(d), X(w), Y(d), 'wall'),
    line(X(w), Y(d), X(w), Y(0), 'wall'),
    line(X(0), Y(0), X(door.x), Y(0), 'wall'),
    line(X(door.x + door.largura), Y(0), X(w), Y(0), 'wall'),
    line(X(0), Y(j.y), X(0), Y(j.y + j.largura), 'yellow'),
    line(X(0) + 6, Y(j.y), X(0) + 6, Y(j.y + j.largura), 'yellow'),
    line(X(0), Y(deck), X(s.escada.x), Y(deck), 'dash'),
    stairPlan(s, X(s.escada.x), Y(deck), k),
    layer(
      'pilares',
      s.pilares.map(([x, y]) =>
        rect(
          X(x - s.secaoPilar / 2),
          Y(y + s.secaoPilar / 2),
          s.secaoPilar * k,
          s.secaoPilar * k,
          'hatch',
        ),
      ),
    ),
  ];
  const objects = [],
    labels = [],
    info = [];
  let row = 0;
  for (const [id, p] of Object.entries(s.pecas)) {
    const {
      posicao: [x, y, z],
      dimensoes: [a, b],
    } = p;
    if (z !== 0) continue;
    objects.push(
      zone(id, p, rect(X(x), Y(y + b), a * k, b * k, id === 'jardim' ? 'glass' : 'solid')),
    );
    if (!map) {
      const tag = String(++row).padStart(2, '0');
      labels.push(mid(X(x + a / 2), Y(y + b / 2) + 6, tag, 'label halo'));
      info.push(
        text(900, 246 + row * 94, tag + '    /    ' + p.nome, 'h'),
        text(1528, 246 + row * 94, id, 'measure', 'end'),
        text(
          900,
          279 + row * 94,
          xy(p.dimensoes) + ' m     ·     ' + s.materiais[p.material],
          'sub',
        ),
      );
    }
  }
  const [bx, by] = arm.base,
    [tx, ty] = arm.peca;
  objects.push(
    circle(X(bx), Y(by), arm.raio * k, 'dash'),
    circle(X(bx), Y(by), 8, 'filled'),
    circle(X(tx), Y(ty), 6, 'yellow'),
    circle(X(host.posicao[0]), Y(host.posicao[1]), (k * host.diametro) / 2, 'solid'),
  );
  const parts = [
    layer('arquitetura', shell),
    layer('mobiliario', objects),
    layer('cotas', [
      dim(X(0), Y(d) - 27, w * k, w),
      dim(X(0) - 46, Y(0), d * k, d, true),
      dim(X(door.x), Y(0) + 43, door.largura * k, door.largura),
      text(X(0), Y(0) + 37, 'O   (0, 0)', 'sub'),
    ]),
  ];
  if (!map) {
    parts.push(
      layer('cortes', [
        line(X(bx), Y(d) - 12, X(bx), Y(0) + 12, 'cut'),
        line(X(0) - 12, Y(by), X(w) + 12, Y(by), 'cut'),
        mid(X(bx), Y(d) - 6, 'A', 'measure halo'),
        mid(X(bx), Y(0) + 20, 'A', 'measure halo'),
        mid(X(0) - 18, Y(by) + 6, 'B', 'measure halo'),
        mid(X(w) + 24, Y(by) + 6, 'B', 'measure halo'),
        ...labels,
        mid(X(w / 2), Y(deck) - 14, 'Mezanino em projeção', 'sub halo'),
      ]),
    );
    parts.push(
      note(
        900,
        200,
        'PISO    /    ±0,00',
        xy([w, d]) + ' m    ·    ' + fmt(w * d) + ' m²',
        'Janela à esquerda. Pilares hachurados de ' + fmt(s.secaoPilar) + ' m de lado.',
      ),
      ...info,
      note(
        900,
        835,
        'CORTES    /    PRANCHA 04',
        'A–A    X = ' + fmt(bx) + ' m     ·     B–B    Y = ' + fmt(by) + ' m',
        'Círculo tracejado    /    raio do braço de ' + fmt(arm.raio) + ' m.',
      ),
      note(
        900,
        986,
        'ACESSO AO MEZANINO',
        'Escada de ' + fmt(s.escada.largura) + ' m de largura. A seta indica a subida.',
        'O círculo diante da bancada marca o apresentador.',
      ),
    );
  } else {
    parts.push(
      ...overlays(s, X, Y),
      text(900, 201, 'CÂMERAS    /    ABERTURA HORIZONTAL', 'kicker'),
    );
    Object.entries(s.cameras).forEach(([id, c], i) => {
      const y = 254 + 131 * i;
      parts.push(
        text(900, y, id + '    /    ' + c.nome, 'h'),
        text(1530, y, c.formato + '     ·     ' + c.abertura + '°', 'measure', 'end'),
        text(900, y + 34, 'Origem     ' + xyz(c.posicao), 'sub'),
        text(900, y + 64, 'Alvo          ' + xyz(c.alvo), 'sub'),
      );
    });
    parts.push(text(900, 651, 'LUZES    /    CENTROS EM X, Y, Z', 'kicker'));
    Object.entries(s.luzes).forEach(([id, l], i) =>
      parts.push(
        text(900, 699 + i * 46, id + '    ' + l.nome),
        text(1530, 699 + i * 46, xyz(l.posicao), 'sub', 'end'),
      ),
    );
    parts.push(
      note(
        900,
        936,
        'REVISÃO    /    CS04',
        'Cruzes indicam luzes. Os círculos vazios marcam alvos.',
        'Em C, a garra e o cabo ficam dentro do quadro.',
        'O jardim aparece à direita da peça. Sensor horizontal de ' + s.sensorHorizontalMm + ' mm.',
      ),
    );
  }
  return sheet(
    map ? '08' : '01',
    map ? 'Câmeras e iluminação' : 'Planta do térreo',
    map
      ? 'Cones A, B e C sobre o mobiliário, com quatro pontos de luz.'
      : 'Janela à esquerda, café à frente e robótica entre o café e a estação.',
    k,
    axes,
    parts,
    'CS04     ·     0.3',
  );
}

function mezzanine(s) {
  const { largura: w, mezanino: m, escada: e, portaAudio: door } = s;
  const k = 72,
    d = m.profundidade,
    front = s.profundidade - d;
  const X = (x) => 116 + x * k,
    Y = (y) => 720 - (y - front) * k;
  const rooms = [],
    info = [];
  for (const [id, p] of Object.entries(s.pecas)) {
    const {
      posicao: [x, y, z],
      dimensoes: [a, b],
    } = p;
    if (z === 0) continue;
    rooms.push(
      zone(
        id,
        p,
        rect(X(x), Y(y + b), a * k, b * k, id === 'audio' ? 'glass' : 'dash') +
          mid(X(x + a / 2), Y(y + b / 2) - 10, p.nome, 'label halo') +
          mid(X(x + a / 2), Y(y + b / 2) + 23, fmt(a * b) + ' m²', 'sub halo'),
      ),
    );
    info.push(
      note(
        1060,
        222 + info.length * 142,
        p.nome.toUpperCase() + '    /    ' + id,
        xy([a, b]) + ' m',
        s.materiais[p.material],
      ),
    );
  }
  const yDoor = Y(s.pecas.audio.posicao[1]);
  return sheet(
    '02',
    'Planta do mezanino',
    'Edição, áudio e biblioteca ligados por uma faixa livre até a escada.',
    k,
    axes,
    [
      layer('mezanino', [
        floorGrid(w, d, k, X(0), Y(front)),
        ...rooms,
        rect(X(door.x), yDoor - 3, k * door.largura, 6, 'paper'),
        line(X(0), Y(s.profundidade), X(w), Y(s.profundidade), 'wall'),
        line(X(0), Y(front), X(0), Y(s.profundidade), 'wall'),
        line(X(w), Y(front), X(w), Y(s.profundidade), 'wall'),
        line(X(0), Y(front), X(e.x), Y(front), 'yellow'),
        line(X(e.x + e.largura), Y(front), X(w), Y(front), 'yellow'),
        rect(X(e.x), Y(front + e.largura), e.largura * k, e.largura * k, 'dash'),
        mid(
          X(w * 0.42),
          Y((s.pecas.audio.posicao[1] + front) / 2),
          'Circulação     /     ' + fmt(s.pecas.audio.posicao[1] - front) + ' m livres',
          'label halo',
        ),
      ]),
      layer('cotas', [
        dim(X(0), Y(s.profundidade) - 42, w * k, w),
        dim(X(0) - 26, Y(front), d * k, d, true),
        dim(X(e.x), Y(front) + 47, e.largura * k, e.largura),
      ]),
      ...info,
      note(
        1060,
        650,
        'CIRCULAÇÃO',
        'Porta de áudio    ' + xy([door.largura, door.altura]) + ' m',
        'Patamar    ' + xy([e.largura, e.largura]) + ' m',
      ),
      note(
        116,
        859,
        'NÍVEL    /    +' + fmt(m.nivel),
        'Laje de ' + fmt(w * d) + ' m² com espessura de ' + fmt(m.espessura) + ' m.',
        'A linha amarela marca o guarda-corpo de ' + fmt(m.guarda) + ' m.',
      ),
      note(
        880,
        859,
        'ESCADA    /    SUBIDA EM +Y',
        e.espelhos +
          ' espelhos de ' +
          fmt(m.nivel / e.espelhos) +
          ' m e ' +
          (e.espelhos - 1) +
          ' pisos de ' +
          fmt(e.piso) +
          ' m.',
        'A chegada ocupa a faixa livre junto à borda da laje.',
      ),
    ],
  );
}

function roof(s) {
  const { largura: w, profundidade: d, altura: h, mezanino: m, acabamentos: a } = s;
  const k = planScale,
    x = planX,
    y = planY - d * k;
  return sheet(
    '03',
    'Planta de cobertura',
    'O plano superior cobre todo o estúdio. A linha tracejada marca o limite do mezanino inferior.',
    k,
    axes,
    [
      layer('cobertura', [
        rect(x, y, k * w, k * d, 'glass'),
        floorGrid(w, d, k, x, planY),
        line(x, y + m.profundidade * k, x + w * k, y + m.profundidade * k, 'dash'),
        mid(x + (k * w) / 2, y + (m.profundidade * k) / 2, 'Sobre o mezanino', 'label halo'),
        mid(x + (k * w) / 2, y + ((d + m.profundidade) * k) / 2, 'Vão principal', 'label halo'),
      ]),
      layer('cotas', [
        dim(x, y - 27, w * k, w),
        dim(x - 46, planY, d * k, d, true),
        dim(x + w * k + 46, y + m.profundidade * k, m.profundidade * k, m.profundidade, true),
        dim(x + w * k + 46, planY, (d - m.profundidade) * k, d - m.profundidade, true),
      ]),
      text(900, 221, 'NÍVEL SUPERIOR', 'kicker'),
      text(900, 304, '+' + fmt(h) + ' m', 'title'),
      note(
        900,
        405,
        'PROJEÇÃO HORIZONTAL',
        xy([w, d]) + ' m    ·    ' + fmt(w * d) + ' m²',
        'A malha de referência tem passo de 1 m.',
      ),
      note(
        900,
        568,
        'RELAÇÃO COM A LAJE',
        'O tracejado projeta a borda do mezanino.',
        'Altura sobre o piso superior    ' + fmt(h - m.nivel) + ' m.',
        'Pé-direito livre sob a laje    ' + fmt(m.nivel - m.espessura) + ' m.',
      ),
      note(
        900,
        769,
        'FORRO    /    ' + s.materiais[a.forro].toUpperCase(),
        'Plano contínuo para o controle de luz do piloto.',
        'A planta indica o limite do volume cenográfico.',
        'Não especifica estrutura, inclinação ou drenagem.',
      ),
    ],
  );
}

function screens(panel, X, Z, k) {
  const { largura: w, altura: h, colunas: c, linhas: r, junta: g } = panel;
  const x = panel.x - (c * w + (c - 1) * g) / 2,
    z = panel.z - (r * h + (r - 1) * g) / 2;
  return layer('painel', [
    repeat(c, (i) =>
      repeat(r, (j) => rect(X(x + i * (w + g)), Z(z + j * (h + g) + h), w * k, h * k, 'filled')),
    ),
  ]);
}

function windowSide(s, X, Z, k, reverse = false) {
  const { y, largura, peitoril, altura } = s.janela;
  const x = reverse ? s.profundidade - y - largura : y;
  return rect(X(x), Z(peitoril + altura), largura * k, altura * k, 'glass yellow');
}

// Projeta os 20 espelhos e 19 pisos a partir da chegada no mezanino.
// Nas fachadas o tracejado é uma referência interna oculta.
function sideStair(s, X, Z, reverse, hidden) {
  const { escada: e, mezanino: m } = s;
  const start = s.profundidade - m.profundidade - (e.espelhos - 1) * e.piso;
  const t = (i) => X(reverse ? s.profundidade - start - i * e.piso : start + i * e.piso);
  const z = (i) => Z((m.nivel * i) / e.espelhos);
  return repeat(
    e.espelhos,
    (i) =>
      line(t(i), z(i), t(i), z(i + 1), hidden ? 'dash' : '') +
      (i ? line(t(i - 1), z(i), t(i), z(i), hidden ? 'dash' : '') : ''),
  );
}

// Olhando para o fundo, +X fica à direita. Olhando para o rio, +Y fica à direita.
function elevations(s, external) {
  const {
    largura: w,
    altura: h,
    profundidade: d,
    entrada: entry,
    mezanino: m,
    portaAudio: j,
    pecas: p,
  } = s;
  const k = 36;
  function face(id, title, caption, x, y, side, back) {
    const span = side ? d : w;
    const X = (a) => x + a * k,
      Z = (a) => y - a * k;
    const out = [
      text(x, y - h * k - 35, title, 'h'),
      rect(x, Z(h), span * k, h * k),
      dim(x - 25, y, h * k, h, true),
      dim(x, y + 42, span * k, span),
      text(x, y + 82, caption, 'sub'),
    ];
    if (side) {
      if (!back) out.push(windowSide(s, X, Z, k, external));
      if (back) out.push(sideStair(s, X, Z, !external, external));
      const end = back !== external ? 0 : d - m.profundidade;
      out.push(
        rect(X(end), Z(m.nivel), m.profundidade * k, m.espessura * k, external ? 'dash' : 'hatch'),
      );
    } else if (!back) {
      const a = external ? entry.x : w - entry.x - entry.largura;
      out.push(rect(X(a), Z(entry.altura), entry.largura * k, entry.altura * k, 'yellow'));
    } else if (!external) {
      out.push(rect(x, Z(m.nivel), span * k, m.espessura * k, 'hatch'), screens(s.painel, X, Z, k));
      const [u, , v] = p.audio.posicao;
      out.push(
        rect(X(u), Z(h), p.audio.dimensoes[0] * k, (h - v) * k, 'glass'),
        rect(X(j.x), Z(v + j.altura), j.largura * k, j.altura * k, 'solid'),
      );
      const [a, , b] = p.jardim.dimensoes;
      out.push(rect(X(p.jardim.posicao[0]), Z(b), a * k, b * k, 'glass'));
    } else {
      out.push(line(x, Z(m.nivel), X(w), Z(m.nivel), 'dash'));
    }
    return layer(id, out);
  }
  const jn = s.janela;
  return sheet(
    external ? '06' : '05',
    external ? 'Fachadas' : 'Elevações internas',
    external
      ? 'Quatro faces externas. O tracejado marca elementos internos ocultos.'
      : 'Elevações da entrada, da oficina e das duas laterais, sem mobiliário solto.',
    k,
    external
      ? 'Tracejado    /    projeções internas ocultas'
      : 'Vistas das paredes    /    +Z acima',
    [
      face(
        'frente',
        external ? '01    Entrada   ·   vista +Y' : '01    Entrada   ·   vista −Y',
        'Vão de ' + xy([entry.largura, entry.altura]) + ' m',
        182,
        493,
        false,
        false,
      ),
      face(
        'fundo',
        external ? '02    Fundo   ·   vista −Y' : '02    Oficina   ·   vista +Y',
        external
          ? 'Nível do mezanino    +' + fmt(m.nivel) + ' m'
          : 'Painel    ' +
              s.painel.colunas +
              ' × ' +
              s.painel.linhas +
              ' telas    /    porta de áudio no piso superior',
        994,
        493,
        false,
        true,
      ),
      face(
        'rio',
        external ? '03    Rio   ·   vista +X' : '03    Janela   ·   vista −X',
        'Vidro    ' +
          xy([jn.largura, jn.altura]) +
          ' m     /     peitoril    ' +
          fmt(jn.peitoril) +
          ' m',
        126,
        975,
        true,
        false,
      ),
      face(
        'lateral',
        external ? '04    Lateral   ·   vista −X' : '04    Escada   ·   vista +X',
        external
          ? 'Fechamento cego    /    escada atrás da parede'
          : 'Subida pela direita    /    ' + s.escada.espelhos + ' espelhos',
        874,
        975,
        true,
        true,
      ),
    ],
  );
}

function sections(s) {
  const {
    largura: w,
    profundidade: d,
    altura: h,
    mezanino: m,
    escada: e,
    braco: { base },
    pecas: p,
  } = s;
  const k = planScale;
  function cut(across, y) {
    const axis = across ? 0 : 1,
      offset = base[1 - axis],
      span = across ? w : d;
    const X = (a) => 124 + k * a,
      Z = (a) => y - k * a;
    const left = across ? 0 : d - m.profundidade;
    const out = [
      rect(X(0), Z(h), span * k, h * k),
      dim(X(0), y + 44, span * k, span),
      dim(X(0) - 25, y, h * k, h, true),
    ];
    if (across) {
      out.push(
        screens(s.painel, X, Z, k),
        line(X(0), Z(m.nivel + m.guarda), X(e.x), Z(m.nivel + m.guarda), 'yellow'),
      );
      const i = Math.floor((offset - (d - m.profundidade)) / e.piso) + e.espelhos;
      if (i > 0 && i < e.espelhos)
        out.push(
          line(
            X(e.x),
            Z((i * m.nivel) / e.espelhos),
            X(e.x + e.largura),
            Z((i * m.nivel) / e.espelhos),
            'wall',
          ),
        );
    } else {
      out.push(
        windowSide(s, X, Z, k),
        line(X(left), Z(m.nivel + m.guarda), X(left), Z(m.nivel), 'yellow'),
      );
    }
    out.push(
      rect(X(left), Z(m.nivel), (span - left) * k, m.espessura * k, across ? 'solid' : 'hatch'),
    );
    for (const [index, center] of s.pilares.entries()) {
      // Os dois cortes olham para o fundo (+Y) e para a janela (−X).
      if (across ? center[1] < offset : center[0] > offset) continue;
      const height = index === 0 ? h : m.nivel - m.espessura;
      out.push(
        rect(X(center[axis] - s.secaoPilar / 2), Z(height), s.secaoPilar * k, height * k, 'solid'),
      );
    }
    for (const [id, part] of Object.entries(p)) {
      const { posicao: pos, dimensoes: size } = part;
      if (pos[2] !== 0 || offset < pos[1 - axis] || offset > pos[1 - axis] + size[1 - axis])
        continue;
      out.push(
        zone(
          (across ? 'bb-' : 'aa-') + id,
          part,
          rect(X(pos[axis]), Z(size[2]), k * size[axis], k * size[2], 'solid') +
            mid(
              X(pos[axis] + size[axis] / 2),
              across ? Z(size[2] / 2) + 6 : Z(size[2]) - 13,
              part.nome,
              'label halo',
            ),
        ),
      );
    }
    out.push(circle(X(base[axis]), Z(p.robotica.dimensoes[2]), 5, 'filled'));
    return layer(across ? 'corte-bb' : 'corte-aa', out);
  }
  return sheet(
    '04',
    'Cortes ortogonais',
    'Dois planos verticais passam pela base do braço. O ponto amarelo indica a fixação.',
    k,
    'Ponto amarelo    /    base do braço     ·     +Z acima',
    [
      cut(false, 530),
      cut(true, 1015),
      note(
        1040,
        220,
        'A–A    /    LONGITUDINAL',
        'X = ' + fmt(base[0]) + ' m    ·    vista para −X',
        'Café, oficina e mesa de desenvolvimento.',
        'Janela na parede à esquerda de quem entra.',
      ),
      note(
        1040,
        405,
        'NÍVEIS',
        'Cobertura    +' + fmt(h) + ' m',
        'Guarda-corpo    +' + fmt(m.nivel + m.guarda) + ' m',
        'Piso superior    +' + fmt(m.nivel) + ' m',
        'Sob a laje    +' + fmt(m.nivel - m.espessura) + ' m',
      ),
      note(
        843,
        735,
        'B–B    /    TRANSVERSAL',
        'Y = ' + fmt(base[1]) + ' m    ·    vista para +Y',
        'O corte atravessa a mesa e a escada à direita.',
        'O painel e a laje aparecem em projeção.',
      ),
      note(
        843,
        925,
        'BANCADAS',
        'Café    ' + xy(p.cafe.dimensoes) + ' m    ·    tampo a ' + fmt(p.cafe.dimensoes[2]) + ' m',
        'Oficina    ' +
          xy(p.robotica.dimensoes) +
          ' m    ·    tampo a ' +
          fmt(p.robotica.dimensoes[2]) +
          ' m',
      ),
    ],
    'CS04     ·     0.3',
  );
}

// Isometria com os dois eixos horizontais a 30°. Só a separação gráfica em Z
// é artificial. As legendas indicam os níveis reais da cena.
function exploded(s) {
  const { largura: w, profundidade: d, altura: h, mezanino: m, escada: e } = s;
  const k = 25,
    deck = 7.8,
    roofZ = 21.25,
    front = d - m.profundidade;
  const point = (x, y, z) => [
    120 + (x + y) * k * Math.cos(Math.PI / 6),
    935 + ((x - y) / 2 - z) * k,
  ];
  const edge = (a, b, cls) => line(...point(...a), ...point(...b), cls);
  const face = (x, y, z, a, b, c) =>
    poly([point(x, y, z), point(x + a, y, z), point(x + a, y + b, z), point(x, y + b, z)], c);
  const box = (x, y, z, a, b, height) =>
    [
      poly(
        [point(x, y, z), point(x + a, y, z), point(x + a, y, z + height), point(x, y, z + height)],
        'solid',
      ),
      poly(
        [
          point(x + a, y, z),
          point(x + a, y + b, z),
          point(x + a, y + b, z + height),
          point(x + a, y, z + height),
        ],
        'solid',
      ),
      face(x, y, z + height, a, b, 'solid'),
    ].join('');
  const lower = [face(0, 0, 0, w, d, 'solid')],
    upper = [box(0, front, deck - m.espessura, w, m.profundidade, m.espessura)];
  for (const [id, p] of Object.entries(s.pecas)) {
    const [x, y, z] = p.posicao,
      [a, b, t] = p.dimensoes;
    if (z === 0) lower.push(zone(id, p, box(x, y, z, a, b, t)));
    else upper.push(zone(id, p, face(x, y, deck, a, b, id === 'audio' ? 'glass' : 'dash')));
  }
  const flight = (e.espelhos - 1) * e.piso;
  lower.push(
    repeat(e.espelhos - 1, (i) =>
      face(
        e.x,
        front - flight + i * e.piso,
        ((i + 1) * m.nivel) / e.espelhos,
        e.largura,
        e.piso,
        'solid',
      ),
    ),
  );
  upper.push(
    edge([0, front, deck], [0, front, deck + m.guarda], 'yellow'),
    edge([0, front, deck + m.guarda], [e.x, front, deck + m.guarda], 'yellow'),
    edge([e.x, front, deck + m.guarda], [e.x, front, deck], 'yellow'),
  );
  const top = [face(0, 0, roofZ, w, d, 'solid'), face(0, 0, roofZ, w, d, 'glass')];
  const guides = [];
  for (const x of [0, w]) {
    for (const y of [0, d, front]) guides.push(edge([x, y, 0], [x, y, roofZ], 'dash'));
  }
  const labels = [];
  for (const [i, z] of [roofZ, deck, 0].entries()) {
    const [a, b] = point(w, d, z);
    labels.push(
      line(a, b, 913, b, 'dim'),
      circle(a, b, 5, 'filled'),
      note(
        944,
        b + 6,
        ['03    /    COBERTURA', '02    /    MEZANINO', '01    /    TÉRREO'][i],
        [
          '+' + fmt(h) + ' m     ·     ' + fmt(w * d) + ' m²',
          '+' + fmt(m.nivel) + ' m     ·     ' + fmt(w * m.profundidade) + ' m²',
          '±0,00 m     ·     ' + fmt(w * d) + ' m²',
        ][i],
        [
          'Limite superior do volume.',
          'Edição, sala de áudio e biblioteca.',
          'Café, robótica e desenvolvimento.',
        ][i],
      ),
    );
  }
  const origin = [0, 0, 0];
  const axes = [
    [3, 0, 0],
    [0, 3, 0],
    [0, 0, 3],
  ].map((tip, i) => {
    const [x, y] = point(...tip);
    return (
      edge(origin, tip, 'yellow') +
      text(
        i === 2 ? x - 10 : x + 8,
        y + 5,
        ['+X', '+Y', '+Z'][i],
        'measure halo',
        i === 2 ? 'end' : 'start',
      )
    );
  });
  return sheet(
    '07',
    'Axonometria explodida',
    'Planos da cobertura, do mezanino e do térreo vistos da frente direita. O tracejado liga pontos homólogos.',
    0,
    'Linhas tracejadas    /    alinhamento entre planos',
    [
      layer('alinhamento', guides),
      layer('terreo', [...lower, ...axes]),
      layer('mezanino', upper),
      layer('cobertura', top),
      ...labels,
      note(
        944,
        994,
        'ÁREA CENOGRÁFICA    /    ' + fmt(w * (m.profundidade + d)) + ' m²',
        'Os volumes indicam a ocupação das peças.',
        'A cobertura não entra na soma dos pisos.',
      ),
    ],
  );
}

export function studioSheets(spec) {
  if (spec.unidade !== 'm') throw new Error('Cafeína Studio exige medidas em metros.');
  return {
    '01-terreo': floor(spec),
    '02-mezanino': mezzanine(spec),
    '03-cobertura': roof(spec),
    '04-cortes': sections(spec),
    '05-elevacoes': elevations(spec, false),
    '06-fachadas': elevations(spec, true),
    '07-axonometria': exploded(spec),
    '08-cameras': floor(spec, true),
  };
}
