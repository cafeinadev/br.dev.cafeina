import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] || 'tmp/approved';
const encode = (path) => readFileSync(path).toString('base64');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const [scene, file] of [
    ['estar', 'sala-decorada.png'],
    ['escritorio', 'sala-escritorio.png'],
  ]) {
    const result = await page.evaluate(
      async (sources) => {
        const [base, proposal, mask, output] = await Promise.all(
          sources.map(async (src) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + src;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.naturalWidth;
            canvas.height = image.naturalHeight;
            if (canvas.width !== 1536 || canvas.height !== 1024)
              throw Error('Dimensões inesperadas');
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0);
            return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          }),
        );
        let outside = 0,
          inside = 0,
          changedOutside = 0,
          errors = 0;
        for (let i = 0; i < base.length; i += 4) {
          const m = mask[i] / 255;
          if (m === 0) outside++;
          if (m === 1) inside++;
          let diff = 0;
          for (let k = i; k < i + 3; k++)
            diff = Math.max(diff, Math.abs(output[k] - (base[k] * (1 - m) + proposal[k] * m)));
          if (m === 0 && diff > 0) changedOutside++;
          if (diff > 1.0001) errors++;
        }
        return { outside, inside, changedOutside, errors };
      },
      [
        encode('inputs/real-estate/sala-vazia.png'),
        encode('inputs/real-estate/' + file),
        encode(new URL(scene + '.png', import.meta.url)),
        encode(join(dir, file)),
      ],
    );
    console.log(scene, result);
    assert.ok(result.outside && result.inside && !result.changedOutside && !result.errors);
  }
} finally {
  await browser.close();
}
