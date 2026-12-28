import type { Renderer } from './canvas-renderer';
import type { ParticleFrame, ParticleResult } from './vfx-particles-gpu';

export interface ParticleInput extends Omit<ParticleFrame, 'dt' | 'time'> {
  playing: boolean;
  reduced: boolean;
}

const STEP = 1 / 60;

/** O mesmo relógio e os mesmos shaders nos dois caminhos. */
export async function startParticles(
  result: ParticleResult,
  report: (result: { ready: string } | { fps: number } | { error: string }) => void,
): Promise<Renderer<ParticleInput>> {
  if ('reason' in result) throw new Error(result.reason);
  const { engine } = result;
  const errors = await engine.compilationErrors();
  if (errors.length) {
    engine.destroy();
    throw new Error(`o WGSL não compilou (${errors[0]})`);
  }
  let frame: ParticleFrame;
  let width = 0;
  let height = 0;
  let raf = 0;
  let last = 0;
  let fpsTime = 0;
  let fpsFrames = 0;
  let failed = false;
  const fail = (reason: string) => {
    if (failed) return;
    failed = true;
    cancelAnimationFrame(raf);
    engine.destroy();
    report({ error: reason });
  };
  engine.lost.then((reason) => fail(`o dispositivo WebGPU foi perdido (${reason})`));

  // Limita os quadros em voo para a fila da GPU não bloquear a composição. Numa GPU real, dois
  // evitam perder quadros enquanto o aviso de conclusão não chega.
  const maxInFlight = engine.software ? 1 : 2;
  let inFlight = 0;
  const draw = () => {
    try {
      inFlight++;
      engine.frame(frame, width, height).then(
        () => {
          inFlight--;
        },
        (error) => fail(String(error)),
      );
    } catch (error) {
      fail(String(error));
    }
  };
  const tick = (now: number) => {
    if (inFlight >= maxInFlight) {
      raf = requestAnimationFrame(tick);
      return;
    }
    frame.dt = last ? Math.min((now - last) / 1000, 0.05) : STEP;
    frame.time += frame.dt;
    last = now;
    draw();
    if (failed) return;
    fpsFrames++;
    if (now - fpsTime >= 500) {
      report({ fps: Math.round((fpsFrames * 1000) / (now - fpsTime)) });
      fpsTime = now;
      fpsFrames = 0;
    }
    raf = requestAnimationFrame(tick);
  };

  report({ ready: engine.adapterLabel });
  let still = false;
  return ({ visible, playing, reduced, width: w, height: h, ratio, ...input }) => {
    if (failed) return;
    if (!playing || !visible || reduced) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    if (!visible) return;
    const scale = engine.software ? 0.5 : ratio;
    const resized = width !== Math.round(w * scale) || height !== Math.round(h * scale);
    width = Math.max(1, Math.round(w * scale));
    height = Math.max(1, Math.round(h * scale));
    const changes = !frame || frame.mode !== input.mode || frame.count !== input.count;
    const pointer =
      frame && (frame.pointerX !== input.pointerX || frame.pointerY !== input.pointerY);
    frame = { ...input, dt: STEP, time: frame?.time ?? 0 };
    if (!playing || reduced) {
      if (changes || (reduced && !still)) {
        // Avança a simulação sem animar e desenha uma única vez.
        engine.step(frame, 90, width, height);
        frame.time += 90 * STEP;
        draw();
      } else if (resized || pointer) {
        // Cada seta avança um passo. Redimensionar só redesenha.
        frame.dt = pointer ? STEP : 0;
        draw();
      }
      still = reduced;
      return;
    }
    still = false;
    if (!raf) {
      last = 0;
      fpsTime = performance.now();
      fpsFrames = 0;
      raf = requestAnimationFrame(tick);
    }
  };
}
