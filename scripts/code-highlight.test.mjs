import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { highlightCode } from './code-highlight.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const pages = globSync('apps/lab/**/*.html', { cwd: ROOT, exclude: ['**/node_modules/**'] });

test('colore o trecho e mantém o texto e o escape', async () => {
  const source = "/* a &amp; b */\n@property --x { syntax: '&lt;angle&gt;'; }";
  const html = await highlightCode(`<pre><code data-lang="css">${source}</code></pre>`);
  assert.match(html, /<span class="hl-c">\/\* a &amp; b \*\/\s*<\/span>/);
  assert.match(html, /<span class="hl-k">@property<\/span>/);
  assert.match(html, /<span class="hl-v">'&lt;angle&gt;'<\/span>/);
  assert.equal(html.replace(/<\/?span[^>]*>/g, ''), `<pre><code>${source}</code></pre>`);
});

test('declaração CSS sem seletor também é colorida', async () => {
  assert.match(await highlightCode('<code data-lang="css">top: 4px;</code>'), /hl-v">4px</);
});

test('página sem trecho marcado não muda', async () => {
  const html = '<p><code>:has()</code></p>';
  assert.equal(await highlightCode(html), html);
});

test('recusa linguagem desconhecida e HTML não escapado', async () => {
  await assert.rejects(highlightCode('<code data-lang="cobol">x</code>'), /data-lang desconhecido/);
  await assert.rejects(highlightCode('<code data-lang="html"><b></code>'), /só texto escapado/);
});

test('todo trecho fixo do Lab tem linguagem e a página importa as cores', async () => {
  for (const page of pages) {
    const html = readFileSync(resolve(ROOT, page), 'utf8');
    // Trechos com id são reescritos pelo JavaScript; o prompt do retrato é texto, não código.
    for (const [tag] of html.matchAll(/(?<=<pre[^>]*>)<code[^>]*>/g)) {
      assert.match(tag, /data-lang=| id=|data-portrait-prompt/, `${page}: ${tag}`);
    }
    if (html.includes('data-lang=')) {
      assert.match(html, /@import '[./]+\/code\.css'/, page);
      assert.match(await highlightCode(html), /class="hl-/, page);
    }
  }
});
