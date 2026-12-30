// Da profundidade às texturas que o shader do Depth Parallax espera (#211). No Lab, as três fotos
// prontas têm objeto recortado, fundo preenchido e normais do Marigold. Aqui há só um modelo, então a
// foto vira uma camada, com as normais e o sombreamento tirados da profundidade e da própria imagem.

export interface PhotoLayers {
  /** Profundidade em RG (0 longe, 1 perto). */
  depth: ImageData;
  /** Normal x/y em RG e sombreamento original em B. */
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

/** O maior valor em volta: a borda do objeto anda inteira com ele, sem esticar o contorno. */
function dilate(source: Float32Array, w: number, h: number, radius: number): Float32Array {
  const pass = (from: Float32Array, step: number, along: (i: number) => number, size: number) =>
    from.map((value, i) => {
      const x = along(i);
      let top = value;
      for (let d = -radius; d <= radius; d++)
        if (x + d >= 0 && x + d < size) top = Math.max(top, from[i + d * step]!);
      return top;
    });
  const rows = pass(source, 1, (i) => i % w, w);
  return pass(rows, w, (i) => Math.floor(i / w), h);
}

/** Entre as diferenças dos dois lados fica a menor: um degrau entre objetos não vira parede. */
const slope = (before: number, here: number, after: number) => {
  const a = here - before;
  const b = after - here;
  return a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b;
};

const quantile = (values: Float32Array, q: number) =>
  values.slice().sort()[Math.floor((values.length - 1) * q)] ?? 0;

export function buildLayers(raw: Float32Array, photo: ImageData): PhotoLayers {
  const { width: w, height: h, data } = photo;
  const low = quantile(raw, 0.002);
  const span = quantile(raw, 0.998) - low;
  // Uma parede lisa não tem profundidade para esticar até 0–1.
  const near = raw.map((v) => (span > 1e-6 ? Math.min(Math.max((v - low) / span, 0), 1) : 0.5));

  const unit = Math.max(w, h) / 518;
  const relief = blur(near, w, h, Math.max(1, Math.round(unit)));
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const steep = new Float32Array(w * h);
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
  for (let i = 0; i < steep.length; i++) {
    const keep = 1 / (1 + ((steep[i]! * ruler) / 2) ** 4);
    gx[i]! *= keep;
    gy[i]! *= keep;
  }
  const nx = blur(gx, w, h, Math.max(1, Math.round(unit * 2)));
  const ny = blur(gy, w, h, Math.max(1, Math.round(unit * 2)));

  const luma = new Float32Array(w * h);
  for (let i = 0; i < luma.length; i++)
    luma[i] = (0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!) / 255;
  const shade = blur(luma, w, h, Math.round(unit * 12));
  const parallax = blur(dilate(near, w, h, Math.round(unit * 3)), w, h, Math.round(unit * 2));

  const depth = new ImageData(w, h);
  const light = new ImageData(w, h);
  for (let i = 0; i < luma.length; i++) {
    const x = -nx[i]! * ruler;
    // Na foto o y desce; na textura de luz a normal sobe.
    const y = ny[i]! * ruler;
    const length = Math.hypot(x, y, 1);
    const d = parallax[i]! * 255;
    depth.data.set([d, d, 0, 255], i * 4);
    light.data.set(
      [
        (x / length) * 127.5 + 127.5,
        (y / length) * 127.5 + 127.5,
        Math.min(Math.max(0.2 + shade[i]!, 0.2), 1) * 255,
        255,
      ],
      i * 4,
    );
  }

  const center: number[] = [];
  for (let y = Math.floor(h / 3); y < (h * 2) / 3; y++)
    for (let x = Math.floor(w / 3); x < (w * 2) / 3; x++) center.push(parallax[y * w + x]!);
  return { depth, light, focus: quantile(Float32Array.from(center), 0.5) };
}
