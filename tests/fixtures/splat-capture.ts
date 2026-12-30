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

/**
 * Uma única mancha cinza na origem com Harmônicos Esféricos de grau 2 (#234):
 * de frente (azimute 0°) o reflexo dependente de ângulo acende vermelho; por trás (180°), azul,
 * enquanto o termo de grau 2 (2z²-x²-y²) zera o canal verde nos dois polos.
 */
export async function serveShCapture(page: Page): Promise<void> {
  const raw = Buffer.alloc(32);
  [0, 0, 0, 0.22, 0.22, 0.22].forEach((v, k) => raw.writeFloatLE(v, k * 4));
  [128, 128, 128, 255, 255, 128, 128, 128].forEach((v, k) => (raw[24 + k] = v));
  const sh = new Float32Array(24);
  // Base 1 (eixo Z, grau 1): após meia volta em X vira [-1.4, 0, +1.4].
  sh[3] = 1.4;
  sh[5] = -1.4;
  // Base 5 (2z²-x²-y², grau 2): apaga o verde quando olhado ao longo de ±Z.
  sh[16] = -1.1;
  const body = gzipSync(encodeSplats(raw, { sh, shDegree: 2 }));
  await page.route('https://media.cafeina.dev.br/models/planta.*', async (route) => {
    await route.fulfill({ body, headers: { 'access-control-allow-origin': '*' } });
  });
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
