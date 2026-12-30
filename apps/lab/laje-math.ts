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
  area: number;
}

export function estimateSlab(spec: SlabSpec, plan: SlabPlan): Estimate {
  const { span, width, wall, total, joists, rows, pieces, ribs } = plan;
  const count = joists.x.length;
  const joist = spec.vigota.largura * spec.vigota.base * CM * CM;
  const outside = (span + 2 * wall) * (width + 2 * wall);
  const filled = rows.reduce((sum, { scale }) => sum + scale * fillArea(spec, plan), 0);
  const volume =
    outside * total -
    count * joist * joists.length -
    filled * (span - ribs.length * spec.nervura * CM);
  return {
    joists: count,
    joistLength: joists.length,
    joistMeters: count * joists.length,
    pieces: rows.length * pieces.length,
    mesh: outside,
    concrete: volume * (1 + WASTE),
    propLines: plan.props.length,
    area: span * width,
  };
}

/**
 * Altura usual para o vão, com carga de casa ou escritório (2 a 5 kN/m²): 12 cm até 4,5 m
 * (Carvalho e Figueiredo Filho, 2005). Devolve a altura maior a sugerir, ou null.
 */
export function heightHint(plan: SlabPlan): number | null {
  return plan.height < 16 && plan.span > 4.5 + 1e-6 ? 16 : null;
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
  return [
    [
      'vigotas',
      'Vigotas treliçadas',
      plural(e.joists, 'peça', 'peças'),
      `${number(e.joistLength, 2)} m cada, ${number(e.joistMeters, 1)} m no total, treliça de ${plan.truss} cm`,
    ],
    [
      'enchimento',
      clay ? 'Lajotas cerâmicas' : 'Blocos de EPS',
      plural(e.pieces, 'peça', 'peças'),
      size,
    ],
    ['malha', 'Tela de aço Q61', `${number(e.mesh, 1)} m²`, 'sem contar as emendas'],
    [
      'concreto',
      'Concreto na obra',
      `${number(e.concrete, 2)} m³`,
      'nervuras, capa e faixa sobre as paredes, com 5% de sobra',
    ],
    [
      'escoras',
      'Linhas de escora',
      plural(e.propLines, 'linha', 'linhas'),
      `a até ${number(fill.escoras / 100, 2)} m uma da outra`,
    ],
  ];
}
