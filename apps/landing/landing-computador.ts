/// <reference types="vite/client" />
// Computador da seção "tela": gira ao arrastar, pulsa a cada interação e, na saída, a rolagem entra
// na tela e atravessa um túnel de monitores até a seção seguinte. O modelo é o mesmo do Lab, já
// renderizado em 96 ângulos. A página da tela continua HTML: ela aparece por um furo na imagem, e a
// matriz de cada ângulo sai da mesma câmera da renderização.
import { limitar, perseguir, Sequencia } from './landing-quadros.ts';

const QUADROS = Object.values(
  import.meta.glob<string>('./media/computador/*.avif', {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  }),
);
const PASSO = 360 / QUADROS.length;
/** Ângulo da foto parada (pc.webp), em graus. */
const CASA = -15;
const RAD = Math.PI / 180;
/** Tamanho da foto, em que os cantos da tela são medidos, e o da página que vai na tela. */
const FOTO = 1700;
const PAGINA = [800, 600] as const;
/** Quanto o dedo anda, em px, antes de um toque na tela virar giro. */
const LIMIAR = 8;

type Ponto = readonly [number, number];
type Quadro = readonly [Ponto, Ponto, Ponto, Ponto];
/** Matriz 3 × 3 por linhas. */
type Matriz = number[];

/** Cantos da tela na foto daquele ângulo, ou null quando ela está de costas ou quase de lado. */
export function cantos(giro: number): Quadro | null {
  if (Math.cos(giro * RAD) < 0.12) return null;
  // Câmera, em decímetros: a 12 do centro, 10° acima, com abertura de 27°.
  const [sg, cg] = [Math.sin(giro * RAD), Math.cos(giro * RAD)];
  const [si, ci] = [Math.sin(10 * RAD), Math.cos(10 * RAD)];
  const foco = 700 / Math.tan(13.5 * RAD);
  // A tela é inclinada 5° para trás em torno da quina da frente do gabinete.
  const [st, ct] = [Math.sin(-5 * RAD), Math.cos(-5 * RAD)];
  const projetar = (x: number, y: number): Ponto => {
    const [py, pz] = [y - 0.2, -0.196];
    const [dx, dy, dz] = [
      x - 0.55,
      0.2 + py * ct - pz * st - 1.3,
      1.185 + py * st + pz * ct - 0.75,
    ];
    const frente = dx * sg + dz * cg;
    const fundo = 12 - (frente * ci + dy * si);
    return [
      850 + (foco * (dx * cg - dz * sg)) / fundo,
      468 - (foco * (dy * ci - frente * si)) / fundo,
    ];
  };
  return [projetar(-1.3, 2.905), projetar(1.3, 2.905), projetar(1.3, 0.955), projetar(-1.3, 0.955)];
}

/** Matriz que leva o quadrado unitário aos quatro cantos (Heckbert). */
function doQuadrado([a, b, c, d]: Quadro): Matriz {
  const [sx, sy] = [a[0] - b[0] + c[0] - d[0], a[1] - b[1] + c[1] - d[1]];
  const [x1, y1, x2, y2] = [b[0] - c[0], b[1] - c[1], d[0] - c[0], d[1] - c[1]];
  const det = x1 * y2 - x2 * y1;
  const g = (sx * y2 - x2 * sy) / det;
  const h = (x1 * sy - sx * y1) / det;
  // prettier-ignore
  return [
    b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0],
    b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1],
    g, h, 1,
  ];
}

function inversa([a, b, c, d, e, f, g, h, i]: Matriz): Matriz {
  // prettier-ignore
  return [
    e! * i! - f! * h!, c! * h! - b! * i!, b! * f! - c! * e!,
    f! * g! - d! * i!, a! * i! - c! * g!, c! * d! - a! * f!,
    d! * h! - e! * g!, b! * g! - a! * h!, a! * e! - b! * d!,
  ];
}

const vezes = (m: Matriz, n: Matriz): Matriz =>
  m.map((_, k) => {
    const l = k - (k % 3);
    return m[l]! * n[k % 3]! + m[l + 1]! * n[(k % 3) + 3]! + m[l + 2]! * n[(k % 3) + 6]!;
  });

const css = (m: Matriz) => {
  const [a, b, c, d, e, f, g, h, i] = m.map((v) => v / m[8]!);
  return `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join()})`;
};

const suave = (v: number) => v * v * (3 - 2 * v);
const misturar = (a: number, b: number, t: number) => a + (b - a) * t;

// Túnel: cada monitor aparece dentro da tela do anterior. A última tela é um furo para a laje.
const FATOR = 0.42;
const VAO = 0.8;
const TELAS = ['#fdda0d', '#f1ece0', '#fdda0d', '#f1ece0', ''];

export function montarComputador(parado: () => boolean) {
  const secao = document.getElementById('tela')!;
  const cena = secao.querySelector<HTMLElement>('.cena')!;
  const pc = secao.querySelector<HTMLElement>('.pc')!;
  const maquina = secao.querySelector<HTMLElement>('.maquina')!;
  const foto = maquina.querySelector<HTMLImageElement>(':scope > img')!;
  const site = secao.querySelector<HTMLElement>('.site')!;
  const lente = secao.querySelector<HTMLElement>('.lente')!;
  const controle = secao.querySelector<HTMLInputElement>('#giro')!;

  // --- Giro ---
  const canvas = document.createElement('canvas');
  const tinta = canvas.getContext('2d')!;
  canvas.width = 1020;
  canvas.height = 654;
  canvas.setAttribute('aria-hidden', 'true');
  const pulo = innerWidth <= 860 ? 2 : 1;
  const lista = QUADROS.filter((_, i) => i % pulo === 0);
  const passo = PASSO * pulo;
  let giro = CASA;
  let mostrado = CASA;
  let pintado = -1;

  const girar = (alvo = giro) => {
    const volta = ((alvo % 360) + 360) % 360;
    const indice = sequencia.indice(Math.round(volta / passo) % lista.length);
    const quadro = indice < 0 ? undefined : sequencia.quadro(indice);
    // A foto parada é mais nítida que o quadro do mesmo ângulo.
    const emCasa = !quadro || Math.abs(((volta - CASA + 180) % 360) - 180) < passo / 2;
    canvas.hidden = emCasa;
    foto.style.visibility = emCasa ? '' : 'hidden';
    mostrado = emCasa ? CASA : indice * passo;
    if (!emCasa && indice !== pintado) {
      pintado = indice;
      tinta.clearRect(0, 0, 1020, 654);
      tinta.drawImage(quadro, 0, 0);
    }
    const tela = cantos(mostrado);
    site.style.visibility = tela ? '' : 'hidden';
    // De costas ou dentro do túnel, os controles da tela saem do foco.
    const fora = !tela || entrada > 0;
    if (lente.inert !== fora) lente.inert = fora;
    if (tela) {
      const [w, h] = PAGINA;
      site.style.transform = css(vezes(doQuadrado(tela), [1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1]));
    }
  };
  const sequencia = new Sequencia(() => {
    if (!canvas.isConnected) maquina.append(canvas);
    girar();
  });
  let pediu = false;
  const baixar = () => {
    if (pediu) return;
    pediu = true;
    void sequencia.carregar(lista);
  };
  if (!parado()) baixar();

  const anunciar = () => {
    const desvio = Math.round(((((giro - CASA + 180) % 360) + 360) % 360) - 180);
    controle.value = String(-desvio);
    const lado = Math.abs(desvio) < 45 ? 'frente' : Math.abs(desvio) > 135 ? 'costas' : 'lateral';
    controle.setAttribute('aria-valuetext', `${lado}, ${-desvio} graus`);
  };
  anunciar();

  // --- Pulso: uma onda sai do ponto tocado, e a página incha de leve ---
  let ultimo = 0;
  const pulsar = (x = 400, y = 300) => {
    const agora = performance.now();
    if (parado() || agora - ultimo < 140) return;
    ultimo = agora;
    for (const atraso of [0, 170]) {
      const onda = document.createElement('div');
      onda.className = 'onda';
      onda.style.left = `${x}px`;
      onda.style.top = `${y}px`;
      site.append(onda);
      onda.animate(
        [
          { scale: 0.03, opacity: 1 },
          { scale: 0.6, opacity: 0.85, offset: 0.55 },
          { scale: 1, opacity: 0 },
        ],
        { duration: 1100, delay: atraso, fill: 'backwards', easing: 'ease-out' },
      ).onfinish = () => onda.remove();
    }
    for (const parte of site.children)
      // Os controles ficam parados, para o próximo toque acertar o alvo.
      if (!parte.matches('.onda, .uso, .fecho'))
        parte.animate([{ scale: 1 }, { scale: 1.035, offset: 0.3 }, { scale: 1 }], {
          duration: 520,
          easing: 'ease-out',
        });
  };

  // --- Arrastar, com inércia ---
  let inercia = 0;
  let ponteiro = -1;
  let antesX = 0;
  let antesT = 0;
  let velocidade = 0;
  let rodado = 0;
  /** Onde o toque na tela começou. Até passar do limiar, ele ainda é um toque no site. */
  let toque: Ponto | null = null;
  let arrastou = false;
  const rodar = (graus: number) => {
    giro += graus;
    rodado += Math.abs(graus);
    if (rodado > 40) {
      rodado = 0;
      pulsar();
    }
    girar();
    anunciar();
  };
  const noSite = (evento: PointerEvent): Ponto | null => {
    const tela = cantos(mostrado);
    if (!tela) return null;
    const caixa = pc.getBoundingClientRect();
    const k = FOTO / caixa.width;
    const [x, y] = [(evento.clientX - caixa.left) * k, (evento.clientY - caixa.top) * k];
    const m = inversa(doQuadrado(tela));
    const w = m[6]! * x + m[7]! * y + m[8]!;
    const [u, v] = [(m[0]! * x + m[1]! * y + m[2]!) / w, (m[3]! * x + m[4]! * y + m[5]!) / w];
    return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? [u * PAGINA[0], v * PAGINA[1]] : null;
  };
  pc.addEventListener('pointerdown', (evento) => {
    if (evento.button || ponteiro >= 0 || entrada > 0) return;
    baixar();
    cancelAnimationFrame(inercia);
    ponteiro = evento.pointerId;
    arrastou = false;
    const ponto = noSite(evento);
    // Com a captura já aqui, o clique iria para o computador, e não para o botão tocado.
    toque = ponto && [evento.clientX, evento.clientY];
    if (!toque) pc.setPointerCapture(ponteiro);
    antesX = evento.clientX;
    antesT = evento.timeStamp;
    velocidade = rodado = 0;
    pulsar(...(ponto ?? []));
  });
  // Na janela, porque um movimento rápido sai do computador antes da captura.
  addEventListener('pointermove', (evento) => {
    if (evento.pointerId !== ponteiro) return;
    if (toque) {
      if (Math.hypot(evento.clientX - toque[0], evento.clientY - toque[1]) < LIMIAR) return;
      toque = null;
      arrastou = true;
      pc.setPointerCapture(ponteiro);
    }
    // Uma largura do computador vale meia volta.
    const graus = (-(evento.clientX - antesX) / pc.clientWidth) * 200;
    const tempo = Math.max(1, evento.timeStamp - antesT);
    velocidade = misturar(velocidade, graus / tempo, 0.4);
    antesX = evento.clientX;
    antesT = evento.timeStamp;
    if (graus) rodar(graus);
  });
  const soltar = (evento: PointerEvent) => {
    if (evento.pointerId !== ponteiro) return;
    ponteiro = -1;
    // O clique que vem logo depois de um arraste não aciona nada; os seguintes, sim.
    setTimeout(() => (arrastou = false));
    if (toque) {
      toque = null;
      return;
    }
    if (parado() || evento.timeStamp - antesT > 80) return;
    let antes = 0;
    const seguir = (agora: number) => {
      const ms = antes ? Math.min(agora - antes, 50) : 16;
      antes = agora;
      velocidade *= Math.exp(-ms / 320);
      if (Math.abs(velocidade) < 0.004 || entrada > 0) return;
      rodar(velocidade * ms);
      inercia = requestAnimationFrame(seguir);
    };
    inercia = requestAnimationFrame(seguir);
  };
  addEventListener('pointerup', soltar);
  addEventListener('pointercancel', soltar);
  pc.addEventListener(
    'click',
    (evento) => {
      if (!arrastou) return;
      evento.preventDefault();
      evento.stopPropagation();
    },
    true,
  );

  controle.addEventListener('input', () => {
    baixar();
    cancelAnimationFrame(inercia);
    rodar(CASA - controle.valueAsNumber - giro);
    pulsar();
  });
  secao.addEventListener('change', (evento) => {
    if ((evento.target as HTMLInputElement).type === 'radio') pulsar();
  });
  secao.querySelector('#nome')!.addEventListener('input', () => pulsar(150, 50));

  // --- Entrada na tela ---
  const tunel = document.createElement('canvas');
  tunel.className = 'tunel';
  tunel.setAttribute('aria-hidden', 'true');
  const traco = tunel.getContext('2d')!;
  let entrada = 0;
  let topo = 0;
  let curso = 0;
  /** Trecho da rolagem presa em que a entrada acontece. */
  let inicio = 0;

  const entrar = (t: number) => {
    entrada = t;
    secao.classList.toggle('entrando', t > 0);
    secao.classList.toggle('passou', t >= 1);
    if (t <= 0) {
      maquina.style.transform = '';
      tunel.remove();
      girar();
      return;
    }
    // Se estava de costas, o computador volta para a frente antes de a tela crescer.
    const frente = CASA + Math.round((giro - CASA) / 360) * 360;
    girar(misturar(giro, frente, suave(limitar(t / 0.14))));

    const caixa = pc.getBoundingClientRect();
    const [vw, vh] = [document.documentElement.clientWidth, innerHeight];
    const tela = (cantos(mostrado) ?? cantos(CASA)!).map(([x, y]) => [
      caixa.left + (x * caixa.width) / FOTO,
      caixa.top + (y * caixa.width) / FOTO,
    ]) as unknown as Quadro;
    const centro = [0, 1].map((e) => tela.reduce((soma, p) => soma + p[e as 0 | 1], 0) / 4);
    const largura = (tela[1][0] - tela[0][0] + tela[2][0] - tela[3][0]) / 2;
    const cobre = Math.max(vw, (vh * 4) / 3) * 1.06;
    const total = Math.log(cobre / (largura * FATOR ** TELAS.length * VAO));
    const e = suave(limitar((t * total) / Math.log(cobre / largura)));
    const escala = Math.exp(t * total);
    const [cx, cy] = [misturar(centro[0]!, vw / 2, e), misturar(centro[1]!, vh / 2, e)];
    const l = largura * escala;
    // Os cantos da foto endireitam até virar um retângulo de frente.
    const local = caixa.width / pc.offsetWidth;
    const ir = ([x, y]: Ponto): Ponto => [(x - caixa.left) / local, (y - caixa.top) / local];
    const reto = [
      [-0.5, -0.375],
      [0.5, -0.375],
      [0.5, 0.375],
      [-0.5, 0.375],
    ] as const;
    const destino = tela.map(([x, y], i) =>
      ir([
        cx + misturar((x - centro[0]!) * escala, reto[i]![0] * l, e),
        cy + misturar((y - centro[1]!) * escala, reto[i]![1] * l, e),
      ]),
    ) as unknown as Quadro;
    const origem = tela.map(ir) as unknown as Quadro;
    maquina.style.transform = css(vezes(doQuadrado(destino), inversa(doQuadrado(origem))));

    // Monitores dentro da tela.
    if (!tunel.isConnected) secao.append(tunel);
    const densidade = devicePixelRatio > 1 ? 1.5 : 1;
    const [w, h] = [Math.round(vw * densidade), Math.round(vh * densidade)];
    if (tunel.width !== w) tunel.width = w;
    if (tunel.height !== h) tunel.height = h;
    traco.setTransform(1, 0, 0, 1, 0, 0);
    traco.clearRect(0, 0, w, h);
    traco.setTransform(densidade, 0, 0, densidade, cx * densidade, cy * densidade);
    const nasce = suave(limitar((t - 0.04) / 0.3));
    TELAS.forEach((cor, k) => {
      const lado = l * FATOR ** (k + 1) * nasce;
      if (lado < 3) return;
      traco.save();
      // Cada monitor chega levemente torto e se alinha antes de passar por nós.
      traco.rotate((k % 2 ? 0.16 : -0.16) * limitar(1 - lado / (cobre * 0.7)));
      const moldura = (escalaDoLado: number, preencher: string | CanvasGradient, raio: number) => {
        const a = lado * escalaDoLado;
        traco.beginPath();
        traco.roundRect(-a / 2, -a * 0.375, a, a * 0.75, a * raio);
        traco.fillStyle = preencher;
        traco.fill();
      };
      const luz = traco.createLinearGradient(0, -lado * 0.375, 0, lado * 0.375);
      luz.addColorStop(0, '#fff8e6');
      luz.addColorStop(1, '#cfc5ae');
      moldura(1, luz, 0.09);
      moldura(0.9, '#24251f', 0.07);
      if (cor) {
        moldura(VAO, cor, 0.045);
        // As bordas escurecem e dão fundo ao túnel.
        const fundo = traco.createRadialGradient(0, 0, lado * 0.16, 0, 0, lado * 0.5);
        fundo.addColorStop(0, '#fff6');
        fundo.addColorStop(0.35, '#fff0');
        fundo.addColorStop(1, '#2a1a0066');
        moldura(VAO, fundo, 0.045);
      } else {
        traco.globalCompositeOperation = 'destination-out';
        moldura(VAO, '#000', 0.045);
      }
      traco.restore();
    });
    // Quando o primeiro monitor enche a janela, o que está atrás dele pode sumir: resta o furo.
    secao.classList.toggle('dentro', l * FATOR * nasce * 0.9 > cobre * 1.1);
  };

  const seguir = perseguir(0, entrar);
  // A rolagem para em pixel inteiro: a folga de 0,3% garante que o fim da cena seja alcançado.
  const lido = () =>
    limitar(((topo - secao.getBoundingClientRect().top) / curso - inicio) / (0.997 - inicio));
  let antesY = scrollY;
  const rolar = () => {
    // Um link do topo pula a cena inteira: sem isso, o túnel passaria por cima do destino.
    const pulou = Math.abs(scrollY - antesY) > innerHeight * 1.5;
    antesY = scrollY;
    if (curso > 40 && !parado()) seguir(lido(), pulou);
  };
  const medir = () => {
    topo = Math.min(0, innerHeight - cena.offsetHeight);
    cena.style.setProperty('--topo', `${topo}px`);
    curso = secao.offsetHeight - cena.offsetHeight;
    inicio = innerWidth > 860 ? 0.5 : 0.12;
    if (curso > 40) seguir(lido(), true);
    else entrar(0);
  };
  addEventListener('scroll', rolar, { passive: true });
  addEventListener('resize', medir);
  // Quem volta pelo teclado para um controle já atravessado volta também para a cena.
  const trazer = () => {
    if (curso < 40 || lido() <= 0) return;
    const base = secao.getBoundingClientRect().top + scrollY - topo;
    scrollTo({ top: base + curso * inicio * 0.96, behavior: 'instant' });
  };
  let espera: AbortController | undefined;
  secao.addEventListener('focusin', () => {
    trazer();
    // A rolagem suave do próprio foco vem depois e pode passar do ponto: confere quando ela para.
    espera = new AbortController();
    addEventListener('scrollend', trazer, { once: true, signal: espera.signal });
  });
  secao.addEventListener('focusout', () => espera?.abort());
  girar();
  medir();
  // Se o módulo não chegar, a tela continua como ilustração.
  void import('./landing-tela.ts')
    .then((modulo) => modulo.montarTela(secao, parado))
    .catch(() => {});
}
