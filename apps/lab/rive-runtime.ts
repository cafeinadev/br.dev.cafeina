/**
 * Runtime do Rive (#66), isolado neste chunk sob demanda: o JS do @rive-app/canvas-lite e o WASM
 * servidos pelo próprio site, sem CDN. Exceção documentada à regra de zero dependências (SPEC.md);
 * nunca entra na landing nem no JS inicial de rota.
 */
import { Fit, Layout, Rive, RuntimeLoader, type StateMachineInput } from '@rive-app/canvas-lite';
import wasmUrl from '@rive-app/canvas-lite/rive.wasm?url';

RuntimeLoader.setWasmUrl(wasmUrl);
RuntimeLoader.setWasmFallbackUrl(null);
RuntimeLoader.setWasmThreadsUrl(null);
// O arquivo gerado usa entradas de state machine; o aviso de depreciação delas
// não ajuda quem visita o Lab.
Rive.suppressDeprecationWarnings = ['state-machine-inputs'];

/** Entradas da state machine "Interacao". Só hover e pulse são obrigatórias no arquivo. */
export type RiveFlag = 'hover' | 'idle' | 'press';
export type RiveTrigger = 'pulse' | 'burst';

export interface RiveMark {
  set(name: RiveFlag, on: boolean): void;
  fire(name: RiveTrigger): void;
  /** Posição do ponteiro no palco, de -100 a 100 em cada eixo. */
  look(x: number, y: number): void;
  play(): void;
  pause(): void;
  resize(): void;
}

export function createRiveMark(
  canvas: HTMLCanvasElement,
  src: string,
  onReady: () => void,
  onError: (message: string) => void,
): RiveMark {
  const inputs = new Map<string, StateMachineInput>();
  const rive = new Rive({
    src,
    canvas,
    artboard: 'Marca',
    stateMachine: 'Interacao',
    autoplay: true,
    layout: new Layout({ fit: Fit.Contain }),
    shouldDisableRiveListeners: true,
    enableRiveAssetCDN: false,
    onLoad: () => {
      rive.resizeDrawingSurfaceToCanvas();
      for (const input of rive.stateMachineInputs('Interacao') ?? []) inputs.set(input.name, input);
      if (!inputs.has('hover') || !inputs.has('pulse')) {
        onError('o arquivo .riv não tem as entradas hover e pulse');
        return;
      }
      onReady();
    },
    onLoadError: () => onError('falha ao carregar o .riv ou o WASM'),
  });
  const setValue = (name: string, value: boolean | number) => {
    const input = inputs.get(name);
    if (input) input.value = value;
  };
  return {
    set: setValue,
    fire: (name) => inputs.get(name)?.fire(),
    look: (x, y) => {
      setValue('pointerX', x);
      setValue('pointerY', y);
    },
    play: () => rive.play('Interacao'),
    pause: () => rive.pause('Interacao'),
    resize: () => rive.resizeDrawingSurfaceToCanvas(),
  };
}
