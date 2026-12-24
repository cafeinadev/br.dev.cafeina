/**
 * Troca o pôster do Blender pela cena ao vivo (#179): os dois têm a mesma câmera e a mesma luz,
 * então o canvas aparece aos poucos no lugar do pôster. Com movimento reduzido a troca é direta.
 */
const DISSOLVE_MS = 700;

/** Enquanto carrega, o canvas fica invisível sobre o pôster, que segura a altura do palco. */
export function overlay(canvas: HTMLCanvasElement): void {
  Object.assign(canvas.style, { position: 'absolute', inset: '0', opacity: '0' });
}

export function dissolve(poster: HTMLElement, canvas: HTMLCanvasElement, instant: boolean): void {
  const finish = () => {
    Object.assign(canvas.style, { position: '', inset: '', opacity: '' });
    poster.hidden = true;
  };
  if (instant || !canvas.animate) {
    finish();
    return;
  }
  const fade = canvas.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: DISSOLVE_MS,
    easing: 'ease-in-out',
  });
  fade.finished.then(finish, finish);
}
