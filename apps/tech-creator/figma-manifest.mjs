import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { validateCard, validatePublication, validId } from './content-model.ts';

const root = import.meta.dirname;
const slug = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'do-prompt-ao-post';
const editionRoot = resolve(root, 'content', slug);
const publication = JSON.parse(readFileSync(join(editionRoot, 'publication.json'), 'utf8'));
const mapping = JSON.parse(readFileSync(join(editionRoot, 'figma.json'), 'utf8'));

validatePublication(publication);
if (!validId.test(slug)) throw new Error(`Edição inválida: ${slug}`);
if (!mapping.fileKey || !mapping.pageId || !mapping.fileUrl) {
  throw new Error(`${slug}: figma.json precisa de fileKey, fileUrl e pageId.`);
}

const cards = {};
for (const id of publication.order) {
  const card = JSON.parse(readFileSync(join(editionRoot, 'cards', `${id}.json`), 'utf8'));
  validateCard(card);
  const target = mapping.cards?.[id];
  if (!target?.frameId || !target.titleNodeId || !target.bodyNodeId) {
    throw new Error(`${slug}: mapeamento Figma incompleto para ${id}.`);
  }
  cards[id] = {
    frameId: target.frameId,
    titleNodeId: target.titleNodeId,
    bodyNodeId: target.bodyNodeId,
    title: card.title,
    body: card.body,
    layerNames: { frame: `TC / Card / ${id}`, title: `Title / ${id}`, body: `Body / ${id}` },
  };
}

const mappedIds = Object.keys(mapping.cards ?? {});
if (mappedIds.length !== publication.order.length || mappedIds.some((id) => !cards[id])) {
  throw new Error(`${slug}: figma.json contém cards fora de publication.order.`);
}

const manifest = { version: 1, slug, title: publication.title, fileKey: mapping.fileKey, fileUrl: mapping.fileUrl, pageId: mapping.pageId, pageName: mapping.pageName, fontFallback: mapping.fontFallback ?? null, order: publication.order, cards };
if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(manifest, null, 2) + '\n');
else {
  console.log(`Figma OK · ${manifest.title} · ${manifest.order.length} cards · ${manifest.fileUrl}`);
  if (manifest.fontFallback) console.log(`Fonte de fallback registrada: ${manifest.fontFallback}`);
  for (const id of manifest.order) console.log(`  ${id} → ${cards[id].frameId}`);
}
