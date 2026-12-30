// Worker da foto do visitante (#211): guarda o modelo, confere o SHA-256 e roda a rede na GPU. A foto
// chega por postMessage e as camadas voltam do mesmo jeito. O único pedido de rede é o do modelo.
import { MODEL_CACHE } from './local-depth-cache';
import {
  createDepthEngine,
  type DepthEngine,
  type DepthEngineFeatures,
} from './local-depth-engine';
import { buildLayers, inferenceSize, type PhotoLayers } from './local-depth-layers';

export interface ModelFile {
  url: string;
  bytes: number;
  sha256: string;
}

export type LocalDepthRequest = { model: ModelFile } | { photo: ImageBitmap };

export type LocalDepthReport =
  | { stage: 'download'; bytes: number }
  | { stage: 'verify' }
  | { stage: 'ready'; features: DepthEngineFeatures }
  | { stage: 'infer'; done: number }
  | { stage: 'layers'; layers: PhotoLayers; ms: number }
  | { stage: 'error'; error: string };

const report = (message: LocalDepthReport, transfer: Transferable[] = []) =>
  (self as unknown as Worker).postMessage(message, transfer);

async function verified(file: ArrayBuffer, { bytes, sha256 }: ModelFile): Promise<boolean> {
  if (file.byteLength !== bytes) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', file));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') === sha256;
}

async function download({ url, bytes }: ModelFile): Promise<ArrayBuffer> {
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store', // a cópia fica no Cache Storage; no cache HTTP seriam mais 25 MB
  }).catch(() => null);
  if (!response?.ok || !response.body) throw new Error('o modelo não pôde ser baixado agora');
  const file = new Uint8Array(bytes);
  let loaded = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (loaded + value.length > bytes) throw new Error('o arquivo recebido não é o esperado');
    file.set(value, loaded);
    loaded += value.length;
    report({ stage: 'download', bytes: loaded });
  }
  return file.buffer.slice(0, loaded);
}

async function loadModel(model: ModelFile): Promise<ArrayBuffer> {
  // Sem Cache Storage (modo privado, cota cheia) o modelo vale só para esta visita.
  const cache = await caches.open(MODEL_CACHE).catch(() => null);
  const saved = await (await cache?.match(model.url))?.arrayBuffer();
  if (saved) {
    report({ stage: 'verify' });
    if (await verified(saved, model)) return saved;
    await cache?.delete(model.url);
  }
  const file = await download(model);
  report({ stage: 'verify' });
  if (!(await verified(file, model)))
    throw new Error('o arquivo recebido não passou na conferência do SHA-256');
  for (const old of (await cache?.keys()) ?? []) await cache?.delete(old);
  await cache?.put(model.url, new Response(file)).catch(() => {});
  return file;
}

let engine: DepthEngine | undefined;

async function relight(photo: ImageBitmap) {
  if (!engine) throw new Error('o modelo ainda não está pronto');
  const started = performance.now();
  const { width, height } = inferenceSize(photo.width, photo.height, engine.side, engine.patch);
  const context = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  })!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(photo, 0, 0, width, height);
  photo.close();
  const pixels = context.getImageData(0, 0, width, height);
  const depth = await engine.run(pixels, (done) => report({ stage: 'infer', done }));
  const layers = buildLayers(depth, pixels);
  report({ stage: 'layers', layers, ms: performance.now() - started }, [
    layers.bg.data.buffer,
    layers.fg.data.buffer,
    layers.depth.data.buffer,
    layers.bgLight.data.buffer,
    layers.light.data.buffer,
  ]);
}

self.onmessage = async ({ data }: MessageEvent<LocalDepthRequest>) => {
  try {
    if ('photo' in data) return await relight(data.photo);
    engine = await createDepthEngine(await loadModel(data.model));
    report({ stage: 'ready', features: engine.features });
  } catch (error) {
    report({ stage: 'error', error: error instanceof Error ? error.message : String(error) });
  }
};
