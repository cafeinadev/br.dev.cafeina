// Da profundidade às texturas que o shader do Depth Parallax espera (#211, evoluído em #233).
// Sem baixar um segundo modelo, separa as descontinuidades de silhueta em duas camadas coerentes:
// primeiro plano com alfa guiado pelas bordas de cor da própria foto (e cores estendidas além do
// recorte para evitar halo escuro) e fundo preenchido atrás do objeto por pirâmide pull-push.

export interface PhotoLayers {
  /** Fundo preenchido atrás das descontinuidades (RGB, alfa 255). */
  bg: ImageData;
  /** Primeiro plano com alfa suave na silhueta e cores estendidas para fora do recorte (RGBA). */
  fg: ImageData;
  /** Profundidade separada: R = fundo (0 longe, 1 perto), G = objeto. */
  depth: ImageData;
  /** Normal x/y em RG e sombreamento original em B do fundo preenchido. */
  bgLight: ImageData;
  /** Normal x/y em RG e sombreamento original em B do objeto. */
  light: ImageData;
  /** Profundidade do assunto, no centro da foto: o plano em que a câmera gira. */
  focus: number;
}

/** Mesma área do quadro de treino, na proporção da foto e com lados múltiplos do patch. */
export function inferenceSize(w: number, h: number, side: number, patch: number) {
  const cells = side / patch;
  const long = Math.min(Math.round(cells * Math.sqrt(Math.max(w, h) / Math.min(w, h))), cells * 2);
  const short = Math.max(
    Math.min(Math.floor(cells ** 2 / long), Math.round((long * Math.min(w, h)) / Math.max(w, h))),
    1,
  );
  const [cw, ch] = w >= h ? [long, short] : [short, long];
  return { width: cw * patch, height: ch * patch };
}

/** Desfoque de caixa em três passadas, próximo de um gaussiano. */
export function blur(source: Float32Array, w: number, h: number, radius: number): Float32Array {
  if (radius <= 0) return source.slice();
  let from = source;
  for (let pass = 0; pass < 3; pass++) {
    for (const [lines, size, step, jump] of [
      [h, w, 1, w],
      [w, h, w, 1],
    ] as const) {
      const to = new Float32Array(from.length);
      for (let line = 0; line < lines; line++) {
        const at = (i: number) => from[line * jump + Math.min(Math.max(i, 0), size - 1) * step]!;
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += at(i);
        for (let i = 0; i < size; i++) {
          to[line * jump + i * step] = sum / (2 * radius + 1);
          sum += at(i + radius + 1) - at(i - radius);
        }
      }
      from = to;
    }
  }
  return from;
}

function morph(
  source: Float32Array,
  w: number,
  h: number,
  radius: number,
  pick: (a: number, b: number) => number,
): Float32Array {
  if (radius <= 0) return source.slice();
  const pass = (from: Float32Array, step: number, along: (i: number) => number, size: number) =>
    from.map((value, i) => {
      const x = along(i);
      let acc = value;
      for (let d = -radius; d <= radius; d++)
        if (x + d >= 0 && x + d < size) acc = pick(acc, from[i + d * step]!);
      return acc;
    });
  const rows = pass(source, 1, (i) => i % w, w);
  return pass(rows, w, (i) => Math.floor(i / w), h);
}

const dilate = (source: Float32Array, w: number, h: number, radius: number) =>
  morph(source, w, h, radius, Math.max);
const erode = (source: Float32Array, w: number, h: number, radius: number) =>
  morph(source, w, h, radius, Math.min);

/** Entre as diferenças dos dois lados fica a menor: um degrau entre objetos não vira parede. */
const slope = (before: number, here: number, after: number) => {
  const a = here - before;
  const b = after - here;
  return a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b;
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / Math.max(e1 - e0, 1e-6));
  return t * t * (3 - 2 * t);
};

const quantile = (values: Float32Array, q: number) =>
  values.slice().sort()[Math.floor((values.length - 1) * q)] ?? 0;

/**
 * Pirâmide pull-push (O(W·H)): propaga apenas amostras com peso > 0 (por exemplo, fundo fora do
 * objeto ou cores internas do objeto além da silhueta) sem costura nem NaN.
 */
function pullPushFill(
  channels: Float32Array[],
  weights: Float32Array,
  w: number,
  h: number,
): Float32Array<ArrayBuffer>[] {
  const cCount = channels.length;
  type Level = {
    w: number;
    h: number;
    ch: Float32Array<ArrayBuffer>[];
    wt: Float32Array<ArrayBuffer>;
  };
  const levels: Level[] = [
    {
      w,
      h,
      ch: channels.map((c) => new Float32Array(c)),
      wt: Float32Array.from(weights, (v) => clamp01(v)),
    },
  ];

  while (levels.at(-1)!.w > 1 || levels.at(-1)!.h > 1) {
    const prev = levels.at(-1)!;
    const nw = Math.max(1, Math.ceil(prev.w / 2));
    const nh = Math.max(1, Math.ceil(prev.h / 2));
    const ch = Array.from({ length: cCount }, () => new Float32Array(nw * nh));
    const wt = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) {
      for (let x = 0; x < nw; x++) {
        let wSum = 0;
        const sums = new Float64Array(cCount);
        for (let dy = 0; dy < 2 && y * 2 + dy < prev.h; dy++) {
          for (let dx = 0; dx < 2 && x * 2 + dx < prev.w; dx++) {
            const si = (y * 2 + dy) * prev.w + (x * 2 + dx);
            const sw = prev.wt[si]!;
            if (sw <= 1e-6) continue;
            wSum += sw;
            for (let c = 0; c < cCount; c++) sums[c]! += prev.ch[c]![si]! * sw;
          }
        }
        const di = y * nw + x;
        if (wSum > 1e-6) {
          wt[di] = 1;
          for (let c = 0; c < cCount; c++) ch[c]![di] = sums[c]! / wSum;
        }
      }
    }
    levels.push({ w: nw, h: nh, ch, wt });
  }

  // Raiz sem amostra válida (toda a imagem opaca): mantém a média original.
  const top = levels.at(-1)!;
  if (top.wt[0]! <= 1e-6) {
    top.wt[0] = 1;
    for (let c = 0; c < cCount; c++) {
      let sum = 0;
      for (let i = 0; i < channels[c]!.length; i++) sum += channels[c]![i]!;
      top.ch[c]![0] = sum / Math.max(1, channels[c]!.length);
    }
  }

  for (let l = levels.length - 2; l >= 0; l--) {
    const coarse = levels[l + 1]!;
    const fine = levels[l]!;
    for (let y = 0; y < fine.h; y++) {
      const cy = Math.min(coarse.h - 1, (y - 0.5) * 0.5);
      const y0 = Math.max(0, Math.floor(cy));
      const y1 = Math.min(coarse.h - 1, y0 + 1);
      const fy = Math.max(0, cy - y0);
      for (let x = 0; x < fine.w; x++) {
        const i = y * fine.w + x;
        const keep = fine.wt[i]!;
        if (keep >= 0.999) continue;
        const cx = Math.min(coarse.w - 1, (x - 0.5) * 0.5);
        const x0 = Math.max(0, Math.floor(cx));
        const x1 = Math.min(coarse.w - 1, x0 + 1);
        const fx = Math.max(0, cx - x0);
        const i00 = y0 * coarse.w + x0;
        const i10 = y0 * coarse.w + x1;
        const i01 = y1 * coarse.w + x0;
        const i11 = y1 * coarse.w + x1;
        for (let c = 0; c < cCount; c++) {
          const arr = coarse.ch[c]!;
          const topVal = arr[i00]! * (1 - fx) + arr[i10]! * fx;
          const botVal = arr[i01]! * (1 - fx) + arr[i11]! * fx;
          const interp = topVal * (1 - fy) + botVal * fy;
          fine.ch[c]![i] = fine.ch[c]![i]! * keep + interp * (1 - keep);
        }
        fine.wt[i] = 1;
      }
    }
  }
  return levels[0]!.ch;
}

/**
 * Alinha a máscara de silhueta (vinda da grade de 14 px do ViT) às bordas reais de cor da foto com
 * um filtro bilateral conjunto rápido na faixa de transição.
 */
function snapAlphaToEdges(
  rawAlpha: Float32Array,
  rgb: [Float32Array, Float32Array, Float32Array],
  w: number,
  h: number,
  radius: number,
): Float32Array {
  let alpha = rawAlpha;
  const r = Math.max(1, Math.min(radius, 4));
  const invSpatial = -0.5 / (r * 0.85) ** 2;
  const invColor = -0.5 / 0.09 ** 2;
  for (let pass = 0; pass < 2; pass++) {
    const next = alpha.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a0 = alpha[i]!;
        // Fora da zona de silhueta não há o que refinar.
        if (a0 <= 0.01 || a0 >= 0.99) continue;
        const cr = rgb[0][i]!;
        const cg = rgb[1][i]!;
        const cb = rgb[2][i]!;
        let sum = 0;
        let wSum = 0;
        for (let dy = -r; dy <= r; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -r; dx <= r; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            const ni = ny * w + nx;
            const dr = rgb[0][ni]! - cr;
            const dg = rgb[1][ni]! - cg;
            const db = rgb[2][ni]! - cb;
            const wt = Math.exp(
              (dx * dx + dy * dy) * invSpatial + (dr * dr + dg * dg + db * db) * invColor,
            );
            sum += alpha[ni]! * wt;
            wSum += wt;
          }
        }
        if (wSum > 1e-6) next[i] = sum / wSum;
      }
    }
    alpha = next;
  }
  return alpha;
}

export function buildLayers(raw: Float32Array, photo: ImageData): PhotoLayers {
  const { width: w, height: h, data } = photo;
  const n = w * h;
  const low = quantile(raw, 0.002);
  const span = quantile(raw, 0.998) - low;
  // Uma parede lisa não tem profundidade para esticar até 0–1.
  const near = raw.map((v) => (span > 1e-6 ? Math.min(Math.max((v - low) / span, 0), 1) : 0.5));

  const unit = Math.max(w, h) / 518;
  const relief = blur(near, w, h, Math.max(1, Math.round(unit)));
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const steep = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = slope(relief[i - 1]!, relief[i]!, relief[i + 1]!);
      gy[i] = slope(relief[i - w]!, relief[i]!, relief[i + w]!);
      steep[i] = Math.hypot(gx[i]!, gy[i]!);
    }
  }
  // A profundidade não tem escala, então a inclinação da foto define a régua: 10% dela passa de 45°.
  const ruler = 1 / Math.max(quantile(steep, 0.9), 1e-4);
  // Muito acima disso é a passagem de um objeto para outro, não uma superfície: sem isto o contorno
  // acende como um halo.
  for (let i = 0; i < n; i++) {
    const keep = 1 / (1 + ((steep[i]! * ruler) / 2) ** 4);
    gx[i]! *= keep;
    gy[i]! *= keep;
  }
  const nx = blur(gx, w, h, Math.max(1, Math.round(unit * 2)));
  const ny = blur(gy, w, h, Math.max(1, Math.round(unit * 2)));

  const rCh = new Float32Array(n);
  const gCh = new Float32Array(n);
  const bCh = new Float32Array(n);
  const luma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4]! / 255;
    const g = data[i * 4 + 1]! / 255;
    const b = data[i * 4 + 2]! / 255;
    rCh[i] = r;
    gCh[i] = g;
    bCh[i] = b;
    luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const shade = blur(luma, w, h, Math.max(1, Math.round(unit * 12)));

  // Separação em duas camadas (#233): envelope do fundo por abertura morfológica larga + salto real
  // de profundidade. Em cenas planas ou contínuas sem degrau, alpha permanece 1 (camada única limpa).
  const envRadius = Math.max(4, Math.round(unit * 16));
  const bgFloor = blur(
    dilate(erode(near, w, h, envRadius), w, h, Math.max(2, Math.round(envRadius * 0.6))),
    w,
    h,
    Math.max(2, Math.round(unit * 4)),
  );
  // Combina proeminência local acima do envelope do fundo com objetos amplos acima da mediana de fundo.
  const floorMedian = quantile(bgFloor, 0.35);
  let maxJump = 0;
  const rawJump = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const localJump = near[i]! - bgFloor[i]!;
    const globalJump = near[i]! - floorMedian;
    const jump = Math.max(localJump, globalJump * 0.85);
    rawJump[i] = jump;
    if (jump > maxJump) maxJump = jump;
  }

  // Só divide em duas camadas quando há uma silhueta de fato destacada do fundo.
  const hasSilhouette = span > 1e-6 && maxJump > 0.22;
  let alpha: Float32Array<ArrayBuffer>;
  if (hasSilhouette) {
    const coarse = Float32Array.from(rawJump, (j) => smoothstep(0.12, 0.26, j));
    const soft = blur(coarse, w, h, Math.max(1, Math.round(unit * 1.5)));
    alpha = new Float32Array(
      snapAlphaToEdges(soft, [rCh, gCh, bCh], w, h, Math.max(1, Math.round(unit * 3))),
    );
  } else {
    alpha = new Float32Array(n).fill(1);
  }

  const lightR = new Float32Array(n);
  const lightG = new Float32Array(n);
  const lightB = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = -nx[i]! * ruler;
    // Na foto o y desce; na textura de luz a normal sobe.
    const y = ny[i]! * ruler;
    const len = Math.hypot(x, y, 1);
    lightR[i] = (x / len) * 0.5 + 0.5;
    lightG[i] = (y / len) * 0.5 + 0.5;
    lightB[i] = Math.min(Math.max(0.2 + shade[i]!, 0.2), 1);
  }

  // Pesos de fundo (estritamente fora da silhueta dilatada, para nunca contaminar o fundo com cor do objeto)
  // e de objeto sólido (núcleo interno onde alpha >= 0.7).
  const fgExpanded = dilate(alpha, w, h, Math.max(2, Math.round(unit * 4)));
  const bgWeight = Float32Array.from(fgExpanded, (a) => (a <= 0.05 ? 1 : 0));
  const fgWeight = Float32Array.from(alpha, (a) => (a >= 0.7 ? 1 : 0));

  const hasSplit = hasSilhouette && bgWeight.some((v) => v > 0.2) && fgWeight.some((v) => v > 0);

  let bgR = rCh;
  let bgG = gCh;
  let bgB = bCh;
  let bgDepthMap: Float32Array;
  let fgDepthMap: Float32Array;
  let bgLR = lightR;
  let bgLG = lightG;
  let bgLB = lightB;
  let fgR = rCh;
  let fgG = gCh;
  let fgB = bCh;
  let fgLR = lightR;
  let fgLG = lightG;
  let fgLB = lightB;

  if (hasSplit) {
    const filledBg = pullPushFill([rCh, gCh, bCh, near, lightR, lightG, lightB], bgWeight, w, h);
    bgR = filledBg[0]!;
    bgG = filledBg[1]!;
    bgB = filledBg[2]!;
    bgDepthMap = blur(filledBg[3]!, w, h, Math.max(1, Math.round(unit * 3)));
    bgLR = filledBg[4]!;
    bgLG = filledBg[5]!;
    bgLB = filledBg[6]!;

    const extendedFg = pullPushFill([rCh, gCh, bCh, near], fgWeight, w, h);
    fgR = extendedFg[0]!;
    fgG = extendedFg[1]!;
    fgB = extendedFg[2]!;
    fgDepthMap = blur(
      dilate(extendedFg[3]!, w, h, Math.max(1, Math.round(unit * 2))),
      w,
      h,
      Math.max(1, Math.round(unit * 2)),
    );
  } else {
    alpha.fill(1);
    const single = blur(dilate(near, w, h, Math.round(unit * 3)), w, h, Math.round(unit * 2));
    bgDepthMap = single;
    fgDepthMap = single;
  }

  const bg = new ImageData(w, h);
  const fg = new ImageData(w, h);
  const depth = new ImageData(w, h);
  const bgLight = new ImageData(w, h);
  const light = new ImageData(w, h);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const aByte = Math.round(clamp01(alpha[i]!) * 255);
    bg.data[o] = Math.round(clamp01(bgR[i]!) * 255);
    bg.data[o + 1] = Math.round(clamp01(bgG[i]!) * 255);
    bg.data[o + 2] = Math.round(clamp01(bgB[i]!) * 255);
    bg.data[o + 3] = 255;

    fg.data[o] = Math.round(clamp01(fgR[i]!) * 255);
    fg.data[o + 1] = Math.round(clamp01(fgG[i]!) * 255);
    fg.data[o + 2] = Math.round(clamp01(fgB[i]!) * 255);
    fg.data[o + 3] = aByte;

    depth.data[o] = Math.round(clamp01(bgDepthMap[i]!) * 255);
    depth.data[o + 1] = Math.round(clamp01(fgDepthMap[i]!) * 255);
    depth.data[o + 2] = 0;
    depth.data[o + 3] = 255;

    bgLight.data[o] = Math.round(clamp01(bgLR[i]!) * 255);
    bgLight.data[o + 1] = Math.round(clamp01(bgLG[i]!) * 255);
    bgLight.data[o + 2] = Math.round(clamp01(bgLB[i]!) * 255);
    bgLight.data[o + 3] = 255;

    light.data[o] = Math.round(clamp01(fgLR[i]!) * 255);
    light.data[o + 1] = Math.round(clamp01(fgLG[i]!) * 255);
    light.data[o + 2] = Math.round(clamp01(fgLB[i]!) * 255);
    light.data[o + 3] = 255;
  }

  const center: number[] = [];
  for (let y = Math.floor(h / 3); y < (h * 2) / 3; y++)
    for (let x = Math.floor(w / 3); x < (w * 2) / 3; x++) {
      const idx = y * w + x;
      center.push(alpha[idx]! >= 0.5 ? fgDepthMap[idx]! : bgDepthMap[idx]!);
    }
  return { bg, fg, depth, bgLight, light, focus: quantile(Float32Array.from(center), 0.5) };
}
