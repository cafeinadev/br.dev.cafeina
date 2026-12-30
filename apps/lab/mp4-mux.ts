// Muxer MP4 mínimo para o WebCodecs (#208): junta as amostras H.264 do VideoEncoder num arquivo
// progressivo de uma trilha, com o `moov` antes do `mdat` (o `+faststart` do ffmpeg). Sem
// dependências e sem DOM; é o caminho inverso do mp4-demux.ts, e os testes conferem um com o outro.

export interface MuxSample {
  data: Uint8Array;
  /** Instante de apresentação em microssegundos. */
  timestamp: number;
  key: boolean;
}

export interface MuxTrack {
  width: number;
  height: number;
  fps: number;
  /** Conteúdo do `avcC`, entregue pelo encoder em `decoderConfig.description`. */
  description: Uint8Array;
  colorSpace?: VideoColorSpaceInit;
  /** Na ordem de decodificação. */
  samples: MuxSample[];
}

const MICROSECONDS = 1_000_000;
/** Unidades de tempo por quadro. */
const DELTA = 1000;

// Códigos do ITU-T H.273 para a caixa `colr`; sem ela, alguns players trocam BT.601 por BT.709.
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFER: Record<string, number> = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 };
const MATRIX: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };

const u8 = (...values: number[]) => Uint8Array.from(values);
const u16 = (...values: number[]) => u8(...values.flatMap((v) => [(v >>> 8) & 255, v & 255]));
const u32 = (...values: number[]) =>
  u8(...values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]));
const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
}

const fullBox = (type: string, version: number, flags: number, ...parts: Uint8Array[]) =>
  box(type, u32((version << 24) | flags), ...parts);

/** Uma tabela (repetições, valor), como `stts` e `ctts`. */
function runs(values: number[]): Uint8Array {
  const pairs: number[] = [];
  for (const value of values) {
    if (pairs.length && pairs[pairs.length - 1] === value) pairs[pairs.length - 2]! += 1;
    else pairs.push(1, value);
  }
  return u32(pairs.length / 2, ...pairs);
}

const UNITY_MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

function colorBox(color: VideoColorSpaceInit | undefined): Uint8Array[] {
  const primaries = PRIMARIES[color?.primaries ?? ''];
  const transfer = TRANSFER[color?.transfer ?? ''];
  const matrix = MATRIX[color?.matrix ?? ''];
  if (!primaries || !transfer || !matrix) return [];
  const range = u8(color?.fullRange ? 0x80 : 0);
  return [box('colr', ascii('nclx'), u16(primaries, transfer, matrix), range)];
}

export function muxMp4(track: MuxTrack): Uint8Array<ArrayBuffer> {
  const { width, height, samples } = track;
  if (!samples[0]?.key || track.description.length === 0)
    throw new Error('O vídeo precisa começar por um keyframe e ter o avcC.');
  const timescale = track.fps * DELTA;
  const duration = samples.length * DELTA;
  const first = samples.reduce((min, { timestamp }) => Math.min(min, timestamp), Infinity);
  // Diferença entre apresentar e decodificar; só existe quando o encoder usa quadros B.
  const shifts = samples.map(
    ({ timestamp }, i) =>
      Math.round(((timestamp - first) * track.fps) / MICROSECONDS) * DELTA - i * DELTA,
  );
  const keys = samples.flatMap(({ key }, i) => (key ? [i + 1] : []));

  const avc1 = box(
    'avc1',
    u8(0, 0, 0, 0, 0, 0),
    u16(1),
    new Uint8Array(16),
    u16(width, height),
    u32(0x480000, 0x480000, 0),
    u16(1),
    new Uint8Array(32),
    u16(24, 0xffff),
    box('avcC', track.description),
    ...colorBox(track.colorSpace),
  );
  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isomiso2avc1mp41'));

  const moov = (dataOffset: number) =>
    box(
      'moov',
      fullBox(
        'mvhd',
        0,
        0,
        u32(0, 0, timescale, duration, 0x10000),
        u16(0x100, 0),
        u32(0, 0),
        UNITY_MATRIX,
        new Uint8Array(24),
        u32(2),
      ),
      box(
        'trak',
        fullBox(
          'tkhd',
          0,
          3,
          u32(0, 0, 1, 0, duration, 0, 0),
          u16(0, 0, 0, 0),
          UNITY_MATRIX,
          u32(width * 0x10000, height * 0x10000),
        ),
        box(
          'mdia',
          // 0x55c4 é o idioma "und" no formato de 5 bits por letra.
          fullBox('mdhd', 0, 0, u32(0, 0, timescale, duration), u16(0x55c4, 0)),
          fullBox('hdlr', 0, 0, u32(0), ascii('vide'), u32(0, 0, 0), ascii('Video\0')),
          box(
            'minf',
            fullBox('vmhd', 0, 1, u16(0, 0, 0, 0)),
            box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
            box(
              'stbl',
              fullBox('stsd', 0, 0, u32(1), avc1),
              fullBox('stts', 0, 0, runs(samples.map(() => DELTA))),
              ...(shifts.some((shift) => shift !== 0) ? [fullBox('ctts', 1, 0, runs(shifts))] : []),
              fullBox('stss', 0, 0, u32(keys.length, ...keys)),
              // Todas as amostras num bloco só, logo depois do cabeçalho do `mdat`.
              fullBox('stsc', 0, 0, u32(1, 1, samples.length, 1)),
              fullBox(
                'stsz',
                0,
                0,
                u32(0, samples.length, ...samples.map(({ data }) => data.length)),
              ),
              fullBox('stco', 0, 0, u32(1, dataOffset)),
            ),
          ),
        ),
      ),
    );

  const offset = ftyp.length + moov(0).length + 8;
  const size = samples.reduce((sum, { data }) => sum + data.length, 8);
  return concat([ftyp, moov(offset), u32(size), ascii('mdat'), ...samples.map(({ data }) => data)]);
}
