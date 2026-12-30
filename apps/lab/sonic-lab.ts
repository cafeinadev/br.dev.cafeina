import { readToken } from '../../src/shared/token-values';
import { mountSonicFlow } from './sonic-flow';

type TimbreKey = 'detent' | 'snap' | 'validation-ok' | 'validation-err' | 'chime';

interface TimbreSpec {
  label: string;
  durationMs: number;
  freqHz: number;
  harmonic: number;
  summary: string;
  code: string;
  play: (ctx: AudioContext) => void;
}

const TIMBRES: Record<TimbreKey, TimbreSpec> = {
  detent: {
    label: 'Mechanical Detent (18 ms)',
    durationMs: 18,
    freqHz: 1450,
    harmonic: 0.25,
    summary: 'Pulso tátil ultracurto (1450 Hz -> 420 Hz) para confirmação mecânica imediata.',
    code: `export function playDetent(ctx: AudioContext) {
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(1450, t);
  osc.frequency.exponentialRampToValueAtTime(420, t + 0.018);
  gain.gain.setValueAtTime(0.08, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.02);
}`,
    play(ctx) {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1450, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.018);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.02);
    },
  },
  snap: {
    label: 'Magnetic Snap (65 ms)',
    durationMs: 65,
    freqHz: 640,
    harmonic: 0.45,
    summary: 'Escorregamento ascendente de 320 Hz a 640 Hz ao atingir ponto de encaixe.',
    code: `export function playMagneticSnap(ctx: AudioContext) {
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(320, t);
  osc.frequency.exponentialRampToValueAtTime(640, t + 0.065);
  gain.gain.setValueAtTime(0.07, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.07);
}`,
    play(ctx) {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, t);
      osc.frequency.exponentialRampToValueAtTime(640, t + 0.065);
      gain.gain.setValueAtTime(0.07, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.07);
    },
  },
  'validation-ok': {
    label: 'Validation Pulse · Sucesso',
    durationMs: 140,
    freqHz: 784,
    harmonic: 0.5,
    summary: 'Intervalo de quinta justa ascendente (523 Hz -> 784 Hz) para entrada validada.',
    code: `export function playValidationOk(ctx: AudioContext) {
  const t = ctx.currentTime;
  [523.25, 783.99].forEach((freq, i) => {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t + i * 0.055);
    g.gain.setValueAtTime(0.06, t + i * 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14 + i * 0.04);
    osc.connect(g).connect(ctx.destination);
    osc.start(t + i * 0.055);
    osc.stop(t + 0.2);
  });
}`,
    play(ctx) {
      const t = ctx.currentTime;
      [523.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t + i * 0.055);
        g.gain.setValueAtTime(0.06, t + i * 0.055);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14 + i * 0.04);
        osc.connect(g).connect(ctx.destination);
        osc.start(t + i * 0.055);
        osc.stop(t + 0.2);
      });
    },
  },
  'validation-err': {
    label: 'Validation Pulse · Erro (:user-invalid)',
    durationMs: 160,
    freqHz: 185,
    harmonic: 0.85,
    summary: 'Pulso grave em dente-de-serra filtrado (185 Hz -> 146 Hz) para sinalizar correção.',
    code: `export function playValidationError(ctx: AudioContext) {
  const t = ctx.currentTime;
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(185, t);
  osc.frequency.linearRampToValueAtTime(146.8, t + 0.15);
  g.gain.setValueAtTime(0.05, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.17);
}`,
    play(ctx) {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(185, t);
      osc.frequency.linearRampToValueAtTime(146.8, t + 0.15);
      g.gain.setValueAtTime(0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    },
  },
  chime: {
    label: 'Electric Brand Chime (320 ms)',
    durationMs: 320,
    freqHz: 1108,
    harmonic: 0.65,
    summary:
      'Acorde harmônico característico da assinatura elétrica Cafeína Dev (440/659/1108 Hz).',
    code: `export function playBrandChime(ctx: AudioContext) {
  const t = ctx.currentTime;
  [440, 659.25, 1108.73].forEach((freq, i) => {
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = i === 2 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, t + i * 0.045);
    g.gain.setValueAtTime(0.05, t + i * 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    osc.connect(g).connect(ctx.destination);
    osc.start(t + i * 0.045);
    osc.stop(t + 0.34);
  });
}`,
    play(ctx) {
      const t = ctx.currentTime;
      [440, 659.25, 1108.73].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, t + i * 0.045);
        g.gain.setValueAtTime(0.05, t + i * 0.045);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
        osc.connect(g).connect(ctx.destination);
        osc.start(t + i * 0.045);
        osc.stop(t + 0.34);
      });
    },
  },
};

export function mountSonicLab(section: HTMLElement): void {
  mountSonicFlow(section);
  const toggle = section.querySelector<HTMLInputElement>('#sonic-audio-toggle');
  const canvas = section.querySelector<HTMLCanvasElement>('#sonic-canvas');
  const status = section.querySelector<HTMLElement>('#sonic-status');
  const codeOut = section.querySelector<HTMLElement>('#sonic-code-output');
  const copyBtn = section.querySelector<HTMLButtonElement>('#sonic-copy');
  const copyStatus = section.querySelector<HTMLElement>('#sonic-copy-status');
  const form = section.querySelector<HTMLFormElement>('#sonic-validation-form');
  const email = section.querySelector<HTMLInputElement>('#sonic-email');
  if (!toggle || !canvas) return;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const energy = readToken('--cd-color-brand-energy') || '#fdda0d';
  const gridColor = 'rgba(255, 255, 255, 0.14)';
  const deepColor = readToken('--cd-color-background-deep') || '#111209';

  // Garante início 100% mutado por padrão (estritamente opt-in).
  toggle.checked = false;
  let audioCtx: AudioContext | null = null;
  let currentKey: TimbreKey = 'detent';
  let animRaf = 0;

  const drawWaveform = (spec: TimbreSpec, sweepProgress: number) => {
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(240, canvas.clientWidth || 640);
    const h = Math.max(110, canvas.clientHeight || 220);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.fillStyle = deepColor;
    ctx2d.fillRect(0, 0, w, h);

    // Grade base + linha zero
    ctx2d.strokeStyle = gridColor;
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(0, h / 2);
    ctx2d.lineTo(w, h / 2);
    ctx2d.stroke();

    const samples = 140;
    const maxDraw = Math.max(8, Math.round(samples * sweepProgress));
    const cycles = Math.max(2, Math.min(18, spec.freqHz / 110));

    // Curva de envelope (ADSR)
    ctx2d.strokeStyle = 'rgba(253, 218, 13, 0.45)';
    ctx2d.lineWidth = 1.5;
    ctx2d.beginPath();
    for (let i = 0; i <= maxDraw; i++) {
      const t = i / samples;
      const env = Math.min(1, t / 0.08) * Math.exp(-3.4 * t);
      const px = (i / samples) * w;
      const py = h / 2 - env * (h * 0.36);
      if (i === 0) ctx2d.moveTo(px, py);
      else ctx2d.lineTo(px, py);
    }
    ctx2d.stroke();

    // Forma de onda modulada pelo envelope
    ctx2d.strokeStyle = energy;
    ctx2d.lineWidth = 2;
    ctx2d.beginPath();
    for (let i = 0; i <= maxDraw; i++) {
      const t = i / samples;
      const env = Math.min(1, t / 0.08) * Math.exp(-3.4 * t);
      const wave =
        Math.sin(t * Math.PI * 2 * cycles) * (1 - spec.harmonic * 0.35) +
        Math.sin(t * Math.PI * 2 * cycles * 2) * spec.harmonic * 0.35;
      const px = (i / samples) * w;
      const py = h / 2 - wave * env * (h * 0.36);
      if (i === 0) ctx2d.moveTo(px, py);
      else ctx2d.lineTo(px, py);
    }
    ctx2d.stroke();
  };

  const triggerTimbre = (key: TimbreKey, playSound: boolean) => {
    currentKey = key;
    const spec = TIMBRES[key];
    if (codeOut) codeOut.textContent = spec.code;

    if (playSound && toggle.checked) {
      try {
        const AudioCtor = window.AudioContext;
        if (!audioCtx && AudioCtor) audioCtx = new AudioCtor();
        if (audioCtx) {
          if (audioCtx.state === 'suspended') void audioCtx.resume();
          spec.play(audioCtx);
        }
      } catch {
        // Canal visual permanece operacional mesmo sem saída de áudio do sistema.
      }
    }

    if (status) {
      status.textContent = toggle.checked
        ? `Reproduzindo ${spec.label}: ${spec.summary}`
        : `Visualização silenciosa de ${spec.label} (${spec.durationMs} ms) — áudio mutado por padrão.`;
    }

    cancelAnimationFrame(animRaf);
    if (reducedMotion.matches) {
      drawWaveform(spec, 1);
      return;
    }

    const start = performance.now();
    const duration = Math.max(180, spec.durationMs * 2);
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      drawWaveform(spec, p);
      if (p < 1) animRaf = requestAnimationFrame(step);
    };
    animRaf = requestAnimationFrame(step);
  };

  toggle.addEventListener('change', () => {
    if (!toggle.checked && audioCtx && audioCtx.state === 'running') {
      void audioCtx.suspend();
    }
    if (status) {
      status.textContent = toggle.checked
        ? 'Áudio sintético ativado (opt-in). Clique em qualquer timbre para ouvir.'
        : 'Áudio sintético silenciado. Osciloscópio visual permanece ativo.';
    }
  });

  section.querySelectorAll<HTMLButtonElement>('[data-sonic-timbre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sonicTimbre as TimbreKey;
      if (key in TIMBRES) triggerTimbre(key, true);
    });
  });

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const valid = email?.checkValidity() ?? false;
    if (!valid) {
      email?.focus();
      triggerTimbre('validation-err', true);
    } else {
      triggerTimbre('validation-ok', true);
    }
  });

  copyBtn?.addEventListener('click', async () => {
    const code = TIMBRES[currentKey].code;
    try {
      await navigator.clipboard?.writeText(code);
      if (copyStatus) copyStatus.textContent = `Função de ${TIMBRES[currentKey].label} copiada.`;
    } catch {
      if (copyStatus) copyStatus.textContent = 'Selecione o bloco acima para copiar a função.';
    }
  });

  drawWaveform(TIMBRES.detent, 1);
}
