import { mountRenderer } from './canvas-renderer';
import type { RingState } from './hero-rings-render';

/** A escultura entra, repousa e responde ao ponteiro e aos grupos do menu. */
export function mountHeroRings(hero: HTMLElement): void {
  const art = hero.querySelector<HTMLElement>('.hub-hero__art');
  const photo = art?.querySelector('img');
  const button = hero.querySelector<HTMLButtonElement>('.hub-hero__pause');
  if (!art?.querySelector('canvas') || !photo || !button) return;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const state: RingState = {
    paused: reduced.matches,
    x: 0,
    y: 0,
    hover: false,
    group: -1,
    clicks: 0,
  };
  let paused = false;
  const show = () => {
    state.paused = paused || reduced.matches;
    const canvas = art.querySelector('canvas')!;
    const available = ['worker', 'main'].includes(canvas.dataset.renderer ?? '');
    button.hidden = !available || reduced.matches;
    canvas.hidden = !available || reduced.matches;
    photo.hidden = !canvas.hidden;
    button.toggleAttribute('data-paused', paused);
    button.textContent = paused ? 'Retomar anéis' : 'Pausar anéis';
  };
  const { sync, queue } = mountRenderer(
    art,
    state,
    () => new Worker(new URL('./hero-rings-worker.ts', import.meta.url), { type: 'module' }),
    async (canvas, report) => (await import('./hero-rings-render')).startRings(canvas, report),
    show,
  );
  button.addEventListener('click', () => {
    paused = !paused;
    show();
    sync();
  });
  reduced.addEventListener('change', () => {
    show();
    sync();
  });
  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || state.paused) return;
    const box = art.getBoundingClientRect();
    state.x = event.clientX - box.left;
    state.y = event.clientY - box.top;
    state.hover = true;
    queue();
  });
  hero.addEventListener('pointerleave', () => {
    state.hover = false;
    queue();
  });
  art.addEventListener('click', () => {
    if (state.paused) return;
    state.clicks++;
    sync();
  });

  const groups = document.querySelectorAll('.hub-index .experience-index__group');
  const shape = (index: number) => {
    state.group = index;
    queue();
  };
  groups.forEach((group, k) => {
    for (const enter of ['pointerenter', 'focusin']) group.addEventListener(enter, () => shape(k));
    for (const leave of ['pointerleave', 'focusout'])
      group.addEventListener(leave, () => shape(-1));
  });
}
