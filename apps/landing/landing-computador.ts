/// <reference types="vite/client" />
// Computador da seção "tela": ao vivo em 3D (landing-3d-scene.ts), com a luz de estúdio que liga
// quando a seção chega. Gira ao arrastar, pulsa a cada interação e, pela rolagem, cresce até ficar
// inteiro na janela. A página da tela continua HTML, encaixada nos quatro cantos por uma matriz.
// Sem 3D (movimento reduzido, economia de dados ou falha) fica a foto parada.
import { limitar, perseguir } from './landing-quadros.ts';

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

const misturar = (a: number, b: number, t: number) => a + (b - a) * t;

export function montarComputador(parado: () => boolean) {
  const secao = document.getElementById('tela')!;
  const cena = secao.querySelector<HTMLElement>('.cena')!;
  const pc = secao.querySelector<HTMLElement>('.pc')!;
  const maquina = secao.querySelector<HTMLElement>('.maquina')!;
  const foto = maquina.querySelector<HTMLImageElement>(':scope > img')!;
  const site = secao.querySelector<HTMLElement>('.site')!;
  const lente = secao.querySelector<HTMLElement>('.lente')!;
  const controle = secao.querySelector<HTMLInputElement>('#giro')!;

  let cena3d: Awaited<ReturnType<typeof import('./landing-3d-scene.ts').criarCena>> | undefined;
  let giro = CASA;
  /** 0 na mesa, 1 com o computador inteiro na janela. */
  let perto = 0;
  let luz = 0;
  let tela: Quadro | null = cantos(CASA);
  let pedido = 0;
  let antes = 0;

  /** Onde a foto está na janela presa, sem contar transformações. */
  const caixaDoPc = () => {
    let [x, y] = [0, 0];
    for (let no: HTMLElement | null = pc; no && no !== cena; no = no.offsetParent as HTMLElement) {
      x += no.offsetLeft;
      y += no.offsetTop;
    }
    return { x, y, largura: pc.offsetWidth };
  };

  const encaixar = () => {
    const visivel = tela;
    site.style.visibility = visivel ? '' : 'hidden';
    if (lente.inert !== !visivel) lente.inert = !visivel;
    if (!visivel) return;
    const [w, h] = PAGINA;
    site.style.transform = css(vezes(doQuadrado(visivel), [1 / w, 0, 0, 0, 1 / h, 0, 0, 0, 1]));
  };

  const desenhar = (agora: number) => {
    pedido = 0;
    const dt = antes ? Math.min((agora - antes) / 1000, 0.05) : 0.016;
    antes = agora;
    // A luz acende quando a seção toma a janela, e apaga se a pessoa voltar para cima.
    const acesa = secao.getBoundingClientRect().top < innerHeight * 0.4 ? 1 : 0;
    luz = acesa + (luz - acesa) * Math.exp(-dt * 3.5);
    if (Math.abs(luz - acesa) < 0.01) luz = acesa;
    if (cena3d) {
      const caixa = caixaDoPc();
      const cantos3d = cena3d.desenhar(giro, perto, luz, caixa, -topo, innerHeight);
      // Os cantos voltam da janela para a medida da foto, onde a página é encaixada.
      const k = FOTO / caixa.largura;
      const frente = Math.cos(giro * RAD) >= 0.12 || perto > 0.5;
      tela = frente
        ? (cantos3d.map(([x, y]) => [(x - caixa.x) * k, (y - caixa.y) * k]) as unknown as Quadro)
        : null;
      encaixar();
    }
    if (luz !== acesa) pedir();
    else antes = 0;
  };
  const pedir = () => {
    pedido ||= requestAnimationFrame(desenhar);
  };
  const girar = pedir;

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
    if (evento.button || ponteiro >= 0) return;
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
    // Sem o 3D, ou com o computador já grande, não há o que girar.
    if (graus && cena3d && perto === 0) rodar(graus);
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
      if (Math.abs(velocidade) < 0.004 || perto > 0) return;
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
    cancelAnimationFrame(inercia);
    rodar(CASA - controle.valueAsNumber - giro);
    pulsar();
  });
  secao.addEventListener('change', (evento) => {
    if ((evento.target as HTMLInputElement).type === 'radio') pulsar();
  });
  secao.querySelector('#nome')!.addEventListener('input', () => pulsar(150, 50));

  // --- Rolagem: o computador cresce, trava e a página segue ---
  let curso = 0;
  /** Negativo quando o conteúdo não cabe na janela: a cena prende pela base. */
  let topo = 0;
  const textos = [...cena.children].filter(
    (no) => no !== pc && no.tagName !== 'CANVAS',
  ) as HTMLElement[];
  const crescer = (valor: number) => {
    perto = valor * valor * (3 - 2 * valor);
    const some = limitar(1 - perto * 3);
    for (const texto of textos) {
      texto.style.opacity = some === 1 ? '' : String(some);
      // Apagado, o texto sai do foco e do clique.
      texto.inert = some === 0;
    }
    secao.classList.toggle('perto', perto > 0.5);
    pedir();
  };
  const seguir = perseguir(0, crescer);
  const lido = () =>
    limitar(((topo - secao.getBoundingClientRect().top) / Math.max(1, curso) - 0.15) / 0.5);
  let antesY = scrollY;
  const rolar = () => {
    // Um link do topo pula a cena inteira: sem isso, o computador cresceria por cima do destino.
    const pulou = Math.abs(scrollY - antesY) > innerHeight * 1.5;
    antesY = scrollY;
    if (curso > 40) seguir(lido(), pulou);
    pedir();
  };
  const medir = () => {
    topo = secao.classList.contains('sem3d') ? 0 : Math.min(0, innerHeight - cena.offsetHeight);
    cena.style.setProperty('--topo', `${topo}px`);
    curso = secao.offsetHeight - cena.offsetHeight;
    if (curso > 40) seguir(lido(), true);
    pedir();
  };

  const ligar = async () => {
    const canvas = document.createElement('canvas');
    canvas.className = 'palco3d';
    canvas.setAttribute('aria-hidden', 'true');
    try {
      const { criarCena } = await import('./landing-3d-scene.ts');
      cena.prepend(canvas);
      const nova = await criarCena(canvas, !('gpu' in navigator)).catch(async () => {
        // O adaptador falhou: um canvas novo, porque o primeiro já tem contexto.
        const outro = canvas.cloneNode() as HTMLCanvasElement;
        canvas.replaceWith(outro);
        return criarCena(outro, true);
      });
      nova.desenhar(giro, perto, luz, caixaDoPc(), -topo, innerHeight);
      await nova.pronta();
      cena3d = nova;
      foto.style.visibility = 'hidden';
      secao.classList.add('ao-vivo');
      medir();
    } catch {
      // Sem 3D, a foto continua e a seção volta à altura normal.
      canvas.remove();
      secao.classList.add('sem3d');
      medir();
    }
  };

  if (!parado()) {
    // O 3D só é baixado quando a seção se aproxima.
    const io = new IntersectionObserver(
      ([entrada]) => {
        if (!entrada!.isIntersecting) return;
        io.disconnect();
        void ligar();
      },
      { rootMargin: '900px 0px' },
    );
    io.observe(secao);
    addEventListener('scroll', rolar, { passive: true });
    addEventListener('resize', medir);
  }
  // Quem volta pelo teclado para um texto já apagado volta também para a mesa.
  secao.addEventListener('focusin', (evento) => {
    if (lido() <= 0 || lente.contains(evento.target as Node)) return;
    scrollTo({ top: secao.getBoundingClientRect().top + scrollY - topo, behavior: 'instant' });
  });
  encaixar();
  medir();
  // Se o módulo não chegar, a tela continua como ilustração.
  void import('./landing-tela.ts').then((modulo) => modulo.montarTela(secao)).catch(() => {});
}
