"""
Móveis e pisos da maquete de /lab/real-estate/ (#171), modelados em escala real.

Cada móvel é um nó do glTF com o nome do blueprint (creative/3d/blueprint.json), a origem no
centro da base, a frente em -Y (+Z no Three.js) e o fundo em +Y, para encostar na parede. A cena
monta as quatro plantas com esse conjunto: um arquivo só serve a todas.

Os materiais procedurais (veio da madeira, trama do tecido) são assados numa textura de cor, e a
oclusão ambiente em outra, no mesmo atlas. Os pisos são texturas que se repetem, em planos piso-*.

Uso (chamado por npm run model:build): python scripts/blender/moveis.py <saida.glb> [<previa.png>]
"""
import math
import os
import random
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
OUT_GLB = os.path.abspath(argv[0])
PREVIEW = os.path.abspath(argv[1]) if len(argv) > 1 else None
SIZES = {item[0]: item[1:] for item in L.blueprint('maquete')['moveis']}
DRAFT = bool(os.environ.get('RASCUNHO'))
rng = random.Random(11)

bpy.ops.wm.read_factory_settings(use_empty=True)


def textured(name, light, dark, rough, scale, detail=6.0, contrast=(0.35, 0.65)):
    """Cor que varia por ruído esticado: veio de madeira ou trama de tecido."""
    mat = L.material(name, light, rough)
    tree = mat.node_tree
    coord = tree.nodes.new('ShaderNodeTexCoord')
    mapping = tree.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = scale
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.0
    noise.inputs['Detail'].default_value = detail
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = contrast
    ramp.color_ramp.elements[0].color = L.hex_color(dark)
    ramp.color_ramp.elements[1].color = L.hex_color(light)
    tree.links.new(coord.outputs['Object'], mapping.inputs['Vector'])
    tree.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
    tree.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    tree.links.new(ramp.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])
    return mat


# Nome → (material de modelagem, material final). Os que vão para o atlas de cor são "fosco" e
# "polido"; metal, vidro e tela ficam com cor lisa.
M = {
    'carvalho': textured('carvalho', '#b98a5a', '#94663c', 0.6, (2.5, 34, 34)),
    'nogueira': textured('nogueira', '#6e4a30', '#4b301d', 0.6, (2.5, 34, 34)),
    'linho': textured('linho', '#e6dfd0', '#d2c9b6', 0.95, (150, 150, 150), 2),
    'algodao': textured('algodao', '#f5f2ea', '#e8e3d7', 0.95, (9, 9, 9), 4),
    'cinza': textured('cinza', '#8b8a80', '#74736a', 0.95, (170, 170, 170), 2),
    'manta': textured('manta', '#4b5147', '#3c4139', 0.95, (140, 30, 140), 3),
    'ocre': textured('ocre', '#f2cf1c', '#dcb70a', 0.9, (150, 150, 150), 2),
    'pedra': textured('pedra', '#3b3c38', '#26272400'[:7], 0.35, (26, 26, 26), 8),
    'lona': textured('lona', '#cfc6b2', '#b3a993', 0.95, (60, 60, 60), 3),
    'folha': textured('folha', '#5c8a45', '#35602b', 0.7, (30, 30, 30), 3),
    'terra': textured('terra', '#4a3626', '#2c1f15', 1.0, (60, 60, 60), 4),
    'parede': textured('parede', '#f0ece3', '#e9e4d9', 0.8, (30, 30, 30), 2),
    'louca': L.material('louca', '#f6f5f0', 0.15),
    'laca': L.material('laca', '#e9e5da', 0.35),
    'preto': L.material('preto', '#1c1d1a', 0.4),
    'agua': L.material('agua', '#c9dde0', 0.1),
    'metal': L.material('metal', '#c8c7c1', 0.28, 1.0),
    'latao': L.material('latao', '#c9a13a', 0.3, 1.0),
    'vidro': L.material('vidro', '#cfe3e6', 0.05, alpha=0.24),
    'tela': L.material('tela', '#0d0f10', 0.12),
    'lampada': L.material('lampada', '#fff0cf', 0.6, emission='#ffd890', strength=1.4),
}
POLISHED = {'louca', 'laca', 'preto', 'pedra', 'agua'}
PLAIN = {'metal', 'latao', 'vidro', 'tela', 'lampada'}


def pillow(w, d, h, loc, mat, rot=(0, 0, 0)):
    """Almofada: superelipsoide com cantos puxados e uma leve prega."""
    def shape(u, v):
        a, b = u * math.tau, (v - 0.5) * math.pi

        def se(t, p):
            return math.copysign(abs(t) ** p, t)

        x = se(math.cos(a), 0.45) * se(math.cos(b), 0.5)
        y = se(math.sin(a), 0.45) * se(math.cos(b), 0.5)
        z = se(math.sin(b), 1.0) * (1 - 0.55 * max(abs(x), abs(y)) ** 6)
        return (x * w / 2, y * d / 2, z * h / 2 * (1 + 0.05 * math.sin(x * 9 + y * 7)))
    obj = L.surface(shape, 32, 14, mat, angle=80)
    obj.location, obj.rotation_euler = loc, rot
    return obj


def bed(w, d, quilt, cushions):
    p = [L.box((w, d - 0.08, 0.2), (0, -0.04, 0.17), M['carvalho'], 0.012)]
    for x in (-w / 2 + 0.12, w / 2 - 0.12):
        for y in (-d / 2 + 0.12, d / 2 - 0.2):
            p.append(L.box((0.07, 0.07, 0.08), (x, y, 0.04), M['nogueira'], 0.006))
    p.append(L.box((w - 0.04, d - 0.12, 0.24), (0, -0.04, 0.38), M['algodao'], 0.06, segments=4))
    # Cabeceira estofada em gomos.
    n = max(4, round(w / 0.2))
    for i in range(n):
        p.append(L.box((w / n - 0.006, 0.09, 0.72), (-w / 2 + w / n * (i + 0.5), d / 2 - 0.045, 0.69), M['linho'], 0.032, segments=3))

    # Edredom que cai dos lados, com dobras.
    y0, y1 = -d / 2 + 0.0, d / 2 - 0.72
    half = w / 2 + 0.015

    def drape(u, v):
        s = (u - 0.5) * 2 * (half + 0.24)
        y = y0 + (y1 - y0) * v
        side = max(0, abs(s) - half)
        x = math.copysign(min(abs(s), half) + 0.012 * math.sin(y * 17) * min(1, side * 9), s)
        z = 0.525 - side + 0.012 * math.sin(s * 6 + y * 5) * math.sin(y * 7) * (side == 0)
        if v < 0.1:  # cai também nos pés
            z -= (0.1 - v) / 0.1 * 0.2
            y = y0 - 0.0
        return (x, y, z)

    p.append(L.surface(drape, 56, 40, quilt, 0.022, angle=80))
    p.append(L.box((w + 0.04, 0.16, 0.035), (0, y1 + 0.05, 0.532), M['algodao'], 0.015, segments=3))
    pw = 0.62 if w > 1.2 else 0.66
    for x in ((-w / 4, w / 4) if w > 1.2 else (0,)):
        p.append(pillow(pw, 0.42, 0.17, (x, d / 2 - 0.33, 0.6), M['algodao'], (0.42, 0, 0)))
        p.append(pillow(pw * 0.94, 0.38, 0.15, (x, d / 2 - 0.47, 0.61), M['linho'], (0.38, 0, 0.03)))
    for x, s in cushions:
        p.append(pillow(s, s * 0.8, 0.13, (x, d / 2 - 0.66, 0.63), M['ocre'], (0.65, 0, 0.12)))
    return p


def cama_casal():
    return bed(1.6, 2.05, M['manta'], ((-0.2, 0.4), (0.22, 0.36)))


def cama_solteiro():
    return bed(0.95, 2.0, M['cinza'], ((0.05, 0.36),))


def criado():
    p = [L.box((0.45, 0.4, 0.34), (0, 0, 0.3), M['carvalho'], 0.008)]
    for z in (0.22, 0.37):
        p.append(L.box((0.41, 0.015, 0.13), (0, -0.2, z), M['laca'], 0.005))
        p.append(L.box((0.12, 0.012, 0.012), (0, -0.214, z + 0.03), M['latao'], 0.003))
    for x in (-0.18, 0.18):
        for y in (-0.15, 0.15):
            p.append(L.cyl(0.014, 0.13, (x, y, 0.065), M['nogueira'], verts=12))
    p.append(L.lathe([(0, 0), (0.06, 0), (0.065, 0.015), (0.02, 0.03), (0.016, 0.2), (0, 0.2)], M['latao'], 28, (0.08, 0.05, 0.47)))
    p.append(L.lathe([(0.09, 0.0), (0.12, 0.0), (0.085, 0.2), (0.08, 0.2)], M['lampada'], 32, (0.08, 0.05, 0.65)))
    p.append(L.box((0.15, 0.2, 0.03), (-0.11, -0.05, 0.485), M['ocre'], 0.003, (0, 0, 0.2)))
    p.append(L.box((0.13, 0.18, 0.025), (-0.11, -0.05, 0.513), M['algodao'], 0.003, (0, 0, -0.1)))
    return p


def guarda_roupa():
    w, d, h = 1.6, 0.6, 2.3
    p = [L.box((w, d - 0.03, h - 0.06), (0, 0.015, h / 2 + 0.03), M['carvalho'], 0.006),
         L.box((w - 0.06, d - 0.1, 0.06), (0, 0.02, 0.03), M['preto'])]
    for i in range(4):
        x = -w / 2 + w / 4 * (i + 0.5)
        p.append(L.box((w / 4 - 0.006, 0.022, h - 0.12), (x, -d / 2 + 0.011, h / 2 + 0.03), M['laca'] if i != 1 else M['carvalho'], 0.004))
        side = 1 if i % 2 == 0 else -1
        p.append(L.box((0.014, 0.022, 0.5), (x + side * (w / 8 - 0.035), -d / 2 - 0.012, 1.1), M['preto'], 0.004))
    return p


def escrivaninha():
    p = [L.box((1.1, 0.55, 0.03), (0, 0, 0.735), M['carvalho'], 0.006)]
    for x in (-0.5, 0.5):
        for y in (-0.22, 0.22):
            p.append(L.rod((x * 1.02, y * 1.05, 0), (x * 0.94, y * 0.9, 0.72), 0.016, M['preto'], 12))
    p.append(L.box((0.36, 0.42, 0.12), (0.32, 0.02, 0.66), M['laca'], 0.006))
    # Notebook, livros e luminária.
    p.append(L.box((0.33, 0.23, 0.014), (-0.12, -0.05, 0.757), M['metal'], 0.004))
    p.append(L.box((0.33, 0.012, 0.21), (-0.12, 0.095, 0.862), M['tela'], 0.003, (-0.25, 0, 0)))
    for i, m in enumerate(('ocre', 'manta', 'algodao', 'cinza')):
        p.append(L.box((0.03, 0.16, 0.2 - i * 0.012), (0.28 + i * 0.034, 0.13, 0.85 - i * 0.006), M[m], 0.002))
    p.append(L.cyl(0.06, 0.015, (-0.44, 0.15, 0.757), M['preto'], bevel=0.003))
    p.append(L.rod((-0.44, 0.15, 0.76), (-0.42, 0.13, 1.08), 0.007, M['preto'], 10))
    p.append(L.lathe([(0.02, 0.06), (0.075, 0.0), (0.07, 0.0), (0.015, 0.055)], M['ocre'], 28, (-0.4, 0.09, 1.05)))
    # Cadeira encaixada na frente.
    p += chair(0, -0.2, 0, M['cinza'])
    return p


def chair(x, y, turn, fabric):
    q = [L.box((0.44, 0.44, 0.06), (0, 0, 0.45), fabric, 0.022, segments=3),
         L.surface(lambda u, v: ((u - 0.5) * 0.42, -0.2 - 0.035 * (1 - (2 * u - 1) ** 2) - 0.05 * v, 0.55 + 0.3 * v), 14, 6, fabric, 0.03, 80)]
    for sx in (-1, 1):
        q.append(L.rod((sx * 0.2, 0.2, 0), (sx * 0.18, 0.17, 0.43), 0.013, M['nogueira'], 10))
        q.append(L.rod((sx * 0.21, -0.23, 0), (sx * 0.18, -0.2, 0.62), 0.013, M['nogueira'], 10))
    return L.move(q, (x, y, 0), turn)


def sofa():
    w, d = 2.2, 0.95
    p = [L.box((w, d - 0.04, 0.2), (0, 0.0, 0.23), M['cinza'], 0.03, segments=3)]
    for x in (-w / 2 + 0.11, w / 2 - 0.11):
        p.append(L.box((0.22, d, 0.5), (x, 0, 0.36), M['cinza'], 0.07, segments=4))
        for y in (-d / 2 + 0.1, d / 2 - 0.1):
            p.append(L.cyl(0.02, 0.13, (x, y, 0.065), M['nogueira'], verts=12))
    p.append(L.box((w - 0.3, 0.24, 0.5), (0, d / 2 - 0.12, 0.52), M['cinza'], 0.07, segments=4))
    seat = (w - 0.46) / 2
    for i in (-1, 1):
        p.append(L.box((seat - 0.01, 0.7, 0.17), (i * seat / 2, -0.1, 0.415), M['cinza'], 0.05, segments=4))
        p.append(L.box((seat - 0.02, 0.17, 0.42), (i * seat / 2, 0.2, 0.62), M['cinza'], 0.06, (-0.16, 0, 0), 4))
    p.append(pillow(0.46, 0.42, 0.16, (-0.62, 0.02, 0.66), M['ocre'], (1.15, 0, 0.2)))
    p.append(pillow(0.42, 0.38, 0.15, (-0.28, 0.03, 0.64), M['linho'], (1.1, 0, -0.1)))
    p.append(pillow(0.44, 0.4, 0.15, (0.64, 0.02, 0.65), M['manta'], (1.12, 0, -0.2)))
    # Manta dobrada no braço.
    p.append(L.surface(lambda u, v: (w / 2 - 0.11 + 0.128 * math.sin((u - 0.5) * 3.4) + 0.004 * math.sin(v * 40), -0.25 + 0.32 * v,
                                     0.36 + 0.265 * math.cos((u - 0.5) * 3.0) ** 0.35), 24, 8, M['linho'], 0.012, 80))
    return p


def mesa_centro():
    p = [L.extrude([(math.cos(a) * 0.45 * (1 + 0.04 * math.cos(2 * a)), math.sin(a) * 0.275) for a in (k / 48 * math.tau for k in range(48))], 0.035, M['nogueira'], (0, 0, 0.285), bevel=0.008)]
    for k in range(3):
        a = k / 3 * math.tau + 0.5
        p.append(L.rod((math.cos(a) * 0.3, math.sin(a) * 0.18, 0), (math.cos(a) * 0.24, math.sin(a) * 0.14, 0.29), 0.018, M['nogueira'], 12))
    p.append(L.box((0.24, 0.17, 0.02), (-0.14, 0.02, 0.33), M['ocre'], 0.002, (0, 0, 0.3)))
    p.append(L.lathe([(0, 0), (0.05, 0), (0.09, 0.035), (0.086, 0.035), (0.045, 0.008), (0, 0.008)], M['louca'], 32, (0.18, -0.03, 0.32)))
    return p


def rack():
    p = [L.box((1.8, 0.4, 0.34), (0, 0, 0.27), M['carvalho'], 0.008)]
    for i in range(3):
        p.append(L.box((0.585, 0.015, 0.29), (-0.595 + i * 0.595, -0.2, 0.27), M['laca'], 0.004))
    for x in (-0.75, 0.75):
        p.append(L.box((0.04, 0.32, 0.1), (x, 0, 0.05), M['preto'], 0.004))
    p.append(L.box((1.35, 0.035, 0.78), (0, 0.1, 0.94), M['preto'], 0.006))
    p.append(L.box((1.33, 0.004, 0.76), (0, 0.081, 0.94), M['tela']))
    p.append(L.box((0.4, 0.18, 0.012), (0, 0.08, 0.447), M['preto'], 0.003))
    p.append(L.box((0.05, 0.03, 0.12), (0, 0.11, 0.5), M['preto']))
    p.append(L.box((0.75, 0.08, 0.055), (0, -0.08, 0.468), M['manta'], 0.02, segments=3))
    p.append(L.lathe([(0, 0), (0.04, 0), (0.065, 0.08), (0.03, 0.17), (0.035, 0.2), (0.03, 0.2), (0, 0.02)], M['louca'], 28, (0.78, 0, 0.44)))
    return p


def jantar():
    p = [L.extrude([(x, y) for x, y in rounded(1.5, 0.9, 0.12)], 0.035, M['carvalho'], (0, 0, 0.715), bevel=0.008)]
    for x in (-0.6, 0.6):
        for y in (-0.33, 0.33):
            p.append(L.rod((x * 1.05, y * 1.05, 0), (x * 0.95, y * 0.95, 0.715), 0.024, M['carvalho'], 14))
    for x in (-0.38, 0.38):
        p += chair(x, -0.5, math.pi, M['linho'])[:]
        p += chair(x, 0.5, 0, M['linho'])[:]
    p.append(L.lathe([(0, 0), (0.08, 0), (0.15, 0.07), (0.145, 0.07), (0.07, 0.01), (0, 0.01)], M['louca'], 36, (0, 0, 0.75)))
    for x, y, z in ((-0.05, 0.02, 0.8), (0.05, 0.03, 0.8), (0, -0.05, 0.8), (0.01, 0.01, 0.85)):
        p.append(L.ball(0.042, (x, y, z), M['ocre'], subdivisions=3))
    return p


def rounded(w, d, r, steps=6):
    out = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        out += [(cx + math.cos(math.radians(a0 + 90 * k / steps)) * r, cy + math.sin(math.radians(a0 + 90 * k / steps)) * r) for k in range(steps + 1)]
    return out


def bancada():
    w, d = 2.2, 0.62
    p = [L.box((w, d - 0.06, 0.1), (0, 0.03, 0.05), M['preto']),
         L.box((w, d - 0.03, 0.76), (0, 0.015, 0.48), M['laca'], 0.004)]
    for i in range(4):
        x = -w / 2 + w / 4 * (i + 0.5)
        if i == 2:
            p.append(L.box((0.52, 0.02, 0.5), (x, -d / 2 + 0.008, 0.52), M['tela'], 0.006))  # forno
            p.append(L.box((0.44, 0.03, 0.018), (x, -d / 2 - 0.018, 0.72), M['metal'], 0.006))
            continue
        for z, h in ((0.31, 0.4), (0.69, 0.33)):
            p.append(L.box((w / 4 - 0.008, 0.02, h - 0.01), (x, -d / 2 + 0.008, z), M['carvalho'] if i == 0 else M['laca'], 0.004))
            p.append(L.box((0.16, 0.014, 0.012), (x, -d / 2 - 0.008, z + h / 2 - 0.05), M['preto'], 0.003))
    # Tampo de pedra com cuba, cooktop e frontão.
    hole = [(x - 0.55, y - 0.02) for x, y in rounded(0.5, 0.36, 0.05)][::-1]
    p.append(L.extrude([(-w / 2, -d / 2 - 0.01), (w / 2, -d / 2 - 0.01), (w / 2, d / 2), (-w / 2, d / 2)], 0.035, M['pedra'], (0, 0, 0.86), bevel=0.004, holes=[hole]))
    p.append(L.slab(-0.8, -0.3, -0.2, 0.16, 0.7, 0.705, M['metal']))
    for x0, x1, y0, y1 in ((-0.8, -0.795, -0.2, 0.16), (-0.305, -0.3, -0.2, 0.16), (-0.8, -0.3, -0.2, -0.195), (-0.8, -0.3, 0.155, 0.16)):
        p.append(L.slab(x0, x1, y0, y1, 0.7, 0.86, M['metal']))
    p.append(L.box((w, 0.02, 0.1), (0, d / 2 - 0.01, 0.945), M['pedra'], 0.003))
    p.append(L.tube([(-0.55, 0.22, 0.89), (-0.55, 0.22, 1.12), (-0.55, 0.15, 1.2), (-0.55, 0.05, 1.17), (-0.55, 0.03, 1.1)], 0.011, M['metal'], 8, 3))
    p.append(L.box((0.56, 0.48, 0.012), (0.275, -0.01, 0.901), M['tela'], 0.003))
    for x, y, r in ((0.15, -0.12, 0.075), (0.4, -0.12, 0.09), (0.15, 0.11, 0.09), (0.4, 0.11, 0.075)):
        p.append(L.ring(r, 0.006, (x, y, 0.91), M['metal'], segments=32, sides=6))
    # Panela, tábua e potes.
    p.append(L.lathe([(0, 0), (0.09, 0), (0.095, 0.11), (0.088, 0.11), (0.085, 0.01), (0, 0.01)], M['ocre'], 36, (0.4, 0.11, 0.915)))
    p.append(L.box((0.3, 0.2, 0.02), (0.82, -0.05, 0.906), M['nogueira'], 0.005, (0, 0, 0.15)))
    for i in range(3):
        p.append(L.cyl(0.045, 0.14 - i * 0.03, (0.72 + i * 0.12, 0.2, 0.965 - i * 0.015), M['louca'], bevel=0.008))
        p.append(L.cyl(0.047, 0.014, (0.72 + i * 0.12, 0.2, 1.042 - i * 0.03), M['carvalho'], bevel=0.003))
    p.append(L.tube([(0.98, 0.2, 0.9), (0.98, 0.2, 1.3), (0.98, 0.2, 1.35)], 0.004, M['preto'], 4, 2))
    return p


def geladeira():
    p = [L.box((0.7, 0.62, 1.82), (0, 0.04, 0.94), M['metal'], 0.02),
         L.box((0.64, 0.56, 0.03), (0, 0.04, 0.015), M['preto'])]
    for z, h in ((0.34, 0.6), (1.25, 1.17)):
        p.append(L.box((0.69, 0.06, h), (0, -0.31, z + 0.02), M['metal'], 0.014))
        p.append(L.box((0.02, 0.035, min(0.5, h * 0.55)), (-0.28, -0.355, z + 0.05), M['preto'], 0.006))
    return p


def vaso():
    p = [L.box((0.38, 0.17, 0.36), (0, 0.24, 0.6), M['louca'], 0.03, segments=3),
         L.box((0.385, 0.18, 0.03), (0, 0.24, 0.79), M['louca'], 0.012, segments=3),
         L.cyl(0.02, 0.01, (0, 0.24, 0.807), M['metal'], bevel=0.002)]

    def oval(s, z, back=0.0):
        return [(math.cos(a) * 0.185 * s, (math.sin(a) * 0.25 - 0.06) * s + back, z) for a in (k / 40 * math.tau for k in range(40))]

    rings = [oval(0.62, 0.0, 0.05), oval(0.6, 0.08, 0.05), oval(0.7, 0.2, 0.04), oval(0.95, 0.34), oval(1.0, 0.4), oval(0.99, 0.415), oval(0.76, 0.415), oval(0.7, 0.36), oval(0.4, 0.22, -0.02)]
    verts = [v for r in rings for v in r]
    faces = [(a * 40 + k, a * 40 + (k + 1) % 40, (a + 1) * 40 + (k + 1) % 40, (a + 1) * 40 + k) for a in range(len(rings) - 1) for k in range(40)]
    faces.append(tuple(range((len(rings) - 1) * 40, len(rings) * 40)))
    mesh = bpy.data.meshes.new('vaso')
    mesh.from_pydata(verts, [], faces)
    p.append(L.finish(L.new_object('vaso', mesh), M['louca'], angle=50))
    seat = [(x, y) for x, y, _ in oval(1.02, 0)]
    p.append(L.extrude(seat, 0.018, M['louca'], (0, 0, 0.417), bevel=0.006, holes=[[(x, y) for x, y, _ in oval(0.66, 0)][::-1]]))
    p.append(L.box((0.2, 0.2, 0.36), (0, 0.17, 0.2), M['louca'], 0.03, segments=3))
    return p


def pia():
    p = [L.box((0.6, 0.43, 0.42), (0, 0.01, 0.6), M['carvalho'], 0.006)]
    for z in (0.5, 0.7):
        p.append(L.box((0.58, 0.016, 0.19), (0, -0.21, z), M['carvalho'], 0.004))
        p.append(L.box((0.2, 0.014, 0.012), (0, -0.222, z + 0.06), M['preto'], 0.003))
    p.append(L.box((0.6, 0.45, 0.03), (0, 0, 0.825), M['pedra'], 0.004))
    p.append(L.lathe([(0, 0.02), (0.1, 0.02), (0.16, 0.1), (0.175, 0.1), (0.165, 0.09), (0.11, 0.0), (0, 0.0)], M['louca'], 44, (0, -0.02, 0.84)))
    p.append(L.tube([(0, 0.18, 0.84), (0, 0.18, 1.03), (0, 0.12, 1.07), (0, 0.06, 1.03)], 0.01, M['metal'], 8, 3))
    p.append(L.cyl(0.27, 0.02, (0, 0.21, 1.42), M['agua'], (math.pi / 2, 0, 0), 48, 0.003))
    p.append(L.ring(0.272, 0.009, (0, 0.21, 1.42), M['latao'], (math.pi / 2, 0, 0), 48, 8))
    return p


def box_banho():
    s, h = 0.9, 2.0
    p = [L.box((s, s, 0.05), (0, 0, 0.025), M['louca'], 0.012),
         L.box((s - 0.1, s - 0.1, 0.004), (0, 0, 0.052), M['pedra']),
         L.cyl(0.035, 0.004, (0, 0, 0.056), M['metal']),
         L.box((s, 0.008, h - 0.06), (0, -s / 2 + 0.006, h / 2 + 0.02), M['vidro']),
         L.box((0.008, s, h - 0.06), (-s / 2 + 0.006, 0, h / 2 + 0.02), M['vidro'])]
    p.append(L.box((s, 0.025, 0.025), (0, -s / 2 + 0.006, h), M['metal'], 0.004))
    p.append(L.box((0.025, s, 0.025), (-s / 2 + 0.006, 0, h), M['metal'], 0.004))
    p.append(L.box((0.025, 0.025, h), (-s / 2 + 0.008, -s / 2 + 0.008, h / 2 + 0.01), M['metal'], 0.004))
    p.append(L.tube([(0.1, s / 2 - 0.03, 1.0), (0.1, s / 2 - 0.03, 1.9), (0.1, s / 2 - 0.12, 1.97), (0.1, s / 2 - 0.26, 1.95)], 0.01, M['metal'], 8, 3))
    p.append(L.cyl(0.09, 0.012, (0.1, s / 2 - 0.27, 1.93), M['metal'], bevel=0.003))
    p.append(L.cyl(0.035, 0.03, (0.1, s / 2 - 0.02, 1.05), M['metal'], (math.pi / 2, 0, 0), bevel=0.004))
    return p


def lavadora():
    p = [L.box((0.62, 0.58, 0.92), (0, 0.02, 0.475), M['louca'], 0.015),
         L.ring(0.19, 0.022, (0, -0.275, 0.47), M['metal'], (math.pi / 2, 0, 0)),
         L.lathe([(0, 0.05), (0.08, 0.045), (0.15, 0.02), (0.18, 0.0)], M['tela'], 40, (0, -0.265, 0.47), (math.pi / 2, 0, 0)),
         L.box((0.58, 0.012, 0.09), (0, -0.272, 0.86), M['preto'], 0.004),
         L.cyl(0.03, 0.03, (0.2, -0.285, 0.86), M['metal'], (math.pi / 2, 0, 0), bevel=0.004)]
    p.append(L.box((0.3, 0.22, 0.13), (-0.1, 0.05, 1.0), M['lona'], 0.02, segments=3))
    return p


def tanque():
    p = [L.box((0.56, 0.44, 0.5), (0, 0.02, 0.3), M['laca'], 0.005)]
    outer = rounded(0.6, 0.5, 0.05)
    inner = [(x, y - 0.02) for x, y in rounded(0.48, 0.34, 0.05)]
    p.append(L.extrude(outer, 0.3, M['louca'], (0, 0, 0.55), bevel=0.012, holes=[inner[::-1]], segments=3))
    p.append(L.box((0.5, 0.36, 0.02), (0, -0.02, 0.58), M['louca']))
    p.append(L.tube([(0, 0.21, 0.84), (0, 0.21, 0.98), (0, 0.12, 0.99), (0, 0.1, 0.95)], 0.012, M['metal'], 8, 3))
    return p


def varanda_mesa():
    p = [L.lathe([(0, 0.0), (0.4, 0.0), (0.41, 0.012), (0.4, 0.028), (0, 0.028)], M['carvalho'], 56, (0, 0, 0.71)),
         L.lathe([(0, 0), (0.22, 0), (0.23, 0.012), (0.05, 0.03), (0.03, 0.06), (0.03, 0.71), (0, 0.71)], M['preto'], 36)]
    for i in range(3):
        a = i / 3 * math.tau + math.pi / 6
        q = [L.box((0.46, 0.46, 0.07), (0, 0, 0.42), M['lona'], 0.025, segments=3)]
        # Encosto curvo trançado em corda.
        for k in range(15):
            t = math.pi * (0.08 + 0.84 * k / 14)
            q.append(L.rod((math.cos(t) * 0.25, math.sin(t) * 0.25, 0.4), (math.cos(t) * 0.28, math.sin(t) * 0.28, 0.78), 0.007, M['lona'], 6))
        for z, r in ((0.39, 0.25), (0.78, 0.28)):
            q.append(L.tube([(math.cos(math.pi * (0.05 + 0.9 * k / 8)) * r, math.sin(math.pi * (0.05 + 0.9 * k / 8)) * r, z) for k in range(9)], 0.013, M['preto'], 5, 3))
        for sx in (-1, 1):
            for sy in (-1, 1):
                q.append(L.rod((sx * 0.21, sy * 0.21, 0), (sx * 0.18, sy * 0.18, 0.4), 0.013, M['preto'], 10))
        p += L.move(q, (math.cos(a) * 0.52, math.sin(a) * 0.52, 0), a - math.pi / 2)
    p.append(L.lathe([(0, 0), (0.05, 0), (0.055, 0.1), (0.05, 0.1), (0.045, 0.01), (0, 0.01)], M['louca'], 28, (0, 0, 0.74)))
    p.append(foliage((0, 0, 0.84), 7, 0.14, 0.05))
    return p


def foliage(loc, count, length, width):
    """Folhas em arco que saem do mesmo ponto."""
    leaves = []
    for i in range(count):
        a = i * 2.399 + rng.uniform(-0.2, 0.2)
        up = 0.5 + 0.5 * ((i * 0.618) % 1)
        size = length * (0.75 + 0.5 * rng.random())

        def blade(u, v, a=a, up=up, size=size):
            r = size * v * (1.15 - 0.5 * up)
            z = size * (up * 1.5 * v - (1.05 - 0.5 * up) * v * v)
            half = width * math.sin(math.pi * min(1, v * 0.92 + 0.08)) ** 0.8 * (u - 0.5) * 2
            return (math.cos(a) * r - math.sin(a) * half, math.sin(a) * r + math.cos(a) * half, z + 0.25 * abs(half))
        leaves.append(L.surface(blade, 4, 9, M['folha'], 0.0, 80))
    obj = L.join(leaves, 'folhas')
    obj.location = loc
    return obj


def planta():
    p = [L.lathe([(0, 0), (0.13, 0), (0.17, 0.3), (0.155, 0.3), (0.15, 0.27), (0, 0.27)], M['louca'], 40),
         L.cyl(0.15, 0.02, (0, 0, 0.275), M['terra'])]
    for x, y, h in ((0.02, 0.01, 0.62), (-0.04, 0.03, 0.42), (0.03, -0.05, 0.3)):
        p.append(L.rod((x, y, 0.27), (x * 1.6, y * 1.6, 0.27 + h * 0.6), 0.009, M['nogueira'], 8))
        p.append(foliage((x * 1.6, y * 1.6, 0.27 + h * 0.55), 11, 0.36, 0.062))
    return p


def tapete():
    p = [L.box((2.4, 1.7, 0.014), (0, 0, 0.007), M['linho'], 0.005)]
    for i in range(5):
        p.append(L.box((0.035, 1.5, 0.002), (-0.9 + i * 0.45, 0, 0.0148), M['manta']))
    return p


BUILDERS = {
    'cama-casal': cama_casal, 'cama-solteiro': cama_solteiro, 'guarda-roupa': guarda_roupa,
    'escrivaninha': escrivaninha, 'sofa': sofa, 'mesa-centro': mesa_centro, 'rack': rack, 'jantar': jantar,
    'bancada': bancada, 'geladeira': geladeira, 'vaso': vaso, 'pia': pia, 'box': box_banho,
    'lavadora': lavadora, 'tanque': tanque, 'varanda-mesa': varanda_mesa, 'planta': planta,
    'criado': criado, 'tapete': tapete,
}
assert set(BUILDERS) == set(SIZES), 'moveis.py e blueprint.json divergem'

objects = []
for i, (name, build) in enumerate(BUILDERS.items()):
    obj = L.join(build(), name)
    lo, hi = L.bounds(obj)
    w, d, _ = SIZES[name]
    # Ajuste fino para a planta do blueprint, com a origem no centro da base.
    fit = Matrix.Diagonal((w / (hi.x - lo.x), d / (hi.y - lo.y), 1, 1))
    obj.data.transform(fit @ Matrix.Translation(-Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))))
    obj.location = ((i % 5) * 3.2, (i // 5) * 3.2, 0)
    height = hi.z - lo.z
    print(f'{name}: {w} x {d} x {height:.2f} m, {len(obj.data.polygons)} faces')
    objects.append(obj)
bpy.context.view_layer.update()

# Chão provisório: a base dos móveis escurece como se estivessem pousados.
bpy.ops.mesh.primitive_plane_add(size=60, location=(6, 6, -0.001))
ground = bpy.context.active_object

SIZE, SAMPLES = (1024, 16) if DRAFT else (2048, 192)
L.unwrap(objects, margin=0.0015)
occlusion = L.bake(objects, 'oclusao', SIZE, samples=SAMPLES, distance=0.45, margin=4)


def base_color(objs, size):
    """Assa só a cor dos materiais procedurais, já em sRGB."""
    for mat in M.values():
        mat.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0
    image = L.bake(objs, 'cor-assada', size, 'DIFFUSE', 4, margin=6, pass_filter={'COLOR'})
    data = L.pixels(image)[:, :, :3]
    srgb = np.where(data <= 0.0031308, data * 12.92, 1.055 * np.maximum(data, 1e-6) ** (1 / 2.4) - 0.055)
    bpy.data.images.remove(image)
    for name in ('metal', 'latao'):
        M[name].node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 1
    return L.from_pixels('cor', np.dstack([srgb, np.ones(srgb.shape[:2])]))


color = base_color(objects, SIZE)
if PREVIEW:
    L.studio_light(0.7, [('sol', (-3, 6, 4), (0, 0, 0), 2.2, '#fff4e0')])
    L.camera((6.4, -9.5, 11), (6.4, 5.2, 0), 38)
    L.render(PREVIEW, 24)
bpy.data.objects.remove(ground)

final = {
    'fosco': L.material('fosco', '#ffffff', 0.88),
    'polido': L.material('polido', '#ffffff', 0.24),
}
for mat in final.values():
    L.base_texture(mat, color)
for obj in objects:
    for slot in obj.material_slots:
        name = slot.material.name
        if name not in PLAIN:
            slot.material = final['polido' if name in POLISHED else 'fosco']
    # Junta os slots repetidos: um primitivo por material no glTF.
    names = [slot.material.name for slot in obj.material_slots]
    first = {name: names.index(name) for name in names}
    remap = np.array([first[name] for name in names])
    index = np.empty(len(obj.data.polygons), np.int32)
    obj.data.polygons.foreach_get('material_index', index)
    obj.data.polygons.foreach_set('material_index', remap[index].astype(np.int32))
    obj.location = (0, 0, 0)
    L.select_only(obj)
    bpy.ops.object.material_slot_remove_unused()
L.add_occlusion(objects, occlusion, skip=('vidro', 'tela', 'lampada'))

# Pisos: texturas que se repetem. O lado do plano é o tamanho da repetição, em metros.
noise_rng = np.random.default_rng(5)


def tile_noise(cx, cy, n):
    """Ruído suave que emenda nas bordas, com cx × cy células."""
    grid = noise_rng.random((cy, cx))

    def axis(cells):
        t = np.arange(n) / n * cells
        i, f = t.astype(int), t % 1
        return i % cells, (i + 1) % cells, f * f * (3 - 2 * f)
    x0, x1, fx = axis(cx)
    y0, y1, fy = axis(cy)
    rows = grid[y0] * (1 - fy[:, None]) + grid[y1] * fy[:, None]
    return rows[:, x0] * (1 - fx) + rows[:, x1] * fx


def srgb(value):
    return np.array([int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def planks(size, tile, width, length, light, dark, gap=0.004):
    """Tábuas com juntas desencontradas, tom e veio próprios."""
    rows, cols = round(tile / width), round(tile / length)
    y, x = np.mgrid[0:size, 0:size] / size * tile
    row = (y / width).astype(int) % rows
    shift = np.array([(r * 0.37) % 1 for r in range(rows)])[row] * length
    along = (x + shift) % tile
    plank = row * cols + (along / length).astype(int) % cols
    tone = noise_rng.random(rows * cols)[plank]
    grain = 0.6 * tile_noise(6, 220, size) + 0.4 * tile_noise(18, 400, size)
    rings = np.sin((tile_noise(4, 40, size) * 5 + tone * 9 + y / width * 2) * 6) * 0.5 + 0.5
    k = np.clip(0.15 + 0.5 * tone + 0.35 * (grain - 0.5) + 0.22 * (rings - 0.5), 0, 1)[..., None]
    color = srgb(light) * (1 - k) + srgb(dark) * k
    edge = np.minimum(np.minimum(y % width, width - y % width), np.minimum(along % length, length - along % length))
    return color * (0.45 + 0.55 * np.clip(edge / gap, 0, 1))[..., None]


def tiles(size, tile, side, light, dark, grout, gap=0.004):
    """Porcelanato com manchas leves e rejunte."""
    n = round(tile / side)
    y, x = np.mgrid[0:size, 0:size] / size * tile
    piece = (y / side).astype(int) % n * n + (x / side).astype(int) % n
    tone = noise_rng.random(n * n)[piece]
    cloud = 0.6 * tile_noise(9, 9, size) + 0.4 * tile_noise(31, 31, size)
    k = np.clip(0.2 * tone + 0.8 * cloud * 0.9, 0, 1)[..., None]
    color = srgb(light) * (1 - k) + srgb(dark) * k
    edge = np.minimum(np.minimum(y % side, side - y % side), np.minimum(x % side, side - x % side))
    mask = np.clip((edge - gap / 2) / 0.003, 0, 1)[..., None]
    return srgb(grout) * (1 - mask) + color * mask


floors = []
for name, tile, rough, data in (
    ('piso-madeira', 2.4, 0.55, planks(1024, 2.4, 0.2, 1.2, '#c79a6b', '#9c6d43')),
    ('piso-porcelanato', 2.4, 0.3, tiles(1024, 2.4, 0.6, '#e6e1d6', '#d3ccbd', '#a9a294')),
    ('piso-deck', 1.2, 0.75, planks(512, 1.2, 0.12, 1.2, '#a57b52', '#7a5536', 0.007)),
):
    bpy.ops.mesh.primitive_plane_add(size=tile, location=(0, 0, 0))
    plane = bpy.context.active_object
    plane.name = plane.data.name = name
    mat = L.material(name, '#ffffff', rough)
    L.base_texture(mat, L.from_pixels(name, np.dstack([data, np.ones(data.shape[:2])])))
    plane.data.materials.append(mat)
    floors.append(plane)

L.export(OUT_GLB, objects + floors, quality=84)
