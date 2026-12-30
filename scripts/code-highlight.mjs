// Realce de sintaxe com Shiki, feito só no build: a página recebe spans prontos e nenhum JavaScript.
// Marque o trecho com <code data-lang="css">. As cores ficam em apps/lab/code.css.
import { createHighlighter } from 'shiki';

export const LANGUAGES = ['css', 'glsl', 'html', 'js', 'json', 'shell'];

const BLOCK = /<code data-lang="([^"]*)">([\s\S]*?)<\/code>/g;
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#39;': "'" };

// O Shiki devolve cores: cada uma aqui só identifica um papel, que vira classe no HTML.
const ROLES = { '#000001': 'hl-c', '#000002': 'hl-k', '#000003': 'hl-v' };
const [COMMENT, KEYWORD, VALUE] = Object.keys(ROLES);
const theme = {
  name: 'cafeina',
  type: 'dark',
  fg: '#ffffff',
  bg: '#000000',
  settings: [
    { settings: { foreground: '#ffffff', background: '#000000' } },
    { scope: ['comment', 'punctuation.definition.comment'], settings: { foreground: COMMENT } },
    {
      scope: ['keyword', 'storage', 'entity.name.tag', 'entity.other.attribute-name.class.css'],
      settings: { foreground: KEYWORD },
    },
    {
      scope: ['string', 'constant', 'support.constant', 'keyword.other.unit'],
      settings: { foreground: VALUE },
    },
    {
      // Operadores e o "$" de templates ficam na cor do texto.
      scope: ['keyword.operator', 'string meta.template.expression', 'string meta.embedded'],
      settings: { foreground: '#ffffff' },
    },
  ],
};

let highlighter;

function decode(html) {
  return html.replace(/<[^>]*>|&[^;\s]*;/g, (match) => {
    const char = ENTITIES[match];
    if (!char) throw new Error(`Trecho com data-lang aceita só texto escapado: ${match}`);
    return char;
  });
}

function encode(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function render(lines) {
  // Junta vizinhos do mesmo papel; o espaço em branco não muda de cor e entra no papel atual.
  const runs = [];
  for (const [index, line] of lines.entries()) {
    const tokens = index ? [{ content: '\n' }, ...line] : line;
    for (const { content, color } of tokens) {
      const last = runs.at(-1);
      const role = content.trim() ? ROLES[color?.toLowerCase()] : last?.role;
      if (last && last.role === role) last.text += content;
      else runs.push({ role, text: content });
    }
  }
  return runs
    .map(({ role, text }) => (role ? `<span class="${role}">${encode(text)}</span>` : encode(text)))
    .join('');
}

export async function highlightCode(html) {
  const blocks = [...html.matchAll(BLOCK)];
  if (!blocks.length) return html;
  highlighter ??= createHighlighter({ themes: [theme], langs: LANGUAGES });
  const shiki = await highlighter;
  return html.replace(BLOCK, (_, lang, source) => {
    if (!LANGUAGES.includes(lang)) throw new Error(`data-lang desconhecido: "${lang}"`);
    const code = decode(source);
    // Declaração solta, sem seletor: o Shiki precisa saber que está dentro de uma regra.
    const grammarContextCode = lang === 'css' && !code.includes('{') ? 'a {' : undefined;
    const { tokens } = shiki.codeToTokens(code, { lang, theme: 'cafeina', grammarContextCode });
    return `<code>${render(tokens)}</code>`;
  });
}
