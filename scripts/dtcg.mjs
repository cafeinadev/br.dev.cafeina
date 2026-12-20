// Formato DTCG 2025.10 (#119): conversão dos valores CSS de src/shared/tokens.css e validação
// do documento publicado em public/brand/tokens.json, sem dependências.
// Especificação: https://www.designtokens.org/tr/2025.10/format/ e /tr/2025.10/color
//
// O validador não usa os conversores: confere a estrutura de cada $value pelas regras da
// especificação, então uma string CSS num token tipado (ex.: "160ms" em duration) é recusada.

export const DTCG_VERSION = '2025.10';

const FONT_WEIGHT_ALIASES = new Set([
  'thin',
  'hairline',
  'extra-light',
  'ultra-light',
  'light',
  'normal',
  'regular',
  'book',
  'medium',
  'semi-bold',
  'demi-bold',
  'bold',
  'extra-bold',
  'ultra-bold',
  'black',
  'heavy',
  'extra-black',
  'ultra-black',
]);

const DIMENSION_UNITS = new Set(['px', 'rem']);
const DURATION_UNITS = new Set(['ms', 's']);
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const round = (n, digits = 6) => Number(n.toFixed(digits));

// ---------- CSS → DTCG ----------

/** "#fdda0d" ou "rgba(255, 255, 255, 0.72)" → cor sRGB do módulo de cor. */
export function colorFromCss(css) {
  let rgb;
  let alpha = 1;
  const hex = css.match(/^#([0-9a-f]{6})$/i);
  const fn = css.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)$/i,
  );
  if (hex) {
    const int = Number.parseInt(hex[1], 16);
    rgb = [(int >> 16) & 255, (int >> 8) & 255, int & 255];
  } else if (fn) {
    rgb = [Number(fn[1]), Number(fn[2]), Number(fn[3])];
    if (fn[4] !== undefined) alpha = Number(fn[4]);
  } else {
    throw new Error(`Cor CSS sem conversão para DTCG: ${css}`);
  }
  const value = {
    colorSpace: 'srgb',
    components: rgb.map((c) => round(c / 255, 4)),
    hex: `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`,
  };
  if (alpha !== 1) value.alpha = alpha;
  return value;
}

/** "0.25rem" / "999px" → { value, unit }. */
export function dimensionFromCss(css) {
  const m = css.match(/^(-?\d*\.?\d+)(px|rem)$/);
  if (!m) throw new Error(`Dimensão CSS sem conversão para DTCG (só px e rem): ${css}`);
  return { value: Number(m[1]), unit: m[2] };
}

/** "160ms" / "1.2s" → { value, unit }. */
export function durationFromCss(css) {
  const m = css.match(/^(\d*\.?\d+)(ms|s)$/);
  if (!m) throw new Error(`Duração CSS sem conversão para DTCG: ${css}`);
  return { value: Number(m[1]), unit: m[2] };
}

/** "cubic-bezier(0.4, 0, 0.2, 1)" → [0.4, 0, 0.2, 1]. */
export function cubicBezierFromCss(css) {
  const m = css.match(/^cubic-bezier\(([^)]+)\)$/);
  const parts = m ? m[1].split(',').map((p) => Number(p.trim())) : [];
  if (parts.length !== 4 || !parts.every(isNumber)) {
    throw new Error(`Curva CSS sem conversão para cubicBezier: ${css}`);
  }
  return parts;
}

/** "'Friends', Arial, sans-serif" → ["Friends", "Arial", "sans-serif"]. */
export function fontFamilyFromCss(css) {
  return css.split(',').map((name) => name.trim().replace(/^(['"])(.*)\1$/, '$2'));
}

/** "400" → 400. */
export function fontWeightFromCss(css) {
  const n = Number(css);
  if (!Number.isInteger(n)) throw new Error(`Peso CSS sem conversão para DTCG: ${css}`);
  return n;
}

export function numberFromCss(css) {
  const n = Number(css);
  if (!isNumber(n) || css.trim() === '') throw new Error(`Número CSS inválido: ${css}`);
  return n;
}

export const FROM_CSS = {
  color: colorFromCss,
  dimension: dimensionFromCss,
  duration: durationFromCss,
  cubicBezier: cubicBezierFromCss,
  fontFamily: fontFamilyFromCss,
  fontWeight: fontWeightFromCss,
  number: numberFromCss,
};

// ---------- Validação ----------

function checkColor(v) {
  if (!isObject(v)) return 'cor precisa ser objeto { colorSpace, components }';
  const errors = [];
  if (v.colorSpace !== 'srgb') errors.push(`colorSpace "${v.colorSpace}" não suportado (use srgb)`);
  if (
    !Array.isArray(v.components) ||
    v.components.length !== 3 ||
    !v.components.every((c) => c === 'none' || (isNumber(c) && c >= 0 && c <= 1))
  ) {
    errors.push('components precisa de 3 números entre 0 e 1 (ou "none")');
  }
  if ('alpha' in v && !(isNumber(v.alpha) && v.alpha >= 0 && v.alpha <= 1)) {
    errors.push('alpha precisa ficar entre 0 e 1');
  }
  if ('hex' in v && !/^#[0-9a-f]{6}$/i.test(v.hex)) errors.push('hex precisa ser #rrggbb');
  for (const key of Object.keys(v)) {
    if (!['colorSpace', 'components', 'alpha', 'hex'].includes(key))
      errors.push(`campo extra "${key}"`);
  }
  return errors.join('; ') || null;
}

function checkUnitValue(v, units, label) {
  if (!isObject(v)) return `${label} precisa ser objeto { value, unit }`;
  if (!isNumber(v.value)) return `${label}.value precisa ser número`;
  if (!units.has(v.unit)) return `${label}.unit "${v.unit}" fora de ${[...units].join(', ')}`;
  const extra = Object.keys(v).filter((k) => k !== 'value' && k !== 'unit');
  return extra.length ? `campo extra "${extra[0]}"` : null;
}

const CHECKS = {
  color: checkColor,
  dimension: (v) => checkUnitValue(v, DIMENSION_UNITS, 'dimension'),
  duration: (v) => checkUnitValue(v, DURATION_UNITS, 'duration'),
  cubicBezier: (v) => {
    if (!Array.isArray(v) || v.length !== 4 || !v.every(isNumber)) {
      return 'cubicBezier precisa de 4 números [P1x, P1y, P2x, P2y]';
    }
    return v[0] < 0 || v[0] > 1 || v[2] < 0 || v[2] > 1 ? 'x de cubicBezier fora de [0, 1]' : null;
  },
  fontFamily: (v) =>
    (typeof v === 'string' && v.length) ||
    (Array.isArray(v) && v.length && v.every((n) => typeof n === 'string' && n.length))
      ? null
      : 'fontFamily precisa ser texto ou lista de textos',
  fontWeight: (v) =>
    (isNumber(v) && v >= 1 && v <= 1000) || FONT_WEIGHT_ALIASES.has(v)
      ? null
      : 'fontWeight precisa ser número de 1 a 1000 ou um dos nomes da especificação',
  number: (v) => (isNumber(v) ? null : 'number precisa ser número JSON'),
};

export const SUPPORTED_TYPES = Object.keys(CHECKS);
const isReference = (v) => typeof v === 'string' && /^\{[^{}]+\}$/.test(v);

/**
 * Valida um documento DTCG. Devolve a lista de erros (vazia quando válido).
 * Tokens são objetos com $value; grupos são os demais objetos. Todo token precisa terminar com
 * um tipo ($type próprio ou herdado do grupo): a especificação proíbe adivinhar pelo valor.
 */
export function validateTokens(doc) {
  const errors = [];
  const walk = (node, path, inheritedType) => {
    if (!isObject(node)) {
      errors.push(`${path}: esperado grupo ou token (objeto), recebido ${JSON.stringify(node)}`);
      return;
    }
    const type = node.$type ?? inheritedType;
    if ('$type' in node && !SUPPORTED_TYPES.includes(node.$type)) {
      errors.push(`${path}: $type "${node.$type}" desconhecido`);
    }
    if ('$extensions' in node && !isObject(node.$extensions)) {
      errors.push(`${path}: $extensions precisa ser objeto`);
    }
    if ('$deprecated' in node && !['boolean', 'string'].includes(typeof node.$deprecated)) {
      errors.push(`${path}: $deprecated precisa ser booleano ou texto`);
    }
    if ('$value' in node) {
      if (isReference(node.$value)) return;
      if (!type) {
        errors.push(`${path}: token sem $type (nem herdado do grupo)`);
        return;
      }
      const problem = CHECKS[type]?.(node.$value);
      if (problem) errors.push(`${path}: ${problem}; recebido ${JSON.stringify(node.$value)}`);
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      if (/[{}.]/.test(key)) errors.push(`${path}.${key}: nome não pode ter {, } nem .`);
      walk(child, `${path}.${key}`, type);
    }
  };
  walk(doc, '$', undefined);
  return errors;
}
