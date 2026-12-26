// Trilha do reel, sintetizada em código (sem banco de sons): estalos do raio na abertura, pulso
// grave, notas curtas e um impacto em cada corte. A semente é fixa, então o arquivo sai sempre igual.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const RATE = 48_000;
const TOTAL = 20;
const CUTS = [2, 5, 9, 12, 16.5];
const TAU = Math.PI * 2;
const left = new Float64Array(TOTAL * RATE);
const right = new Float64Array(TOTAL * RATE);
let seed = 7;
const noise = () => {
  seed = (seed * 16807) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
};
const midi = (note) => 440 * 2 ** ((note - 69) / 12);

/** Soma um som de `length` segundos; `wave(t)` devolve a amostra e `pan` vai de -1 a 1. */
function add(start, length, pan, wave) {
  const from = Math.round(start * RATE);
  const [l, r] = [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];
  for (let i = 0; i < length * RATE && from + i < left.length; i++) {
    const value = wave(i / RATE);
    left[from + i] += value * l;
    right[from + i] += value * r;
  }
}

const kick = (at, gain) =>
  add(
    at,
    0.4,
    0,
    (t) => Math.sin(TAU * (48 * t + 5 * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 9) * gain,
  );
const pluck = (at, note, gain, pan) =>
  add(at, 1.4, pan, (t) => {
    const f = midi(note);
    const tone = Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 6);
    return tone * Math.min(1, t * 300) * Math.exp(-t * 4.2) * gain;
  });
const crackle = (at, gain, pan) =>
  add(at, 0.22, pan, (t) => (Math.abs(noise()) > 0.86 ? noise() : 0) * Math.exp(-t * 16) * gain);
/** Sopro que cresce até o corte. */
const rise = (at, length, gain) => {
  let low = 0;
  add(at - length, length, 0, (t) => {
    const p = t / length;
    low += (noise() - low) * (0.02 + 0.2 * p);
    return low * p * p * gain;
  });
};
const impact = (at, gain) => {
  kick(at, gain);
  let low = 0;
  add(at, 0.9, 0, (t) => {
    low += (noise() - low) * 0.12;
    return low * Math.exp(-t * 6) * gain * 0.6;
  });
};

// Cama grave: uma nota por cena, trocada no corte.
[...CUTS, TOTAL].reduce((start, end, i) => {
  const f = midi([33, 33, 36, 31, 33, 33][i]);
  add(start, end - start + 0.3, 0, (t) => {
    const edge = Math.min(1, t * 5, (end - start + 0.3 - t) * 3.3);
    return (
      (Math.sin(TAU * f * t) +
        0.5 * Math.sin(TAU * f * 1.503 * t) +
        0.25 * Math.sin(TAU * f * 2.004 * t)) *
      edge *
      0.085
    );
  });
  return end;
}, 0);

// O raio pulsa e solta arcos.
[0.45, 0.95, 1.4].forEach((at, i) => {
  crackle(at, 0.4, [-0.5, 0.5, 0][i]);
  kick(at, 0.28);
});
for (let at = 2; at < 16.4; at += 0.5) if (!CUTS.includes(at)) kick(at, at % 1 ? 0.16 : 0.3);
const scale = [57, 60, 64, 67, 69, 72, 76];
[0, 2, 4, 3, 5, 4, 2, 6, 5, 3].forEach((step, i, line) => {
  for (let at = 2 + i * 0.75; at < 16.4; at += line.length * 0.75)
    pluck(at, scale[step], 0.11, i % 2 ? 0.45 : -0.45);
});
for (const at of CUTS) {
  rise(at, 0.55, 0.9);
  impact(at, 0.55);
}
// Assinatura: três notas enquanto o nome aparece.
[69, 76, 81].forEach((note, i) => pluck(17.5 + i * 0.16, note, 0.2, (i - 1) * 0.4));

const peak = left.reduce((max, v, i) => Math.max(max, Math.abs(v), Math.abs(right[i])), 0);
const data = Buffer.alloc(44 + left.length * 4);
data.write('RIFF', 0);
data.writeUInt32LE(36 + left.length * 4, 4);
data.write('WAVEfmt ', 8);
data.writeUInt32LE(16, 16);
data.writeUInt16LE(1, 20);
data.writeUInt16LE(2, 22);
data.writeUInt32LE(RATE, 24);
data.writeUInt32LE(RATE * 4, 28);
data.writeUInt16LE(4, 32);
data.writeUInt16LE(16, 34);
data.write('data', 36);
data.writeUInt32LE(left.length * 4, 40);
left.forEach((value, i) => {
  const fade = Math.min(1, (left.length - i) / (RATE * 0.6)) * (0.84 / peak) * 32767;
  data.writeInt16LE(Math.round(value * fade), 44 + i * 4);
  data.writeInt16LE(Math.round(right[i] * fade), 46 + i * 4);
});
const out = resolve(import.meta.dirname, 'assets/planos');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'trilha.wav'), data);
