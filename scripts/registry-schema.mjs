// Validador mínimo de JSON Schema (2020-12) para o registry (#56), sem dependências.
// Cobre o subconjunto usado em public/brand/registry.schema.json: type, required, properties,
// additionalProperties, items, enum, const, minimum, maximum, minItems, minLength, pattern e $ref
// para #/$defs/<nome>.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Versão do formato do registry. Suba o major ao remover ou renomear campos. */
export const REGISTRY_SCHEMA_VERSION = '1.0.0';
export const SCHEMA_PATH = 'public/brand/registry.schema.json';

const typeOf = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
};

const matchesType = (value, type) =>
  type === 'number' ? typeof value === 'number' : typeOf(value) === type;

export function validate(schema, data, root = schema, path = '$') {
  const errors = [];
  if (schema.$ref) {
    const name = schema.$ref.replace(/^#\/\$defs\//, '');
    const target = root.$defs?.[name];
    if (!target) return [`${path}: $ref desconhecido ${schema.$ref}`];
    return validate(target, data, root, path);
  }
  if (schema.type) {
    const types = [schema.type].flat();
    if (!types.some((t) => matchesType(data, t))) {
      return [`${path}: esperado ${types.join(' | ')}, recebido ${typeOf(data)}`];
    }
  }
  if ('const' in schema && data !== schema.const) {
    errors.push(`${path}: esperado ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.includes(data)) {
    errors.push(`${path}: ${JSON.stringify(data)} fora de ${JSON.stringify(schema.enum)}`);
  }
  if (typeof data === 'number') {
    if (schema.minimum !== undefined && data < schema.minimum)
      errors.push(`${path}: < ${schema.minimum}`);
    if (schema.maximum !== undefined && data > schema.maximum)
      errors.push(`${path}: > ${schema.maximum}`);
  }
  if (typeof data === 'string') {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      errors.push(`${path}: texto vazio ou curto demais`);
    }
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(data)) {
      errors.push(`${path}: ${JSON.stringify(data)} não segue ${schema.pattern}`);
    }
  }
  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) {
      errors.push(`${path}: menos de ${schema.minItems} item(ns)`);
    }
    if (schema.items) {
      data.forEach((item, i) =>
        errors.push(...validate(schema.items, item, root, `${path}[${i}]`)),
      );
    }
  }
  if (typeOf(data) === 'object') {
    for (const key of schema.required ?? []) {
      if (!(key in data)) errors.push(`${path}: falta "${key}"`);
    }
    for (const [key, value] of Object.entries(data)) {
      const sub = schema.properties?.[key];
      if (sub) errors.push(...validate(sub, value, root, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}: campo extra "${key}"`);
      else if (typeof schema.additionalProperties === 'object') {
        errors.push(...validate(schema.additionalProperties, value, root, `${path}.${key}`));
      }
    }
  }
  return errors;
}

export function readSchema(root = process.cwd()) {
  return JSON.parse(readFileSync(resolve(root, SCHEMA_PATH), 'utf8'));
}
