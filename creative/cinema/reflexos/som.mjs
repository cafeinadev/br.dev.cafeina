// REFLEXOS | Banda sonora original. Synthesized stereo, 48 kHz.
import { writeFileSync } from 'node:fs';
const rate = 48000,
  T = 8.5,
  n = T * rate,
  l = new Float32Array(n),
  r = new Float32Array(n);
const { sin, cos, exp, pow, PI, sqrt, tanh } = Math,
  tau = PI * 2;
let seed = 132321;
const rand = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const noise = () => rand() * 2 - 1;
function add(i, a, p = 0) {
  if (i < 0 || i >= n) return;
  l[i] += a * sqrt(1 - p);
  r[i] += a * sqrt(1 + p);
}
const gauss = (x) => exp(-x * x);
const rise = (a, b, x) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
function filter(hz) {
  const k = 1 - exp((-tau * hz) / rate);
  let y = 0;
  return (a) => (y += k * (a - y));
}
// Street. Far traffic, air, tyres spraying water across the stereo field.
for (let ch = 0; ch < 3; ch++) {
  let sub = filter(38),
    lo = filter(175),
    lo2 = filter(350),
    h = filter(1500),
    h2 = filter(5200),
    hh = filter(10000),
    band = filter(900),
    moto = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate,
      z = noise(),
      x = lo(z) - sub(z),
      mid = lo2(z),
      b = band(z),
      k = h(z),
      d = h2(z),
      e = hh(z);
    const m = gauss((t - 0.66) / 0.64),
      swipe = gauss((t - 0.68) / 0.32);
    const close = rise(1.13, 2.2, t) * rise(7.35, 6.47, t);
    const a = 0.37 * x + 0.046 * (b - mid) + 0.029 * (d - k) + 0.006 * (e - d);
    add(i, a * (1 - 0.6 * close) * (ch === 0 ? 0.92 : 0.65), [0, -0.91, 0.91][ch]);
    moto += (tau * (84 + 17 * (1 - tanh((t - 0.64) * 3)))) / rate;
    const motor = 0.022 * sin(moto) + 0.012 * sin(2 * moto + 0.43) + 0.008 * sin(3 * moto);
    add(
      i,
      ((ch == 0 ? motor : 0) + 0.23 * mid + 0.051 * (k - mid) + 0.055 * (e - k) * swipe) * m * 0.76,
      0.91 * tanh((t - 0.56) * 3.9),
    );
  }
}
// Drops on pavement, secondary splashes. Resonant bubble with rising pitch.
function drop(time, freq, amp, pan, decay, bub = 0.3) {
  const low = filter(freq * 1.6),
    h = filter(9800),
    m = filter(freq * 0.5);
  let phase = 0;
  for (let j = 0; j < rate * decay * 7; j++) {
    let t = j / rate;
    let z = noise(),
      air = h(z) - m(z),
      body = low(z);
    phase += (tau * freq * (1 + 0.26 * (1 - exp(-t * 25)))) / rate;
    let peak = exp(-t / decay) * (1 - exp(-t * 2500));
    let tick = (air * 0.36 + body * 0.7) * exp((-t * 2.2) / decay);
    add(
      Math.round(time * rate) + j,
      amp * (tick + peak * (bub * sin(phase) + 0.13 * sin(2.33 * phase))),
      pan,
    );
  }
}
for (let j = 0; j < 1430; j++) {
  const t = rand() * T,
    p = noise() * 0.99;
  drop(
    t,
    680 + rand() * 3600,
    (0.003 + rand() ** 4 * 0.029) * (1 - 0.78 * gauss((t - 4.1) / 1.72)),
    p,
    0.002 + rand() * 0.009,
    0.11,
  );
}
for (let [time, f, p, a] of [
  [0.29, 1740, -0.66, 0.058],
  [1.26, 974, -0.66, 0.078],
  [2.17, 1420, 0.74, 0.088],
  [3.16, 2012, -0.85, 0.05],
  [5.94, 1010, 0.86, 0.067],
  [6.48, 740, 0.33, 0.052],
]) {
  drop(time, f, a, p, 0.017, 0.37);
  drop(time + 0.027, f * 1.64, a * 0.39, p, 0.009);
}
for (let [time, a] of [
  [94 / 24, 0.9],
  [109 / 24, 0.58],
  [4.798, 0.69],
]) {
  drop(time, noise() * 173 + 634, a * 0.09, 0.14, 0.018, 0.31);
  drop(time + 0.009, 1390, a * 0.078, 0.11, 0.012, 0.3);
  drop(time + 0.014, 228, a * 0.064, 0.12, 0.028, 0.28);
  for (let k = 0; k < 26; k++)
    drop(time + rand() * 0.091, 400 + rand() * 2200, a * 0.042, rand() * 0.25, 0.011, 0.27);
}
// Muted piano-like resonances and sustained glass harmonic in the reflection.
function string(time, freq, volume, decay, attack, pan, stop = T) {
  for (let h = 1; h < 6; h++) {
    const phase = rand() * tau,
      shift = 0.0008 * noise();
    for (let i = Math.round(time * rate); i < n; i++) {
      const t = i / rate - time;
      let fade =
        (1 - exp(-t / attack)) *
        exp((-t * (1 + h * 0.13)) / decay) *
        rise(stop, stop - 0.78, i / rate);
      let w = tau * t * freq * h * (1 + shift + 0.000126 * h * h);
      add(
        i,
        (volume * fade * (sin(w + phase) + 0.45 * sin(w * 1.0021 + phase + 0.3))) / (h * h),
        pan,
      );
    }
  }
}
string(1.36, 146.83, 0.036, 2.91, 0.46, -0.22, 6.8);
string(1.49, 220, 0.032, 2.23, 0.68, 0.38, 6.7);
string(2.17, 329.63, 0.014, 3.4, 0.84, -0.42, 6.8);
string(3.925, 73.416, 0.072, 2.8, 0.11, 0, 6.95);
string(3.937, 293.66, 0.031, 2.6, 0.09, 0.08, 6.92);
string(4.81, 440, 0.017, 1.55, 0.1, -0.18, 6.9);
string(5.03, 554.37, 0.012, 1.74, 0.34, 0.41, 6.96);
// Switch, electrical relays and projector coming up to speed.
function click(time, amp, pan) {
  const lp = filter(3100),
    body = filter(640);
  for (let j = 0; j < rate * 0.14; j++) {
    const t = j / rate,
      z = noise();
    const hit = (lp(z) + body(z) * 1.51 + 0.26 * cos(tau * 163 * t)) * exp(-t * 107);
    const ring = (0.17 * sin(tau * 713 * t) + 0.1 * sin(tau * 1655 * t)) * exp(-t * 32);
    add(Math.round(time * rate) + j, amp * (hit + ring), pan);
  }
}
click(6.96, 0.19, 0);
click(7.002, 0.1, 0);
click(7.174, 0.27, 0);
click(7.227, 0.14, 0.07);
for (let i = 0; i < 6; i++) click(7.69 + 0.083 * i, 0.115 - i * 0.006, (i % 2 ? 1 : -1) * 0.11 * i);
let spin = 0;
const hum = filter(1020);
for (let i = Math.floor(7.18 * rate); i < n; i++) {
  const t = i / rate - 7.18;
  const att = rise(0, 0.16, t);
  let rpm = rise(0.28, 1.04, t);
  const old = spin;
  spin += (5 + 19 * rpm) / rate;
  if (Math.floor(spin) > Math.floor(old)) click(i / rate, 0.067 * rpm, 0.13);
  add(
    i,
    att *
      (0.007 * sin(tau * 120 * t) +
        0.004 * cos(tau * 240 * t) +
        rpm * (0.014 * cos(tau * spin * 4) + hum(noise()) * 0.11)),
    0.1,
  );
}
// Filtered swell below the water, reflections of the theatre chord.
let bed = filter(190),
  high = filter(62),
  air = filter(1430),
  low = filter(430);
for (let i = 0; i < n; i++) {
  const t = i / rate,
    z = noise(),
    a = bed(z) - high(z),
    b = air(z) - low(z);
  const env = 0.46 * gauss((t - 4.26) / 0.59) + 0.24 * gauss((t - 6.32) / 0.47);
  add(i, env * (a + 0.14 * b), 0.3 * sin(5 * t));
}
// Early reflections and a diffuse, dark street tail.
for (let j = 0; j < 17; j++) {
  const delay = Math.floor(rate * (0.025 + j * 0.0129 + rand() * 0.006));
  const filt = filter(4800 - j * 192),
    cross = filter(4100 - j * 171);
  const g = 0.097 * exp(-j * 0.133);
  for (let i = delay; i < n; i++) {
    l[i] += g * filt(r[i - delay]);
    r[i] += g * cross(l[i - delay - 13] || 0);
  }
}
let peak = 0,
  sum = 0;
const buf = Buffer.alloc(n * 4);
for (let i = 0; i < n; i++) {
  const fade = rise(0, 0.09, i / rate) * rise(T, T - 0.23, i / rate);
  for (let c = 0; c < 2; c++) {
    const a = tanh((c ? r[i] : l[i]) * 2.48) * 0.87 * fade;
    peak = Math.max(peak, Math.abs(a));
    sum += a * a;
    buf.writeInt16LE(Math.round(a * 32767), i * 4 + 2 * c);
  }
}
console.log({ peak, rms: Math.sqrt(sum / n / 2) });
writeFileSync('cache/som.s16', buf);
