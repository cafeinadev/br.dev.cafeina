/**
 * Som espacial opcional (2.9 / #76), evolução do Sonic Lab: 0 KB de áudio, tudo sintetizado
 * com Web Audio e posicionado por PannerNode em HRTF. Desligado por padrão: o AudioContext só
 * nasce num gesto do usuário (clique no controle ou, se a pessoa já ligou o som antes, o
 * primeiro gesto na página). A preferência e o volume ficam no localStorage e valem em todas
 * as rotas do Lab. Com prefers-reduced-motion não há pad contínuo, só os sons de interação.
 * Cada som tem uma legenda visual para quem não ouve.
 */

const STORAGE_KEY = 'cafeina-audio';
const DEFAULT_VOLUME = 0.6;
/** Escala pentatônica (Hz) usada pelos sinais de objeto e pelos pulsos. */
export const PENTATONIC = [261.63, 293.66, 329.63, 392, 440, 523.25];

interface Preference {
  enabled: boolean;
  volume: number;
}

export interface SpatialAudio {
  readonly enabled: boolean;
  /** Posição do pad ambiente: x e y em -1..1 (esquerda/direita, baixo/cima). */
  setPadPosition(x: number, y: number): void;
  /** Um sinal curto posicionado em x/y (-1..1), com a frequência dada e legenda visual. */
  ping(x: number, y: number, frequency: number, caption: string): void;
  /** Nível RMS atual do mix, 0–1 (alimenta o fundo SDF). */
  level(): number;
  onChange(listener: (enabled: boolean) => void): void;
}

function readPreference(): Preference {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<Preference>;
    return {
      enabled: raw?.enabled === true,
      volume:
        typeof raw?.volume === 'number' ? Math.min(1, Math.max(0, raw.volume)) : DEFAULT_VOLUME,
    };
  } catch {
    return { enabled: false, volume: DEFAULT_VOLUME };
  }
}

function writePreference(pref: Preference): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pref));
  } catch {
    /* armazenamento bloqueado: a preferência vale só nesta página */
  }
}

const side = (x: number) => (x < -0.25 ? 'à esquerda' : x > 0.25 ? 'à direita' : 'ao centro');

/** Engine compartilhado pela página: um AudioContext, um master e um analisador. */
class Engine implements SpatialAudio {
  private pref = readPreference();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private samples: Float32Array<ArrayBuffer> | null = null;
  private pad: { panner: PannerNode; gain: GainNode } | null = null;
  private listeners = new Set<(enabled: boolean) => void>();
  private captionListeners = new Set<(text: string) => void>();
  private reduced = matchMedia('(prefers-reduced-motion: reduce)');

  get enabled() {
    return this.pref.enabled && this.ctx?.state === 'running';
  }
  get wanted() {
    return this.pref.enabled;
  }
  get volume() {
    return this.pref.volume;
  }

  constructor() {
    this.reduced.addEventListener('change', () => this.syncPad());
  }

  onChange(listener: (enabled: boolean) => void) {
    this.listeners.add(listener);
  }
  onCaption(listener: (text: string) => void) {
    this.captionListeners.add(listener);
  }
  private emit() {
    for (const listener of this.listeners) listener(this.enabled);
  }
  caption(text: string) {
    for (const listener of this.captionListeners) listener(text);
  }

  /** Só chamado dentro de um gesto do usuário. */
  async start() {
    if (!this.ctx) {
      // Safari/iOS: "ambient" respeita a chave de silêncio do sistema.
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const master = ctx.createGain();
      master.gain.value = this.pref.volume;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      master.connect(analyser).connect(ctx.destination);
      ctx.listener.positionZ?.setValueAtTime(0, ctx.currentTime);
      this.ctx = ctx;
      this.master = master;
      this.analyser = analyser;
      this.samples = new Float32Array(analyser.fftSize);
      ctx.addEventListener('statechange', () => this.emit());
    }
    await this.ctx.resume().catch(() => {});
    this.syncPad();
    this.emit();
  }

  async setEnabled(enabled: boolean) {
    this.pref = { ...this.pref, enabled };
    writePreference(this.pref);
    if (enabled) {
      await this.start();
      this.caption('Som espacial ligado');
    } else {
      this.syncPad();
      await this.ctx?.suspend().catch(() => {});
      this.caption('Som espacial desligado');
      this.emit();
    }
  }

  setVolume(volume: number) {
    this.pref = { ...this.pref, volume: Math.min(1, Math.max(0, volume)) };
    writePreference(this.pref);
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.pref.volume, this.ctx.currentTime, 0.05);
    }
  }

  private panner(x: number, y: number) {
    const ctx = this.ctx!;
    const panner = new PannerNode(ctx, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: 1,
      positionX: x * 2,
      positionY: y,
      positionZ: -1.5,
    });
    return panner;
  }

  /** Pad ambiente: dois osciladores desafinados num passa-baixa, posicionado pelo ponteiro. */
  private syncPad() {
    const want = this.pref.enabled && !this.reduced.matches && this.ctx?.state !== 'closed';
    if (!this.ctx || !this.master) return;
    if (want && !this.pad) {
      const ctx = this.ctx;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.05, ctx.currentTime, 0.6);
      const filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 0.7 });
      const panner = this.panner(0, 0);
      for (const [type, frequency, detune] of [
        ['sawtooth', 110, -6],
        ['triangle', 164.81, 5],
      ] as const) {
        const osc = new OscillatorNode(ctx, { type, frequency, detune });
        osc.connect(filter);
        osc.start();
      }
      const lfo = new OscillatorNode(ctx, { frequency: 0.08 });
      const depth = new GainNode(ctx, { gain: 180 });
      lfo.connect(depth).connect(filter.frequency);
      lfo.start();
      filter.connect(gain).connect(panner).connect(this.master);
      this.pad = { panner, gain };
    } else if (!want && this.pad) {
      const { gain } = this.pad;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      const pad = this.pad;
      this.pad = null;
      setTimeout(() => pad.panner.disconnect(), 1200);
    }
  }

  setPadPosition(x: number, y: number) {
    if (!this.ctx || !this.pad) return;
    const t = this.ctx.currentTime;
    this.pad.panner.positionX.setTargetAtTime(x * 2, t, 0.08);
    this.pad.panner.positionY.setTargetAtTime(y, t, 0.08);
  }

  ping(x: number, y: number, frequency: number, caption: string) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.22, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    const panner = this.panner(x, y);
    gain.connect(panner).connect(this.master);
    for (const [type, ratio, level] of [
      ['sine', 1, 1],
      ['triangle', 2, 0.25],
    ] as const) {
      const osc = new OscillatorNode(ctx, { type, frequency: frequency * ratio });
      const partial = new GainNode(ctx, { gain: level });
      osc.connect(partial).connect(gain);
      osc.start(t);
      osc.stop(t + 0.75);
    }
    setTimeout(() => panner.disconnect(), 900);
    this.caption(`♪ ${caption} ${side(x)}`);
  }

  level() {
    if (!this.enabled || !this.analyser || !this.samples) return 0;
    this.analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.samples.length) * 6);
  }
}

let engine: Engine | null = null;
const getEngine = () => (engine ??= new Engine());

/**
 * Liga um controle `.audio-control` (botão liga/desliga, volume, medidor e legenda) ao engine
 * da página e devolve a API de som. O controle fica oculto sem JavaScript.
 */
export function mountAudioControl(control: HTMLElement): SpatialAudio {
  const audio = getEngine();
  const toggle = control.querySelector<HTMLButtonElement>('.audio-control__toggle');
  const volume = control.querySelector<HTMLInputElement>('.audio-control__volume');
  const caption = control.querySelector<HTMLElement>('.audio-control__caption');
  const meter = control.querySelector<HTMLElement>('.audio-control__meter');
  control.hidden = false;

  const sync = () => {
    const on = audio.wanted;
    control.dataset.audio = audio.enabled ? 'on' : on ? 'waiting' : 'off';
    if (toggle) {
      toggle.setAttribute('aria-pressed', String(on));
      toggle.textContent = on ? 'Desligar som espacial' : 'Ligar som espacial';
    }
  };
  if (volume) {
    volume.value = String(Math.round(audio.volume * 100));
    volume.addEventListener('input', () => audio.setVolume(Number(volume.value) / 100));
  }
  toggle?.addEventListener('click', () => {
    void audio.setEnabled(!audio.wanted).then(sync);
    sync();
  });
  audio.onChange(sync);
  let clearTimer = 0;
  audio.onCaption((text) => {
    if (!caption) return;
    caption.textContent = text;
    clearTimeout(clearTimer);
    clearTimer = window.setTimeout(() => (caption.textContent = ''), 2400);
  });

  // Preferência salva: o som volta no primeiro gesto do usuário na página, nunca sozinho.
  if (audio.wanted && !audio.enabled) {
    const resume = (event: Event) => {
      if (event.target instanceof Node && toggle?.contains(event.target)) return;
      void audio.start();
    };
    for (const type of ['pointerdown', 'keydown'] as const) {
      addEventListener(type, resume, { once: true, capture: true });
    }
  }

  // Medidor visual do nível: só anima com som ligado e movimento permitido.
  if (meter) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    const draw = () => {
      raf = 0;
      if (!audio.enabled) {
        meter.style.setProperty('--level', '0');
        return;
      }
      meter.style.setProperty('--level', reduced.matches ? '1' : audio.level().toFixed(3));
      if (!reduced.matches) raf = requestAnimationFrame(draw);
    };
    audio.onChange(() => {
      if (!raf) draw();
    });
  }
  sync();
  return audio;
}
