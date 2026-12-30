/**
 * Realidade aumentada (#209). Os links rel="ar" já abrem o Quick Look no iPhone e no iPad sem este
 * módulo. Aqui eles viram botões de WebXR onde o navegador tem immersive-ar, ou somem quando não há
 * nenhum dos dois, e o QR Code leva a página para o celular. O Three.js só chega com o toque.
 */
import './ar-overlay.css';
import config from '../../creative/3d/realidade-aumentada.json';
import type { Room } from './estate-3d-model';

export type ArSubject =
  | { url: string; scale: number }
  | { url: string; scale: number; rooms: Room[]; walls: number; slab: boolean };

const PRODUCT_URL: Record<string, string> = {
  caneca: new URL('./media/caneca.glb', import.meta.url).href,
  'caneca-conica': new URL('./media/caneca-conica.glb', import.meta.url).href,
  'copo-termico': new URL('./media/copo-termico.glb', import.meta.url).href,
};
const FURNITURE_URL = new URL('./media/moveis.glb', import.meta.url).href;

type Mode = 'quicklook' | 'webxr' | 'none';

async function arMode(): Promise<Mode> {
  if (document.createElement('a').relList.supports('ar')) return 'quicklook';
  // Outros navegadores do iPhone usam o mesmo motor e abrem o Quick Look, mas nem todos avisam.
  if (/CriOS|FxiOS|EdgiOS|GSA\//.test(navigator.userAgent)) return 'quicklook';
  const supported = await navigator.xr?.isSessionSupported('immersive-ar').catch(() => false);
  return supported ? 'webxr' : 'none';
}

/** Produto pelo nome do .glb, ou planta-<opção>-<vista>, com os cômodos lidos da página. */
function subjectOf(id: string, rooms?: (plan: string) => Room[]): ArSubject | null {
  const [, plan, viewId] = id.match(/^planta-(\d)-(\w+)$/) ?? [];
  if (plan && rooms) {
    const view = config.vistas.find((item) => item.id === viewId);
    if (!view) return null;
    const { escala: scale, parede: walls } = view;
    return { url: FURNITURE_URL, scale, walls, rooms: rooms(plan), slab: scale < 1 };
  }
  const product = config.produtos.find((item) => item.id === id);
  const url = PRODUCT_URL[id];
  return product && url ? { url, scale: product.metrosPorUnidade } : null;
}

export async function mountAr(block: HTMLElement, rooms?: (plan: string) => Room[]): Promise<void> {
  const status = block.querySelector<HTMLElement>('[data-ar-status]');
  if (!status) return;
  const mode = await arMode();
  block.dataset.arMode = mode;
  const links = [...block.querySelectorAll<HTMLAnchorElement>('a[rel="ar"]')];
  if (mode === 'quicklook') {
    status.textContent = 'Toque na imagem para abrir a câmera.';
    return;
  }
  if (mode === 'none') {
    for (const link of links) link.replaceWith(...link.childNodes);
    status.textContent =
      'Este navegador não abre realidade aumentada. Aponte a câmera do celular para o código: funciona no iPhone, no iPad e no Chrome de um Android com ARCore.';
    return;
  }
  status.textContent = 'Toque na imagem para abrir a câmera. O modelo é baixado nessa hora.';
  for (const link of links) {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(...link.childNodes);
    link.replaceWith(button);
    button.addEventListener('click', () => {
      const subject = subjectOf(link.dataset.arModel ?? '', rooms);
      if (subject) void open(button, subject, status);
    });
  }
}

/** Abre a sessão no próprio toque (o navegador exige) e só então baixa o Three.js e o modelo. */
async function open(button: HTMLButtonElement, subject: ArSubject, status: HTMLElement) {
  const root = document.createElement('div');
  root.className = 'ar-overlay';
  root.innerHTML = `<p role="status"></p><div>
    <button type="button" data-ar-move hidden>Mudar de lugar</button>
    <button type="button" data-ar-turn hidden>Girar</button>
    <button type="button" data-ar-close>Fechar</button></div>`;
  document.body.append(root);
  const say = (text: string) => {
    root.querySelector('p')!.textContent = text;
  };
  button.disabled = true;
  let session: XRSession | undefined;
  let failure = '';
  try {
    session = await navigator.xr!.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root },
    });
    const active = session;
    // Um toque nos botões não pode valer também como toque na mesa.
    root.lastElementChild!.addEventListener('beforexrselect', (event) => event.preventDefault());
    root.querySelector('[data-ar-close]')!.addEventListener('click', () => void active.end());
    say('Carregando o modelo…');
    const { runAr } = await import('./ar-scene');
    await runAr(active, subject, root, say);
  } catch (error) {
    failure = error instanceof Error ? error.message : 'falha desconhecida';
    await session?.end().catch(() => undefined);
  } finally {
    root.remove();
    button.disabled = false;
    button.focus({ preventScroll: true });
  }
  status.textContent = failure
    ? `A realidade aumentada não abriu (${failure}). Toque na imagem para tentar de novo.`
    : 'Câmera fechada. Toque numa imagem para abrir de novo.';
}
