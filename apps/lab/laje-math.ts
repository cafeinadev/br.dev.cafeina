/**
 * Contas da laje pré-moldada de /lab/laje/: onde fica cada peça e quanto material vai. A cena 3D e a
 * lista de materiais usam este mesmo arquivo, com as medidas do bloco `laje` do blueprint, então o
 * que a pessoa conta na tela é o que a lista diz. É uma estimativa de compra: não dimensiona nada.
 */
export type Filling = 'ceramica' | 'eps';

interface FillingSpec {
  largura: number;
  encaixe: number;
  comprimento: number;
  chanfro: number;
  escoras: number;
}

/** Bloco `laje` de creative/3d/blueprint.json, em centímetros. */
export interface SlabSpec {
  capa: number;
  vigota: { largura: number; base: number; apoio: number; passo: number };
  alturas: { total: number; enchimento: number; trelica: number }[];
  enchimentos: Record<Filling, FillingSpec>;
  nervura: number;
  parede: { largura: number };
  limites: { vao: number[]; largura: number[] };
}

/** Escolhas da pessoa: vão e largura em metros, altura total em centímetros. */
export interface SlabInput {
  span: number;
  width: number;
  height: number;
  filling: Filling;
}

export interface Row {
  x: number;
  /** Largura em relação à peça inteira: as fileiras das bordas são cortadas para caber. */
  scale: number;
}

export interface Piece {
  z: number;
  length: number;
}

/** Tudo em metros. x corre na largura, z no vão, e y = 0 é o topo da parede. */
export interface SlabPlan extends SlabInput {
  total: number;
  fillHeight: number;
  truss: number;
  wall: number;
  joists: { x: number[]; length: number };
  rows: Row[];
  /** Peças de uma fileira, do fundo para a frente. */
  pieces: Piece[];
  pieceLength: number;
  /** Centro de cada nervura transversal e de cada linha de escoras, no vão. */
  ribs: number[];
  props: number[];
  /** Quantidade de pontaletes por linha de escoramento, ao longo da largura. */
  propsPerLine: number;
}

const CM = 0.01;
const ceil = (value: number) => Math.ceil(value - 1e-6);
export const WASTE = 0.05;

export function planSlab(spec: SlabSpec, input: SlabInput): SlabPlan {
  const { span, width, filling } = input;
  const size = spec.alturas.find(({ total }) => total === input.height) ?? spec.alturas[0]!;
  const fill = spec.enchimentos[filling];
  const joist = spec.vigota.largura * CM;
  const block = fill.largura * CM;
  const pitch = block + joist;
  // As fileiras das bordas nunca passam da largura de uma peça.
  const count = Math.max(1, ceil((width - block) / pitch));
  const first = (-(count - 1) * pitch) / 2;
  const side = (width - (count - 1) * pitch - joist) / 2;
  const rows: Row[] = [{ x: (side - width) / 2, scale: side / block }];
  for (let i = 0; i < count - 1; i++) rows.push({ x: first + (i + 0.5) * pitch, scale: 1 });
  rows.push({ x: (width - side) / 2, scale: side / block });

  // Nervura de travamento quando o vão passa de 4 m.
  const rib = spec.nervura * CM;
  const ribCount = span > 6 + 1e-6 ? 2 : span > 4 + 1e-6 ? 1 : 0;
  const run = (span - ribCount * rib) / (ribCount + 1);
  const ribs: number[] = [];
  const pieces: Piece[] = [];
  const pieceLength = fill.comprimento * CM;
  for (let s = 0; s <= ribCount; s++) {
    const start = -span / 2 + s * (run + rib);
    for (let j = 0; j < ceil(run / pieceLength); j++) {
      const length = Math.min(pieceLength, run - j * pieceLength);
      pieces.push({ z: start + j * pieceLength + length / 2, length });
    }
    if (s < ribCount) ribs.push(start + run + rib / 2);
  }

  const lines = ceil(span / (fill.escoras * CM)) - 1;
  return {
    ...input,
    height: size.total,
    total: size.total * CM,
    fillHeight: size.enchimento * CM,
    truss: size.trelica,
    wall: spec.parede.largura * CM,
    joists: {
      x: Array.from({ length: count }, (_, i) => first + i * pitch),
      length: span + 2 * spec.vigota.apoio * CM,
    },
    rows,
    pieces,
    pieceLength,
    ribs,
    props: Array.from({ length: lines }, (_, i) => (span * (i + 1)) / (lines + 1) - span / 2),
    propsPerLine: Math.max(2, Math.ceil(width / 1.2)),
  };
}

/** Área do enchimento no corte, com os dentes que assentam na vigota e os chanfros de cima. */
function fillArea(spec: SlabSpec, plan: SlabPlan): number {
  const { largura, encaixe, chanfro } = spec.enchimentos[plan.filling];
  const base = spec.vigota.base * CM;
  const upper = (largura + 2 * encaixe) * CM * (plan.fillHeight - base);
  return largura * CM * base + upper - (chanfro * CM) ** 2;
}

/** Concreto lançado na obra por metro quadrado de laje corrida, longe das paredes. */
export function concretePerArea(spec: SlabSpec, plan: SlabPlan): number {
  const pitch = (spec.enchimentos[plan.filling].largura + spec.vigota.largura) * CM;
  const joist = spec.vigota.largura * spec.vigota.base * CM * CM;
  return (pitch * plan.total - joist - fillArea(spec, plan)) / pitch;
}

export interface Estimate {
  joists: number;
  joistLength: number;
  joistMeters: number;
  pieces: number;
  /** Tela de aço, em m², até a face de fora das paredes. */
  mesh: number;
  /** Concreto lançado na obra, em m³, com a faixa sobre as paredes e a sobra. */
  concrete: number;
  propLines: number;
  propsPerLine: number;
  props: number;
  guideMeters: number;
  ribBoards: number;
  ribBoardMeters: number;
  edgePieces: number;
  area: number;
}

export function estimateSlab(spec: SlabSpec, plan: SlabPlan): Estimate {
  const { span, width, wall, total, joists, rows, pieces, ribs, propsPerLine } = plan;
  const count = joists.x.length;
  const joist = spec.vigota.largura * spec.vigota.base * CM * CM;
  const outside = (span + 2 * wall) * (width + 2 * wall);
  const filled = rows.reduce((sum, { scale }) => sum + scale * fillArea(spec, plan), 0);
  const volume =
    outside * total -
    count * joist * joists.length -
    filled * (span - ribs.length * spec.nervura * CM);
  let edgePieces = 0;
  for (const row of rows) {
    const cutRow = row.scale < 1 - 1e-4;
    for (const piece of pieces) {
      if (cutRow || piece.length < plan.pieceLength - 1e-4) edgePieces++;
    }
  }
  const propLines = plan.props.length;
  return {
    joists: count,
    joistLength: joists.length,
    joistMeters: count * joists.length,
    pieces: rows.length * pieces.length,
    mesh: outside,
    concrete: volume * (1 + WASTE),
    propLines,
    propsPerLine,
    props: propLines * propsPerLine,
    guideMeters: propLines * width,
    ribBoards: ribs.length,
    ribBoardMeters: ribs.length * width,
    edgePieces,
    area: span * width,
  };
}

/**
 * Altura usual para o vão, com carga de casa ou escritório (2 a 5 kN/m²): 12 cm até 4,5 m,
 * 16 cm até 5,4 m (Carvalho e Figueiredo Filho, 2005). Devolve a altura maior a sugerir, ou null.
 */
export function heightHint(plan: SlabPlan): number | null {
  if (plan.span > 5.4 + 1e-6 && plan.height < 20) return 20;
  if (plan.span > 4.5 + 1e-6 && plan.height < 16) return 16;
  return null;
}

const number = (value: number, digits: number) =>
  value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const plural = (count: number, one: string, many: string) =>
  `${number(count, 0)} ${count === 1 ? one : many}`;

/** A lista de materiais em português: [item, quantidade, detalhe]. */
export function materialList(
  spec: SlabSpec,
  plan: SlabPlan,
): [id: string, item: string, amount: string, detail: string][] {
  const e = estimateSlab(spec, plan);
  const fill = spec.enchimentos[plan.filling];
  const size = `${plan.fillHeight * 100} × ${fill.largura + 2 * fill.encaixe} × ${fill.comprimento} cm`;
  const clay = plan.filling === 'ceramica';
  const fillDetail =
    e.edgePieces > 0 ? `${size}, ${number(e.edgePieces, 0)} de borda para recorte` : size;
  const propDetail =
    `${plural(e.propLines, 'linha', 'linhas')} a até ${number(fill.escoras / 100, 2)} m, ${number(e.guideMeters, 1)} m de guia` +
    (e.ribBoards > 0
      ? `, ${plural(e.ribBoards, 'tábua', 'tábuas')} de nervura (${number(e.ribBoardMeters, 1)} m)`
      : '');
  return [
    [
      'vigotas',
      'Vigotas treliçadas',
      plural(e.joists, 'peça', 'peças'),
      `${number(e.joistLength, 2)} m cada, ${number(e.joistMeters, 1)} m no total, treliça de ${plan.truss} cm`,
    ],
    ['enchimento', clay ? 'Lajotas cerâmicas' : 'Blocos de EPS', plural(e.pieces, 'peça', 'peças'), fillDetail],
    ['malha', 'Tela de aço Q61', `${number(e.mesh, 1)} m²`, 'sem contar as emendas'],
    [
      'concreto',
      'Concreto na obra',
      `${number(e.concrete, 2)} m³`,
      'nervuras, capa e faixa sobre as paredes, com 5% de sobra',
    ],
    ['escoras', 'Escoramento', plural(e.props, 'escora', 'escoras'), propDetail],
  ];
}

export interface SlabRoom {
  id: string;
  name: string;
  plan: SlabPlan;
}

export interface CommercialLine {
  id: string;
  item: string;
  amount: string;
  detail: string;
  unitPrice: number;
  unitLabel: string;
  subtotal: number;
}

export interface CommercialQuote {
  lines: CommercialLine[];
  total: number;
  perSqm: number;
  area: number;
  rooms: number;
}

// Preços unitários demonstrativos de referência (piloto Brasil, R$).
const TRUSS_UNIT_PRICE: Record<number, number> = { 8: 26, 12: 34, 16: 44 };
const FILL_UNIT_PRICE: Record<Filling, Record<number, number>> = {
  ceramica: { 8: 2.6, 12: 3.4, 16: 4.3 },
  eps: { 8: 16.5, 12: 22, 16: 28 },
};
const MESH_UNIT_PRICE = 19.5;
const CONCRETE_UNIT_PRICE = 540;
const PROP_UNIT_PRICE = 18;

/** Consolida quantitativo e orçamento demonstrativo para um ou vários ambientes. */
export function estimateCommercial(spec: SlabSpec, rooms: SlabRoom[]): CommercialQuote {
  if (rooms.length === 0) return { lines: [], total: 0, perSqm: 0, area: 0, rooms: 0 };

  const joistsByTruss = new Map<number, { count: number; meters: number }>();
  const fillByKey = new Map<
    string,
    { filling: Filling; hCm: number; count: number; edgePieces: number; size: string }
  >();
  let mesh = 0;
  let concrete = 0;
  let props = 0;
  let propLines = 0;
  let guideMeters = 0;
  let ribBoards = 0;
  let ribBoardMeters = 0;
  let area = 0;

  for (const room of rooms) {
    const plan = room.plan;
    const e = estimateSlab(spec, plan);
    const fill = spec.enchimentos[plan.filling];
    const hCm = Math.round(plan.fillHeight * 100);
    const size = `${hCm} × ${fill.largura + 2 * fill.encaixe} × ${fill.comprimento} cm`;

    const jEntry = joistsByTruss.get(plan.truss) ?? { count: 0, meters: 0 };
    jEntry.count += e.joists;
    jEntry.meters += e.joistMeters;
    joistsByTruss.set(plan.truss, jEntry);

    const fKey = `${plan.filling}-${hCm}`;
    const fEntry = fillByKey.get(fKey) ?? {
      filling: plan.filling,
      hCm,
      count: 0,
      edgePieces: 0,
      size,
    };
    fEntry.count += e.pieces;
    fEntry.edgePieces += e.edgePieces;
    fillByKey.set(fKey, fEntry);

    mesh += e.mesh;
    concrete += e.concrete;
    props += e.props;
    propLines += e.propLines;
    guideMeters += e.guideMeters;
    ribBoards += e.ribBoards;
    ribBoardMeters += e.ribBoardMeters;
    area += e.area;
  }

  const lines: CommercialLine[] = [];
  const multiTruss = joistsByTruss.size > 1;
  for (const [truss, j] of joistsByTruss) {
    const unitPrice = TRUSS_UNIT_PRICE[truss] ?? 26;
    lines.push({
      id: multiTruss ? `vigotas-${truss}` : 'vigotas',
      item: multiTruss ? `Vigotas treliçadas (TR${truss})` : 'Vigotas treliçadas',
      amount: `${number(j.meters, 1)} m`,
      detail: `${plural(j.count, 'peça', 'peças')}, treliça de ${truss} cm`,
      unitPrice,
      unitLabel: 'R$/m',
      subtotal: j.meters * unitPrice,
    });
  }

  const multiFill = fillByKey.size > 1;
  for (const [key, f] of fillByKey) {
    const unitPrice = FILL_UNIT_PRICE[f.filling][f.hCm] ?? (f.filling === 'ceramica' ? 2.6 : 16.5);
    const baseName = f.filling === 'ceramica' ? 'Lajotas cerâmicas' : 'Blocos de EPS';
    const detail =
      f.edgePieces > 0 ? `${f.size}, ${number(f.edgePieces, 0)} de borda para recorte` : f.size;
    lines.push({
      id: multiFill ? `enchimento-${key}` : 'enchimento',
      item: multiFill ? `${baseName} (H${f.hCm})` : baseName,
      amount: plural(f.count, 'peça', 'peças'),
      detail,
      unitPrice,
      unitLabel: 'R$/un',
      subtotal: f.count * unitPrice,
    });
  }

  lines.push({
    id: 'malha',
    item: 'Tela soldada Q61',
    amount: `${number(mesh, 1)} m²`,
    detail: 'aço CA-60, malha 15 × 15 cm, sem emendas',
    unitPrice: MESH_UNIT_PRICE,
    unitLabel: 'R$/m²',
    subtotal: mesh * MESH_UNIT_PRICE,
  });

  lines.push({
    id: 'concreto',
    item: 'Concreto usinado fck 25 MPa',
    amount: `${number(concrete, 2)} m³`,
    detail: 'nervuras, capa e faixa sobre paredes, +5% sobra',
    unitPrice: CONCRETE_UNIT_PRICE,
    unitLabel: 'R$/m³',
    subtotal: concrete * CONCRETE_UNIT_PRICE,
  });

  const propDetail =
    `${plural(propLines, 'linha', 'linhas')}, ${number(guideMeters, 1)} m de guia` +
    (ribBoards > 0
      ? `, ${plural(ribBoards, 'tábua', 'tábuas')} de nervura (${number(ribBoardMeters, 1)} m)`
      : '') +
    ' (quinzena)';
  lines.push({
    id: 'escoras',
    item: 'Locação de escoramento',
    amount: plural(props, 'escora', 'escoras'),
    detail: propDetail,
    unitPrice: PROP_UNIT_PRICE,
    unitLabel: 'R$/un',
    subtotal: props * PROP_UNIT_PRICE,
  });

  const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
  return {
    lines,
    total,
    perSqm: area > 0 ? total / area : 0,
    area,
    rooms: rooms.length,
  };
}

function clampDim(raw: string | null, fallback: number, boundsCm: number[]): number {
  const min = (boundsCm[0] ?? 200) * CM;
  const max = (boundsCm[1] ?? 600) * CM;
  if (!raw) return fallback;
  const parsed = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(parsed)) return fallback;
  const clamped = Math.min(max, Math.max(min, parsed));
  return Math.round(clamped * 10) / 10;
}

/** Lê parâmetros de URL (?vao=&largura=&altura=&enchimento=) com validação e fallback seguro. */
export function parseSlabParams(spec: SlabSpec, search: string): SlabInput {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const span = clampDim(params.get('vao'), 4, spec.limites.vao);
  const width = clampDim(params.get('largura'), 3, spec.limites.largura);
  const rawHeight = Number(params.get('altura'));
  const height = spec.alturas.some((a) => a.total === rawHeight) ? rawHeight : 12;
  const rawFill = params.get('enchimento');
  const filling: Filling = rawFill === 'ceramica' || rawFill === 'eps' ? rawFill : 'ceramica';
  return { span, width, height, filling };
}

/** Serializa medidas da laje em query string canônica. */
export function serializeSlabParams(input: SlabInput): string {
  return `?vao=${input.span.toFixed(1)}&largura=${input.width.toFixed(1)}&altura=${input.height}&enchimento=${input.filling}`;
}

// Os nomes dos cômodos ficam no fragmento local. Nenhum campo de contato entra no link.
export function serializeRooms(rooms: SlabRoom[]): string {
  const params = new URLSearchParams();
  for (const { name, plan } of rooms) {
    params.append('pano', `${plan.span},${plan.width},${plan.height},${plan.filling},${name}`);
  }
  return params.toString();
}

export function parseRooms(spec: SlabSpec, hash: string): SlabRoom[] {
  const rooms: SlabRoom[] = [];
  for (const entry of new URLSearchParams(hash.replace(/^#/, '')).getAll('pano')) {
    const values = entry.match(/^(\d+(?:\.\d+)?),(\d+(?:\.\d+)?),(\d+),(eps|ceramica),(.{1,40})$/);
    if (!values) continue;
    const [, span, width, height, filling, name] = values;
    const input = parseSlabParams(spec, `vao=${span}&largura=${width}&altura=${height}&enchimento=${filling}`);
    rooms.push({ id: `pano-${rooms.length + 1}`, name: name!, plan: planSlab(spec, input) });
  }
  return rooms;
}

/** Gera código determinístico curto da proposta (ex.: CF-2026-A3F9) via FNV-1a 32-bit. */
export function proposalCode(rooms: SlabRoom[], dateIso: string): string {
  const day = dateIso.slice(0, 10);
  const year = /^\d{4}/.test(day) ? day.slice(0, 4) : '2026';
  const payload =
    day +
    '|' +
    rooms
      .map(
        (r) =>
          `${r.name}:${r.plan.span.toFixed(2)}x${r.plan.width.toFixed(2)}:${r.plan.height}:${r.plan.filling}`,
      )
      .join(';');
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const suffix = ((hash >>> 0) & 0xffff).toString(16).toUpperCase().padStart(4, '0');
  return `CF-${year}-${suffix}`;
}
