/** Processador do som contínuo (#206): roda na thread de áudio, longe dos travamentos da página. */
import { FlowSynth } from './flow-sound-synth';

// A lib DOM do TypeScript não descreve o escopo do AudioWorklet.
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;
declare class AudioWorkletProcessor {}

const param = (name: string) => ({
  name,
  defaultValue: 0,
  minValue: 0,
  maxValue: 1,
  automationRate: 'k-rate',
});

class FlowSoundProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return ['energy', 'tension', 'electric', 'metal', 'fluid'].map(param);
  }

  private readonly synth = new FlowSynth(sampleRate);

  process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    params: Record<'energy' | 'tension' | 'electric' | 'metal' | 'fluid', Float32Array>,
  ): boolean {
    const out = outputs[0]?.[0];
    if (!out) return true;
    this.synth.render(out, {
      energy: params.energy[0]!,
      tension: params.tension[0]!,
      electric: params.electric[0]!,
      metal: params.metal[0]!,
      fluid: params.fluid[0]!,
    });
    return true;
  }
}

registerProcessor('flow-sound', FlowSoundProcessor);
