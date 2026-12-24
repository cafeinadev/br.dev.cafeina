"""
Prédio Maré Mansa do estudo de luz de /lab/real-estate/ (#172), nas medidas do blueprint
(creative/3d/blueprint.json, bloco "predio").

Cada pavimento é um nó do glTF (andar-1 … andar-6, térreo primeiro), com origem no piso, para a
cena abrir o prédio andar por andar. O terreno e os vizinhos ficam no nó entorno. Só a cor e a
oclusão ambiente vêm assadas: o sol muda com a hora e a data, então a sombra dele é calculada no
navegador. Os pisos das varandas ficam nos nós varandas-1 … varandas-6, que a cena pinta de
amarelo onde o sol bate direto.

Eixos do Blender: x leste (mar), y norte, z para cima; o fundo do bloco fica em x = -6.

Uso (chamado por npm run model:build): python scripts/blender/predio.py <saida.glb> [<poster.png>]
"""
import math
import os
import random
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
OUT_GLB = os.path.abspath(argv[0])
OUT_POSTER = os.path.abspath(argv[1]) if len(argv) > 1 else None
DRAFT = bool(os.environ.get('RASCUNHO'))
B = L.blueprint('predio')
V = B['varandas']
rng = random.Random(4)

X = B['profundidade'] / 2  # fachada leste em +X
Y = B['largura'] / 2
FLOOR = B['peDireito']
LEVELS = B['pavimentos']
AXES = [(i - (V['porAndar'] - 1) / 2) * V['eixo'] for i in range(V['porAndar'])]
HALF = V['vao'] / 2
BACK = X - V['profundidade']  # fundo das varandas

bpy.ops.wm.read_factory_settings(use_empty=True)


def textured(name, light, dark, rough, scale, detail=5.0, contrast=(0.35, 0.65)):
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


M = {
    'reboco': textured('reboco', '#efeadd', '#e2dccb', 0.9, (0.7, 0.7, 2.2)),
    'pedra': textured('pedra', '#a79c88', '#857a67', 0.8, (1.6, 1.6, 5)),
    'junta': L.material('junta', '#b3ab99', 0.9),
    'ripa': textured('ripa', '#a87446', '#7f5530', 0.7, (9, 9, 0.9)),
    'laje': textured('laje', '#d8d2c3', '#c9c2b1', 0.9, (2, 2, 2)),
    'piso': textured('piso', '#cdb491', '#b69a74', 0.7, (6, 1.2, 6)),
    'parede': L.material('parede', '#f4f0e6', 0.9),
    'interior': L.material('interior', '#d9cdb8', 0.9),
    'tecido': textured('tecido', '#d8cfbd', '#bfb49e', 0.95, (30, 30, 30)),
    'madeira': textured('madeira', '#c09468', '#a0744a', 0.6, (1.2, 14, 14)),
    'cinza': textured('cinza', '#8b8a80', '#74736a', 0.95, (30, 30, 30)),
    'escuro': L.material('escuro', '#2c2e2a', 0.5),
    # O amarelo fica só para o sol direto e para detalhes de dentro dos apartamentos.
    'rede': textured('rede', '#d0694a', '#b4553a', 0.95, (3, 40, 3)),
    'amarelo': L.material('amarelo', '#fdda0d', 0.7),
    'folha': textured('folha', '#6b9a48', '#3a6a2e', 0.75, (3, 3, 3)),
    'folha-seca': textured('folha-seca', '#8d9a4c', '#5f7436', 0.8, (3, 3, 3)),
    'tronco': textured('tronco', '#9b8263', '#6d573e', 0.95, (3, 3, 14)),
    'vizinho': textured('vizinho', '#cfc6b4', '#bfb5a1', 0.95, (0.5, 0.5, 1.4)),
    'pedra-piso': textured('pedra-piso', '#d9cfba', '#c3b79f', 0.85, (1.2, 1.2, 1.2)),
    'deck': textured('deck', '#a77c50', '#7d5836', 0.75, (0.9, 12, 5)),
    'grama': textured('grama', '#7f9a4d', '#5a7a37', 1.0, (1.4, 1.4, 1.4), 8),
    'areia': textured('areia', '#e6d3ab', '#d5be91', 1.0, (0.5, 0.5, 0.5), 8),
    'vidro': L.material('vidro', '#9cc3cc', 0.05, alpha=0.09),
    # Porta de correr: escura por fora, mas deixa o sol entrar no apartamento.
    'esquadria': L.material('esquadria', '#1f3339', 0.06, alpha=0.62),
    'janela': L.material('janela', '#4d6a73', 0.06, metallic=0.2),
    'agua': L.material('agua', '#3fa3b0', 0.05),
    'varanda': textured('varanda', '#cdb491', '#b69a74', 0.7, (6, 1.2, 6)),
}
PLAIN = {'vidro', 'esquadria', 'janela', 'agua'}


def windows(parts, face, along, z, w, h):
    """Janela rasa com moldura, numa das fachadas cegas: face 'n', 's' ou 'o'."""
    def put(du, dz, su, sz, depth, mat, out):
        if face == 'o':
            parts.append(L.box((depth, su, sz), (-X - out, along + du, z + dz), M[mat]))
        else:
            s = 1 if face == 'n' else -1
            parts.append(L.box((su, depth, sz), (along + du, s * (Y + out), z + dz), M[mat]))
    put(0, 0, w, h, 0.03, 'janela', 0.005)
    for dz, sz in ((h / 2 + 0.03, 0.06), (-h / 2 - 0.04, 0.08)):
        put(0, dz, w + 0.14, sz, 0.14, 'laje', 0.05)
    for du in (-w / 2 - 0.03, w / 2 + 0.03):
        put(du, 0, 0.06, h, 0.12, 'laje', 0.04)
    put(0, 0, 0.05, h, 0.05, 'escuro', 0.02)


def storey(level):
    """Pavimento com três varandas recuadas na fachada leste. z = 0 é o piso dele."""
    ground = level == 0
    wall = M['pedra'] if ground else M['reboco']
    top = FLOOR - 0.3  # vão de 2,7 m, com a laje de 0,3 m por cima
    p = []
    # Teto em nó próprio: some quando o andar é aberto, mas continua fazendo sombra.
    roof = [L.slab(-X, X, -Y, Y, top, FLOOR, M['reboco'], 0.01),
            L.box((2 * X + 0.05, 2 * Y + 0.05, 0.05), (0, 0, FLOOR - 0.03), M['junta'])]
    # Paredes de fora, com o fundo e as laterais; a fachada do mar é feita de pilares.
    t = 0.2
    p.append(L.slab(-X, -X + t, -Y, Y, 0, top, wall))
    for a, b in ((-Y, -Y + t), (Y - t, Y)):
        p.append(L.slab(-X + t, BACK - 0.3, a, b, 0, top, wall))
    p += apartment()
    edges = [-Y] + [e for y in AXES for e in (y - HALF, y + HALF)] + [Y]
    for a, b in zip(edges[::2], edges[1::2]):
        p.append(L.slab(BACK - 0.3, X, a, b, 0, top, wall, 0.012))
    for i, y in enumerate(AXES):
        # Fundo da varanda: porta de correr de quatro folhas com o interior aparecendo.
        p.append(L.box((0.03, 2 * HALF - 0.2, 2.25), (BACK - 0.05, y, 1.13), M['esquadria']))
        for k in range(5):
            p.append(L.box((0.07, 0.06, 2.3), (BACK - 0.03, y - HALF + 0.1 + (2 * HALF - 0.2) * k / 4, 1.15), M['escuro']))
        for z in (0.03, 2.3):
            p.append(L.box((0.08, 2 * HALF, 0.06), (BACK - 0.03, y, z), M['escuro']))
        p.append(L.box((0.12, 2 * HALF, 0.42), (BACK - 0.06, y, 2.5), M['parede']))
        curtain = rng.choice((0.25, 0.45, 0.6))
        side = rng.choice((-1, 1))
        p.append(L.box((0.02, HALF * curtain * 1.5, 2.2), (BACK - 0.028, y + side * (HALF - 0.15 - HALF * curtain * 0.75), 1.14), M['tecido']))
        # Guarda-corpo de vidro com corrimão.
        r = V['guardaCorpo']
        p.append(L.slab(X - 0.1, X, y - HALF, y + HALF, 0, 0.12, M['reboco']))
        p.append(L.box((0.02, 2 * HALF - 0.04, r - 0.2), (X - 0.05, y, 0.12 + (r - 0.2) / 2), M['vidro']))
        p.append(L.box((0.07, 2 * HALF, 0.05), (X - 0.05, y, r - 0.02), M['escuro'], 0.008))
        for k in (1, 2):
            p.append(L.box((0.03, 0.03, r - 0.15), (X - 0.05, y - HALF + 2 * HALF * k / 3, 0.12 + (r - 0.2) / 2), M['escuro']))
        # Brise de ripas numa das pontas de cada varanda, alternado entre andares.
        s = 1 if (level + i) % 2 else -1
        for k in range(7):
            p.append(L.box((0.05, 0.05, top - r), (X - 0.05, y + s * (HALF - 0.08 - k * 0.11), r + (top - r) / 2), M['ripa']))
        # Vida na varanda: poltronas, mesa e vaso.
        kind = (level * 2 + i) % 3
        if kind == 0:
            for dy in (-0.75, 0.15):
                p.append(L.box((0.62, 0.62, 0.2), (BACK + 0.55, y + dy, 0.32), M['tecido'], 0.05))
                p.append(L.box((0.14, 0.62, 0.45), (BACK + 0.28, y + dy, 0.55), M['tecido'], 0.05))
                p.append(L.box((0.5, 0.5, 0.2), (BACK + 0.55, y + dy, 0.12), M['escuro']))
            p.append(L.cyl(0.22, 0.4, (BACK + 0.6, y + 0.85, 0.22), M['ripa'], verts=20))
        elif kind == 1:
            p.append(L.cyl(0.42, 0.04, (BACK + 0.7, y, 0.74), M['ripa'], verts=28))
            p.append(L.cyl(0.04, 0.72, (BACK + 0.7, y, 0.38), M['escuro'], verts=10))
            for dy in (-0.75, 0.75):
                p.append(L.box((0.45, 0.42, 0.06), (BACK + 0.7, y + dy, 0.45), M['tecido'], 0.02))
                p.append(L.box((0.4, 0.05, 0.4), (BACK + 0.7, y + dy * 1.27, 0.7), M['tecido'], 0.02))
                p.append(L.box((0.36, 0.34, 0.42), (BACK + 0.7, y + dy, 0.22), M['escuro']))
        else:
            net = L.surface(lambda u, v, y=y: (BACK + 0.75 + 0.36 * math.sin((v - 0.5) * 2.4) * (0.35 + math.sin(math.pi * u)), y - HALF + 0.15 + (2 * HALF - 0.3) * u,
                                               1.55 - 0.85 * math.sin(math.pi * u) + 0.22 * abs(v - 0.5) * 2 * math.sin(math.pi * u)), 18, 6, M['rede'], 0.015, 80)
            p.append(net)
        pot = y - s * (HALF - 0.35)
        if kind != 2:
            p.append(L.cyl(0.17, 0.38, (X - 0.4, pot, 0.21), M['laje'], verts=20, top=0.21))
            p.append(bush((X - 0.4, pot, 0.4), 0.42, 14))
    # Fachadas cegas: janelas nas laterais e no fundo.
    for face, spots in (('s', (-3.6, -0.4, 2.4)), ('n', (-3.6, -0.4, 2.4)), ('o', (-3.3, 0, 3.3))):
        for a in spots:
            windows(p, face, a, 1.55, 1.3 if face == 'o' else 1.1, 1.3)
    return p, roof


def apartment():
    """Três estúdios com circulação no fundo, vistos quando o andar é aberto."""
    p = [L.slab(-X + 0.2, BACK, -Y + 0.2, Y - 0.2, 0, 0.03, M['madeira']),
         L.slab(-X + 0.2, -4.7, -Y + 0.2, Y - 0.2, 0.03, 0.04, M['pedra-piso'])]
    high = FLOOR - 0.32
    inner = Y - 0.2
    bounds = [-inner, (AXES[0] + AXES[1]) / 2, (AXES[1] + AXES[2]) / 2, inner]
    for y in bounds[1:3]:
        p.append(L.slab(-4.7, BACK - 0.02, y - 0.07, y + 0.07, 0, high, M['parede']))
    for a, b in zip(bounds, bounds[1:]):
        mid = (a + b) / 2
        # Parede da circulação, com porta, e banheiro ao lado da entrada.
        p.append(L.slab(-4.76, -4.64, a, b - 1.05, 0, high, M['parede']))
        p.append(L.slab(-4.76, -4.64, b - 0.2, b, 0, high, M['parede']))
        p.append(L.slab(-4.74, -4.66, b - 1.05, b - 0.2, 0, 2.1, M['ripa']))
        p.append(L.slab(-4.7, -2.9, b - 1.3, b - 1.22, 0, high, M['parede']))
        p.append(L.slab(-2.98, -2.9, a, b - 1.22, 0, high, M['parede']))
        p.append(L.slab(-4.64, -2.98, a, b - 1.3, 0.03, 0.045, M['laje']))
        p.append(L.box((0.45, 0.6, 0.5), (-4.35, a + 0.45, 0.55), M['parede'], 0.02))
        p.append(L.box((0.6, 0.38, 0.42), (-3.4, a + 0.4, 0.25), M['parede'], 0.06))
        # Cama encostada na divisória, tapete, sofá e bancada de cozinha.
        p.append(L.box((1.5, 1.95, 0.32), (-1.95, a + 1.1, 0.2), M['ripa'], 0.02))
        p.append(L.box((1.46, 1.85, 0.2), (-1.95, a + 1.1, 0.44), M['parede'], 0.06))
        p.append(L.box((1.52, 1.2, 0.08), (-1.95, a + 1.42, 0.54), M['tecido'], 0.03))
        p.append(L.box((0.1, 0.1, 0.1), (-1.0, a + 0.3, 0.5), M['amarelo'], 0.02))
        for x in (-2.3, -1.6):
            p.append(L.box((0.6, 0.38, 0.14), (x, a + 0.36, 0.6), M['parede'], 0.05))
        p.append(L.box((2.1, 0.55, 0.88), (-1.7, b - 0.36, 0.47), M['ripa'], 0.01))
        p.append(L.box((2.14, 0.6, 0.05), (-1.7, b - 0.37, 0.93), M['escuro'], 0.01))
        p.append(L.box((1.9, 1.7, 0.012), (2.7, mid, 0.04), M['tecido']))
        p.append(L.box((0.8, 1.7, 0.38), (1.45, mid, 0.24), M['cinza'], 0.06))
        p.append(L.box((0.22, 1.7, 0.7), (1.1, mid, 0.4), M['cinza'], 0.06))
        p.append(L.box((0.3, 0.36, 0.3), (1.35, mid + 0.5, 0.56), M['amarelo'], 0.08))
        p.append(L.cyl(0.38, 0.3, (2.6, mid, 0.2), M['ripa'], verts=24, bevel=0.02))
        p.append(L.cyl(0.4, 0.04, (0.0, mid + 0.2, 0.74), M['ripa'], verts=24))
        p.append(L.cyl(0.05, 0.72, (0.0, mid + 0.2, 0.38), M['escuro'], verts=10))
        for turn in (0.6, 2.6, 4.7):
            p.append(L.cyl(0.19, 0.44, (0.62 * math.cos(turn), mid + 0.2 + 0.62 * math.sin(turn), 0.25), M['tecido'], verts=18, bevel=0.03))
    return p


def bush(loc, size, count):
    leaves = []
    for i in range(count):
        a = i * 2.399
        up = 0.35 + 0.65 * ((i * 0.618) % 1)
        s = size * (0.75 + 0.5 * rng.random())

        def blade(u, v, a=a, up=up, s=s):
            r = s * v * (1.1 - 0.7 * up)
            half = 0.16 * s * math.sin(math.pi * min(1, v * 0.9 + 0.1)) * (u - 0.5) * 2
            return (math.cos(a) * r - math.sin(a) * half, math.sin(a) * r + math.cos(a) * half, s * (1.5 * up * v - 0.7 * v * v) + 0.2 * abs(half))
        leaves.append(L.surface(blade, 2, 5, M['folha'], 0, 80))
    obj = L.join(leaves, 'folhas')
    obj.location = loc
    return obj


def palm(x, y, height=7.4, lean=2.0):
    """Coqueiro com tronco curvo e folhas pinadas em arco."""
    pts = [(x + lean * t * t, y + 0.3 * math.sin(t * 2), height * t) for t in (0, 0.2, 0.45, 0.7, 0.9, 1)]
    p = [L.tube(pts, [0.24, 0.17, 0.145, 0.13, 0.125, 0.15], M['tronco'], 6, 3)]
    crown = Vector(pts[-1])
    for i in range(20):
        a = i * 2.399
        tier = i / 19
        length = 3.0 + 0.5 * rng.random()
        rise = 1.15 - 1.5 * tier
        side = Vector((-math.sin(a), math.cos(a), 0))

        def rib(t, a=a, rise=rise, length=length):
            r = length * (t - 0.16 * t * t)
            return crown + Vector((math.cos(a) * r, math.sin(a) * r, 0.1 + length * (rise * 0.55 * t - 0.62 * t * t)))
        verts, faces = [], []
        steps = 22
        for k in range(1, steps + 1):
            t = k / steps
            c, n = rib(t), rib(min(1, t + 0.02))
            forward = (n - c).normalized() if t < 1 else (c - rib(0.98)).normalized()
            leaf = 0.72 * math.sin(math.pi * (0.12 + 0.86 * t)) ** 0.7
            for s in (-1, 1):
                tip = c + side * s * leaf * 0.86 + forward * leaf * 0.5 - Vector((0, 0, leaf * 0.38))
                w = forward * 0.052
                o = len(verts)
                mid = (c + tip) / 2 + Vector((0, 0, 0.05))
                verts += [c - w, c + w, mid + w * 1.1, mid - w * 1.1, tip]
                faces += [(o, o + 1, o + 2, o + 3), (o + 3, o + 2, o + 4)]
        mesh = bpy.data.meshes.new('folha')
        mesh.from_pydata([tuple(v) for v in verts], [], faces)
        p.append(L.finish(L.new_object('folha', mesh), M['folha' if tier < 0.8 else 'folha-seca'], angle=80))
        p.append(L.tube([tuple(rib(t)) for t in (0, 0.35, 0.7, 1)], [0.04, 0.03, 0.02, 0.008], M['folha-seca'], 4, 1))
    for i in range(5):
        a = i * 1.26
        p.append(L.ball(0.16, tuple(crown + Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, -0.16))), M['folha-seca'], (1, 1, 1.2), 2))
    return p


print('montando pavimentos')
storeys, balconies, roofs = [], [], []
for level in range(LEVELS):
    parts, roof = storey(level)
    if level == LEVELS - 1:
        # Cobertura: platibanda, casa de máquinas, reservatório e placas solares.
        z, h = FLOOR, B['platibanda']
        for x0, x1, y0, y1 in ((-X, X, Y - 0.18, Y), (-X, X, -Y, -Y + 0.18), (X - 0.18, X, -Y + 0.18, Y - 0.18), (-X, -X + 0.18, -Y + 0.18, Y - 0.18)):
            roof.append(L.slab(x0, x1, y0, y1, z, z + h, M['reboco'], 0.01))
            roof.append(L.slab(x0, x1, y0, y1, z + h, z + h + 0.07, M['laje']))
        roof.append(L.slab(-X + 0.1, X - 0.1, -Y + 0.1, Y - 0.1, z, z + 0.04, M['laje']))
        roof.append(L.slab(-4.4, -1.2, -1.8, 1.8, z, z + 2.4, M['reboco'], 0.02))
        roof.append(L.slab(-4.55, -1.05, -1.95, 1.95, z + 2.4, z + 2.55, M['laje'], 0.01))
        for k in range(4):
            roof.append(L.box((1.6, 1.0, 0.05), (1.2 + (k % 2) * 2.0, -2.6 + (k // 2) * 5.0, z + 0.55), M['janela'], rot=(0.35, 0, 0)))
    obj = L.join(parts, f'andar-{level + 1}')
    obj.location.z = level * FLOOR
    storeys.append(obj)
    top = L.join(roof, f'teto-{level + 1}')
    top.location.z = level * FLOOR
    roofs.append(top)
    # Pisos das varandas à parte: a cena marca neles o sol direto.
    slabs = [L.slab(BACK, X - 0.1, y - HALF, y + HALF, 0.0, 0.035, M['varanda']) for y in AXES]
    floor = L.join(slabs, f'varandas-{level + 1}')
    floor.location.z = level * FLOOR
    balconies.append(floor)

print('montando entorno')
site = []
n = B['vizinho']
cx, cy = n['centro']
site.append(L.slab(cx - n['largura'] / 2, cx + n['largura'] / 2, cy - n['profundidade'] / 2, cy + n['profundidade'] / 2, 0, n['altura'], M['vizinho'], 0.02))
site.append(L.slab(cx - n['largura'] / 2 - 0.1, cx + n['largura'] / 2 + 0.1, cy - n['profundidade'] / 2 - 0.1, cy + n['profundidade'] / 2 + 0.1, n['altura'], n['altura'] + 0.35, M['laje'], 0.01))
for level in range(4):
    z = level * 3 + 1.6
    for k in range(3):
        x = cx - 3.2 + k * 3.2
        site.append(L.box((1.5, 0.06, 1.3), (x, cy - n['profundidade'] / 2, z), M['janela']))
        site.append(L.box((1.7, 0.3, 0.08), (x, cy - n['profundidade'] / 2 - 0.05, z - 0.7), M['laje']))
    for k in range(2):
        y = cy - 1.4 + k * 2.8
        site.append(L.box((0.06, 1.5, 1.3), (cx + n['largura'] / 2, y, z), M['janela']))
        site.append(L.box((0.3, 1.7, 0.08), (cx + n['largura'] / 2 + 0.05, y, z - 0.7), M['laje']))
    if level:
        site.append(L.box((n['largura'] + 0.06, n['profundidade'] + 0.06, 0.08), (cx, cy, level * 3), M['laje']))
for x, y in B['coqueiros']:
    site += palm(x, y)
site += palm(16.5, -8.5, 6.4, 1.6)
site += palm(-9.5, -8, 6.8, -1.2)

# Piscina com deck, espreguiçadeiras, muro baixo e jardim.
pool = B['piscina']
px, py = pool['centro']
w, d = pool['largura'] / 2, pool['comprimento'] / 2
ring = [(px - w - 1.5, py - d - 1.5), (px + w + 1.5, py - d - 1.5), (px + w + 1.5, py + d + 1.5), (px - w - 1.5, py + d + 1.5)]
hole = [(px - w, py - d), (px - w, py + d), (px + w, py + d), (px + w, py - d)]
site.append(L.extrude(ring, 0.14, M['deck'], (0, 0, 0.0), bevel=0.01, holes=[hole]))
site.append(L.slab(px - w, px + w, py - d, py + d, 0.02, 0.06, M['agua']))
for k in range(4):
    y = py - 3.4 + k * 2.1
    lounger = [L.box((1.25, 0.62, 0.1), (0.25, 0, 0.32), M['parede'], 0.03), L.box((0.7, 0.62, 0.1), (-0.62, 0, 0.5), M['parede'], 0.03, (0, 0.6, 0)), L.box((1.5, 0.5, 0.2), (0, 0, 0.18), M['ripa'])]
    site += L.move(lounger, (px - w - 0.75 + 0.05, y, 0.1), 0)
for y in (py - 2.35, py + 1.85):
    site.append(L.cyl(0.03, 2.3, (px - w - 0.7, y, 1.2), M['escuro'], verts=8))
    site.append(L.cyl(1.15, 0.42, (px - w - 0.7, y, 2.35), M['parede'], verts=10, top=0.04))
# Caminho de pedra do térreo ao deck e canteiros.
site.append(L.slab(X, px - w - 1.4, -1.2, 1.2, 0, 0.07, M['pedra-piso']))
site.append(L.slab(-X - 1.2, X + 1.4, -Y - 1.2, Y + 1.2, 0, 0.05, M['pedra-piso']))
for k in range(26):
    side = k % 2
    x = -X + 0.4 + (k // 2) * 0.95
    site.append(bush((x, (-Y - 2.0) if side else (Y + 1.9), 0.02), 0.8 + 0.4 * rng.random(), 13))
for k in range(9):
    site.append(bush((X + 2.0 + 0.1 * (k % 3), 2.2 + k * 0.75, 0.02), 0.7 + 0.35 * rng.random(), 12))
    site.append(bush((X + 2.0 + 0.1 * (k % 3), -2.2 - k * 0.75, 0.02), 0.7 + 0.35 * rng.random(), 12))

scenery = L.join(site, 'entorno')

# Terreno: grama no lote, areia na praia, com dunas suaves. Fica em malha própria, sem recortes.
SIDE, STEPS = 90, 60


def terrain(u, v):
    x, y = -40 + SIDE * u, -SIDE / 2 + SIDE * v
    far = max(0, abs(x) - 16) + max(0, abs(y) - 20)
    dune = 0.32 * min(1, far / 8) * (math.sin(x * 0.42 + y * 0.17) + math.sin(y * 0.33 - x * 0.12))
    return (x, y, min(0.0, -0.02) + (dune if far > 0 else 0) * 0.6)


land = L.surface(terrain, STEPS, STEPS, M['areia'], 0, 80)
land.name = land.data.name = 'terreno'
bpy.context.view_layer.update()

SIZE, SAMPLES = (1024, 8) if DRAFT else (2048, 160)
main = storeys + balconies + roofs + [scenery]
print('atlas')
L.unwrap(main, margin=0.0012)
L.unwrap([land], margin=0)
occlusion = L.bake(main, 'oclusao', SIZE, samples=SAMPLES, distance=1.2, margin=2)
land_ao = L.bake([land], 'oclusao-terreno', 1024, samples=SAMPLES, distance=4.0, margin=0)


def base_color(objs, size, name):
    metallic = {m: m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value for m in M.values()}
    for mat in M.values():
        mat.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0
    image = L.bake(objs, 'cor-assada', size, 'DIFFUSE', 4, margin=2, pass_filter={'COLOR'})
    data = L.pixels(image)[:, :, :3]
    bpy.data.images.remove(image)
    for mat, value in metallic.items():
        mat.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = value
    srgb = np.where(data <= 0.0031308, data * 12.92, 1.055 * np.maximum(data, 1e-6) ** (1 / 2.4) - 0.055)
    return srgb


def packed(name, data):
    return L.from_pixels(name, np.dstack([data, np.ones(data.shape[:2])]))


color = packed('cor', base_color(main, SIZE, 'cor'))
# Terreno: grama perto do prédio, com borda irregular, e areia no resto.
sand = base_color([land], 1024, 'areia')
land.data.materials[0] = M['grama']
grass = base_color([land], 1024, 'grama')
v, u = np.mgrid[0:1024, 0:1024] / 1023
gx, gy = -40 + SIDE * u, -SIDE / 2 + SIDE * v
wobble = 0.7 * np.sin(gx * 0.9 + gy * 0.3) + 0.6 * np.sin(gy * 0.8 - gx * 0.35) + 0.3 * np.sin(gx * 2.3 + gy * 1.9)
edge = np.maximum(np.maximum((gx - 17.5) / 2, (-15 - gx) / 2), np.maximum((gy - 19) / 2, (-13 - gy) / 2)) + wobble * 0.35
mix = np.clip(0.5 - edge, 0, 1)[..., None]
ground_color = packed('terreno', sand * (1 - mix) + grass * mix)

final = L.material('fosco', '#ffffff', 0.88)
L.base_texture(final, color)
floor_final = L.material('varanda-piso', '#ffffff', 0.75)
L.base_texture(floor_final, color)
land_final = L.material('terreno', '#ffffff', 1.0)
L.base_texture(land_final, ground_color)
land.data.materials[0] = land_final
for obj in main:
    for slot in obj.material_slots:
        if slot.material.name not in PLAIN:
            slot.material = floor_final if obj in balconies else final
    names = [slot.material.name for slot in obj.material_slots]
    first = {name: names.index(name) for name in names}
    remap = np.array([first[name] for name in names])
    index = np.empty(len(obj.data.polygons), np.int32)
    obj.data.polygons.foreach_get('material_index', index)
    obj.data.polygons.foreach_set('material_index', remap[index].astype(np.int32))
    L.select_only(obj)
    bpy.ops.object.material_slot_remove_unused()
L.add_occlusion(main, occlusion, skip=PLAIN)
L.add_occlusion([land], land_ao)
L.export(OUT_GLB, main + [land], quality=82)

if OUT_POSTER:
    # Mesma câmera, mesmo sol e mesmo céu do navegador às 8h de 21 de junho
    # (apps/lab/estate-sun-scene.ts), com as curvas do bloco "sol" do blueprint.
    S = B['sol']
    rad = math.radians
    H, dec, lat = (S['hora'] - 12) * 15, S['declinacao'], S['latitude']
    sun = Vector((-math.cos(rad(dec)) * math.sin(rad(H)),
                  math.sin(rad(dec)) * math.cos(rad(lat)) - math.cos(rad(dec)) * math.sin(rad(lat)) * math.cos(rad(H)),
                  math.sin(rad(dec)) * math.sin(rad(lat)) + math.cos(rad(dec)) * math.cos(rad(lat)) * math.cos(rad(H))))

    def smooth(a, b, v):
        t = min(1, max(0, (v - a) / (b - a)))
        return t * t * (3 - 2 * t)

    def mix(a, b, t):
        return tuple(p + (q - p) * t for p, q in zip(L.hex_color(a) if isinstance(a, str) else a, L.hex_color(b)))

    day = smooth(-0.08, 0.15, sun.z)
    high_sun = smooth(0.05, 0.5, sun.z)
    data = bpy.data.lights.new('sol', 'SUN')
    data.energy, data.angle = S['forca'] * smooth(-0.02, 0.25, sun.z), rad(0.8)
    data.color = mix(S['corBaixa'], S['corAlta'], high_sun)[:3]
    lamp = L.new_object('sol', data)
    lamp.rotation_euler = (-sun).to_track_quat('-Z', 'Y').to_euler()
    tree = bpy.context.scene.world.node_tree
    background = tree.nodes['Background']

    # O sol direto nos pisos vira uma máscara assada: madeira na sombra, amarelo no sol.
    background.inputs['Strength'].default_value = 0
    lit = L.pixels(L.bake(balconies, 'sol-direto', SIZE, 'DIFFUSE', 32, margin=2, pass_filter={'DIRECT'}))[:, :, :1]
    mask = np.clip(lit / max(1e-4, data.energy * sun.z / math.pi * 0.7), 0, 1)
    base = L.pixels(color)[:, :, :3]
    yellow = np.array([0xFD, 0xDA, 0x0D]) / 255
    marked = L.material('sol-direto', '#ffffff', 0.75)
    L.base_texture(marked, packed('marcado', base * (1 - mask) + yellow * mask))
    for obj in balconies:
        obj.data.materials[0] = marked

    # Céu em degradê: horizonte claro e alto azul.
    coord = tree.nodes.new('ShaderNodeTexCoord')
    split = tree.nodes.new('ShaderNodeSeparateXYZ')
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    stops = ramp.color_ramp.elements
    stops[0].position = 0.0
    dawn = mix(S['poenteHorizonte'], S['diaHorizonte'], smooth(0.05, 0.4, sun.z))
    stops[0].color = tuple(a + (b - a) * day for a, b in zip(L.hex_color(S['noiteHorizonte']), dawn))
    stops[1].position = 0.6
    stops[1].color = mix(S['noiteAlto'], S['diaAlto'], day)
    tree.links.new(coord.outputs['Generated'], split.inputs['Vector'])
    tree.links.new(split.outputs['Z'], ramp.inputs['Fac'])
    tree.links.new(ramp.outputs['Color'], background.inputs['Color'])
    background.inputs['Strength'].default_value = S['ceu']
    bpy.context.scene.view_settings.exposure = math.log2(1.05)
    ex, ey, ez = B['camera']['posicao']
    tx, ty, tz = B['camera']['alvo']
    L.camera((ex, ez, ey), (tx, tz, ty), B['camera']['abertura'], 300)
    L.render(OUT_POSTER, 24 if DRAFT else 160)
