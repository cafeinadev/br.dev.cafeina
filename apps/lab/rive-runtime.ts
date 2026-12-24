/**
 * Runtime do Rive (#66), usado por rive-mark.ts, rive-motion.ts e lab-menu.ts e isolado neste chunk sob demanda: o JS do @rive-app/canvas-lite e o WASM
 * servidos pelo próprio site, sem CDN. Exceção documentada à regra de zero dependências (SPEC.md);
 * nunca entra na landing nem no JS inicial de rota.
 */
import {
  EventType,
  Fit,
  Layout,
  Rive,
  RuntimeLoader,
  type StateMachineInput,
} from '@rive-app/canvas-lite';
import wasmUrl from '@rive-app/canvas-lite/rive.wasm?url';

RuntimeLoader.setWasmUrl(wasmUrl);
RuntimeLoader.setWasmFallbackUrl(null);
RuntimeLoader.setWasmThreadsUrl(null);
// Os arquivos gerados usam entradas e estados da state machine; o aviso de depreciação deles
// não ajuda quem visita o Lab.
Rive.suppressDeprecationWarnings = ['state-machine-inputs', 'state-change-events'];

export interface RiveFile {
  canvas: HTMLCanvasElement;
  src: string;
  /** Artboard do arquivo; o padrão é "Marca". */
  artboard?: string;
  stateMachine: string;
  /** Entradas sem as quais o arquivo não serve. As outras são opcionais. */
  required: readonly string[];
  onReady: () => void;
  onError: (message: string) => void;
  /** Nomes das animações dos estados em que a state machine acabou de entrar. */
  onState?: (names: string[]) => void;
}

export interface RivePlayer {
  set(name: string, value: boolean | number): void;
  fire(name: string): void;
  /** Posição do ponteiro no palco, de -100 a 100 em cada eixo. */
  look(x: number, y: number): void;
  play(): void;
  pause(): void;
  resize(): void;
}

/** Abre um artboard de um .riv e expõe as entradas da state machine pelo nome. */
export function createRivePlayer(file: RiveFile): RivePlayer {
  const {
    canvas,
    src,
    artboard = 'Marca',
    stateMachine,
    required,
    onReady,
    onError,
    onState,
  } = file;
  const inputs = new Map<string, StateMachineInput>();
  const rive = new Rive({
    src,
    canvas,
    artboard,
    stateMachine,
    autoplay: true,
    layout: new Layout({ fit: Fit.Contain }),
    shouldDisableRiveListeners: true,
    enableRiveAssetCDN: false,
    onLoad: () => {
      rive.resizeDrawingSurfaceToCanvas();
      for (const input of rive.stateMachineInputs(stateMachine) ?? [])
        inputs.set(input.name, input);
      const missing = required.filter((name) => !inputs.has(name));
      if (missing.length) {
        onError(`o arquivo .riv não tem as entradas ${missing.join(' e ')}`);
        return;
      }
      onReady();
    },
    onLoadError: () => onError('falha ao carregar o .riv ou o WASM'),
  });
  if (onState) {
    rive.on(EventType.StateChange, ({ data }) => {
      if (Array.isArray(data)) onState(data.map(String));
    });
  }
  const set = (name: string, value: boolean | number) => {
    const input = inputs.get(name);
    if (input) input.value = value;
  };
  return {
    set,
    fire: (name) => inputs.get(name)?.fire(),
    look: (x, y) => {
      set('pointerX', x);
      set('pointerY', y);
    },
    play: () => rive.play(stateMachine),
    pause: () => rive.pause(stateMachine),
    resize: () => rive.resizeDrawingSurfaceToCanvas(),
  };
}
