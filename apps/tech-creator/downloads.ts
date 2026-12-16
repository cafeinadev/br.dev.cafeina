import type { Edition } from './content-model';
import { description, number } from './render';

export function saveFile(name: string, file: Blob) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

export function toPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Erro ao gerar o PNG.'));
    }, 'image/png'),
  );
}

// ZIP sem recompressão. Os PNGs já vêm comprimidos, e a data fixa mantém o lote reproduzível.
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return ~crc;
}

async function zip(files: Map<string, Blob>) {
  const records: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let size = 0;
  for (const [name, file] of files) {
    const filename = new TextEncoder().encode(name);
    const header = new DataView(new ArrayBuffer(30));
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true); // 01/01/1980
    header.setUint32(14, crc32(new Uint8Array(await file.arrayBuffer())), true);
    header.setUint32(18, file.size, true);
    header.setUint32(22, file.size, true);
    header.setUint16(26, filename.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer, 6, 26).set(new Uint8Array(header.buffer, 4));
    entry.setUint32(42, offset, true);
    records.push(header, filename, file);
    directory.push(entry, filename);
    offset += header.byteLength + filename.length + file.size;
    size += entry.byteLength + filename.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.size, true);
  end.setUint16(10, files.size, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...records, ...directory, end], { type: 'application/zip' });
}

export async function downloadEdition(edition: Edition, images: HTMLCanvasElement[]) {
  const files = new Map<string, Blob>();
  const alternatives = [];
  for (const [i, id] of edition.publication.order.entries()) {
    const name = number(i + 1) + '.png';
    files.set(name, await toPng(images[i]));
    alternatives.push(name + '\n' + description(edition.cards[id]));
  }
  files.set('legenda.txt', new Blob([edition.publication.caption.trim() + '\n']));
  files.set('textos-alternativos.txt', new Blob([alternatives.join('\n\n') + '\n']));
  saveFile(edition.slug + '.zip', await zip(files));
}
