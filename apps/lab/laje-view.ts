/**
 * Laje em camadas (/lab/laje/): liga as medidas à lista de materiais, URL compartilhável,
 * múltiplos cômodos, proposta comercial em PDF (sob demanda) e à cena 3D.
 */
import { laje as SPEC } from '../../creative/3d/blueprint.json';
import { reportBackend, webGpuUnavailableReason } from './gpu-support';
import {
  estimateCommercial,
  type Filling,
  heightHint,
  materialList,
  parseSlabParams,
  planSlab,
  serializeSlabParams,
  type SlabPlan,
  type SlabRoom,
} from './laje-math';
import type { LeadInfo, SignatureStrokes } from './laje-pdf';
import type { Layer, SlabScene } from './laje-scene';
import { dissolve, overlay } from './poster-dissolve';

const MODEL_URL = new URL('./media/laje.glb', import.meta.url).href;
const STAGES = ['Escoras', 'Vigotas', 'Enchimento', 'Tela de aço', 'Concreto'];
const TURN = 8;
const ZOOM = 1.15;

const STORY_CAMERA: Record<
  number,
  { yaw: number; pitch: number; distanceScale?: number; shot?: 'inteira' | 'perto' }
> = {
  1: { yaw: 24, pitch: 18, distanceScale: 1.05, shot: 'inteira' },
  2: { yaw: 40, pitch: 28, distanceScale: 1.0, shot: 'inteira' },
  3: { yaw: 28, pitch: 33, distanceScale: 0.94, shot: 'inteira' },
  4: { yaw: 22, pitch: 26, shot: 'perto' },
  5: { yaw: 32, pitch: 30, distanceScale: 1.0, shot: 'inteira' },
};

const meters = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1 });
const brl = (value: number) =>
  `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function mountSlab(section: HTMLElement): void {
  const root = section.closest('main') ?? document;
  const $ = <T extends Element>(selector: string) => section.querySelector<T>(selector)!;
  const $$ = <T extends Element>(selector: string) => root.querySelector<T>(selector);
  const stage = $<HTMLElement>('#lj-stage');
  const poster = $<HTMLImageElement>('#lj-poster');
  const previewBadge = $<HTMLElement>('#lj-preview-badge');
  let canvas = $<HTMLCanvasElement>('#lj-canvas');
  const form = $<HTMLFormElement>('#lj-form');
  const span = $<HTMLInputElement>('#lj-span');
  const width = $<HTMLInputElement>('#lj-width');
  const list = $<HTMLElement>('#lj-list');
  const hint = $<HTMLElement>('#lj-hint');
  const status = $<HTMLElement>('#lj-status');
  const loadBtn = $<HTMLButtonElement>('#lj-load');
  const tools = $<HTMLElement>('#lj-tools');
  const buildBtn = $<HTMLButtonElement>('#lj-build');
  const cutBtn = $<HTMLButtonElement>('#lj-cut');
  const shotBtn = $<HTMLButtonElement>('#lj-shot');
  const steps = $<HTMLFieldSetElement>('#lj-steps');
  const copyBtn = $<HTMLButtonElement>('#lj-copy');
  const shareBtn = $<HTMLButtonElement>('#lj-share');
  const roomsBox = $<HTMLElement>('#lj-rooms');
  const roomNameInput = $<HTMLInputElement>('#lj-room-name');
  const addRoomBtn = $<HTMLButtonElement>('#lj-add-room');
  const roomListEl = $<HTMLUListElement>('#lj-room-list');
  const tags = [...section.querySelectorAll<HTMLElement>('[data-layer]')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let scene: SlabScene | null = null;
  let storyScene: SlabScene | null = null;
  let inView = true;
  let timer = 0;

  // Proposta & lead
  const quoteTotal = $$<HTMLElement>('#lj-quote-total');
  const quoteM2 = $$<HTMLElement>('#lj-quote-m2');
  const quoteArea = $$<HTMLElement>('#lj-quote-area');
  const quoteRooms = $$<HTMLElement>('#lj-quote-rooms');
  const leadForm = $$<HTMLFormElement>('#lj-lead-form');
  const pdfBtn = $$<HTMLButtonElement>('#lj-pdf-btn');
  const pdfStatus = $$<HTMLElement>('#lj-pdf-status');
  const postActions = $$<HTMLElement>('#lj-post-actions');
  const waLink = $$<HTMLAnchorElement>('#lj-whatsapp');
  const copyCrmBtn = $$<HTMLButtonElement>('#lj-copy-crm');
  const sigCanvas = $$<HTMLCanvasElement>('#lj-sig');
  const sigClearBtn = $$<HTMLButtonElement>('#lj-sig-clear');

  const rooms: SlabRoom[] = [];
  let roomSeq = 1;
  let lastCrmJson = '';

  const say = (text: string, delay = 0) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => (status.textContent = text), delay);
  };

  // --- Medidas, URL e lista --------------------------------------------------------------------
  const read = (): SlabPlan => {
    const data = new FormData(form);
    return planSlab(SPEC, {
      span: Number(span.value),
      width: Number(width.value),
      height: Number(data.get('altura')),
      filling: data.get('enchimento') as Filling,
    });
  };
  let plan!: SlabPlan;

  const activeRooms = (): SlabRoom[] =>
    rooms.length ? rooms : [{ id: 'principal', name: 'Laje principal', plan }];

  const shareUrl = () => new URL(serializeSlabParams(plan), location.href).href;

  const syncPreviewBadge = () => {
    const isDefault =
      Math.abs(plan.span - 4) < 1e-4 &&
      Math.abs(plan.width - 3) < 1e-4 &&
      plan.height === 12 &&
      plan.filling === 'ceramica';
    previewBadge.hidden = scene !== null || isDefault;
  };

  const updateQuote = () => {
    const listRooms = activeRooms();
    const q = estimateCommercial(SPEC, listRooms);
    if (quoteTotal) quoteTotal.textContent = brl(q.total);
    if (quoteM2) quoteM2.textContent = `${brl(q.perSqm)}/m²`;
    if (quoteArea) quoteArea.textContent = `${meters(q.area)} m²`;
    if (quoteRooms)
      quoteRooms.textContent = rooms.length
        ? `${q.rooms} ${q.rooms === 1 ? 'pano' : 'panos'}`
        : '1 pano (Laje principal)';
  };

  const renderRooms = () => {
    roomListEl.replaceChildren();
    for (const room of rooms) {
      const li = document.createElement('li');
      li.className = 'lj-room-chip';
      const label = document.createElement('span');
      const fillLabel = room.plan.filling === 'eps' ? 'EPS' : 'cerâmica';
      label.textContent = `${room.name} (${meters(room.plan.span)} × ${meters(room.plan.width)} m, ${room.plan.height} cm, ${fillLabel})`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remover ${room.name}`);
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        const idx = rooms.findIndex((r) => r.id === room.id);
        if (idx >= 0) rooms.splice(idx, 1);
        renderRooms();
        updateQuote();
        say(`Cômodo ${room.name} removido do orçamento.`);
      });
      li.append(label, remove);
      roomListEl.append(li);
    }
  };

  const update = (syncUrl = false) => {
    plan = read();
    for (const input of [span, width]) {
      const text = meters(Number(input.value));
      input.setAttribute('aria-valuetext', `${text} metros`);
      form.querySelector(`output[for="${input.id}"]`)!.textContent = `${text} m`;
    }
    const rows = materialList(SPEC, plan);
    for (const [id, ...texts] of rows)
      list
        .querySelectorAll(`[data-item="${id}"] > *`)
        .forEach((cell, i) => (cell.textContent = texts[i]!));
    const next = heightHint(plan);
    hint.textContent = next
      ? `Para ${meters(plan.span)} m de vão, o usual é uma laje de ${next} cm ou mais.`
      : '';
    $('[data-layer="enchimento"]').textContent = plan.filling === 'eps' ? 'EPS' : 'Lajota';
    syncPreviewBadge();
    updateQuote();
    scene?.setPlan(plan);
    storyScene?.setPlan(plan);
    if (syncUrl) {
      try {
        history.replaceState(null, '', serializeSlabParams(plan) + location.hash);
      } catch {
        // Ignora ambientes sem suporte a replaceState (ex.: file://)
      }
    }
    return rows;
  };

  const hydrateFromUrl = () => {
    const initial = parseSlabParams(SPEC, location.search);
    span.value = String(initial.span);
    width.value = String(initial.width);
    const hRadio = form.querySelector<HTMLInputElement>(
      `input[name="altura"][value="${initial.height}"]`,
    );
    if (hRadio) hRadio.checked = true;
    const fRadio = form.querySelector<HTMLInputElement>(
      `input[name="enchimento"][value="${initial.filling}"]`,
    );
    if (fRadio) fRadio.checked = true;
  };

  form.addEventListener('submit', (event) => event.preventDefault());
  form.addEventListener('input', () => {
    const rows = update(true);
    const short = rows
      .filter(([id]) => id !== 'malha' && id !== 'escoras')
      .map(([, item, amount]) => `${item}: ${amount}`);
    say(`${short.join('. ')}.`, 500);
  });

  copyBtn.addEventListener('click', async () => {
    let text: string;
    if (rooms.length === 0) {
      const lines = materialList(SPEC, plan).map(
        ([, item, amount, detail]) => `- ${item}: ${amount} (${detail})`,
      );
      text = [
        `Laje pré-moldada de ${meters(plan.span)} × ${meters(plan.width)} m, ${plan.height} cm de altura`,
        ...lines,
        'Estimativa de material. A altura, a armadura e o escoramento dependem do projeto de um engenheiro.',
      ].join('\n');
    } else {
      const quote = estimateCommercial(SPEC, rooms);
      const roomLines = rooms.map(
        (r) =>
          `• ${r.name}: ${meters(r.plan.span)} × ${meters(r.plan.width)} m, ${r.plan.height} cm, ${r.plan.filling === 'eps' ? 'EPS' : 'cerâmica'}`,
      );
      const matLines = quote.lines.map((l) => `- ${l.item}: ${l.amount} (${l.detail})`);
      text = [
        `Orçamento de lajes pré-moldadas (${quote.rooms} panos · ${meters(quote.area)} m²)`,
        ...roomLines,
        ...matLines,
        `Estimativa comercial demonstrativa: ${brl(quote.total)} (${brl(quote.perSqm)}/m²)`,
        'Estimativa de material. A altura, a armadura e o escoramento dependem do projeto de um engenheiro.',
      ].join('\n');
    }
    try {
      await navigator.clipboard.writeText(text);
      say('Lista copiada.');
    } catch {
      say('O navegador não deixou copiar. Selecione a lista e copie.');
    }
  });

  shareBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(shareUrl());
      say('Link desta laje copiado.');
    } catch {
      say('Não foi possível copiar o link. Copie o endereço na barra do navegador.');
    }
  });

  const addCurrentRoom = () => {
    const name = roomNameInput.value.trim() || `Cômodo ${rooms.length + 1}`;
    rooms.push({ id: `pano-${roomSeq++}`, name, plan });
    roomNameInput.value = '';
    renderRooms();
    updateQuote();
    say(`Cômodo ${name} adicionado ao orçamento.`);
  };
  addRoomBtn.addEventListener('click', addCurrentRoom);
  roomNameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addCurrentRoom();
    }
  });

  // --- Cena 3D ---------------------------------------------------------------------------------
  const sync = () => scene?.setRunning(inView && !document.hidden);

  const place = () => {
    const wStage = stage.clientWidth;
    const hStage = stage.clientHeight;
    const items: { tag: HTMLElement; x: number; y: number; w: number; h: number; flip: boolean }[] =
      [];

    for (const tag of tags) {
      const point = scene?.anchor(tag.dataset.layer as Layer);
      tag.hidden = !point;
      if (!point) continue;
      const flip = point.x > wStage - 112;
      tag.toggleAttribute('data-flip', flip);
      const w = tag.offsetWidth || 84;
      const h = tag.offsetHeight || 24;
      const minX = flip ? w + 8 : 8;
      const maxX = Math.max(minX, wStage - (flip ? 8 : w + 8));
      const minY = Math.max(58, h + 34);
      const maxY = Math.max(minY, hStage - 8);
      items.push({
        tag,
        x: Math.min(maxX, Math.max(minX, point.x)),
        y: Math.min(maxY, Math.max(minY, point.y)),
        w,
        h,
        flip,
      });
    }

    // Evita sobreposição entre etiquetas em telas estreitas (ex.: 320px).
    items.sort((a, b) => a.y - b.y);
    for (let i = 1; i < items.length; i++) {
      const cur = items[i]!;
      for (let j = 0; j < i; j++) {
        const prev = items[j]!;
        const leftA = prev.flip ? prev.x - prev.w : prev.x;
        const leftB = cur.flip ? cur.x - cur.w : cur.x;
        const overlapX = leftA < leftB + cur.w + 6 && leftA + prev.w + 6 > leftB;
        const sep = Math.max(24, prev.h + 4);
        if (overlapX && Math.abs(cur.y - prev.y) < sep) {
          cur.y = Math.min(Math.max(58, hStage - 8), prev.y + sep);
        }
      }
    }

    for (const item of items) {
      item.tag.style.translate = `${item.x.toFixed(1)}px ${item.y.toFixed(1)}px`;
    }
  };

  const current = () => Number(new FormData(steps.form!).get('etapa'));
  const settled = () => {
    stage.dataset.settled = String(current());
    say(`Etapa ${current()} de 5: ${STAGES[current() - 1]}.`);
  };
  const setStage = (next: number, restart = false) => {
    delete stage.dataset.settled;
    const radio = steps.querySelector<HTMLInputElement>(`[value="${next}"]`);
    if (radio) radio.checked = true;
    if (!restart) say(`Etapa ${next} de 5: ${STAGES[next - 1]}.`);
    scene?.setStage(next, restart);
  };
  const setShot = (close: boolean) => {
    scene?.setShot(close ? 'perto' : 'inteira');
    shotBtn.setAttribute('aria-pressed', String(close));
  };
  const setCut = (on: boolean) => {
    delete stage.dataset.settled;
    cutBtn.setAttribute('aria-pressed', String(on));
    scene?.setCut(on);
  };
  const pressed = (button: HTMLElement) => button.getAttribute('aria-pressed') === 'true';

  steps.addEventListener('change', () => setStage(current()));
  buildBtn.addEventListener('click', () => {
    setStage(5, true);
    if (!reduced.matches) say('Montando a laje…');
  });
  cutBtn.addEventListener('click', () => setCut(!pressed(cutBtn)));
  shotBtn.addEventListener('click', () => setShot(!pressed(shotBtn)));

  const bind = (el: HTMLCanvasElement) => {
    el.addEventListener('keydown', (event) => {
      if (!scene || event.ctrlKey || event.metaKey || event.altKey) return;
      const { yaw, pitch, zoom } = scene.view();
      const step = Number(event.key);
      if (event.key === 'ArrowLeft') scene.setView({ yaw: yaw - TURN });
      else if (event.key === 'ArrowRight') scene.setView({ yaw: yaw + TURN });
      else if (event.key === 'ArrowUp') scene.setView({ pitch: pitch + TURN });
      else if (event.key === 'ArrowDown') scene.setView({ pitch: pitch - TURN });
      else if (event.key === '+' || event.key === '=') scene.setView({ zoom: zoom * ZOOM });
      else if (event.key === '-' || event.key === '_') scene.setView({ zoom: zoom / ZOOM });
      else if (event.key === '0') setShot(false);
      else if (step >= 1 && step <= 5) setStage(step);
      else return;
      event.preventDefault();
    });

    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    el.addEventListener('pointerdown', (event) => {
      el.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.dataset.dragging = '';
    });
    el.addEventListener('pointermove', (event) => {
      const last = pointers.get(event.pointerId);
      if (!scene || !last) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const { yaw, pitch, zoom } = scene.view();
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [typeof last, typeof last];
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) scene.setView({ zoom: (zoom * distance) / pinch });
        pinch = distance;
      } else
        scene.setView({
          yaw: yaw - (event.clientX - last.x) * 0.4,
          pitch: pitch + (event.clientY - last.y) * 0.3,
        });
    });
    const release = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      pinch = 0;
      if (!pointers.size) delete stage.dataset.dragging;
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener(
      'wheel',
      (event) => {
        if (!scene || document.activeElement !== el) return;
        event.preventDefault();
        scene.setView({ zoom: scene.view().zoom * Math.exp(-event.deltaY * 0.0015) });
      },
      { passive: false },
    );
  };

  let loading: Promise<void> | null = null;
  const load = async () => {
    if (scene) return;
    if (loading) return loading;
    loading = (async () => {
      const byKeyboard = loadBtn.matches(':focus-visible');
      loadBtn.disabled = true;
      stage.setAttribute('aria-busy', 'true');
      say('Carregando a cena…');
      let reason = '';
      try {
        reason = (await webGpuUnavailableReason()) ?? '';
        const { createSlabScene } = await import('./laje-scene');
        const open = (forceWebGL: boolean) =>
          createSlabScene(canvas, MODEL_URL, forceWebGL, {
            plan,
            still: () => reduced.matches,
            onFrame: place,
            onSettle: settled,
            onActiveStage: (active) => {
              const radio = steps.querySelector<HTMLInputElement>(`[value="${active}"]`);
              if (radio) radio.checked = true;
            },
          });
        canvas.hidden = false;
        overlay(canvas);
        try {
          scene = await open(reason !== '');
        } catch (error) {
          if (reason) throw error;
          reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
          const fresh = canvas.cloneNode() as HTMLCanvasElement;
          canvas.replaceWith(fresh);
          canvas = fresh;
          scene = await open(true);
        }
      } catch (error) {
        scene = null;
        canvas.hidden = loadBtn.hidden = true;
        const why = error instanceof Error ? error.message : 'a cena não abriu';
        reportBackend('poster', why);
        stage.dataset.backend = 'poster';
        say(`Imagem estática: ${why}. As medidas e a lista continuam funcionando.`);
        return;
      } finally {
        stage.removeAttribute('aria-busy');
        loading = null;
      }
      stage.dataset.backend = scene.backend;
      previewBadge.hidden = true;
      reportBackend(scene.backend, reason);
      bind(canvas);
      scene.resize();
      scene.setPlan(plan);
      sync();
      place();
      dissolve(poster, canvas, reduced.matches);
      loadBtn.hidden = true;
      tools.hidden = steps.hidden = false;
      if (byKeyboard && document.activeElement === document.body)
        canvas.focus({ preventScroll: true });
      say(`Cena aberta em ${scene.backend}. Arraste para girar ou veja a montagem.`);
    })();
    return loading;
  };

  // --- Jornada 3D guiada pela rolagem (#jornada) e comparativo (#comparativo) ------------------
  const storyStage = root.querySelector<HTMLElement>('#lj-story-stage');
  const storyPoster = root.querySelector<HTMLImageElement>('#lj-story-poster');
  let storyCanvas = root.querySelector<HTMLCanvasElement>('#lj-story-canvas');
  const storyHud = root.querySelector<HTMLElement>('#lj-story-hud');
  const storyLoadBtn = root.querySelector<HTMLButtonElement>('#lj-story-load');
  const storyStatus = root.querySelector<HTMLElement>('#lj-story-status');
  const storyCards = [...root.querySelectorAll<HTMLElement>('[data-story-step]')];
  let storyLoading: Promise<void> | null = null;
  let storyInView = false;
  let storyStep = 1;

  const syncStory = () => storyScene?.setRunning(storyInView && !document.hidden);

  const applyStoryStep = (step: number) => {
    storyStep = step;
    for (const card of storyCards) {
      card.toggleAttribute('data-active', Number(card.dataset.storyStep) === step);
    }
    if (storyHud) storyHud.textContent = `Etapa ${step} de 5 · ${STAGES[step - 1]}`;
    if (storyScene) {
      storyScene.setStage(step);
      const cam = STORY_CAMERA[step];
      if (cam) storyScene.setCamera(cam);
    }
  };

  const loadStory = async () => {
    if (storyScene || !storyStage || !storyPoster || !storyCanvas) return;
    if (storyLoading) return storyLoading;
    storyLoading = (async () => {
      if (storyLoadBtn) storyLoadBtn.disabled = true;
      storyStage.setAttribute('aria-busy', 'true');
      if (storyStatus) storyStatus.textContent = 'Carregando a jornada em 3D…';
      let reason = '';
      try {
        reason = (await webGpuUnavailableReason()) ?? '';
        const { createSlabScene } = await import('./laje-scene');
        const open = (forceWebGL: boolean) =>
          createSlabScene(storyCanvas!, MODEL_URL, forceWebGL, {
            plan,
            still: () => reduced.matches,
            onFrame: () => {},
            onSettle: () => {},
          });
        storyCanvas.hidden = false;
        overlay(storyCanvas);
        try {
          storyScene = await open(reason !== '');
        } catch (error) {
          if (reason) throw error;
          reason = error instanceof Error ? error.message : 'backend WebGPU recusado';
          const fresh = storyCanvas.cloneNode() as HTMLCanvasElement;
          storyCanvas.replaceWith(fresh);
          storyCanvas = fresh;
          storyScene = await open(true);
        }
      } catch (error) {
        storyScene = null;
        if (storyCanvas) storyCanvas.hidden = true;
        if (storyLoadBtn) storyLoadBtn.hidden = true;
        const why = error instanceof Error ? error.message : 'a cena não abriu';
        if (storyStatus)
          storyStatus.textContent = `Prévia estática: ${why}. As etapas continuam legíveis ao lado.`;
        return;
      } finally {
        storyStage.removeAttribute('aria-busy');
        storyLoading = null;
      }
      storyStage.dataset.backend = storyScene.backend;
      storyScene.resize();
      storyScene.setPlan(plan);
      applyStoryStep(storyStep);
      syncStory();
      dissolve(storyPoster, storyCanvas, reduced.matches);
      if (storyLoadBtn) storyLoadBtn.hidden = true;
      if (storyStatus)
        storyStatus.textContent = `Jornada 3D ativa em ${storyScene.backend}. Role pelos capítulos para montar a laje.`;
    })();
    return storyLoading;
  };

  if (storyLoadBtn) {
    storyLoadBtn.hidden = false;
    storyLoadBtn.addEventListener('click', () => void loadStory());
  }

  if (storyStage) {
    new ResizeObserver(() => storyScene?.resize()).observe(storyStage);
    new IntersectionObserver(([entry]) => {
      storyInView = entry?.isIntersecting ?? false;
      // Se o visitante já abriu o 3D no configurador, a jornada ativa automaticamente em 3D.
      if (storyInView && scene && !storyScene) void loadStory();
      syncStory();
    }).observe(storyStage);
  }

  if (storyCards.length) {
    const stepObserver = new IntersectionObserver(
      (entries) => {
        const hit = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!hit) return;
        const step = Number((hit.target as HTMLElement).dataset.storyStep);
        if (step >= 1 && step <= 5 && step !== storyStep) applyStoryStep(step);
      },
      { rootMargin: '-32% 0px -42% 0px', threshold: [0.1, 0.5] },
    );
    for (const card of storyCards) stepObserver.observe(card);
  }

  root.querySelectorAll<HTMLButtonElement>('[data-jump-stage]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const targetStage = Number(btn.dataset.jumpStage);
      if (targetStage >= 1 && targetStage <= 5) {
        applyStoryStep(targetStage);
        if (!storyScene) await loadStory();
        else applyStoryStep(targetStage);
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-pick-filling]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const filling = btn.dataset.pickFilling as Filling;
      const radio = form.querySelector<HTMLInputElement>(
        `input[name="enchimento"][value="${filling}"]`,
      );
      if (radio) radio.checked = true;
      update(true);
      section.scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth', block: 'start' });
      say(
        `Enchimento alterado para ${filling === 'eps' ? 'Blocos de EPS' : 'Lajotas cerâmicas'}.`,
      );
    });
  });

  // --- Assinatura manuscrita (Pointer Events) e proposta PDF -----------------------------------
  const strokes: SignatureStrokes = [];
  if (sigCanvas) {
    const ctx = sigCanvas.getContext('2d');
    let drawing = false;
    let activeStroke: Array<[number, number]> = [];

    const drawAll = () => {
      if (!ctx) return;
      const rect = sigCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (sigCanvas.width !== w || sigCanvas.height !== h) {
        sigCanvas.width = w;
        sigCanvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = '#fdda0d';
      ctx.lineWidth = 2.2 * dpr;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const stroke of strokes) {
        if (stroke.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(stroke[0]![0] * w, stroke[0]![1] * h);
        for (let i = 1; i < stroke.length; i++) ctx.lineTo(stroke[i]![0] * w, stroke[i]![1] * h);
        ctx.stroke();
      }
    };

    const ptFromEvent = (event: PointerEvent): [number, number] => {
      const rect = sigCanvas.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
      const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / Math.max(1, rect.height)));
      return [x, y];
    };

    sigCanvas.addEventListener('pointerdown', (event) => {
      sigCanvas.setPointerCapture(event.pointerId);
      drawing = true;
      activeStroke = [ptFromEvent(event)];
      strokes.push(activeStroke);
      drawAll();
    });
    sigCanvas.addEventListener('pointermove', (event) => {
      if (!drawing) return;
      activeStroke.push(ptFromEvent(event));
      drawAll();
    });
    const endDraw = () => {
      drawing = false;
      activeStroke = [];
    };
    sigCanvas.addEventListener('pointerup', endDraw);
    sigCanvas.addEventListener('pointercancel', endDraw);

    sigClearBtn?.addEventListener('click', () => {
      strokes.length = 0;
      drawAll();
      if (pdfStatus) pdfStatus.textContent = 'Assinatura limpa.';
    });
  }

  leadForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const requiredInputs = [...leadForm.querySelectorAll<HTMLInputElement>('input[required]')];
    const firstEmpty = requiredInputs.find((el) => !el.value.trim());
    for (const el of requiredInputs) {
      el.toggleAttribute('aria-invalid', !el.value.trim());
    }
    if (firstEmpty) {
      firstEmpty.focus();
      if (pdfStatus)
        pdfStatus.textContent =
          'Preencha nome ou empresa, cidade/UF e WhatsApp ou e-mail para gerar o PDF.';
      return;
    }

    const data = new FormData(leadForm);
    const lead: LeadInfo = {
      name: String(data.get('name') ?? '').trim(),
      city: String(data.get('city') ?? '').trim(),
      contact: String(data.get('contact') ?? '').trim(),
      document: String(data.get('document') ?? '').trim() || undefined,
      pourDate: String(data.get('pourDate') ?? '').trim() || undefined,
    };

    const proposalRooms = activeRooms();
    const quote = estimateCommercial(SPEC, proposalRooms);
    const link = shareUrl();

    if (pdfBtn) pdfBtn.disabled = true;
    if (pdfStatus) pdfStatus.textContent = 'Gerando proposta em PDF…';

    try {
      const { downloadSlabPdf } = await import('./laje-pdf');
      const { filename, code } = downloadSlabPdf({
        spec: SPEC,
        rooms: proposalRooms,
        lead,
        shareUrl: link,
        signature: strokes.length ? strokes : undefined,
      });

      const waText = [
        `Proposta de laje ${code}`,
        `Cliente: ${lead.name} (${lead.city})`,
        `Panos: ${quote.rooms} · Área total: ${meters(quote.area)} m²`,
        `Total demonstrativo: ${brl(quote.total)} (${brl(quote.perSqm)}/m²)`,
        `Link 3D: ${link}`,
      ].join('\n');
      if (waLink) waLink.href = `https://wa.me/?text=${encodeURIComponent(waText)}`;

      lastCrmJson = JSON.stringify(
        {
          code,
          issuedAt: new Date().toISOString(),
          lead,
          shareUrl: link,
          quote,
          rooms: proposalRooms.map((r) => ({
            name: r.name,
            span: r.plan.span,
            width: r.plan.width,
            height: r.plan.height,
            filling: r.plan.filling,
          })),
        },
        null,
        2,
      );

      if (postActions) postActions.hidden = false;
      if (pdfStatus)
        pdfStatus.textContent = `Proposta ${code} gerada (${filename}). Pronta para assinatura.`;
    } catch (error) {
      const why = error instanceof Error ? error.message : 'erro inesperado';
      if (pdfStatus) pdfStatus.textContent = `Não foi possível gerar o PDF: ${why}.`;
    } finally {
      if (pdfBtn) pdfBtn.disabled = false;
    }
  });

  copyCrmBtn?.addEventListener('click', async () => {
    if (!lastCrmJson) return;
    try {
      await navigator.clipboard.writeText(lastCrmJson);
      if (pdfStatus) pdfStatus.textContent = 'JSON da proposta copiado para o CRM.';
    } catch {
      if (pdfStatus) pdfStatus.textContent = 'Não foi possível copiar o JSON para o CRM.';
    }
  });

  // --- Inicialização ---------------------------------------------------------------------------
  $<HTMLFieldSetElement>('#lj-measures').disabled = false;
  hydrateFromUrl();
  update(false);
  copyBtn.hidden = shareBtn.hidden = roomsBox.hidden = loadBtn.hidden = false;
  loadBtn.addEventListener('click', () => void load());
  new ResizeObserver(() => scene?.resize()).observe(stage);
  new IntersectionObserver(([entry]) => {
    inView = entry?.isIntersecting ?? true;
    sync();
  }).observe(stage);
  document.addEventListener('visibilitychange', () => {
    sync();
    syncStory();
  });
}
