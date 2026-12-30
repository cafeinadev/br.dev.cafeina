/**
 * Som contínuo do Lab (#206): textura elétrica, ressonância metálica e fluxo líquido num
 * AudioWorklet, dirigidos por um gesto da página (ponteiro, carga do símbolo ou café em fusão).
 *
 * Regra do SPEC: desligado por padrão, sem lembrar a escolha entre visitas. O AudioContext e o
 * script do worklet só chegam no clique em "Ligar". O som para ao sair da tela, ao ocultar a aba,
 * no botão e com prefers-reduced-motion, que também impede ligar. Um contexto serve à página
 * inteira e só um controle toca por vez.
 *
 * As mudanças são agendadas nos AudioParams: a curva roda no relógio do áudio, e um quadro
 * perdido na página não treme o som.
 */
import workletUrl from './flow-sound-worklet.ts?worker&url';

/** Descida até o silêncio antes de suspender: curta o bastante para ser imediata, sem estalo. */
const FADE_S = 0.012;

export type Texture = 'electric' | 'metal' | 'fluid';
export type TextureMix = Partial<Record<Texture, number>>;

interface Voice {
  ctx: AudioContext;
  node: AudioWorkletNode;
  pan: StereoPannerNode;
  volume: GainNode;
  gate: GainNode;
  analyser: AnalyserNode;
  /** Do contexto, não do controle: quem liga em seguida cancela a suspensão do anterior. */
  suspendTimer: number;
}

let voicePromise: Promise<Voice> | null = null;
let current: { off: (text?: string) => void } | null = null;

export const flowSoundSupported = () =>
  typeof AudioWorkletNode === 'function' && 'audioWorklet' in AudioContext.prototype;

async function createVoice(): Promise<Voice> {
  // Safari/iOS: "ambient" respeita a chave de silêncio do sistema.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'ambient';
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  try {
    // Ainda dentro do gesto: o Safari só libera o áudio se o resume vier antes de qualquer espera.
    void ctx.resume().catch(() => {});
    await ctx.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(ctx, 'flow-sound', {
      numberOfInputs: 0,
      outputChannelCount: [1],
    });
    const pan = new StereoPannerNode(ctx);
    const volume = new GainNode(ctx, { gain: 0 });
    const gate = new GainNode(ctx, { gain: 0 });
    const analyser = new AnalyserNode(ctx, { fftSize: 1024, smoothingTimeConstant: 0.6 });
    node.connect(pan).connect(volume).connect(gate).connect(analyser).connect(ctx.destination);
    node.addEventListener('processorerror', () => {
      voicePromise = null;
      current?.off('O sintetizador parou por um erro. Ligue de novo para reiniciar.');
      void ctx.close();
    });
    return { ctx, node, pan, volume, gate, analyser, suspendTimer: 0 };
  } catch (error) {
    void ctx.close();
    throw error;
  }
}

/** Uma falha não fica guardada: o próximo clique tenta de novo. */
const getVoice = () =>
  (voicePromise ??= createVoice().catch((error: unknown) => {
    voicePromise = null;
    throw error;
  }));

export interface FlowSound {
  /** Nível de repouso, para onde o som volta depois de cada gesto. */
  rest(energy: number, tension: number): void;
  /** Um gesto: sobe depressa até `energy` e volta ao repouso. */
  gesture(energy: number, tension: number, release?: number): void;
  /** Sobe até `energy` em cerca de `seconds` e fica lá até o próximo comando. */
  ramp(energy: number, tension: number, seconds: number): void;
  mix(weights: TextureMix): void;
  /** Lado do som, de -1 (esquerda) a 1 (direita). */
  pan(x: number): void;
}

export interface FlowSoundOptions {
  mix: TextureMix;
  energy: number;
  tension: number;
  /** Texto do status quando o som liga. */
  hint: string;
  /** Chamado quando o som começa (com o analisador) ou para (null). */
  onSignal?: (analyser: AnalyserNode | null) => void;
}

/**
 * Liga um `.audio-control` ao som contínuo. O controle fica oculto sem JavaScript, e o som só toca
 * com o painel em volta dele na tela.
 */
export function mountFlowSound(control: HTMLElement, options: FlowSoundOptions): FlowSound {
  const toggle = control.querySelector<HTMLButtonElement>('.audio-control__toggle')!;
  const volumeIn = control.querySelector<HTMLInputElement>('.audio-control__volume')!;
  const meter = control.querySelector<HTMLElement>('.audio-control__meter')!;
  const status = control.querySelector<HTMLElement>('.audio-control__caption')!;

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Guardado e atualizado pelo evento: ler .matches a cada quadro pode engolir o change no Chromium.
  let still = reduced.matches;
  let voice: Voice | null = null;
  let on = false;
  let loading = false;
  let visible = true;
  let sounding = false;
  let meterFrame = 0;
  let rest = { energy: options.energy, tension: options.tension };
  let mix = options.mix;
  let side = 0;

  const say = (text: string) => {
    status.textContent = text;
  };

  const samples = new Float32Array(1024);
  const drawMeter = () => {
    meterFrame = 0;
    if (!voice || !sounding) return;
    voice.analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const v of samples) sum += v * v;
    meter.style.setProperty('--level', Math.min(1, Math.sqrt(sum / samples.length) * 4).toFixed(3));
    meterFrame = requestAnimationFrame(drawMeter);
  };

  const applyMix = () => {
    if (!voice || !on) return;
    for (const name of ['electric', 'metal', 'fluid'] as const) {
      voice.node.parameters.get(name)!.setTargetAtTime(mix[name] ?? 0, voice.ctx.currentTime, 0.08);
    }
  };
  /** Troca a curva de energia e de tensão a partir do valor em que o áudio está agora. */
  const schedule = (curve: (param: AudioParam, key: 'energy' | 'tension', t: number) => void) => {
    if (!voice || !sounding) return;
    const t = voice.ctx.currentTime;
    for (const key of ['energy', 'tension'] as const) {
      const param = voice.node.parameters.get(key)!;
      param.cancelScheduledValues(t);
      curve(param, key, t);
    }
  };
  const settle = (seconds: number) =>
    schedule((param, key, t) => param.setTargetAtTime(rest[key], t, seconds));

  /** O único lugar que decide se há som. */
  const sync = () => {
    const want = on && visible && !document.hidden && !still;
    control.dataset.audio = want ? 'on' : on ? 'waiting' : 'off';
    if (!voice || want === sounding) return;
    const { ctx, gate } = voice;
    const t = ctx.currentTime;
    sounding = want;
    clearTimeout(voice.suspendTimer);
    gate.gain.cancelScheduledValues(t);
    gate.gain.setTargetAtTime(want ? 1 : 0, t, want ? 0.06 : FADE_S / 4);
    if (want) {
      void ctx.resume().catch(() => {});
      settle(0.05);
      options.onSignal?.(voice.analyser);
      if (!meterFrame) drawMeter();
    } else {
      voice.suspendTimer = window.setTimeout(
        () => void ctx.suspend().catch(() => {}),
        FADE_S * 2000,
      );
      meter.style.setProperty('--level', '0');
      options.onSignal?.(null);
    }
  };

  const handle = {
    off(text = 'Som contínuo desligado.') {
      on = false;
      if (current === handle) current = null;
      toggle.textContent = 'Ligar som contínuo';
      sync();
      voice = null;
      say(text);
    },
  };

  const turnOn = async () => {
    // Sem `disabled`: o botão perderia o foco do teclado durante o download.
    loading = true;
    toggle.setAttribute('aria-busy', 'true');
    say('Carregando o sintetizador…');
    try {
      const ready = await getVoice();
      // A preferência pode ter mudado durante o download.
      if (still) {
        void ready.ctx.suspend();
        return;
      }
      current?.off('Som desligado: outro controle desta página está tocando.');
      current = handle;
      voice = ready;
      on = true;
      voice.volume.gain.value = Number(volumeIn.value) / 100;
      voice.pan.pan.value = side;
      toggle.textContent = 'Desligar som contínuo';
      applyMix();
      sync();
      // Se a área saiu da tela durante o download, o som espera a volta dela.
      if (!sounding) void voice.ctx.suspend();
      say(options.hint);
    } catch {
      control.dataset.audio = 'off';
      say('Não foi possível carregar o sintetizador. Tente ligar de novo.');
    } finally {
      loading = false;
      toggle.removeAttribute('aria-busy');
      showMotion();
    }
  };

  /** Com movimento reduzido o som contínuo fica indisponível, como a animação contínua. */
  const showMotion = () => {
    toggle.disabled = still;
    if (still) {
      if (on) handle.off();
      say('Movimento reduzido: o som contínuo fica desligado.');
    }
  };

  control.hidden = false;
  control.dataset.audio = 'off';
  const api: FlowSound = {
    rest(energy, tension) {
      rest = { energy, tension };
      settle(0.12);
    },
    gesture(energy, tension, release = 0.35) {
      const peak = { energy: Math.max(energy, rest.energy), tension };
      schedule((param, key, t) => {
        param.setTargetAtTime(peak[key], t, 0.03);
        param.setTargetAtTime(rest[key], t + 0.12, release);
      });
    },
    ramp(energy, tension, seconds) {
      const end = { energy, tension };
      // Em três constantes de tempo a curva chega a 95% do alvo.
      schedule((param, key, t) => param.setTargetAtTime(end[key], t, seconds / 3));
    },
    mix(weights) {
      mix = weights;
      applyMix();
    },
    pan(x) {
      side = Math.max(-1, Math.min(1, x)) * 0.8;
      if (on && voice) voice.pan.pan.setTargetAtTime(side, voice.ctx.currentTime, 0.05);
    },
  };

  if (!flowSoundSupported()) {
    toggle.disabled = volumeIn.disabled = true;
    say('Este navegador não tem AudioWorklet: o som contínuo fica indisponível.');
    return api;
  }

  say('Desligado por padrão. O sintetizador só é baixado ao ligar.');
  showMotion();
  toggle.addEventListener('click', () => {
    if (loading) return;
    if (on) handle.off();
    else void turnOn();
  });
  volumeIn.addEventListener('input', () => {
    if (!on || !voice) return;
    const level = Number(volumeIn.value) / 100;
    voice.volume.gain.setTargetAtTime(level, voice.ctx.currentTime, 0.03);
  });
  new IntersectionObserver((entries) => {
    visible = entries.at(-1)!.isIntersecting;
    sync();
  }).observe(control.parentElement!);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', (event) => {
    still = event.matches;
    showMotion();
    if (!still) say('Som contínuo disponível. Ligue quando quiser.');
  });
  return api;
}
