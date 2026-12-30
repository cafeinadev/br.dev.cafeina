import type { Page } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { encodeSplats } from '../../scripts/splat-build.mjs';

/**
 * Captura de teste (#210): um disco vermelho na frente e um azul atrás, com 6 mil manchas quase
 * invisíveis em volta para a ordenação passar por vários grupos. De frente o centro é vermelho e,
 * por trás, azul: só uma ordem de profundidade certa dá as duas cores.
 */
function capture(): Buffer {
  const filler = 6000;
  const out = Buffer.alloc((filler + 2) * 32);
  const put = (i: number, pos: number[], scale: number, rgba: number[]) => {
    [...pos, scale, scale, scale].forEach((v, k) => out.writeFloatLE(v, i * 32 + k * 4));
    [...rgba, 255, 128, 128, 128].forEach((v, k) => (out[i * 32 + 24 + k] = v));
  };
  let seed = 11;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < filler; i++)
    put(i, [random(), random(), random()], 0.0005, [128, 128, 128, 3]);
  // O .splat tem -Y para cima e a conversão vira meia volta em X: -Z do arquivo é a frente.
  put(filler, [0, 0, -0.3], 0.12, [255, 0, 0, 255]);
  put(filler + 1, [0, 0, 0.3], 0.12, [0, 0, 255, 255]);
  return gzipSync(encodeSplats(out));
}

/** Serve a captura de teste no lugar do R2 e devolve os pedidos feitos. */
export async function serveCapture(page: Page): Promise<string[]> {
  const body = capture();
  const requests: string[] = [];
  await page.route('https://media.cafeina.dev.br/models/planta.*', async (route) => {
    requests.push(route.request().url());
    await route.fulfill({ body, headers: { 'access-control-allow-origin': '*' } });
  });
  return requests;
}

/** Cor no centro do palco, lida da tela já composta. */
export async function centerColor(page: Page): Promise<'vermelho' | 'azul' | 'outra'> {
  const shot = await page.locator('#gs-stage').screenshot();
  const [red, green, blue] = await page.evaluate(async (data) => {
    const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
    const image = await createImageBitmap(blob);
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(image.width >> 1, image.height >> 1, 1, 1).data];
  }, shot.toString('base64'));
  if (green! > 60) return 'outra';
  if (red! > 180 && blue! < 80) return 'vermelho';
  return blue! > 180 && red! < 80 ? 'azul' : 'outra';
}
