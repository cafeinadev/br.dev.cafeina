"""Campo de distância do texto da marca para o Texto SDF do /lab/vfx/ (#67), gerado offline.

Lê os contornos da Friends UltraBold (public/brand/fonts/), monta a frase com os avanços da
fonte, rasteriza a máscara em 8x e mede a distância euclidiana até a borda, por dentro e por fora.
O resultado é um PNG em tons de cinza: 0,5 é a borda, acima é dentro. O shader lê esse valor e
recorta a borda com fwidth(), então o texto fica nítido em qualquer zoom (os cantos só arredondam
quando a ampliação passa muito do tamanho da textura).

Uso: python scripts/sdf/text_sdf.py   (fonttools, numpy, opencv-python-headless, pillow)
Saída: src/design-system/lab/media/sdf-text.png
"""
import os

import cv2
import numpy as np
from fontTools.pens.recordingPen import RecordingPen
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FONT = os.path.join(ROOT, 'public', 'brand', 'fonts', 'Friends-UltraBold.ttf')
OUT = os.path.join(ROOT, 'src', 'design-system', 'lab', 'media', 'sdf-text.png')

TEXT = 'Cafeína Dev'
WIDTH, HEIGHT = 1024, 256  # textura final
SPREAD = 24  # px da textura cobertos de cada lado da borda (o shader usa o mesmo número)
SUPER = 8  # supersample da máscara


def flatten(rec, steps=16):
    """Contornos como polígonos (quadráticas e cúbicas subdivididas)."""
    contours, cur, start = [], [], None
    for op, pts in rec.value:
        if op == 'moveTo':
            cur = [pts[0]]
            start = pts[0]
        elif op == 'lineTo':
            cur.append(pts[0])
        elif op == 'qCurveTo':
            # TrueType: pontos fora da curva implícitos entre controles consecutivos.
            p0 = cur[-1]
            ctrls = list(pts[:-1])
            end = pts[-1] if pts[-1] is not None else start
            if not ctrls:
                cur.append(end)
                continue
            segs = []
            for i, c in enumerate(ctrls):
                nxt = end if i == len(ctrls) - 1 else ((c[0] + ctrls[i + 1][0]) / 2, (c[1] + ctrls[i + 1][1]) / 2)
                segs.append((c, nxt))
            for c, e in segs:
                for t in np.linspace(0, 1, steps + 1)[1:]:
                    x = (1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * c[0] + t * t * e[0]
                    y = (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * c[1] + t * t * e[1]
                    cur.append((x, y))
                p0 = e
        elif op == 'curveTo':
            p0 = cur[-1]
            c1, c2, e = pts
            for t in np.linspace(0, 1, steps + 1)[1:]:
                mt = 1 - t
                x = mt**3 * p0[0] + 3 * mt * mt * t * c1[0] + 3 * mt * t * t * c2[0] + t**3 * e[0]
                y = mt**3 * p0[1] + 3 * mt * mt * t * c1[1] + 3 * mt * t * t * c2[1] + t**3 * e[1]
                cur.append((x, y))
        elif op in ('closePath', 'endPath'):
            if cur:
                contours.append(cur)
            cur = []
    return contours


def main():
    font = TTFont(FONT)
    cmap = font.getBestCmap()
    glyphs = font.getGlyphSet()
    hmtx = font['hmtx']
    ascent = font['hhea'].ascent
    descent = font['hhea'].descent
    pen_x = 0.0
    shapes = []
    for ch in TEXT:
        name = cmap[ord(ch)]
        rec = RecordingPen()
        glyphs[name].draw(rec)
        for contour in flatten(rec):
            shapes.append([(x + pen_x, y) for x, y in contour])
        pen_x += hmtx[name][0]

    # Enquadra a frase com margem = SPREAD em volta, mantendo a proporção da textura.
    xs = [p[0] for c in shapes for p in c]
    ys = [p[1] for c in shapes for p in c]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    inner_w, inner_h = WIDTH - 2 * SPREAD - 8, HEIGHT - 2 * SPREAD - 8
    scale = min(inner_w / (x1 - x0), inner_h / (y1 - y0))
    ox = (WIDTH - (x1 - x0) * scale) / 2
    oy = (HEIGHT - (y1 - y0) * scale) / 2

    W, H = WIDTH * SUPER, HEIGHT * SUPER
    mask = np.zeros((H, W), np.uint8)
    polys = []
    for c in shapes:
        pts = np.array(
            [[(x - x0) * scale + ox, HEIGHT - ((y - y0) * scale + oy)] for x, y in c], np.float64
        )
        polys.append(np.round(pts * SUPER * 16).astype(np.int32))
    # Regra não nula da TrueType: preenche cada contorno pelo sentido (horário soma, anti subtrai).
    acc = np.zeros((H, W), np.int16)
    for p in polys:
        layer = np.zeros((H, W), np.uint8)
        cv2.fillPoly(layer, [p], 1, lineType=cv2.LINE_8, shift=4)
        area = cv2.contourArea(p.astype(np.float32))
        oriented = cv2.contourArea(p.astype(np.float32), oriented=True)
        acc += layer.astype(np.int16) * (1 if oriented < 0 else -1) if area > 0 else 0
    mask = (acc != 0).astype(np.uint8)

    inside = cv2.distanceTransform(mask, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    outside = cv2.distanceTransform(1 - mask, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    signed = (inside - outside) / SUPER  # px da textura, positivo dentro
    signed = cv2.resize(signed, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
    value = np.clip(0.5 + signed / (2 * SPREAD), 0, 1)
    Image.fromarray((value * 255).round().astype(np.uint8), 'L').save(OUT, optimize=True)
    print(f'sdf-text.png: {WIDTH}x{HEIGHT}, spread {SPREAD}px, escala {scale:.4f}')


if __name__ == '__main__':
    main()
