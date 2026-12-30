/**
 * Luz na sua foto (/lab/ai-studio/#local-depth, #211). O visitante autoriza o download do modelo,
 * escolhe uma foto e a GPU dele calcula a profundidade num worker. O resultado entra no mesmo shader
 * do Depth Parallax das fotos prontas. Nada é pedido à rede antes do clique, e a foto nunca sai daqui.
 */
import { mountDepthParallax } from './depth-parallax';
import { webGpuUnavailableReason } from './gpu-support';
import { MODEL_CACHE } from './local-depth-cache';
import type { LocalDepthReport, LocalDepthRequest } from './local-depth-worker';
import catalog from './media/ai-models.json';

const { url, bytes, sha256 } = catalog.models[0]!;
/** Maior lado da foto mostrada; a rede trabalha com cerca de 518 × 518. */
const MAX_SIDE = 1600;

const decimal = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const megabytes = (value: number) => decimal.format(value / 1e6);
const SIZE = `${megabytes(bytes)} MB`;

export async function mountLocalDepth(section: HTMLElement): Promise<void> {
  const parallax = mountDepthParallax(section);
  const find = <T extends HTMLElement>(id: string) => section.querySelector<T>(`#${id}`)!;
  const status = find('ld-status');
  const progress = find<HTMLProgressElement>('ld-progress');
  const start = find<HTMLButtonElement>('ld-start');
  const cancel = find<HTMLButtonElement>('ld-cancel');
  const pick = find('ld-pick');
  const file = find<HTMLInputElement>('ld-file');
  const forget = find<HTMLButtonElement>('ld-forget');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let worker: Worker | undefined;
  let photo: HTMLCanvasElement | undefined;
  let photoUrl = '';

  const say = (text: string) => {
    status.textContent = text;
  };
  const show = (...visible: HTMLElement[]) => {
    for (const el of [progress, start, cancel, pick, forget]) el.hidden = !visible.includes(el);
  };
  const stop = () => {
    worker?.terminate();
    worker = undefined;
  };
  const saved = async () =>
    Boolean(await caches.match(url, { cacheName: MODEL_CACHE }).catch(() => undefined));

  /** Estado inicial, sem worker: oferece o download ou o modelo que já está no aparelho. */
  const offer = async (notice = '') => {
    stop();
    const stored = await saved();
    start.textContent = stored ? 'Abrir o modelo salvo' : `Baixar o modelo (${SIZE})`;
    const next = stored
      ? 'O modelo já está neste aparelho. Abrir não baixa nada.'
      : `Para calcular a profundidade aqui, o navegador precisa baixar um modelo de ${SIZE}. Nada é baixado antes do seu clique.`;
    say(notice ? `${notice} ${next}` : next);
    show(start, ...(stored ? [forget] : []));
  };

  const ready = (text: string) => {
    say(text);
    file.disabled = false;
    show(pick, forget);
  };

  const receive = async (message: LocalDepthReport) => {
    if (message.stage === 'download') {
      progress.value = message.bytes / bytes;
      progress.setAttribute('aria-valuetext', `${megabytes(message.bytes)} de ${SIZE}`);
    } else if (message.stage === 'verify') {
      progress.removeAttribute('value');
      say('Conferindo o SHA-256 e preparando a placa de vídeo.');
    } else if (message.stage === 'ready') {
      const accel = [
        ...(message.features.f16 ? ['f16'] : []),
        ...(message.features.subgroups ? ['subgrupos'] : []),
      ];
      const suffix = accel.length ? ` (${accel.join(' + ')})` : '';
      ready(`Modelo pronto${suffix}. Escolha uma foto: ela fica só neste aparelho.`);
    } else if (message.stage === 'infer') {
      progress.value = message.done;
    } else if (message.stage === 'layers' && photo) {
      const { bg, fg, depth, bgLight, light, focus } = message.layers;
      // Mantém a nitidez original da foto no interior do recorte e a cor estendida do worker na franja.
      const fgCanvas = document.createElement('canvas');
      fgCanvas.width = photo.width;
      fgCanvas.height = photo.height;
      const ctx = fgCanvas.getContext('2d')!;
      const mask = new OffscreenCanvas(fg.width, fg.height);
      mask.getContext('2d')!.putImageData(fg, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(photo, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(mask, 0, 0, fgCanvas.width, fgCanvas.height);
      parallax?.show('sua-foto', {
        url: photoUrl,
        label: 'Sua foto',
        // Duas camadas sintetizadas localmente (#233): silhueta com alfa e fundo preenchido atrás dela.
        layers: [bg, fgCanvas, depth, bgLight, light],
        aspect: photo.width / photo.height,
        focus,
        exposure: 0.55,
      });
      ready(
        `Pronto em ${decimal.format(message.ms / 1000)} s, neste aparelho. Mova o ponteiro sobre a foto ou use os controles.`,
      );
      file.value = '';
    } else if (message.stage === 'error') {
      await offer(`Não deu certo: ${message.error}.`);
    }
  };

  start.addEventListener('click', () => {
    worker = new Worker(new URL('./local-depth-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<LocalDepthReport>) => void receive(data);
    worker.onerror = (event) => {
      event.preventDefault();
      void offer('Não deu certo: o worker não abriu.');
    };
    progress.value = 0;
    say(`Baixando ${SIZE}.`);
    show(progress, cancel);
    cancel.focus();
    worker.postMessage({ model: { url, bytes, sha256 } } satisfies LocalDepthRequest);
  });

  cancel.addEventListener('click', () => {
    void offer('Cancelado.').then(() => start.focus());
  });

  forget.addEventListener('click', async () => {
    await caches.delete(MODEL_CACHE).catch(() => false);
    await offer('Modelo apagado deste aparelho.');
    start.focus();
  });

  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    if (!chosen || !worker) return;
    const target = worker;
    const image = await createImageBitmap(chosen).catch(() => null);
    if (!image)
      return say('Este arquivo não abriu como imagem. Tente uma foto em JPEG, PNG ou WebP.');
    const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
    photo = document.createElement('canvas');
    photo.width = Math.max(1, Math.round(image.width * scale));
    photo.height = Math.max(1, Math.round(image.height * scale));
    const context = photo.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, photo.width, photo.height);
    image.close();
    URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(chosen);
    progress.value = 0;
    file.disabled = true;
    say('Calculando a profundidade na sua placa de vídeo.');
    show(progress, cancel);
    const bitmap = await createImageBitmap(photo);
    target.postMessage({ photo: bitmap } satisfies LocalDepthRequest, [bitmap]);
  });

  /** Com movimento reduzido o palco é uma foto parada, então não há luz para acender. */
  const settle = async () => {
    if (reduced.matches) {
      stop();
      say(
        'Seu sistema pede movimento reduzido, então o palco mostra as fotos prontas, paradas, e nenhum modelo é baixado.',
      );
      return show();
    }
    const missing = await webGpuUnavailableReason();
    if (reduced.matches) return;
    if (!missing) return offer();
    say(
      `A sua foto precisa de um navegador com WebGPU e de uma placa de vídeo compatível, e aqui falta isso (${missing}). As três fotos prontas abaixo funcionam normalmente.`,
    );
    show();
  };
  reduced.addEventListener('change', () => void settle());
  await settle();
  find('ld-own').hidden = false;
}
