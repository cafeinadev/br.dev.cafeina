// Contrato do public/brand/tokens.json no formato Design Tokens (DTCG) 2025.10 (#119).
// O validador não usa o gerador (scripts/export-tokens.mjs): ele só conhece as regras do formato,
// então pega tanto um token escrito à mão errado quanto um erro de conversão do próprio gerador.
// Referência: https://www.designtokens.org/tr/2025.10/format/ e .../2025.10/color/

/** Chave de extensão da Cafeína Dev (notação de domínio reverso, como o formato recomenda). */
export const EXTENSION_KEY = 'br.dev.cafeina';
export const DTCG_VERSION = '2025.10';

const SRGB_SPACES = new Set([
  'srgb',
  'srgb-linear',
  'display-p3',
  'a98-rgb',
  'prophoto-rgb',
  'rec2020',
  'xyz-d65',
  'xyz-d50',
]);
const COLOR_SPACES = new Set([...SRGB_SPACES, 'hsl', 'hwb', 'lab', 'lch', 'oklab', 'oklch']);
const FONT_WEIGHT_KEYWORDS = new Set([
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

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const describe = (value) =>
  typeof value === 'string' ? `texto ${JSON.stringify(value)}` : JSON.stringify(value);

function checkKeys(value, allowed, required, errors, path) {
  for (const key of required) if (!(key in value)) errors.push(`${path}: falta "${key}"`);
  for (const key of Object.keys(value))
    if (!allowed.includes(key)) errors.push(`${path}: propriedade desconhecida "${key}"`);
}

const VALUE_RULES = {
  color(value, errors, path) {
    if (!isObject(value))
      return errors.push(`${path}: color espera objeto, recebeu ${describe(value)}`);
    checkKeys(
      value,
      ['colorSpace', 'components', 'alpha', 'hex'],
      ['colorSpace', 'components'],
      errors,
      path,
    );
    if (!COLOR_SPACES.has(value.colorSpace))
      errors.push(`${path}: colorSpace inválido ${describe(value.colorSpace)}`);
    const { components } = value;
    if (!Array.isArray(components) || components.length !== 3) {
      errors.push(`${path}: components deve ter 3 itens`);
    } else if (SRGB_SPACES.has(value.colorSpace)) {
      components.forEach((c, i) => {
        if (c !== 'none' && !(isNumber(c) && c >= 0 && c <= 1))
          errors.push(`${path}: components[${i}] fora de [0, 1]: ${describe(c)}`);
      });
    } else {
      components.forEach((c, i) => {
        if (c !== 'none' && !isNumber(c))
          errors.push(`${path}: components[${i}] não é número: ${describe(c)}`);
      });
    }
    if ('alpha' in value && !(isNumber(value.alpha) && value.alpha >= 0 && value.alpha <= 1))
      errors.push(`${path}: alpha fora de [0, 1]: ${describe(value.alpha)}`);
    if ('hex' in value) {
      if (typeof value.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.hex)) {
        errors.push(`${path}: hex deve ter 6 dígitos (#rrggbb): ${describe(value.hex)}`);
      } else if (value.colorSpace === 'srgb' && components?.every?.(isNumber)) {
        // O hex é um fallback e precisa ser a mesma cor dos components.
        const channels = [1, 3, 5].map((i) => Number.parseInt(value.hex.slice(i, i + 2), 16) / 255);
        if (channels.some((c, i) => Math.abs(c - components[i]) > 0.5 / 255))
          errors.push(`${path}: hex ${value.hex} não corresponde aos components`);
      }
    }
  },
  dimension(value, errors, path) {
    if (!isObject(value))
      return errors.push(`${path}: dimension espera {value, unit}, recebeu ${describe(value)}`);
    checkKeys(value, ['value', 'unit'], ['value', 'unit'], errors, path);
    if (!isNumber(value.value)) errors.push(`${path}: value deve ser número`);
    if (!['px', 'rem'].includes(value.unit)) errors.push(`${path}: unit deve ser "px" ou "rem"`);
  },
  duration(value, errors, path) {
    if (!isObject(value))
      return errors.push(`${path}: duration espera {value, unit}, recebeu ${describe(value)}`);
    checkKeys(value, ['value', 'unit'], ['value', 'unit'], errors, path);
    if (!isNumber(value.value)) errors.push(`${path}: value deve ser número`);
    if (!['ms', 's'].includes(value.unit)) errors.push(`${path}: unit deve ser "ms" ou "s"`);
  },
  cubicBezier(value, errors, path) {
    if (!Array.isArray(value) || value.length !== 4 || !value.every(isNumber))
      return errors.push(`${path}: cubicBezier espera quatro números, recebeu ${describe(value)}`);
    if (value[0] < 0 || value[0] > 1 || value[2] < 0 || value[2] > 1)
      errors.push(`${path}: as coordenadas x do cubicBezier ficam em [0, 1]`);
  },
  fontFamily(value, errors, path) {
    const names = Array.isArray(value) ? value : [value];
    if (!names.length || !names.every((n) => typeof n === 'string' && n.trim()))
      return errors.push(`${path}: fontFamily espera um nome ou lista de nomes`);
    for (const n of names)
      if (n.includes(',') || /^['"]|['"]$/.test(n))
        errors.push(
          `${path}: cada item de fontFamily é um só nome, sem vírgula nem aspas CSS: ${describe(n)}`,
        );
  },
  fontWeight(value, errors, path) {
    if (isNumber(value)) {
      if (value < 1 || value > 1000) errors.push(`${path}: fontWeight fora de [1, 1000]`);
    } else if (!FONT_WEIGHT_KEYWORDS.has(value)) {
      errors.push(
        `${path}: fontWeight espera número de 1 a 1000 ou palavra-chave, recebeu ${describe(value)}`,
      );
    }
  },
  number(value, errors, path) {
    if (!isNumber(value))
      errors.push(`${path}: number espera número JSON, recebeu ${describe(value)}`);
  },
};

export const SUPPORTED_TYPES = Object.keys(VALUE_RULES);

const TOKEN_PROPS = ['$value', '$type', '$description', '$extensions', '$deprecated'];
const GROUP_PROPS = ['$type', '$description', '$extensions', '$deprecated', '$extends'];

function checkName(name, errors, path) {
  if (name.startsWith('$')) errors.push(`${path}: nome não pode começar com $`);
  if (/[{}.]/.test(name)) errors.push(`${path}: nome não pode ter {, } nem ponto`);
}

function checkCommon(node, errors, path) {
  if ('$description' in node && typeof node.$description !== 'string')
    errors.push(`${path}: $description deve ser texto`);
  if ('$extensions' in node) {
    if (!isObject(node.$extensions)) errors.push(`${path}: $extensions deve ser objeto`);
    else
      for (const key of Object.keys(node.$extensions))
        if (!key.includes('.'))
          errors.push(`${path}: chave de $extensions sem prefixo de fornecedor: "${key}"`);
  }
}

function walk(node, inheritedType, errors, path) {
  if (!isObject(node))
    return errors.push(`${path}: esperado token ou grupo (objeto), recebeu ${describe(node)}`);
  checkCommon(node, errors, path);
  if ('$value' in node) {
    for (const key of Object.keys(node))
      if (!TOKEN_PROPS.includes(key))
        errors.push(`${path}: propriedade inesperada no token "${key}"`);
    const type = node.$type ?? inheritedType;
    if (!type)
      return errors.push(`${path}: token sem $type (o formato proíbe inferir o tipo pelo valor)`);
    if (typeof node.$value === 'string' && /^\{[^{}]+\}$/.test(node.$value)) return; // alias
    const rule = VALUE_RULES[type];
    if (!rule) return errors.push(`${path}: $type não suportado "${type}"`);
    return rule(node.$value, errors, `${path}.$value`);
  }
  for (const key of Object.keys(node))
    if (key.startsWith('$') && !GROUP_PROPS.includes(key))
      errors.push(`${path}: propriedade de grupo desconhecida "${key}"`);
  if ('$type' in node && !VALUE_RULES[node.$type])
    errors.push(`${path}: $type não suportado "${node.$type}"`);
  for (const [name, child] of Object.entries(node)) {
    if (name.startsWith('$')) continue;
    checkName(name, errors, `${path}.${name}`);
    walk(child, node.$type ?? inheritedType, errors, `${path}.${name}`);
  }
}

/** Valida um documento DTCG 2025.10 e devolve a lista de erros (vazia quando é válido). */
export function validateDocument(doc) {
  const errors = [];
  walk(doc, undefined, errors, '$');
  return errors;
}

// Conversão de volta para CSS, usada para conferir que o JSON descreve os mesmos estilos.
const trim = (n) => Number(n.toFixed(4)).toString();

export function toCss(type, value) {
  switch (type) {
    case 'color': {
      const rgb = value.hex
        ? [1, 3, 5].map((i) => Number.parseInt(value.hex.slice(i, i + 2), 16))
        : value.components.map((c) => Math.round(c * 255));
      const alpha = value.alpha ?? 1;
      if (alpha === 1) return `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
      return `rgba(${rgb.join(', ')}, ${alpha})`;
    }
    case 'dimension':
    case 'duration':
      return `${trim(value.value)}${value.unit}`;
    case 'cubicBezier':
      return `cubic-bezier(${value.map(trim).join(', ')})`;
    case 'fontFamily':
      return [value]
        .flat()
        .map((name) => (/^[a-z-]+$/i.test(name) ? name : `'${name}'`))
        .join(', ');
    default:
      return String(value);
  }
}
