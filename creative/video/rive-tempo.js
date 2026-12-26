// Liga um arquivo do Rive ao tempo do HyperFrames. A animação é posicionada no instante pedido, em
// vez de tocar, então cada quadro do vídeo sai igual em toda renderização.
//
//   const desenhar = await riveNoTempo(canvas, { src, animacao: 'sequencia' });
//   desenhar(1.2); // desenha o instante 1,2 s da animação
//
// Precisa de assets/lib/rive.js e assets/lib/rive.wasm, copiados por npm run video.
let pronto;
/** Carrega o runtime uma vez. O laço de animação dele, que usa o relógio, nunca é ligado. */
const carregarRive = () =>
  (pronto ??= (async () => {
    await new Promise((ok, falha) => {
      const script = document.createElement('script');
      script.src = 'assets/lib/rive.js';
      script.onload = ok;
      script.onerror = () => falha(new Error('assets/lib/rive.js não carregou'));
      document.head.append(script);
    });
    // O servidor do HyperFrames não envia o tipo do WASM; o blob evita o aviso e a segunda leitura.
    const wasm = await (await fetch('assets/lib/rive.wasm')).arrayBuffer();
    rive.RuntimeLoader.setWasmUrl(
      URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })),
    );
    rive.RuntimeLoader.setWasmFallbackUrl(null);
    return rive.RuntimeLoader.awaitInstance();
  })());

window.riveNoTempo = async (canvas, { src, animacao, artboard }) => {
  const [runtime, bytes] = await Promise.all([
    carregarRive(),
    fetch(src).then((response) => {
      if (!response.ok) throw new Error(`${src}: ${response.status}`);
      return response.arrayBuffer();
    }),
  ]);
  const file = await runtime.load(new Uint8Array(bytes));
  const board = artboard ? file.artboardByName(artboard) : file.defaultArtboard();
  const definition = board.animationByName(animacao);
  if (!definition) throw new Error(`${src} não tem a animação "${animacao}"`);
  const instance = new runtime.LinearAnimationInstance(definition, board);
  const renderer = runtime.makeRenderer(canvas);
  const frame = { minX: 0, minY: 0, maxX: canvas.width, maxY: canvas.height };
  return (seconds) => {
    instance.time = Math.max(0, seconds);
    instance.apply(1);
    board.advance(0);
    renderer.clear();
    renderer.save();
    renderer.align(runtime.Fit.contain, runtime.Alignment.center, frame, board.bounds);
    board.draw(renderer);
    renderer.restore();
    // Entrega ao canvas o que ficou na fila do runtime.
    runtime.resolveAnimationFrame();
  };
};

/**
 * Tempo da abertura da marca sem o instante em que o raio some e o logo surge (2,36 a 2,41 s): num
 * vídeo a 30 quadros por segundo ele viraria um quadro com os dois, e logo e raio nunca dividem a tela.
 */
window.semCruzar = (seconds) => (seconds > 2.36 ? Math.max(seconds + 1 / 30, 2.415) : seconds);
