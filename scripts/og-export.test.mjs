// Capas Open Graph com hash (#123): o --check recusa capa trocada, desatualizada ou sobrando, e a
// troca de lote só acontece depois de todas as capas novas passarem. Roda sem navegador: os JPEGs
// dos testes são cabeçalhos mínimos com as dimensões certas.
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, test } from 'node:test';
import {
  COVERS_FILE,
  MANIFEST_FILE,
  OG_FILE,
  checkPages,
  collectPages,
  commitBatch,
  imageErrors,
  inputHash,
  readManifest,
  relinkCovers,
  rendererHash,
  sha256,
  staleCoverRefs,
} from './og-export.mjs';

const repo = resolve(import.meta.dirname, '..');
const temp = mkdtempSync(join(tmpdir(), 'og-export-'));
after(() => rmSync(temp, { recursive: true, force: true }));

/** JPEG mínimo (SOI + SOF0) com as dimensões pedidas e um marcador que muda os bytes. */
function fakeJpeg(width, height, tag) {
  const tail = Buffer.from(tag);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]),
    Buffer.from([height >> 8, height & 0xff, width >> 8, width & 0xff]),
    Buffer.alloc(10),
    tail,
  ]);
}

/** Cópia do que o og:export lê e escreve: páginas, renderizador, capas e manifestos. */
function copyRoot(name) {
  const root = join(temp, name);
  const files = [
    ...collectPages().map((page) => page.file),
    'apps/lab/automation-studio.ts',
    'src/shared/token-values.ts',
    'src/shared/tokens.css',
    COVERS_FILE,
  ];
  for (const file of files) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    cpSync(join(repo, file), join(root, file));
  }
  cpSync(join(repo, 'public/brand/og'), join(root, 'public/brand/og'), { recursive: true });
  return root;
}

test('o lote versionado passa no --check com hash no nome de cada capa', () => {
  assert.deepEqual(checkPages(), []);
  const manifest = readManifest();
  for (const page of collectPages()) {
    const entry = manifest.pages[page.slug];
    assert.match(entry.file, OG_FILE, page.route);
    assert.ok(entry.file.startsWith(`${page.slug}.`), page.route);
  }
});

test('dois JPEGs trocados com as mesmas dimensões são recusados', () => {
  const manifest = readManifest();
  const [a, b] = ['landing', 'lab'].map((slug) => manifest.pages[slug]);
  const bytesA = readFileSync(join(repo, 'public/brand/og', a.file));
  const bytesB = readFileSync(join(repo, 'public/brand/og', b.file));
  assert.deepEqual(imageErrors(a, bytesA, 'landing'), []);
  const errors = imageErrors(a, bytesB, 'landing').join('\n');
  assert.match(errors, /SHA-256 .* difere do manifesto/);
  assert.match(errors, /o hash do nome \([0-9a-f]{10}\) não é o do conteúdo/);
  // Trocar também o registro no manifesto não engana: o nome continua com o hash da outra capa.
  const swapped = {
    pages: { ...manifest.pages, landing: { ...a, file: b.file, sha256: b.sha256 } },
  };
  assert.match(checkPages(undefined, { manifest: swapped }).join('\n'), /não é a capa de landing/);
});

test('mudar título, modelo ou renderizador desatualiza a capa', () => {
  const [page] = collectPages();
  const renderer = rendererHash();
  const base = inputHash(page, renderer);
  assert.notEqual(
    inputHash({ ...page, state: { ...page.state, headline: 'Outro' } }, renderer),
    base,
  );
  assert.notEqual(
    inputHash({ ...page, state: { ...page.state, template: 'kinetic' } }, renderer),
    base,
  );
  assert.notEqual(inputHash(page, sha256('outro renderizador')), base);

  const manifest = readManifest();
  const stale = {
    pages: { ...manifest.pages, landing: { ...manifest.pages.landing, input: sha256('antes') } },
  };
  assert.match(
    checkPages(undefined, { manifest: stale }).join('\n'),
    /landing\..*capa desatualizada/,
  );
});

test('o modelo de cada capa sai do slug: uma rota nova não muda as outras', () => {
  const pages = collectPages();
  const again = collectPages().reverse();
  for (const page of pages) {
    const other = again.find((item) => item.slug === page.slug);
    assert.deepEqual(other.state, page.state);
  }
});

test('citações de capas no HTML seguem o nome atual', () => {
  const pages = { lab: { file: 'lab.0123456789.jpg' } };
  const html = '<img src="/brand/og/lab.jpg"><img src="/brand/og/lab.abcdefabcd.jpg">';
  assert.equal(staleCoverRefs(html, pages).length, 2);
  const relinked = relinkCovers(html, pages);
  assert.equal(
    relinked,
    '<img src="/brand/og/lab.0123456789.jpg"><img src="/brand/og/lab.0123456789.jpg">',
  );
  assert.deepEqual(staleCoverRefs(relinked, pages), []);
});

test('se uma capa nova falhar, o lote anterior fica intacto', () => {
  const root = copyRoot('falha');
  const before = readdirSync(join(root, 'public/brand/og')).sort();
  const manifestBefore = readFileSync(join(root, MANIFEST_FILE), 'utf8');
  const pages = collectPages().slice(0, 3);
  const rendered = new Map(pages.map((page) => [page.slug, fakeJpeg(1200, 630, page.slug)]));
  rendered.set(pages[2].slug, fakeJpeg(1200, 600, 'cortada'));
  assert.throws(
    () => commitBatch(pages, rendered, { root, tmpDir: join(root, 'tmp'), log: () => {} }),
    /não tem 1200 × 630/,
  );
  assert.deepEqual(readdirSync(join(root, 'public/brand/og')).sort(), before);
  assert.equal(readFileSync(join(root, MANIFEST_FILE), 'utf8'), manifestBefore);
  assert.deepEqual(checkPages(undefined, { root }), []);
});

test('o lote novo troca nomes, manifesto, metatags e citações e apaga só as capas substituídas', () => {
  const root = copyRoot('troca');
  const tmpDir = join(root, 'tmp');
  mkdirSync(tmpDir);
  const pages = collectPages().filter((page) => ['lab', 'lab-vfx'].includes(page.slug));
  const rendered = new Map();
  for (const page of pages) {
    const bytes = fakeJpeg(1200, 630, `nova ${page.slug}`);
    rendered.set(page.slug, bytes);
    writeFileSync(join(tmpDir, `${page.slug}.jpg`), bytes);
  }
  const old = readManifest(root).pages;
  const { pages: next } = commitBatch(pages, rendered, { root, tmpDir, log: () => {} });
  const files = readdirSync(join(root, 'public/brand/og'));
  for (const page of pages) {
    assert.notEqual(next[page.slug].file, old[page.slug].file);
    assert.ok(files.includes(next[page.slug].file));
    assert.ok(!files.includes(old[page.slug].file), `${old[page.slug].file} deveria sair`);
  }
  assert.ok(files.includes(old.landing.file), 'capas de outras rotas ficam');
  const showcase = readFileSync(join(root, 'apps/lab/showcase/index.html'), 'utf8');
  assert.deepEqual(staleCoverRefs(showcase, next), []);
  assert.match(readFileSync(join(root, COVERS_FILE), 'utf8'), new RegExp(next['lab-vfx'].file));
  assert.deepEqual(checkPages(undefined, { root }), []);
});
