/**
 * Síntese do som contínuo (#206), sem nada do navegador: o AudioWorklet chama `render` a cada
 * bloco e o scripts/flow-sound.test.mjs chama a mesma função no Node.
 *
 * São três matérias que se misturam:
 * - elétrica: zumbido de rede (60 Hz) saturado, com estalos que excitam um ressonador agudo;
 * - metal: seis modos de uma barra livre, excitados pelo atrito;
 * - líquido: corrente de ruído filtrado e bolhas, senoides curtas cujo tom sobe ao chegar à
 *   superfície.
 *
 * `energy` (0–1) é a força do gesto: em zero o som é silêncio. `tension` (0–1) é o brilho e a
 * altura. Nada é alocado dentro de `render`.
 */
export interface FlowParams {
  energy: number;
  tension: number;
  electric: number;
  metal: number;
  fluid: number;
}

/** Razões entre os modos de uma barra livre nas duas pontas (Euler-Bernoulli). */
const BAR_MODES = [1, 2.756, 5.404, 8.933, 13.345, 18.638];
const BUBBLES = 10;
const TAU = Math.PI * 2;

export class FlowSynth {
  private readonly sampleRate: number;
  private readonly random: () => number;
  /** Suavização por amostra (cerca de 12 ms): os parâmetros chegam uma vez por bloco. */
  private readonly glide: number;
  private readonly now: FlowParams = { energy: 0, tension: 0, electric: 0, metal: 0, fluid: 0 };

  private humPhase = 0;
  private sparkA = 0;
  private sparkB = 0;

  private readonly modeA = new Float64Array(BAR_MODES.length);
  private readonly modeB = new Float64Array(BAR_MODES.length);
  private readonly modeCos = new Float64Array(BAR_MODES.length);
  private readonly modeDecay = new Float64Array(BAR_MODES.length);
  private readonly modeGain = new Float64Array(BAR_MODES.length);

  private flowA = 0;
  private flowB = 0;
  private flowC = 0;
  private swirl = 0;
  private readonly bubblePhase = new Float64Array(BUBBLES);
  private readonly bubbleStep = new Float64Array(BUBBLES);
  private readonly bubbleRise = new Float64Array(BUBBLES);
  private readonly bubbleGain = new Float64Array(BUBBLES);
  private readonly bubbleFade = new Float64Array(BUBBLES);
  private readonly bubbleAttack = new Float64Array(BUBBLES);

  constructor(sampleRate: number, random: () => number = Math.random) {
    this.sampleRate = sampleRate;
    this.random = random;
    this.glide = 1 - Math.exp(-1 / (0.012 * sampleRate));
  }

  render(out: Float32Array, target: FlowParams): void {
    const { now, random, glide, sampleRate } = this;
    const nyquist = sampleRate * 0.45;

    // Coeficientes que mudam devagar: uma vez por bloco.
    const sparkFreq = 1400 + 3200 * now.tension;
    const sparkR = Math.exp(-1 / (0.0022 * sampleRate));
    const sparkC = 2 * sparkR * Math.cos((TAU * sparkFreq) / sampleRate);
    const base = 98 * 2 ** (now.tension * 1.6);
    for (let k = 0; k < BAR_MODES.length; k++) {
      const freq = Math.min(base * BAR_MODES[k]!, nyquist);
      const r = Math.exp(-1 / ((0.42 / (1 + k * 0.55)) * sampleRate));
      const w = (TAU * freq) / sampleRate;
      this.modeCos[k] = 2 * r * Math.cos(w);
      this.modeDecay[k] = r * r;
      // Mesma potência em cada modo para ruído branco na entrada, com os agudos mais fracos.
      this.modeGain[k] = (Math.sin(w) * Math.sqrt(1 - r * r)) / (1 + k * 0.5);
    }
    const cut = 1 - Math.exp((-TAU * (260 + 1500 * now.tension + 500 * now.energy)) / sampleRate);

    for (let i = 0; i < out.length; i++) {
      now.energy += (target.energy - now.energy) * glide;
      now.tension += (target.tension - now.tension) * glide;
      now.electric += (target.electric - now.electric) * glide;
      now.metal += (target.metal - now.metal) * glide;
      now.fluid += (target.fluid - now.fluid) * glide;
      const e = now.energy;
      const noise = random() * 2 - 1;

      // Elétrica
      this.humPhase = (this.humPhase + (TAU * (60 + 24 * now.tension * e)) / sampleRate) % TAU;
      const hum = Math.tanh((2 + 7 * e) * (Math.sin(this.humPhase) + 0.3 * noise * e));
      const strike = random() < ((3 + 260 * e * e) * e) / sampleRate ? 0.4 + random() : 0;
      const spark = strike + sparkC * this.sparkA - sparkR * sparkR * this.sparkB;
      this.sparkB = this.sparkA;
      this.sparkA = spark;
      const electric = hum * 0.2 + (spark - this.sparkB) * 0.42;

      // Metal
      let metal = 0;
      const rub = noise * (0.35 + 0.65 * e);
      for (let k = 0; k < BAR_MODES.length; k++) {
        const a = this.modeA[k]!;
        const y =
          rub * this.modeGain[k]! + this.modeCos[k]! * a - this.modeDecay[k]! * this.modeB[k]!;
        this.modeB[k] = a;
        this.modeA[k] = y;
        metal += y;
      }

      // Líquido
      this.swirl = (this.swirl + (TAU * (0.35 + 1.6 * e)) / sampleRate) % TAU;
      this.flowA += (noise - this.flowA) * cut;
      this.flowB += (this.flowA - this.flowB) * cut;
      this.flowC += (this.flowB - this.flowC) * 0.004;
      let fluid = (this.flowB - this.flowC) * (0.75 + 0.35 * Math.sin(this.swirl));
      if (random() < ((4 + 46 * e) * e) / sampleRate) this.addBubble(now.tension);
      for (let b = 0; b < BUBBLES; b++) {
        if (this.bubbleGain[b]! < 1e-4) continue;
        this.bubblePhase[b] = this.bubblePhase[b]! + this.bubbleStep[b]!;
        this.bubbleStep[b] = this.bubbleStep[b]! * this.bubbleRise[b]!;
        this.bubbleGain[b] = this.bubbleGain[b]! * this.bubbleFade[b]!;
        this.bubbleAttack[b] = Math.min(1, this.bubbleAttack[b]! + 0.01);
        fluid += Math.sin(this.bubblePhase[b]!) * this.bubbleGain[b]! * this.bubbleAttack[b]!;
      }

      const mix = electric * now.electric + metal * 0.5 * now.metal + fluid * 1.6 * now.fluid;
      out[i] = Math.tanh(mix * Math.sqrt(Math.max(0, e)) * 1.3);
    }
    this.flush();
  }

  /** Bolha pequena canta agudo e some depressa; a grande, grave e devagar (Minnaert). */
  private addBubble(tension: number): void {
    const slot = this.bubbleGain.findIndex((gain) => gain < 1e-4);
    if (slot < 0) return;
    const { sampleRate, random } = this;
    const freq = (320 + 620 * tension) * 2 ** (random() * 1.7);
    const seconds = 14 / freq + 0.012;
    this.bubblePhase[slot] = 0;
    this.bubbleStep[slot] = (TAU * freq) / sampleRate;
    this.bubbleRise[slot] = 2 ** (0.5 / (seconds * 4 * sampleRate));
    this.bubbleGain[slot] = 0.12 + 0.3 * random();
    this.bubbleFade[slot] = Math.exp(-1 / (seconds * sampleRate));
    this.bubbleAttack[slot] = 0;
  }

  /** Zera caudas inaudíveis: números subnormais deixariam o áudio lento em silêncio. */
  private flush(): void {
    const tiny = 1e-15;
    for (let k = 0; k < BAR_MODES.length; k++) {
      if (Math.abs(this.modeA[k]!) + Math.abs(this.modeB[k]!) < tiny) {
        this.modeA[k] = 0;
        this.modeB[k] = 0;
      }
    }
    if (Math.abs(this.sparkA) + Math.abs(this.sparkB) < tiny) this.sparkA = this.sparkB = 0;
    if (this.now.energy < tiny) this.now.energy = 0;
  }
}
