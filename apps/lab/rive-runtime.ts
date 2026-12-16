/**
 * Runtime do Rive (#66), isolado neste chunk sob demanda: o JS do @rive-app/canvas-lite e o WASM
 * servidos pelo próprio site, sem CDN. Exceção documentada à regra de zero dependências (SPEC.md);
 * nunca entra na landing nem no JS inicial de rota.
 */
import { Fit, Layout, Rive, RuntimeLoader } from '@rive-app/canvas-lite';
import wasmUrl from '@rive-app/canvas-lite/rive.wasm?url';

RuntimeLoader.setWasmUrl(wasmUrl);
RuntimeLoader.setWasmFallbackUrl(null);
RuntimeLoader.setWasmThreadsUrl(null);
// O arquivo gerado usa entradas de state machine (hover e pulse); o aviso de depreciação delas
// não ajuda quem visita o Lab.
Rive.suppressDeprecationWarnings = ['state-machine-inputs'];

export interface RiveMark {
  setHover(on: boolean): void;
  pulse(): void;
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
  let hover: { value: boolean | number } | undefined;
  let trigger: { fire(): void } | undefined;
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
      const inputs = rive.stateMachineInputs('Interacao') ?? [];
      hover = inputs.find((input) => input.name === 'hover');
      const pulse = inputs.find((input) => input.name === 'pulse');
      trigger = pulse ? { fire: () => pulse.fire() } : undefined;
      if (!hover || !trigger) {
        onError('o arquivo .riv não tem as entradas hover e pulse');
        return;
      }
      onReady();
    },
    onLoadError: () => onError('falha ao carregar o .riv ou o WASM'),
  });
  return {
    setHover: (on) => {
      if (hover) hover.value = on;
    },
    pulse: () => trigger?.fire(),
    play: () => rive.play('Interacao'),
    pause: () => rive.pause('Interacao'),
    resize: () => rive.resizeDrawingSurfaceToCanvas(),
  };
}
