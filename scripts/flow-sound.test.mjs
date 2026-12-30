// Som contínuo (#206): a síntese do AudioWorklet roda aqui no Node, com sorteio fixo, para provar
// que ela obedece aos parâmetros e nunca estoura, em qualquer matéria e taxa de amostragem.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FlowSynth } from '../apps/lab/flow-sound-synth.ts';

const TEXTURES = ['electric', 'metal', 'fluid'];
const OFF = { energy: 0, tension: 0.3, electric: 0, metal: 0, fluid: 0 };

function seeded(seed = 7) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Toca `seconds` em blocos de 128 amostras, como o navegador. */
function play(synth, params, seconds, sampleRate = 48000) {
  const blocks = Math.ceil((seconds * sampleRate) / 128);
  const out = new Float32Array(blocks * 128);
  for (let i = 0; i < blocks; i++) synth.render(out.subarray(i * 128, (i + 1) * 128), params);
  return out;
}
const rms = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const mean = (x) => x.reduce((sum, v) => sum + v, 0) / x.length;
/** Cruzamentos por zero por segundo: sobe com o brilho do som. */
const crossings = (x, rate = 48000) =>
  (x.reduce((n, v, i) => n + (i && v * x[i - 1] < 0 ? 1 : 0), 0) * rate) / x.length;

for (const texture of TEXTURES) {
  const at = (energy, tension = 0.3) => ({ ...OFF, [texture]: 1, energy, tension });

  test(`${texture}: a energia sobe o volume e zero é silêncio`, () => {
    const level = (energy) => rms(play(new FlowSynth(48000, seeded()), at(energy), 3));
    const [none, low, high] = [0, 0.3, 1].map(level);
    assert.equal(none, 0);
    assert.ok(low > 0.01, `baixo demais em 0,3: ${low}`);
    assert.ok(high > low * 1.4, `${low} -> ${high}`);
    assert.ok(high < 0.5, `alto demais: ${high}`);
  });

  test(`${texture}: a tensão deixa o som mais agudo`, () => {
    const bright = (tension) =>
      crossings(play(new FlowSynth(48000, seeded()), at(0.6, tension), 4));
    assert.ok(bright(1) > bright(0) * 1.15, `${bright(0)} -> ${bright(1)}`);
  });

  test(`${texture}: soltar o gesto leva ao silêncio`, () => {
    const synth = new FlowSynth(48000, seeded());
    play(synth, at(1), 1);
    play(synth, at(0), 1);
    assert.ok(rms(play(synth, at(0), 0.2)) < 1e-4);
  });
}

test('a mistura fica entre -1 e 1, sem NaN nem desvio da linha zero, de 22 a 96 kHz', () => {
  for (const rate of [22050, 44100, 48000, 96000]) {
    const synth = new FlowSynth(rate, seeded());
    // Saltos bruscos entre os extremos a cada 50 ms, o pior caso para os ressonadores.
    for (let i = 0; i < 40; i++) {
      const params = {
        energy: i % 2,
        tension: (i >> 1) % 2,
        electric: 1,
        metal: 1,
        fluid: 1,
      };
      const out = play(synth, params, 0.05, rate);
      assert.ok(out.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
    }
    const steady = play(
      synth,
      { energy: 1, tension: 0.5, electric: 1, metal: 1, fluid: 1 },
      2,
      rate,
    );
    assert.ok(Math.abs(mean(steady)) < 0.02, `${rate} Hz: ${mean(steady)}`);
  }
});

test('trocar de matéria com o som ligado não estala', () => {
  const synth = new FlowSynth(48000, seeded());
  play(synth, { ...OFF, energy: 0.3, tension: 0, fluid: 1 }, 1);
  const jump = (x) => x.reduce((max, v, i) => (i ? Math.max(max, Math.abs(v - x[i - 1])) : 0), 0);
  // A troca para uma matéria muda desce em rampa, sem degrau maior que o do próprio som.
  assert.ok(jump(play(synth, { ...OFF, energy: 0.3, tension: 0 }, 0.1)) < 0.05);
});

test('o sintetizador cabe com folga no tempo real', () => {
  const synth = new FlowSynth(48000, seeded());
  const all = { energy: 1, tension: 0.6, electric: 1, metal: 1, fluid: 1 };
  play(synth, all, 1);
  const start = performance.now();
  play(synth, all, 4);
  assert.ok(performance.now() - start < 1000, 'mais de 25% do tempo real');
});
