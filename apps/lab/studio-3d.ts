/**
 * Estúdio 3D do /lab/spatial/ (2.9 / #74). Este módulo leve liga a lista de projetos e o
 * dialog; a cena Three.js (studio-3d-scene) só é baixada depois do clique em "Entrar no
 * estúdio 3D". Sobre cada objeto fica um <button> HTML posicionado pela projeção da câmera:
 * Tab percorre os objetos, o foco é desenhado sobre eles e o nome é anunciado.
 */
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import { dissolve, overlay } from './poster-dissolve';
import type { ScreenBox, StudioScene } from './studio-3d-scene';
import { mountAudioControl, PENTATONIC } from './spatial-audio';

const MODEL_URL = new URL('./media/estudio.glb', import.meta.url).href;

interface Project {
  id: string;
  item: HTMLElement;
  title: string;
  kind: string;
  text: string;
  link: HTMLAnchorElement;
  button?: HTMLButtonElement;
}

export function mountStudio3d(section: HTMLElement): void {
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector);
  const stage = $<HTMLElement>('#st-stage');
  const poster = $<HTMLImageElement>('#st-poster');
  const firstCanvas = $<HTMLCanvasElement>('#st-canvas');
  const layer = $<HTMLElement>('#st-hotspots');
  const loadBtn = $<HTMLButtonElement>('#st-load');
  const resetBtn = $<HTMLButtonElement>('#st-reset');
  const statusEl = $<HTMLElement>('#st-status');
  const dialog = $<HTMLDialogElement>('#st-dialog');
  if (
    !stage ||
    !poster ||
    !firstCanvas ||
    !layer ||
    !loadBtn ||
    !resetBtn ||
    !statusEl ||
    !dialog
  ) {
    return;
  }
  let canvas: HTMLCanvasElement = firstCanvas;

  const projects: Project[] = Array.from(
    section.querySelectorAll<HTMLElement>('.st-project'),
    (item) => ({
      id: item.dataset.object ?? '',
      item,
      title: item.querySelector('h3')?.textContent?.trim() ?? '',
      kind: item.querySelector('.st-project__kind')?.textContent?.trim() ?? '',
      text: item.querySelector('p:not(.st-project__kind)')?.textContent?.trim() ?? '',
      link: item.querySelector('a')!,
    }),
  );
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: StudioScene | null = null;
  const audioControl = $<HTMLElement>('.audio-control');
  const audio = audioControl ? mountAudioControl(audioControl) : null;
  const boxes = new Map<string, ScreenBox>();
  // Sinal do objeto no lugar dele na tela: a posição muda com a câmera (HRTF).
  const sound = (project: Project, index: number) => {
    const box = boxes.get(project.id);
    const x = box ? (box.x + box.width / 2) * 2 - 1 : 0;
    const y = box ? 1 - (box.y + box.height / 2) * 2 : 0;
    audio?.ping(x, y, PENTATONIC[index % PENTATONIC.length]!, project.title);
  };

  const setStatus = (text: string) => {
    statusEl.textContent = text;
  };

  const markActive = (id: string | null) => {
    for (const project of projects) {
      if (project.id === id) project.item.dataset.active = '';
      else delete project.item.dataset.active;
    }
    stage.dataset.focused = id ?? '';
  };

  const openProject = (project: Project) => {
    $<HTMLElement>('#st-dialog-title')!.textContent = project.title;
    $<HTMLElement>('#st-dialog-kind')!.textContent = project.kind;
    $<HTMLElement>('#st-dialog-text')!.textContent = project.text;
    const link = $<HTMLAnchorElement>('#st-dialog-link')!;
    link.href = project.link.href;
    link.textContent = project.link.firstChild?.textContent ?? 'Abrir';
    if (project.link.rel) link.rel = project.link.rel;
    else link.removeAttribute('rel');
    dialog.showModal();
  };
  dialog.querySelector('[data-st-close]')?.addEventListener('click', () => dialog.close());

  // A câmera entra no objeto e só então o case abre; ao fechar, volta ao enquadramento dele.
  let entering = false;
  let current: Project | null = null;
  const enterProject = async (project: Project) => {
    if (entering) return;
    entering = true;
    current = project;
    try {
      await scene?.enter(project.id);
    } finally {
      entering = false;
    }
    openProject(project);
  };
  dialog.addEventListener('close', () => {
    if (current) scene?.focus(current.id);
  });

  // Posiciona cada botão sobre o retângulo projetado do objeto (frações do palco).
  const onFrame = (frame: Map<string, ScreenBox>) => {
    for (const project of projects) {
      const box = frame.get(project.id);
      if (box) boxes.set(project.id, box);
      if (!box || !project.button) continue;
      const style = project.button.style;
      style.left = `${box.x * 100}%`;
      style.top = `${box.y * 100}%`;
      style.width = `${box.width * 100}%`;
      style.height = `${box.height * 100}%`;
    }
  };

  const buildHotspots = () => {
    layer.replaceChildren();
    projects.forEach((project, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'st-hotspot';
      button.dataset.object = project.id;
      button.setAttribute('aria-label', `${project.title}, ${project.kind}. Abrir projeto`);
      const label = document.createElement('span');
      label.className = 'st-hotspot__label';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = project.title;
      button.append(label);
      button.addEventListener('focus', () => {
        // Só o foco do teclado leva a câmera ao objeto. No clique, o foco chega no pointerdown:
        // mover a câmera ali reposiciona os botões antes do pointerup, e o clique se perde (cai
        // no grupo ou noutro objeto). O clique já entra no objeto por enterProject.
        if (button.matches(':focus-visible')) scene?.focus(project.id);
        else scene?.highlight(project.id);
        markActive(project.id);
        sound(project, index);
        setStatus(`${project.title} (${project.kind}): ${project.text} Enter abre o projeto.`);
      });
      button.addEventListener('blur', () => {
        scene?.highlight(null);
        markActive(null);
      });
      button.addEventListener('pointerenter', () => scene?.highlight(project.id));
      button.addEventListener('pointerleave', () => scene?.highlight(null));
      button.addEventListener('click', () => void enterProject(project));
      button.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step) {
          event.preventDefault();
          projects[(index + step + projects.length) % projects.length]!.button?.focus();
        } else if (event.key === 'Escape') {
          scene?.reset();
          setStatus('Enquadramento do estúdio.');
        }
      });
      project.button = button;
      layer.append(button);
    });
  };

  const fail = (why: string) => {
    canvas.hidden = true;
    layer.hidden = true;
    poster.hidden = false;
    loadBtn.hidden = true;
    stage.dataset.backend = 'poster';
    reportBackend('poster', why);
    setStatus(`Pôster estático: ${why}. A lista abaixo traz todos os projetos.`);
  };

  const load = async () => {
    loadBtn.disabled = true;
    stage.setAttribute('aria-busy', 'true');
    setStatus('Carregando Three.js e o estúdio em glTF…');
    buildHotspots();
    const ids = projects.map((p) => p.id);
    const options = { instant: reduced.matches, onFrame };
    let reason = '';
    try {
      reason = (await webGpuUnavailableReason()) ?? '';
      const { createStudioScene } = await import('./studio-3d-scene');
      canvas.hidden = false;
      overlay(canvas);
      try {
        scene = await createStudioScene(canvas, MODEL_URL, ids, reason !== '', options);
      } catch (error) {
        if (reason) throw error;
        reason = error instanceof Error ? error.message : 'backend recusado';
        const fresh = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(fresh);
        canvas = fresh;
        bindDrag(canvas);
        scene = await createStudioScene(canvas, MODEL_URL, ids, true, options);
      }
    } catch (error) {
      scene = null;
      fail(error instanceof Error ? error.message : 'o estúdio 3D não abriu');
      return;
    } finally {
      stage.removeAttribute('aria-busy');
    }
    // A cena abre no enquadramento do pôster e aparece por cima dele.
    dissolve(poster, canvas, reduced.matches);
    layer.hidden = false;
    loadBtn.hidden = true;
    resetBtn.hidden = false;
    stage.dataset.backend = scene.backend;
    reportBackend(scene.backend, reason);
    const via = scene.backend === 'WebGPU' ? 'WebGPU' : `WebGL2 (WebGPU indisponível: ${reason})`;
    setStatus(`Estúdio 3D ativo em ${via}. Use Tab para percorrer os objetos.`);
    // O foco fica no palco (sem aproximar a câmera); o próximo Tab vai para o primeiro objeto.
    layer.focus({ preventScroll: true });
  };

  // Arrastar o palco gira a câmera dentro dos limites do estúdio.
  const bindDrag = (el: HTMLCanvasElement) => {
    let last: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (event) => {
      if (!scene) return;
      el.setPointerCapture(event.pointerId);
      last = { x: event.clientX, y: event.clientY };
      stage.dataset.dragging = 'true';
    });
    el.addEventListener('pointermove', (event) => {
      if (!scene || !last) return;
      const view = scene.view();
      scene.setView({
        azimuth: view.azimuth - (event.clientX - last.x) * 0.25,
        elevation: view.elevation + (event.clientY - last.y) * 0.15,
      });
      last = { x: event.clientX, y: event.clientY };
    });
    const release = () => {
      last = null;
      delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  };
  bindDrag(canvas);

  loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());
  resetBtn.addEventListener('click', () => {
    scene?.reset();
    markActive(null);
    setStatus('Enquadramento do estúdio.');
  });
  new ResizeObserver(() => scene?.resize()).observe(stage);
}
