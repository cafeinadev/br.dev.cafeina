// Fonte alternativa larga e reproduzível para os testes de 320 px (#114).
//
// Antes, os testes trocavam a fonte por `Verdana, sans-serif`. A Verdana só existe no macOS e no
// Windows: no Linux da CI e no container, o fontconfig a troca por outra família (Inter,
// Liberation ou DejaVu, conforme a máquina), então o mesmo commit passava num lugar e estourava
// em outro. Aqui a fonte vem do próprio repositório: um recorte latino da DejaVu Sans 2.37,
// renomeado para "Cafeina Wide Fallback". Em negrito ela tem as mesmas larguras da Verdana
// (o título de /lab/film/ mediu 373 px nas duas), e é injetada como data: URL, sem depender do
// servidor nem das fontes do sistema.
import { readFileSync } from 'node:fs';

export const WIDE_FALLBACK_FAMILY = 'Cafeina Wide Fallback';

const fontUrl = (weight) => {
  const file = new URL(`./cafeina-wide-fallback-${weight}.woff2`, import.meta.url);
  return `data:font/woff2;base64,${readFileSync(file).toString('base64')}`;
};

const css = [400, 700]
  .map(
    (weight) => `@font-face {
  font-family: '${WIDE_FALLBACK_FAMILY}';
  src: url(${fontUrl(weight)}) format('woff2');
  font-weight: ${weight === 400 ? '100 549' : '550 1000'};
  font-style: normal;
}`,
  )
  .concat(`* { font-family: '${WIDE_FALLBACK_FAMILY}', sans-serif !important; }`)
  .join('\n');

/**
 * Aplica a fonte larga em toda a página, espera os dois pesos carregarem e confere, pelo
 * DevTools Protocol, qual fonte o Chromium usou de fato no primeiro h1. Falha se o h1 não
 * tiver sido desenhado com ela. Devolve as fontes usadas, para o relatório do teste.
 */
export async function applyWideFallback(page) {
  await page.addStyleTag({ content: css });
  const loaded = await page.evaluate(async (family) => {
    await Promise.all([
      document.fonts.load(`400 16px '${family}'`),
      document.fonts.load(`700 16px '${family}'`),
    ]);
    await document.fonts.ready;
    return document.fonts.check(`700 16px '${family}'`);
  }, WIDE_FALLBACK_FAMILY);
  if (!loaded) throw new Error(`${WIDE_FALLBACK_FAMILY} não carregou`);

  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'h1' });
    if (!nodeId) return [];
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    const names = fonts.map((font) => font.familyName);
    if (!names.includes(WIDE_FALLBACK_FAMILY)) {
      throw new Error(
        `h1 desenhado com ${names.join(', ') || 'nenhuma fonte'}, não com ${WIDE_FALLBACK_FAMILY}`,
      );
    }
    return names;
  } finally {
    await cdp.detach();
  }
}

/**
 * Mede o overflow horizontal e o título: devolve `scrollWidth`, `clientWidth`, os elementos
 * que passam da borda direita e as palavras do h1 que quebraram fora de um hífen opcional
 * (`&shy;`). Assim um título salvo por `overflow-wrap: anywhere` ("Cinematogr/aphy") também
 * conta como falha.
 */
export async function measureOverflow(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const clientWidth = root.clientWidth;
    const offenders = [];
    for (const el of document.body.querySelectorAll('*')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.right <= clientWidth + 0.5) continue;
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const { overflowX } = getComputedStyle(p);
        if (overflowX !== 'visible' && p.getBoundingClientRect().right <= clientWidth + 0.5) {
          clipped = true;
          break;
        }
      }
      if (!clipped) {
        const name = el.id
          ? `#${el.id}`
          : el.className
            ? `.${String(el.className).split(' ')[0]}`
            : '';
        offenders.push(`${el.tagName.toLowerCase()}${name} (${Math.round(rect.right)} px)`);
      }
    }

    // Linha de cada letra do h1, pelo último retângulo dela: o hífen gerado por `&shy;` fica no
    // fim da linha anterior e o Chromium o atribui à letra seguinte. As palavras atravessam
    // elementos (o ponto final fica num <span>), então "Cinematography" + "." conta como uma.
    const brokenWords = [];
    const h1 = document.querySelector('h1');
    if (h1) {
      const chars = [];
      const walker = document.createTreeWalker(h1, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent ?? '';
        for (let i = 0; i < text.length; i += 1) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          chars.push({
            ch: text[i],
            line: rects.length ? Math.round(rects[rects.length - 1].top) : null,
          });
        }
      }
      const text = chars.map((c) => c.ch).join('');
      for (const match of text.matchAll(/[^\s\u00ad]+/g)) {
        const word = chars.slice(match.index, match.index + match[0].length);
        const lines = new Set(word.map((c) => c.line).filter((line) => line !== null));
        if (lines.size > 1) brokenWords.push(match[0]);
      }
    }

    return {
      scrollWidth: root.scrollWidth,
      clientWidth,
      offenders: offenders.slice(0, 8),
      brokenWords,
      h1Clipped: h1 ? h1.scrollWidth > h1.clientWidth : false,
    };
  });
}
