import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import { validateCard, validatePublication, validId } from './content-model.ts';
import { editorApi } from './editor-api.mjs';

const content = join(import.meta.dirname, 'content');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));

function editions() {
  const paths = globSync('*/publication.json', { cwd: content }).sort();
  if (!paths.length) throw new Error('Crie uma publicação em content/.');
  return paths.map((path) => {
    const slug = path.split(/[\\/]/)[0];
    if (!validId.test(slug)) throw new Error(`Pasta de publicação inválida: ${slug}`);
    const publication = read(join(content, path));
    validatePublication(publication);
    const cards = Object.fromEntries(
      publication.order.map((id) => {
        const card = read(join(content, slug, 'cards', id + '.json'));
        validateCard(card);
        return [id, card];
      }),
    );
    return { slug, publication, cards };
  });
}

const escape = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export default defineConfig({
  publicDir: '../../public',
  appType: 'mpa',
  server: { watch: { ignored: ['**/tech-creator/content/**'] } },
  build: { outDir: '../../dist/tech-creator', emptyOutDir: true, target: 'es2022' },
  plugins: [
    editorApi(),
    {
      name: 'tech-creator-content',
      transformIndexHtml(html) {
        const publications = editions();
        const fallback = publications
          .map(
            ({ publication, cards }) =>
              `<article><h1>${escape(publication.title)}</h1>` +
              publication.order
                .map((id) => `<h2>${escape(cards[id].title)}</h2><p>${escape(cards[id].body)}</p>`)
                .join('') +
              '</article>',
          )
          .join('');
        return html
          .replace('<!-- reading -->', () => fallback)
          .replace('<!-- content -->', () =>
            JSON.stringify(publications).replaceAll('<', '\\u003c'),
          );
      },
    },
  ],
});
