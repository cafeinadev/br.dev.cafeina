// Demuxer MP4 mínimo para o WebCodecs (#205): lê o `moov` de um arquivo progressivo H.264 e devolve
// as amostras da trilha de vídeo na ordem de decodificação. Sem dependências e sem DOM, para rodar
// também nos testes de scripts. MP4 fragmentado, criptografado ou com outro codec é recusado.

export interface Mp4Sample {
  offset: number;
  size: number;
  /** Instante de apresentação em microssegundos, com o primeiro quadro em 0. */
  timestamp: number;
  duration: number;
  key: boolean;
}

export interface Mp4VideoTrack {
  codec: string;
  /** Conteúdo do `avcC`, usado em `VideoDecoderConfig.description`. */
  description: Uint8Array;
  width: number;
  height: number;
  /** Duração em segundos. */
  duration: number;
  samples: Mp4Sample[];
}

interface Box {
  type: string;
  start: number;
  end: number;
}

const MICROSECONDS = 1_000_000;

function* boxes(view: DataView, start: number, end: number): Generator<Box> {
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) throw new Error('MP4 truncado ou inválido.');
    const type = String.fromCharCode(
      view.getUint8(at + 4),
      view.getUint8(at + 5),
      view.getUint8(at + 6),
      view.getUint8(at + 7),
    );
    yield { type, start: at + header, end: at + size };
    at += size;
  }
}

function find(view: DataView, parent: Box, ...path: string[]): Box | undefined {
  let current: Box | undefined = parent;
  for (const type of path) {
    if (!current) return undefined;
    current = [...boxes(view, current.start, current.end)].find((box) => box.type === type);
  }
  return current;
}

function need(view: DataView, parent: Box, ...path: string[]): Box {
  const box = find(view, parent, ...path);
  if (!box) throw new Error(`MP4 sem a caixa ${path.join('/')}.`);
  return box;
}

/** Expande uma tabela de pares (repetições, valor), como `stts` e `ctts`. */
function runs(view: DataView, box: Box, count: number, signed: boolean): number[] {
  const values: number[] = [];
  const entries = view.getUint32(box.start + 4);
  for (let i = 0; i < entries && values.length < count; i += 1) {
    const at = box.start + 8 + i * 8;
    const value = signed ? view.getInt32(at + 4) : view.getUint32(at + 4);
    const repeat = Math.min(view.getUint32(at), count - values.length);
    for (let n = 0; n < repeat; n += 1) values.push(value);
  }
  return values;
}

export function demuxMp4(buffer: ArrayBuffer): Mp4VideoTrack {
  const view = new DataView(buffer);
  const file: Box = { type: 'file', start: 0, end: buffer.byteLength };
  const moov = need(view, file, 'moov');
  const track = [...boxes(view, moov.start, moov.end)].find((box) => {
    if (box.type !== 'trak') return false;
    const hdlr = find(view, box, 'mdia', 'hdlr');
    return hdlr !== undefined && view.getUint32(hdlr.start + 8) === 0x76696465; // 'vide'
  });
  if (!track) throw new Error('MP4 sem trilha de vídeo.');

  const mdhd = need(view, track, 'mdia', 'mdhd');
  const timescale = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12));
  const stbl = need(view, track, 'mdia', 'minf', 'stbl');

  const stsd = need(view, stbl, 'stsd');
  const [entry] = boxes(view, stsd.start + 8, stsd.end);
  if (entry?.type !== 'avc1') throw new Error(`Codec não suportado: ${entry?.type ?? 'ausente'}.`);
  const width = view.getUint16(entry.start + 24);
  const height = view.getUint16(entry.start + 26);
  // As caixas filhas começam depois dos 78 bytes fixos de VisualSampleEntry.
  const avcC = need(view, { ...entry, start: entry.start + 78 }, 'avcC');
  const description = new Uint8Array(buffer.slice(avcC.start, avcC.end));
  const codec = `avc1.${[...description.subarray(1, 4)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`;

  const stsz = need(view, stbl, 'stsz');
  const fixedSize = view.getUint32(stsz.start + 4);
  const count = view.getUint32(stsz.start + 8);
  if (count === 0 || timescale === 0) throw new Error('MP4 sem amostras de vídeo.');

  const deltas = runs(view, need(view, stbl, 'stts'), count, false);
  const ctts = find(view, stbl, 'ctts');
  const shifts = ctts ? runs(view, ctts, count, true) : [];
  const stss = find(view, stbl, 'stss');
  const keys = new Set<number>();
  if (stss) {
    const total = view.getUint32(stss.start + 4);
    for (let i = 0; i < total; i += 1) keys.add(view.getUint32(stss.start + 8 + i * 4) - 1);
  }

  const wide = find(view, stbl, 'co64');
  const chunks = wide ?? need(view, stbl, 'stco');
  const chunkCount = view.getUint32(chunks.start + 4);
  const stsc = need(view, stbl, 'stsc');
  const stscCount = view.getUint32(stsc.start + 4);

  const samples: Mp4Sample[] = [];
  const times: number[] = [];
  let decodeTime = 0;
  let run = 0;
  for (let chunk = 0; chunk < chunkCount && samples.length < count; chunk += 1) {
    while (run + 1 < stscCount && view.getUint32(stsc.start + 8 + (run + 1) * 12) <= chunk + 1) {
      run += 1;
    }
    const perChunk = view.getUint32(stsc.start + 8 + run * 12 + 4);
    let offset = wide
      ? Number(view.getBigUint64(chunks.start + 8 + chunk * 8))
      : view.getUint32(chunks.start + 8 + chunk * 4);
    for (let n = 0; n < perChunk && samples.length < count; n += 1) {
      const i = samples.length;
      const size = fixedSize || view.getUint32(stsz.start + 12 + i * 4);
      if (offset + size > buffer.byteLength) throw new Error('MP4 truncado ou inválido.');
      const delta = deltas[i] ?? 0;
      times.push(decodeTime + (shifts[i] ?? 0));
      samples.push({
        offset,
        size,
        timestamp: 0,
        duration: Math.round((delta * MICROSECONDS) / timescale),
        key: stss ? keys.has(i) : true,
      });
      decodeTime += delta;
      offset += size;
    }
  }
  if (samples.length !== count || !samples[0]?.key) throw new Error('MP4 truncado ou inválido.');

  // Com quadros B, o ffmpeg desloca a apresentação e compensa num `elst`. Partir do menor instante
  // dá o mesmo resultado sem precisar ler a lista de edição.
  const first = times.reduce((min, time) => Math.min(min, time), Infinity);
  samples.forEach((sample, i) => {
    sample.timestamp = Math.round((((times[i] ?? 0) - first) * MICROSECONDS) / timescale);
  });

  return { codec, description, width, height, duration: decodeTime / timescale, samples };
}
