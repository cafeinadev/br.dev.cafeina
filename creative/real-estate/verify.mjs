// Teste de integração opcional com o servidor local. Não roda na CI do site.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { execute, recipes } from '../../scripts/real-estate.mjs';
const browser = await chromium.launch();
const json = (name) =>
  JSON.parse(readFileSync(new URL('comfyui/' + name + '.json', import.meta.url)));
function editorPrompt(recipe) {
  const { nodes, links } = json(recipe);
  const graph = {};
  for (const { id, type, inputs, widgets_values: values } of nodes) {
    const args = {};
    for (const input of inputs) {
      const [, src, slot] = links.find((link) => link[0] === input.link);
      args[input.name] = [String(src), slot];
    }
    if (type === 'ImageCompositeMasked') [args.x, args.y, args.resize_source] = values;
    if (type === 'LoadImage') args.image = values[0];
    if (type === 'SaveImage') args.filename_prefix = values[0];
    graph[id] = { class_type: type, inputs: args };
  }
  return graph;
}
try {
  const page = await browser.newPage();
  for (const recipe of Object.values(recipes))
    for (const editor of [false, true]) {
      const graph = editor ? editorPrompt(recipe) : json(recipe + '-api').prompt;
      for (const mask of [[0], [255], [0, 128, 255]]) {
        const inputs = await page.evaluate(
          ({ mask, editor }) => {
            function sample(colors) {
              const c = document.createElement('canvas');
              c.width = 96;
              c.height = 32;
              const ctx = c.getContext('2d');
              colors.forEach((color, i) => {
                ctx.fillStyle = color;
                ctx.fillRect((96 * i) / colors.length, 0, 96 / colors.length, 32);
              });
              return c.toDataURL().split(',')[1];
            }
            return [
              sample(['#141414']),
              sample(['#dcdcdc']),
              sample(
                mask.map((v) =>
                  editor
                    ? 'rgba(0,0,0,' + (1 - v / 255) + ')'
                    : 'rgb(' + v + ',' + v + ',' + v + ')',
                ),
              ),
            ];
          },
          { mask, editor },
        );
        const files = Object.fromEntries(inputs.map((s, i) => [i + 1, Buffer.from(s, 'base64')]));
        const reference = new URL(
          'references/' +
            recipe +
            '-' +
            (editor ? 'editor' : 'api') +
            '-' +
            mask.join('-') +
            '.png',
          import.meta.url,
        );
        const data =
          process.argv[2] === '--offline'
            ? readFileSync(reference)
            : (await execute(graph, files, { server: process.argv[2] })).data;
        const { errors: diff, png } = await page.evaluate(
          async ({ b64, mask }) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + b64;
            await img.decode();
            if (img.naturalWidth !== 96 || img.naturalHeight !== 32)
              throw Error('Dimensões da referência');
            const c = document.createElement('canvas');
            c.width = 96;
            c.height = 32;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const pixels = ctx.getImageData(0, 0, 96, 32).data;
            let errors = 0;
            for (let i = 0; i < pixels.length; i += 4) {
              const m = mask[Math.floor((((i / 4) % 96) * mask.length) / 96)];
              const expected = 20 + (200 * m) / 255;
              if ([0, 1, 2].some((k) => Math.abs(pixels[i + k] - expected) > (m === 128 ? 1 : 0)))
                errors++;
            }
            return { errors, png: c.toDataURL().split(',')[1] };
          },
          { b64: data.toString('base64'), mask },
        );
        console.log(recipe, editor ? 'editor' : 'api', mask, diff);
        assert.equal(diff, 0);
        if (process.argv[3] === '--record') writeFileSync(reference, Buffer.from(png, 'base64'));
      }
    }
} finally {
  await browser.close();
}
