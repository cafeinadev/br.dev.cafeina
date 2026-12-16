// Contornos desenhados sobre as referências de 1536 × 1024. Incluem as sombras de contato.
import { chromium } from 'playwright';
import { writeFile } from 'node:fs/promises';
const paths = {
  estar: [
    'M215 201 L615 270 L618 513 L212 522 Z',
    'M0 472 L218 461 L220 518 L737 508 L741 550 L774 554 L776 633 L812 645 L1000 655 L1464 741 L1516 927 L1365 919 L1300 1024 L0 1024 Z',
    'M750 555 L811 564 Q820 566 820 582 L820 667 H750 Z',
    'M1100 928 L1104 700 L1124 699 L1127 645 L1330 644 L1364 573 L1488 596 L1491 610 L1453 689 L1476 685 L1474 717 L1513 922 L1195 960 Z',
  ],
  escritorio: [
    'M190 232 L531 277 L532 465 L190 469 Z',
    'M0 546 L205 526 L225 432 L340 436 L363 520 L562 519 L575 393 L766 381 L779 633 L820 683 L751 779 L570 867 L0 897 Z',
    'M743 413 L797 462 L809 525 L786 509 L743 555 Z',
    'M739 773 L1001 707 L1032 646 L1149 644 L1164 617 L1283 615 L1322 551 Q1335 529 1417 546 L1481 557 L1498 586 L1460 690 L1536 733 L1536 1024 L778 1024 Z',
  ],
};
const browser = await chromium.launch();
try {
  const p = await browser.newPage();
  for (const [name, areas] of Object.entries(paths)) {
    const png = await p.evaluate((areas) => {
      const c = document.createElement('canvas');
      c.width = 1536;
      c.height = 1024;
      const ctx = c.getContext('2d');
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = 'white';
      // Suavizar a transição de luz em paredes e piso sem borrar o recorte dos móveis.
      for (const [i, area] of areas.entries()) {
        if (i === 2) continue;
        ctx.filter = 'blur(26px)';
        ctx.lineWidth = 50;
        ctx.strokeStyle = 'white';
        ctx.stroke(new Path2D(area));
        ctx.fill(new Path2D(area));
      }
      for (const area of areas) {
        ctx.filter = 'blur(2px)';
        ctx.fill(new Path2D(area));
      }
      return c.toDataURL().split(',')[1];
    }, areas);
    await writeFile(new URL(name + '.png', import.meta.url), Buffer.from(png, 'base64'));
  }
} finally {
  await browser.close();
}
