/**
 * Som contínuo no Sonic Lab (#206): o ponteiro sobre o visor toca o sintetizador de flow-sound e o
 * visor desenha, em tempo real, a onda e o espectro do que sai para a caixa de som. Os controles
 * nativos de energia e tensão fazem o mesmo pelo teclado.
 */
import { readToken } from '../../src/shared/token-values';
import { mountFlowSound, type Texture } from './flow-sound';

const LABEL: Record<Texture, string> = { electric: 'Elétrica', metal: 'Metal', fluid: 'Líquido' };
/** Velocidade do ponteiro, em larguras do visor por segundo, que leva a energia ao máximo. */
const FULL_SPEED = 2.2;
const BARS = 48;

export function mountSonicFlow(section: HTMLElement): void {
  const panel = section.querySelector<HTMLElement>('#sonic-flow');
  const canvas = panel?.querySelector<HTMLCanvasElement>('#sf-canvas');
  const control = panel?.querySelector<HTMLElement>('.audio-control');
  const energyIn = panel?.querySelector<HTMLInputElement>('#sf-energy');
  const tensionIn = panel?.querySelector<HTMLInputElement>('#sf-tension');
  const readout = panel?.querySelector<HTMLElement>('#sf-readout');
  const pen = canvas?.getContext('2d');
  if (!panel || !canvas || !control || !energyIn || !tensionIn || !readout || !pen) return;

  const accent = readToken('--cd-color-brand-energy') || '#fdda0d';
  const level = (input: HTMLInputElement) => Number(input.value) / 100;
  let texture: Texture = 'electric';
  let analyser: AnalyserNode | null = null;
  let frame = 0;
  let wave = new Float32Array(0);
  let bins = new Uint8Array(0);

  const draw = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    pen.clearRect(0, 0, w, h);
    if (analyser) {
      analyser.getFloatTimeDomainData(wave);
      analyser.getByteFrequencyData(bins);
      // Espectro de 40 Hz a 12 kHz em escala logarítmica, como o ouvido separa os tons.
      const hzPerBin = analyser.context.sampleRate / analyser.fftSize;
      pen.fillStyle = 'rgba(253, 218, 13, 0.24)';
      for (let i = 0; i < BARS; i++) {
        const bin = Math.round((40 * 300 ** (i / (BARS - 1))) / hzPerBin);
        const size = ((bins[Math.min(bin, bins.length - 1)] ?? 0) / 255) * h;
        pen.fillRect((i / BARS) * w, h - size, w / BARS - 1, size);
      }
    }
    pen.strokeStyle = accent;
    pen.lineWidth = 2;
    pen.beginPath();
    const count = analyser ? wave.length : 2;
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const v = analyser ? wave[i]! : 0;
      sum += v * v;
      pen.lineTo((i / (count - 1)) * w, h / 2 - Math.max(-1, Math.min(1, v * 1.6)) * h * 0.46);
    }
    pen.stroke();
    const db = analyser ? 10 * Math.log10(sum / count + 1e-9) : -Infinity;
    readout.textContent =
      db > -80 ? `${LABEL[texture]} · ${Math.round(db)} dB` : `${LABEL[texture]} · em silêncio`;
  };
  const loop = () => {
    draw();
    frame = analyser ? requestAnimationFrame(loop) : 0;
  };

  panel.querySelectorAll<HTMLElement>(':scope > [hidden]').forEach((el) => (el.hidden = false));
  const sound = mountFlowSound(control, {
    mix: { [texture]: 1 },
    energy: level(energyIn),
    tension: level(tensionIn),
    hint: 'Som contínuo ligado: mova o ponteiro no visor ou use Energia e Tensão.',
    onSignal(next) {
      analyser = next;
      if (next) {
        wave = new Float32Array(next.fftSize);
        bins = new Uint8Array(next.frequencyBinCount);
      }
      cancelAnimationFrame(frame);
      loop();
    },
  });

  panel.querySelectorAll<HTMLInputElement>('[name="sf-texture"]').forEach((radio) => {
    const choose = () => {
      if (!radio.checked) return;
      texture = radio.value as Texture;
      sound.mix({ [texture]: 1 });
      if (!analyser) draw();
    };
    radio.addEventListener('change', choose);
    // O navegador pode devolver a escolha anterior ao recarregar a página.
    choose();
  });
  const rest = () => sound.rest(level(energyIn), level(tensionIn));
  energyIn.addEventListener('input', rest);
  tensionIn.addEventListener('input', rest);
  rest();

  let last: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    if (last && event.timeStamp > last.t) {
      const speed = (Math.hypot(x - last.x, y - last.y) * 1000) / (event.timeStamp - last.t);
      const push = Math.min(1, speed / FULL_SPEED);
      sound.gesture(
        level(energyIn) + (1 - level(energyIn)) * push,
        Math.min(1, Math.max(0, 1 - y)),
      );
      sound.pan(x * 2 - 1);
    }
    last = { x, y, t: event.timeStamp };
  });
  canvas.addEventListener('pointerleave', () => {
    last = null;
    sound.pan(0);
  });

  new ResizeObserver(() => {
    if (!frame) draw();
  }).observe(canvas);
  draw();
}
