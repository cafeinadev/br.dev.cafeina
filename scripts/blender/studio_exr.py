"""Leitura mínima de EXR multicamada em 32 bits, para conferir os passes sem dependência nova.

python scripts/blender/studio_exr.py cena.exr previa.png  # profundidade, normal e objetos
"""

import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np

KINDS = {1: ('<f2', 2), 2: ('<f4', 4)}


def _text(data, at):
    end = data.index(b'\0', at)
    return data[at:end].decode(), end + 1


def read(file):
    """Devolve (canais, atributos). Aceita uma ou mais partes em linhas, com ZIP ou ZIPS."""
    data = file.read_bytes()
    magic, version = struct.unpack_from('<II', data)
    assert magic == 20000630, 'Não é um EXR'
    many = bool(version & 0x1000)
    at, parts = 8, []
    while True:
        header = {}
        while data[at]:
            name, at = _text(data, at)
            kind, at = _text(data, at)
            size = struct.unpack_from('<i', data, at)[0]
            header[name] = (kind, data[at + 4 : at + 4 + size])
            at += 4 + size
        at += 1
        parts.append(header)
        if not many or not data[at]:
            at += many
            break
    channels, texts = {}, {}
    for header in parts:
        for key, (kind, value) in header.items():
            if kind == 'string':
                texts[key] = value.decode()
        codec = header['compression'][1][0]
        assert codec in (2, 3), 'Use a compressão ZIP'
        lines = 16 if codec == 3 else 1
        x0, y0, x1, y1 = struct.unpack('<4i', header['dataWindow'][1])
        header['size'] = (x1 - x0 + 1, y1 - y0 + 1, y0)
        header['lines'] = lines
        layout, raw, p = [], header['channels'][1], 0
        prefix = _text(header['name'][1] + b'\0', 0)[0] + '.' if many else ''
        while raw[p]:
            name, p = _text(raw, p)
            kind = struct.unpack_from('<i', raw, p)[0]
            p += 16
            plane = np.zeros(header['size'][1::-1], np.float32)
            full = name if name.startswith(prefix) else prefix + name
            channels[full] = plane
            layout.append((plane, *KINDS[kind]))
        header['layout'] = layout
        header['blocks'] = -(-header['size'][1] // lines)
    at += 8 * sum(header['blocks'] for header in parts)
    for _ in range(sum(header['blocks'] for header in parts)):
        part = 0
        if many:
            part = struct.unpack_from('<i', data, at)[0]
            at += 4
        y, size = struct.unpack_from('<ii', data, at)
        block = data[at + 8 : at + 8 + size]
        at += 8 + size
        header = parts[part]
        width, height, y0 = header['size']
        rows = range(y - y0, min(y - y0 + header['lines'], height))
        want = len(rows) * width * sum(step for *_, step in header['layout'])
        if size < want:
            coded = np.frombuffer(zlib.decompress(block), np.uint8).astype(np.int64)
            coded[1:] -= 128
            plain = (np.cumsum(coded) & 255).astype(np.uint8)
            half = (len(plain) + 1) // 2
            block = np.empty_like(plain)
            block[0::2], block[1::2] = plain[:half], plain[half:]
            block = block.tobytes()
        p = 0
        for row in rows:
            for plane, kind, step in header['layout']:
                plane[row] = np.frombuffer(block, kind, width, p)
                p += width * step
    return channels, texts


def _number(code):
    """Como no padrão Cryptomatte: expoente 0 ou 255 troca um bit para não virar NaN nem zero."""
    value = int(code, 16)
    if (value >> 23) & 255 in (0, 255):
        value ^= 1 << 23
    return struct.unpack('<f', struct.pack('<I', value))[0]


def manifest(texts):
    """Nome de cada objeto do Cryptomatte e o número de ponto flutuante que o identifica."""
    source = next(v for k, v in texts.items() if k.endswith('/manifest'))
    return {name: _number(code) for name, code in json.loads(source).items()}


def masked(names, ranks, name):
    """Diz se o objeto cobre o pixel. `ranks` traz pares de identificador e cobertura.

    Um canal vazio guarda identificador zero e cobertura zero, então ausência no manifesto
    nunca conta como acerto.
    """
    if name not in names:
        return False
    code = np.float32(names[name])
    return any(ranks[i] == code and ranks[i + 1] > 0 for i in range(0, len(ranks), 2))


def check_mask():
    """Controle negativo da máscara, com pixels montados à mão."""
    names = {'caneca': _number('3f800001'), 'mesa': _number('40000001')}
    cup, table = np.float32(names['caneca']), np.float32(names['mesa'])
    assert masked(names, [cup, 1, 0, 0], 'caneca')
    assert masked(names, [table, 0.7, cup, 0.3], 'caneca')
    assert not masked({}, [0, 0, 0, 0], 'caneca'), 'Manifesto vazio aceito'
    assert not masked(names, [0, 0, 0, 0], 'ausente'), 'Objeto fora do manifesto aceito'
    assert not masked(names, [0, 0, 0, 0], 'caneca'), 'Canal vazio aceito'
    assert not masked(names, [cup, 0, 0, 0], 'caneca'), 'Cobertura zero aceita'
    assert not masked(names, [table, 1, 0, 0], 'caneca'), 'Outro objeto aceito'


def preview(file, out):
    """PNG com os três passes lado a lado. Serve para olhar. Os valores ficam no EXR."""
    channels, _ = read(file)
    layer = next(name for name in channels if name.endswith('Depth.Z'))[: -len('Depth.Z')]
    depth = np.minimum(channels[layer + 'Depth.Z'], 25)
    # Escala logarítmica: o perto e o fundo do estúdio cabem na mesma imagem.
    tone = 1 - np.log1p(depth) / np.log1p(25)
    normal = np.stack([channels[layer + 'Normal.' + axis] for axis in 'XYZ'], axis=-1)
    code = channels[layer + 'CryptoObject00.r'].copy().view(np.uint32)
    ids = np.stack([(code >> shift & 255) / 255 for shift in (0, 7, 14)], axis=-1)
    image = np.concatenate([np.repeat(tone[..., None], 3, axis=2), normal / 2 + 0.5, ids], axis=1)
    data = (np.clip(image, 0, 1) * 255).astype(np.uint8)
    rows = b''.join(b'\0' + row.tobytes() for row in data)

    def chunk(kind, body):
        code = struct.pack('>I', zlib.crc32(kind + body))
        return struct.pack('>I', len(body)) + kind + body + code

    size = struct.pack('>IIBBBBB', data.shape[1], data.shape[0], 8, 2, 0, 0, 0)
    out.write_bytes(
        b'\x89PNG\r\n\x1a\n'
        + chunk(b'IHDR', size)
        + chunk(b'IDAT', zlib.compress(rows, 6))
        + chunk(b'IEND', b'')
    )


if __name__ == '__main__':
    preview(*map(Path, sys.argv[1:3]))
