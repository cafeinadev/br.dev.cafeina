// Entrega apenas a base e as duas composições revisadas para o comparador.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { ingest, parseArgs as mediaOptions } from './media-ingest.mjs';

const scenes = ['sala-vazia.png', 'sala-decorada.png', 'sala-escritorio.png'];

export function approvals(text) {
  const approved = new Map();
  for (const line of text.trim().split(/\r?\n/)) {
    const match = /^([a-f0-9]{64}) [ *](.+)$/.exec(line);
    if (!match || !scenes.includes(match[2]) || approved.has(match[2]))
      throw Error('Aprovação inválida, inesperada ou duplicada: ' + line);
    approved.set(match[2], match[1]);
  }
  if (approved.size !== scenes.length) throw Error('Aprove a base e as duas propostas.');
  return approved;
}

export function deliver(argv) {
  const { values: v } = parseArgs({
    args: argv,
    options: {
      in: { type: 'string' },
      out: { type: 'string' },
      approved: { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  if (!v.in || !v.out || !v.approved)
    throw Error('Use --in pasta --approved lista.sha256 --out destino [--dry-run]');
  return ingest({
    ...mediaOptions([]),
    input: v.in,
    output: v.out,
    dryRun: v['dry-run'],
    approved: approvals(readFileSync(v.approved, 'utf8')),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    deliver(process.argv.slice(2));
  } catch (error) {
    console.error('estate:ingest: ' + error.message);
    process.exitCode = 1;
  }
}
