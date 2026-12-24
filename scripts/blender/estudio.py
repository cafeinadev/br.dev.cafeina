"""
Estúdio virtual Cafeína Dev (#74): seis objetos sobre plintos hexagonais, cada um ligado a um
projeto do portfólio. Os nós do glTF se chamam obj-<id> (o objeto) e anel-<id> (o filete do
plinto, aceso no destaque); o visualizador projeta um botão HTML sobre cada objeto.

A luz é assada no Cycles em dois atlas:
  - cenário (chão, fundo e plintos): cor final com luz, sombra suave e luz rebatida, mostrada
    sem iluminação em tempo real (material "cenario");
  - objetos: oclusão ambiente. A luz principal e os reflexos ficam em tempo real, porque os
    objetos giram no destaque.

Uso (chamado por npm run model:build, depois do caneca.py):
  python scripts/blender/estudio.py <caneca-bruta.glb> <saida.glb> <poster.png>

Medidas, câmera e lista de objetos em creative/3d/blueprint.json.
"""
import math
import os
import random
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402
import web_prep  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
CANECA, OUT_GLB, OUT_POSTER = (os.path.abspath(a) for a in argv[:3])
PLAN = L.blueprint('estudio')
IDS = [item[0] for item in PLAN['objetos']]  # mesma ordem da lista HTML em /lab/spatial/#studio-3d
RADIUS = PLAN['plinto']['raio']
rng = random.Random(4)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

M = {
    'chao': L.material('chao', '#494b43', 0.7, specular=0),
    'plinto': L.material('plinto', '#575a51', 0.8, specular=0),
    'anel': L.material('anel', '#6e6214', 0.5, emission='#fdda0d', strength=0.0),
    'amarelo': L.material('amarelo', '#fdda0d', 0.36, coat=0.3),
    'grafite': L.material('grafite', '#2e302b', 0.5),
    'preto': L.material('preto', '#161714', 0.42),
    'metal': L.material('metal', '#c9c6bd', 0.26, 1.0),
    'inox': L.material('inox', '#d6d5cf', 0.3, 1.0),
    'branco': L.material('branco', '#efece4', 0.6),
    'madeira': L.material('madeira', '#a26b3f', 0.55),
    'folha': L.material('folha', '#4f7a3a', 0.7),
    'grama': L.material('grama', '#6d8f4a', 0.95),
    # Grãos miúdos: sem oclusão, porque cada um ocuparia menos de um texel do atlas.
    'grao': L.material('grao', '#f3eedd', 0.75),
    'feijao-grao': L.material('feijao-grao', '#4a1f16', 0.3),
    'arroz': L.material('arroz', '#f3eedd', 0.75),
    'feijao': L.material('feijao', '#4a1f16', 0.3),
    'tomate': L.material('tomate', '#c8321f', 0.3),
    'carne': L.material('carne', '#7a4526', 0.5),
    'suco': L.material('suco', '#f0961e', 0.2),
    'papel': L.material('papel', '#f4f1ea', 0.9),
    'vidro': L.material('vidro', '#20302e', 0.05, alpha=0.32),
    'aceso': L.material('aceso', '#ffd48a', 0.4, emission='#ffb650', strength=1.6),
    'lampada': L.material('lampada', '#fff4e0', 0.2, emission='#ffdf9e', strength=5.0),
}


def casa():
    """Casa de dois pavimentos (Jairo Rocha Imóveis): volume de cima em balanço, brises e jardim."""
    b = 0.004
    p = [
        L.box((0.62, 0.46, 0.03), (0, 0, 0.015), M['grama'], 0.006),
        L.box((0.4, 0.3, 0.012), (0.02, 0.02, 0.035), M['branco'], b),
        # Térreo recuado: paredes, vidro com luz dentro e porta de madeira.
        L.box((0.03, 0.24, 0.15), (-0.15, 0.03, 0.115), M['branco'], b),
        L.box((0.32, 0.03, 0.15), (0.01, 0.145, 0.115), M['branco'], b),
        L.box((0.02, 0.22, 0.15), (0.16, 0.03, 0.115), M['grafite'], b),
        L.box((0.27, 0.01, 0.14), (0.005, 0.075, 0.115), M['aceso']),
        L.box((0.062, 0.012, 0.135), (-0.1, -0.075, 0.109), M['madeira'], 0.002),
        L.box((0.2, 0.006, 0.135), (0.045, -0.075, 0.109), M['vidro']),
        # Pavimento de cima.
        L.box((0.46, 0.32, 0.018), (0.035, 0.0, 0.199), M['branco'], b),
        L.box((0.46, 0.32, 0.018), (0.035, 0.0, 0.359), M['branco'], b),
        L.box((0.018, 0.32, 0.15), (-0.186, 0.0, 0.279), M['branco'], b),
        L.box((0.018, 0.32, 0.15), (0.256, 0.0, 0.279), M['branco'], b),
        L.box((0.44, 0.018, 0.15), (0.035, 0.15, 0.279), M['branco'], b),
        L.box((0.42, 0.01, 0.14), (0.035, -0.02, 0.279), M['aceso']),
        L.box((0.24, 0.006, 0.142), (0.125, -0.135, 0.279), M['vidro']),
        # Platibanda, claraboia e caixa d'água.
        L.box((0.12, 0.1, 0.05), (-0.09, 0.07, 0.39), M['grafite'], b),
        L.box((0.1, 0.07, 0.012), (0.13, 0.03, 0.373), M['vidro'], 0.002),
        # Pilar amarelo do balanço e caminho de pedra.
        L.box((0.016, 0.016, 0.16), (0.24, -0.135, 0.11), M['amarelo'], 0.002),
    ]
    for x in (0.0, 0.045, 0.09):  # montantes do vidro
        p.append(L.box((0.005, 0.01, 0.14), (x, -0.077, 0.112), M['preto']))
    for x in (0.005, 0.085, 0.165, 0.244):
        p.append(L.box((0.006, 0.012, 0.142), (x, -0.137, 0.279), M['preto']))
    for i in range(13):  # brise de madeira
        p.append(L.box((0.006, 0.022, 0.142), (-0.17 + i * 0.0135, -0.145, 0.279), M['madeira'], 0.001))
    for i in range(3):
        p.append(L.box((0.075, 0.036, 0.008), (-0.1, -0.11 - i * 0.046, 0.034), M['branco'], 0.003))
    for x, y, r in ((0.27, -0.18, 0.03), (0.215, -0.195, 0.024), (-0.27, -0.17, 0.028), (-0.235, -0.2, 0.02)):
        p.append(leafy((x, y, 0.03 + r * 0.8), r))
    p.append(L.rod((-0.255, 0.02, 0.03), (-0.25, 0.02, 0.17), 0.007, M['madeira'], 8))
    p.append(leafy((-0.25, 0.02, 0.22), 0.07))
    return p


def leafy(loc, radius):
    """Copa irregular: esfera com relevo de folhagem."""
    obj = L.ball(radius, loc, M['folha'], subdivisions=4)
    for v in obj.data.vertices:
        d = v.co.normalized()
        v.co *= 1 + 0.16 * math.sin(d.x * 19 + d.z * 7) * math.sin(d.y * 17 - d.x * 5) + 0.07 * rng.uniform(-1, 1)
    return L.finish(obj, M['folha'], angle=25)


def rounded_rect(w, d, r, steps=6):
    out = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for k in range(steps + 1):
            a = math.radians(a0 + 90 * k / steps)
            out.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    return out


def basin(cx, cy, w, d, depth, z, r=0.02):
    """Cavidade da bandeja: borda no plano da bandeja, parede inclinada e fundo."""
    rings = [(0, 0, 0), (0.004, -0.004, 0), (0.012, -depth + 0.006, 0), (0.02, -depth, 0)]
    loops = [[(cx + x, cy + y, z + dz) for x, y in rounded_rect(w - 2 * i, d - 2 * i, max(r - i * 0.5, 0.006))]
             for i, dz, _ in rings]
    n = len(loops[0])
    verts = [v for loop in loops for v in loop]
    faces = [(a * n + k, a * n + (k + 1) % n, (a + 1) * n + (k + 1) % n, (a + 1) * n + k)
             for a in range(len(loops) - 1) for k in range(n)]
    faces.append(tuple((len(loops) - 1) * n + k for k in range(n)))
    mesh = bpy.data.meshes.new('cavidade')
    mesh.from_pydata(verts, [], faces)
    obj = L.new_object('cavidade', mesh)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for f in bm.faces:  # normais para cima, para dentro da cavidade
        if f.normal.z < 0:
            f.normal_flip()
    bm.to_mesh(mesh)
    bm.free()
    return L.finish(obj, M['inox'], angle=50)


def mound(cx, cy, rx, ry, h, z, mat, rough=0.12, seed=0):
    """Porção de comida: monte arredondado e irregular."""
    def shape(u, v):
        r, a = v, u * math.tau
        bump = math.sin(a * 5 + seed) * 0.05 + math.sin(a * 11 + seed * 2) * 0.03
        k = 1 + bump * v
        up = (1 - r**2.4) * (1 + rough * math.sin(r * 19 + a * 7 + seed) * math.sin(a * 13 + seed))
        return (cx + math.cos(a) * rx * r * k, cy + math.sin(a) * ry * r * k, z + h * up)
    return L.surface(shape, 48, 12, mat, angle=80)


def bandeja():
    """Bandejão de inox do RU da UFPE, com arroz, feijão, salada, carne, suco e talheres."""
    w, d, z = 0.56, 0.4, 0.045
    wells = [(-0.13, -0.07, 0.25, 0.2), (0.135, -0.07, 0.23, 0.2), (-0.17, 0.115, 0.17, 0.13),
             (0.01, 0.115, 0.15, 0.13), (0.18, 0.115, 0.14, 0.13)]
    holes = [[(cx + x, cy + y) for x, y in rounded_rect(ww, dd, 0.02)] for cx, cy, ww, dd in wells]
    p = [L.extrude(rounded_rect(w, d, 0.035), 0.003, M['inox'], loc=(0, 0, z - 0.003), holes=holes)]
    p += [basin(cx, cy, ww, dd, 0.032, z) for cx, cy, ww, dd in wells]
    # Aba virada para baixo em toda a volta.
    outline = rounded_rect(w, d, 0.035)
    ring = [(x, y, zz) for zz, k in ((z, 1.0), (z - 0.006, 1.008), (z - 0.02, 1.01)) for x, y in ((a * k, b * k) for a, b in outline)]
    n = len(outline)
    mesh = bpy.data.meshes.new('aba')
    mesh.from_pydata(ring, [], [(a * n + k, (a + 1) * n + k, (a + 1) * n + (k + 1) % n, a * n + (k + 1) % n) for a in (0, 1) for k in range(n)])
    p.append(L.finish(L.new_object('aba', mesh), M['inox'], angle=70))
    floor = z - 0.03
    p.append(mound(-0.15, -0.075, 0.085, 0.075, 0.05, floor, M['arroz'], 0.1, 1))
    for _ in range(150):  # grãos soltos por cima do arroz
        a, r = rng.random() * math.tau, math.sqrt(rng.random()) * 0.8
        x, y = -0.15 + math.cos(a) * r * 0.08, -0.075 + math.sin(a) * r * 0.07
        g = L.ball(0.0042, (x, y, floor + 0.05 * (1 - r**2.4) + 0.001), M['grao'], (1.9, 0.8, 0.8), 1)
        g.data.transform(Matrix.Rotation(rng.random() * 3.1, 4, 'Z'))
        p.append(g)
    p.append(mound(-0.06, -0.08, 0.05, 0.08, 0.02, floor, M['feijao'], 0.05, 3))
    for _ in range(34):
        a, r = rng.random() * math.tau, math.sqrt(rng.random())
        p.append(L.ball(0.0075, (-0.06 + math.cos(a) * r * 0.038, -0.08 + math.sin(a) * r * 0.062, floor + 0.019 * (1 - r * r * 0.7)), M['feijao-grao'], (1.4, 1, 0.8), 2))
    # Bife grelhado.
    p.append(mound(0.13, -0.075, 0.085, 0.06, 0.022, floor, M['carne'], 0.25, 5))
    for i in range(5):
        p.append(L.box((0.006, 0.09 - abs(i - 2) * 0.014, 0.003), (0.09 + i * 0.02, -0.075, floor + 0.022 - abs(i - 2) * 0.0024), M['preto'], 0.001, rot=(0, 0, 0.5)))
    # Salada: folhas onduladas e rodelas de tomate.
    for i in range(9):
        a = i / 9 * math.tau
        cx, cy = -0.17 + math.cos(a) * 0.03, 0.115 + math.sin(a) * 0.022
        p.append(L.surface(lambda u, v, a=a, cx=cx, cy=cy: (
            cx + math.cos(a + (u - 0.5) * 1.5) * v * 0.045, cy + math.sin(a + (u - 0.5) * 1.5) * v * 0.035,
            floor + 0.012 + 0.022 * v + 0.006 * math.sin(u * 22 + a) * v), 14, 5, M['folha'], 0.001))
    for x, y, t in ((-0.19, 0.11, 0.3), (-0.155, 0.125, -0.35), (-0.165, 0.09, 0.2)):
        p.append(L.cyl(0.019, 0.006, (x, y, floor + 0.038), M['tomate'], rot=(t, t, 0), verts=24, bevel=0.002))
    # Laranja em gomos, a sobremesa.
    for i in range(3):
        slice_ = L.lathe([(0, 0.0), (0.03, 0.0), (0.028, 0.012), (0.018, 0.024), (0, 0.03)], M['suco'], 24, loc=(-0.02 + i * 0.032, 0.115, floor + 0.004), rot=(0.9, 0, 0.4))
        p.append(slice_)
    # Copo de suco apoiado na cavidade da direita.
    p.append(L.lathe([(0, 0), (0.028, 0), (0.036, 0.1), (0.033, 0.1), (0.031, 0.088), (0, 0.088)], M['branco'], 40, loc=(0.18, 0.115, floor + 0.001)))
    p.append(L.lathe([(0, 0.0), (0.0305, 0.0), (0.0305, 0.004), (0, 0.004)], M['suco'], 32, loc=(0.18, 0.115, floor + 0.089)))
    p.append(L.tube([(0.175, 0.115, floor + 0.05), (0.185, 0.115, floor + 0.13), (0.205, 0.112, floor + 0.152)], 0.003, M['amarelo']))
    # Guardanapo amarelo com garfo e faca, em cima da borda.
    p.append(L.box((0.08, 0.2, 0.004), (0.225, -0.07, z + 0.003), M['amarelo'], 0.001))
    for x, blade in ((0.208, False), (0.24, True)):
        p.append(L.box((0.007, 0.1, 0.003), (x, -0.115, z + 0.008), M['inox'], 0.001))
        if blade:
            p.append(L.box((0.012, 0.08, 0.002), (x + 0.001, -0.03, z + 0.008), M['inox'], 0.0008))
        else:
            p.append(L.box((0.016, 0.022, 0.003), (x, -0.055, z + 0.008), M['inox'], 0.001))
            for i in range(4):
                p.append(L.box((0.0024, 0.036, 0.002), (x - 0.0063 + i * 0.0042, -0.028, z + 0.008), M['inox']))
    return p


def gear_outline(teeth, module, backlash=0.96):
    """Contorno de dentes com flancos curvos (evolvente aproximada por três pontos)."""
    rp = teeth * module / 2
    ra, rf = rp + module, rp - 1.2 * module
    pitch = math.tau / teeth
    # Meia espessura angular do dente em cada raio: raiz, base, primitivo, topo.
    flank = [(rf, 0.36), (rf + 0.25 * module, 0.325), (rp, 0.25 * backlash), (rp + 0.55 * module, 0.185), (ra, 0.12)]
    out = []
    for i in range(teeth):
        c = i * pitch
        out += [(r, c - t * pitch) for r, t in flank]
        out += [(r, c + t * pitch) for r, t in reversed(flank)]
    return [(math.cos(a) * r, math.sin(a) * r) for r, a in out]


def circle(cx, cy, r, n=32):
    return [(cx + math.cos(-i / n * math.tau) * r, cy + math.sin(-i / n * math.tau) * r) for i in range(n)]


def engrenagem():
    """Trem de engrenagens (Mega Equipamentos): coroa com alívios, pinhão, eixos e mancais."""
    module, big, small = 0.0165, 24, 11
    rb, rs = big * module / 2, small * module / 2
    dist = rb + rs
    axis_z = 0.262
    lean = math.radians(28)  # o pinhão fica na diagonal, para as duas caberem no plinto
    sx, sz = math.cos(lean) * dist, axis_z - math.sin(lean) * dist
    turn = (math.pi / 2, 0, 0)
    p = []
    wins = []
    for i in range(6):  # alívios em trapézio curvo entre os raios
        a0, a1 = i / 6 * math.tau + 0.17, (i + 1) / 6 * math.tau - 0.17
        inner, outer = 0.068, 0.142
        win = [(math.cos(a0 + (a1 - a0) * k / 10) * outer, math.sin(a0 + (a1 - a0) * k / 10) * outer) for k in range(11)]
        win += [(math.cos(a1 - (a1 - a0 - 0.3) * k / 6 - 0.15) * inner, math.sin(a1 - (a1 - a0 - 0.3) * k / 6 - 0.15) * inner) for k in range(7)]
        wins.append(win[::-1])
    p.append(L.extrude(gear_outline(big, module), 0.05, M['metal'], (0, 0.025, axis_z), turn, 0.0018, [circle(0, 0, 0.03), *wins]))
    p.append(L.lathe([(0.03, -0.034), (0.052, -0.034), (0.056, -0.03), (0.056, 0.03), (0.052, 0.034), (0.03, 0.034)], M['amarelo'], 48, (0, 0, axis_z), turn))
    for i in range(6):
        a = i / 6 * math.tau
        p.append(L.cyl(0.0055, 0.074, (math.cos(a) * 0.043, 0, axis_z + math.sin(a) * 0.043), M['preto'], turn, 6, 0.001))
    teeth = gear_outline(small, module)
    # Dente do pinhão no vão da coroa, na direção que liga os dois eixos.
    contact = -lean
    phase = contact + math.pi - math.pi / small
    gap = (contact / (math.tau / big)) % 1
    phase += (0.5 - gap) * math.tau / big * -(big / small) + math.pi / small * (0 if small % 2 else 1)
    c, s = math.cos(phase), math.sin(phase)
    p.append(L.extrude([(x * c - y * s, x * s + y * c) for x, y in teeth], 0.058, M['metal'], (sx, 0.029, sz), turn, 0.0018, [circle(0, 0, 0.02)]))
    p.append(L.lathe([(0.02, -0.036), (0.036, -0.036), (0.038, -0.033), (0.038, 0.033), (0.036, 0.036), (0.02, 0.036)], M['amarelo'], 40, (sx, 0, sz), turn))
    for x, z, r in ((0, axis_z, 0.03), (sx, sz, 0.02)):
        p.append(L.cyl(r, 0.17, (x, 0.015, z), M['metal'], turn, 40, 0.004))
        # Mancal atrás, com base parafusada.
        p.append(L.cyl(r + 0.026, 0.034, (x, 0.085, z), M['grafite'], turn, 40, 0.004))
        p.append(L.slab(x - r - 0.02, x + r + 0.02, 0.07, 0.1, 0.04, z, M['grafite'], 0.004))
    p.append(L.slab(-0.2, 0.33, -0.05, 0.13, 0, 0.022, M['grafite'], 0.006))
    p.append(L.slab(-0.17, 0.3, 0.05, 0.12, 0.022, 0.045, M['grafite'], 0.005))
    for x in (-0.17, 0.3):
        for y in (-0.025, 0.1 if x < 0 else 0.1):
            p.append(L.cyl(0.011, 0.012, (x, y, 0.028), M['metal'], verts=6, bevel=0.0015))
    return p


def luz():
    """Refletor Fresnel num tripé: lente com anéis, aletas de calor, abas e garfo."""
    p = []
    hub = 0.17
    for i in range(3):
        a = i / 3 * math.tau - math.pi / 2 + 0.35
        foot = Vector((math.cos(a) * 0.17, math.sin(a) * 0.17, 0.008))
        top = Vector((math.cos(a) * 0.014, math.sin(a) * 0.014, hub))
        p.append(L.rod(foot, top, 0.0065, M['preto'], 12))
        p.append(L.ball(0.011, foot, M['preto'], subdivisions=2))
        brace = foot.lerp(top, 0.5)
        p.append(L.rod(brace, (0, 0, hub * 0.42), 0.0035, M['metal'], 8))
    p.append(L.cyl(0.02, 0.03, (0, 0, hub), M['preto'], bevel=0.003))
    p.append(L.cyl(0.0095, 0.2, (0, 0, hub * 0.4 + 0.1), M['metal'], verts=20))
    p.append(L.cyl(0.0075, 0.12, (0, 0, hub + 0.07), M['metal'], verts=20))
    p.append(L.cyl(0.013, 0.02, (0, 0, hub + 0.05), M['amarelo'], bevel=0.002))
    head = Vector((0, 0, hub + 0.235))
    tilt = math.radians(-14)
    q = []
    # Tudo da cabeça com o eixo em -Y; no fim, inclina em torno do centro.
    face = (math.pi / 2, 0, 0)
    q.append(L.lathe([(0, 0.085), (0.05, 0.085), (0.062, 0.075), (0.068, 0.05), (0.082, 0.042), (0.082, -0.05), (0.09, -0.054), (0.09, -0.072), (0.079, -0.072), (0.076, -0.06)], M['grafite'], 64, rot=(-math.pi / 2, 0, 0)))
    for i in range(6):  # aletas
        q.append(L.ring(0.082 - 0.0035 * max(0, i - 3), 0.0028, (0, 0.03 + i * 0.0085 - 0.03, 0), M['preto'], face, 56, 6))
    lens = [(0, -0.004)]
    for k in range(1, 8):
        r = 0.0755 * k / 7
        lens += [(r - 0.0012, -0.0045 + 0.0035), (r, -0.0045)]
    q.append(L.lathe([(r, z) for r, z in lens], M['lampada'], 64, loc=(0, -0.0625, 0), rot=face, angle=20))
    q.append(L.ring(0.0835, 0.0055, (0, -0.0715, 0), M['amarelo'], face, 64, 10))
    # Abas em trapézio, abertas para a frente.
    for k in range(4):
        wide, long = (0.15, 0.075) if k % 2 == 0 else (0.13, 0.065)
        flap = L.extrude([(-wide / 2, 0), (wide / 2, 0), (wide / 2 + 0.018, long), (-wide / 2 - 0.018, long)], 0.003, M['preto'], bevel=0.0008)
        flap.data.transform(Matrix.Rotation(k * math.pi / 2, 4, 'Y') @ Matrix.Translation((0, -0.074, 0.088)) @ Matrix.Rotation(math.radians(90 + 38), 4, 'X') @ Matrix.Rotation(math.pi, 4, 'Y'))
        q.append(flap)
    q.append(L.box((0.03, 0.05, 0.035), (0, 0.02, -0.088), M['preto'], 0.004))
    for obj in q:
        obj.matrix_world = Matrix.Translation(head) @ Matrix.Rotation(-tilt, 4, 'X') @ obj.matrix_world
    # Garfo em U com manípulos.
    p.append(L.tube([(-0.102, 0, 0), (-0.102, 0, -0.06), (-0.075, 0, -0.105), (0, 0, -0.112), (0.075, 0, -0.105), (0.102, 0, -0.06), (0.102, 0, 0)], 0.006, M['metal'], 8, 3))
    p[-1].location = head
    for side in (-1, 1):
        p.append(L.cyl(0.014, 0.02, head + Vector((side * 0.106, 0, 0)), M['preto'], (0, math.pi / 2, 0), 16, 0.002))
    # Cabo que desce pelo tripé.
    p.append(L.tube([head + Vector((0.0, 0.085, -0.01)), (0.03, 0.12, hub + 0.12), (0.02, 0.04, hub), (0.05, 0.08, 0.05), (0.12, 0.1, 0.006), (0.17, 0.02, 0.006)], 0.0035, M['preto'], 10, 2))
    return p + q


def brand_mark(width, depth, mat, loc, rot=(math.pi / 2, 0, 0)):
    """Símbolo oficial do SVG, extrudado."""
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=os.path.join(L.ROOT, 'public/brand/logos/simbolo-amarelo.svg'))
    curves = [o for o in bpy.data.objects if o not in before and o.type == 'CURVE']
    for curve in curves:
        curve.data.resolution_u = 6
    L.select_only(*curves)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    obj = bpy.context.active_object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    lo, hi = L.bounds(obj)
    obj.data.transform(Matrix.Scale(width / (hi.x - lo.x), 4) @ Matrix.Translation(-(lo + hi) / 2))
    mod = obj.modifiers.new('espessura', 'SOLIDIFY')
    mod.thickness = depth
    mod.offset = 0
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.location, obj.rotation_euler = loc, rot
    return L.finish(obj, mat, angle=30)


def sacola():
    """Sacola de papel (Commerce Studio): fole lateral com vinco, seda, cordão e uma caixa ao lado."""
    w, d, h = 0.3, 0.14, 0.36

    def wall(u, v):
        # Volta completa: frente, lado com vinco para dentro, costas e o outro lado.
        z = v * h
        t = (u % 1) * 4
        side, f = int(t) % 4, t - int(t)
        fold = 0.028 * min(1, max(0, (v - 0.18) / 0.5)) * (1 - abs(2 * f - 1))
        belly = 0.006 * math.sin(math.pi * v) * math.sin(math.pi * f)
        wrinkle = 0.0016 * math.sin(v * 31 + side * 2) * math.sin(f * 9 + v * 13)
        if side == 0:
            return (-w / 2 + w * f, -d / 2 - belly - wrinkle, z)
        if side == 1:
            return (w / 2 - fold, -d / 2 + d * f, z)
        if side == 2:
            return (w / 2 - w * f, d / 2 + belly, z)
        return (-w / 2 + fold, d / 2 - d * f, z)

    p = [L.surface(wall, 64, 26, M['amarelo'], 0.003, angle=35)]
    p.append(L.box((w - 0.01, d - 0.01, 0.004), (0, 0, 0.004), M['amarelo']))
    p.append(L.box((w + 0.001, d * 0.98, 0.0015), (0, 0, h * 0.86), M['preto']))
    # Papel de seda saindo pela boca.
    for i in range(7):
        a = i / 7 * math.tau
        cx, cy = math.cos(a) * 0.075, math.sin(a) * 0.025
        p.append(L.surface(lambda u, v, a=a, cx=cx, cy=cy, i=i: (
            cx + (u - 0.5) * (0.05 + 0.09 * v) * math.cos(a + 1.2) + 0.02 * v * math.cos(a),
            cy + (u - 0.5) * 0.05 * math.sin(a + 1.2) + 0.018 * v * math.sin(a) + 0.006 * math.sin(u * 9 + i),
            h * 0.84 + v * (0.095 + 0.03 * math.sin(i * 2.3)) * (1 - 0.7 * abs(u - 0.5))), 12, 6, M['papel'], 0.001))
    for y in (-d / 2 - 0.004, d / 2 + 0.004):  # alças de cordão com ilhós
        p.append(L.tube([(-0.065, y, h * 0.92), (-0.062, y * 1.02, h + 0.035), (-0.03, y * 1.02, h + 0.092), (0.03, y * 1.02, h + 0.092), (0.062, y * 1.02, h + 0.035), (0.065, y, h * 0.92)], 0.0055, M['preto'], 10, 3))
        for x in (-0.065, 0.065):
            p.append(L.ring(0.008, 0.0025, (x, y, h * 0.92), M['metal'], (math.pi / 2, 0, 0), 20, 6))
    p.append(brand_mark(0.13, 0.003, M['preto'], (0, -d / 2 - 0.0085, h * 0.45)))
    # Caixa de presente na frente, com fita.
    p.append(L.box((0.12, 0.1, 0.07), (0.17, -0.12, 0.035), M['grafite'], 0.003, (0, 0, 0.35)))
    p.append(L.box((0.126, 0.106, 0.02), (0.17, -0.12, 0.075), M['grafite'], 0.003, (0, 0, 0.35)))
    p.append(L.box((0.02, 0.1075, 0.0865), (0.17, -0.12, 0.0435), M['amarelo'], 0.001, (0, 0, 0.35)))
    return p


def caneca():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=CANECA)
    new = [o for o in bpy.data.objects if o not in before]
    obj = next(o for o in new if o.type == 'MESH' and o.name.startswith('Caneca'))
    for other in new:
        if other is not obj:
            bpy.data.objects.remove(other)
    # As texturas da caneca saem: a oclusão entra no atlas do estúdio.
    L.select_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    colors = {'corpo': 'grafite-esmalte', 'emblema': 'amarelo', 'base': 'branco', 'cafe': 'cafe-escuro'}
    M['grafite-esmalte'] = L.material('grafite-esmalte', '#333530', 0.34, coat=0.6)
    M['cafe-escuro'] = L.material('cafe-escuro', '#2a160c', 0.3, specular=0.25)
    for slot in obj.material_slots:
        slot.material = M[colors[slot.material.name.split('.')[0]]]
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    # Pequena no estúdio: menos da metade dos triângulos basta.
    mod = obj.modifiers.new('leve', 'DECIMATE')
    mod.ratio = 0.45
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    return [obj]


def ground(obj, size):
    """Normaliza a escala e põe a origem no centro da base (o objeto pousa em z = 0)."""
    lo, hi = L.bounds(obj)
    shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    obj.data.transform(Matrix.Scale(size / max(hi - lo), 4) @ Matrix.Translation(-shift))
    obj.location = (0, 0, 0)
    return obj


def hexagon(radius):
    return [(math.cos(math.radians(60 * i + 30)) * radius, math.sin(math.radians(60 * i + 30)) * radius) for i in range(6)]


BUILDERS = {'casa': casa, 'bandeja': bandeja, 'engrenagem': engrenagem, 'luz': luz, 'sacola': sacola, 'caneca': caneca}
SIZES = {'casa': 0.56, 'bandeja': 0.56, 'engrenagem': 0.54, 'luz': 0.6, 'sacola': 0.56, 'caneca': 0.45}
objects, plinths, rings = [], [], []
span = math.radians(PLAN['abertura'])
arc = PLAN['raioArco']
for i, oid in enumerate(IDS):
    a = -span / 2 + span * i / (len(IDS) - 1)
    pos = Vector((math.sin(a) * arc, math.cos(a) * arc - arc + 0.9, 0))
    height = PLAN['plinto']['alturas'][i % 2]
    plinth = L.extrude(hexagon(RADIUS), height, M['plinto'], pos, bevel=0.01, segments=3)
    plinth.name = f'plinto-{oid}'
    # Filete no topo do plinto: moldura hexagonal fina.
    ring = L.extrude(hexagon(RADIUS - 0.022), 0.005, M['anel'], pos + Vector((0, 0, height - 0.0025)), holes=[hexagon(RADIUS - 0.031)[::-1]])
    ring.name = f'anel-{oid}'
    obj = ground(L.join(BUILDERS[oid](), f'obj-{oid}'), SIZES[oid])
    obj.location = (pos.x, pos.y, height)
    obj.rotation_euler = (0, 0, -a * 0.7)
    objects.append(obj)
    plinths.append(plinth)
    rings.append(ring)

# Fundo infinito: chão que sobe numa curva larga, sem quina, numa malha só com UV própria.
COVE, COVE_R, WALL_H = 2.6, 1.3, 2.6
profile = [(r, 0) for r in (0.0, 0.5, 1.0, 1.5, 2.0, COVE)]
profile += [(COVE + math.sin(t) * COVE_R, COVE_R - math.cos(t) * COVE_R) for t in (math.pi / 2 * k / 14 for k in range(1, 15))]
profile.append((COVE + COVE_R, WALL_H + COVE_R))
lengths = np.concatenate([[0], np.cumsum([math.dist(p, q) for p, q in zip(profile, profile[1:])])])
bm = bmesh.new()
uv = bm.loops.layers.uv.new('UVMap')
STEPS = 96


def cove_point(k, i):
    a = k / STEPS * math.tau
    r, z = profile[i]
    # Na frente da câmera o chão continua reto; atrás ele sobe.
    lift = max(0, math.sin(a)) ** 0.5 if math.sin(a) > 0 else 0
    return (math.cos(a) * r * 1.35, math.sin(a) * r + 0.2, z * lift)


grid = [[bm.verts.new(cove_point(k, i)) for k in range(STEPS)] for i in range(1, len(profile))]
center = bm.verts.new((0, 0.2, 0))


def cove_uv(k, i):
    a, r = k / STEPS * math.tau, lengths[i] / lengths[-1] * 0.5
    return (0.5 + math.cos(a) * r, 0.5 + math.sin(a) * r)


for k in range(STEPS):
    k1 = k + 1
    face = bm.faces.new((center, grid[0][k], grid[0][k1 % STEPS]))
    for loop, c in zip(face.loops, ((0.5, 0.5), cove_uv(k, 1), cove_uv(k1, 1))):
        loop[uv].uv = c
    for i in range(len(grid) - 1):
        face = bm.faces.new((grid[i][k], grid[i + 1][k], grid[i + 1][k1 % STEPS], grid[i][k1 % STEPS]))
        for loop, c in zip(face.loops, (cove_uv(k, i + 1), cove_uv(k, i + 2), cove_uv(k1, i + 2), cove_uv(k1, i + 1))):
            loop[uv].uv = c
mesh = bpy.data.meshes.new('chao')
bm.to_mesh(mesh)
bm.free()
floor = L.new_object('chao', mesh)
floor.data.materials.append(M['chao'])
for poly in floor.data.polygons:
    poly.use_smooth = True

bpy.context.view_layer.update()
CULLED = web_prep.cull_hidden(objects + plinths, rays=32, keep=('obj-casa', 'obj-caneca'))  # o vidro da casa mostra o interior; a caneca já vem recortada
print(f'Web: {CULLED} faces escondidas removidas')

ENV = 0.55  # ENV_INTENSITY de studio-3d-scene.ts
# Luz do estúdio, com as mesmas direções do Three.js (studio-3d-scene.ts).
L.studio_light(ENV)
key = L.area_light('chave', 210, (-2.6, -2.2, 3.1), 2.2, '#fff5e8', (0, 0.6, 0.2))
L.area_light('recorte', 60, (2.8, 2.4, 2.3), 1.4, '#ffe0a0', (0, 0.4, 0.3))
L.area_light('preenchimento', 26, (2.6, -2.8, 1.4), 2.6, '#dfe6ff', (0, 0.6, 0.2))

if os.environ.get('RASCUNHO'):
    SAMPLES, ATLAS, POSTER = 16, 512, 24
else:
    SAMPLES, ATLAS, POSTER = 256, 2048, 96

# Cenário: luz, sombra e cor numa textura só. Os objetos participam como sombra e rebatimento.
plinth_mesh = plinths
L.unwrap(plinth_mesh, margin=0.01)


def denoised(objs, name, size):
    """Assa a cor final e remove o ruído com um desfoque leve que não passa das ilhas."""
    image = L.bake(objs, name, size, 'DIFFUSE', SAMPLES, margin=8, pass_filter={'DIRECT', 'INDIRECT', 'COLOR'})
    data = L.pixels(image)[:, :, :3]
    data = np.dstack([L.blur(data[:, :, c], 1.1 if size > 512 else 0.8) for c in range(3)])
    # Textura escura perde cor na compressão: vai clareada, e a cena divide pelo mesmo ganho.
    data = data * PLAN['ganhoAssado']
    srgb = np.where(data <= 0.0031308, data * 12.92, 1.055 * np.maximum(data, 1e-6) ** (1 / 2.4) - 0.055)
    bpy.data.images.remove(image)
    return L.from_pixels(name, np.dstack([srgb, np.ones(srgb.shape[:2])]))


floor_img = denoised([floor], 'luz-chao', ATLAS // 2)
plinth_img = denoised(plinth_mesh, 'luz-plintos', ATLAS // 2)

# Oclusão dos objetos, num atlas.
L.unwrap(objects, margin=0.002)
ao = L.bake(objects, 'oclusao', ATLAS, samples=SAMPLES, distance=0.14, margin=4)

# Pôster antes de trocar os materiais do cenário pelos assados: é o Cycles de verdade.
cam = PLAN['camera']
target = L.three(*cam['alvo'])
el = math.radians(cam['inclinacao'])
L.camera(target + Vector((0, -math.cos(el), math.sin(el))) * cam['distancia'], target, cam['abertura'])
L.render(OUT_POSTER, POSTER)

# Os grãos escondem o monte de arroz por baixo: sem eles, a oclusão dele viria preta.
L.add_occlusion(objects, ao, skip=('arroz', 'grao', 'feijao-grao'))
for objs, name, image in (([floor], 'cenario-chao', floor_img), (plinth_mesh, 'cenario-plintos', plinth_img)):
    mat = L.material(name, '#ffffff', 1.0)
    L.base_texture(mat, image)
    for obj in objs:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
L.export(OUT_GLB, [floor, *plinths, *rings, *objects], quality=86)
