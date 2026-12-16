import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const DESIGN_SYSTEM_ORIGIN = 'https://design-system.cafeina.dev.br';

export function designSystemEntries(root) {
  const sitemap = readFileSync(resolve(root, 'apps/design-system/sitemap.xml'), 'utf8');
  return Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), ([, url]) => {
    if (!url.startsWith(`${DESIGN_SYSTEM_ORIGIN}/`) || !url.endsWith('/')) {
      throw new Error(`URL inesperada no sitemap do Design System: ${url}`);
    }
    return `${new URL(url).pathname.slice(1)}index.html`;
  });
}

export function designSystemSource(entry) {
  return entry.startsWith('lab/') ? entry : `design-system/${entry}`;
}
