"""
Peças da laje pré-moldada de /lab/laje/: vigota treliçada, lajota cerâmica e EPS em três alturas,
escora, viga de apoio, tábua e bloco da parede, em escala real.

Uso: blender -b -P scripts/blender/laje.py -- <saida.glb> [<poster.png>]

Cada peça é um nó com nome próprio, e a cena repete as peças conforme o vão e a largura que a
pessoa escolhe. O comprimento das peças fica em Y (Z no Three.js), a base da vigota em z = 0. As
cores são texturas que se repetem, em escala real, na segunda UV (`Cor`); a oclusão de cada peça
é assada num atlas, na primeira (`UVMap`). Os planos tex-* levam os materiais da capa, que a cena
desenha com as medidas da página. Medidas em creative/3d/blueprint.json (bloco `laje`).
"""
import math
import os
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :]
OUT = os.path.abspath(argv[0])
PREVIEW = os.path.abspath(argv[1]) if len(argv) > 1 else None
DRAFT = bool(os.environ.get('RASCUNHO'))
B = L.blueprint('laje')
CM = 0.01
rng = np.random.default_rng(7)

bpy.ops.wm.read_factory_settings(use_empty=True)


# --- Texturas que se repetem -------------------------------------------------------------------
def rgb(value):
    return np.array([int(value[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def noise(size, cells, octaves=4, stretch=1):
    """Ruído suave que emenda nas bordas."""
    out, amp, total = np.zeros((size, size)), 1.0, 0.0
    for o in range(octaves):
        cx, cy = min(size, cells * 2**o), min(size, max(1, cells * 2**o // stretch))
        grid = rng.random((cy, cx))

        def axis(n):
            t = np.arange(size) / size * n
            i, f = t.astype(int), t % 1
            return i % n, (i + 1) % n, f * f * (3 - 2 * f)
        x0, x1, fx = axis(cx)
        y0, y1, fy = axis(cy)
        rows = grid[y0] * (1 - fy[:, None]) + grid[y1] * fy[:, None]
        out += amp * (rows[:, x0] * (1 - fx) + rows[:, x1] * fx)
        total += amp
        amp *= 0.5
    return out / total


def cells(size, n, jitter=0.85):
    """Voronoi que emenda: distâncias ao centro mais próximo e ao segundo, e o número da célula."""
    seeds = 0.5 + (rng.random((n, n, 2)) - 0.5) * jitter
    y, x = np.mgrid[0:size, 0:size] / size * n
    cx, cy = x.astype(int), y.astype(int)
    d1, d2 = np.full((size, size), 9.0), np.full((size, size), 9.0)
    who = np.zeros((size, size), int)
    for oy in (-2, -1, 0, 1, 2):
        for ox in (-2, -1, 0, 1, 2):
            sx, sy = (cx + ox) % n, (cy + oy) % n
            seed = seeds[sy, sx]
            d = np.hypot(cx + ox + seed[..., 0] - x, cy + oy + seed[..., 1] - y)
            closer = d < d1
            d2 = np.where(closer, d1, np.minimum(d2, d))
            who = np.where(closer, sy * n + sx, who)
            d1 = np.where(closer, d, d1)
    return d1, d2, who


def mix(a, b, k):
    return rgb(a) * (1 - k[..., None]) + rgb(b) * k[..., None]


def normal_map(height, meters, depth):
    """Relevo em metros → mapa de normais no espaço da tangente."""
    size = height.shape[0]
    step = meters / size
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * depth / (2 * step)
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * depth / (2 * step)
    n = np.dstack([-dx, -dy, np.ones_like(dx)])
    return n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5


def tiled(name, color, rough, height=None, meters=0.5, depth=0.001, metallic=0.0):
    """Material com a textura em escala real: `meters` é o lado da repetição."""
    mat = L.material(name, '#ffffff', rough, metallic)
    tree = mat.node_tree
    uv = tree.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'Cor'
    opaque = np.ones(color.shape[:2])
    tex = L.base_texture(mat, L.from_pixels(name, np.dstack([color, opaque])))
    tree.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    if height is not None:
        image = L.from_pixels(name + '-relevo', np.dstack([normal_map(height, meters, depth), opaque]), srgb=False)
        relief = tree.nodes.new('ShaderNodeTexImage')
        relief.image = image
        bump = tree.nodes.new('ShaderNodeNormalMap')
        bump.uv_map = 'Cor'
        tree.links.new(uv.outputs['UV'], relief.inputs['Vector'])
        tree.links.new(relief.outputs['Color'], bump.inputs['Color'])
        tree.links.new(bump.outputs['Normal'], tree.nodes['Principled BSDF'].inputs['Normal'])
    mat['lado'] = meters
    return mat


def pores(size, n, chance, radius):
    """Bolhas de ar na superfície do concreto."""
    d1, _, who = cells(size, n)
    r = rng.random(n * n)
    return np.clip(1 - d1 / np.maximum(1e-3, radius * r[who]), 0, 1) * (rng.random(n * n) < chance)[who]


S = 512
# Concreto de forma metálica: liso, com manchas largas e poucas bolhas.
stain = noise(S, 4, 5)
holes = pores(S, 40, 0.16, 0.3)
CONCRETO = tiled('concreto', mix('#b4b2ac', '#8f8d87', np.clip((stain - 0.3) * 2, 0, 1)) * (1 - 0.5 * holes[..., None]),
                 0.85, stain * 0.12 - holes, 0.6, 0.0012)
# Bloco da parede: grão grosso e aberto.
grain = noise(S, 90, 2)
pits = pores(S, 70, 0.5, 0.42)
BLOCO = tiled('bloco', mix('#a19f98', '#7d7b75', np.clip(grain * 0.7 + noise(S, 5, 3) * 0.3, 0, 1)) * (1 - 0.45 * pits[..., None]),
              0.95, grain * 0.4 - pits, 0.5, 0.0016)
# Cerâmica: riscos da extrusão no comprimento da peça, com manchas de queima.
streak = noise(S, 160, 2, 40)
burn = noise(S, 3, 4)
CERAMICA = tiled('ceramica', mix('#bd7350', '#94523a', np.clip(burn * 0.85 + streak * 0.5 - 0.2, 0, 1)), 0.88,
                 streak, 0.3, 0.0005)
# EPS: pérolas de uns 5 mm, coladas.
d1, d2, who = cells(1024, 90)
bead = np.clip((d2 - d1) * 2.2, 0, 1)
tone = rng.random(90 * 90)[who]
EPS = tiled('eps', mix('#cfcdc6', '#f4f3ee', np.clip(0.25 + 0.65 * bead + 0.2 * (tone - 0.5), 0, 1)), 0.8,
            np.sqrt(bead), 0.45, 0.0006)
# Madeira do escoramento.
vein = noise(S, 6, 5, 1).T
fibre = noise(S, 150, 2, 40).T
rings = np.sin((noise(S, 2, 3) * 5 + np.arange(S)[:, None] / S * 6) * math.tau) * 0.5 + 0.5
MADEIRA = tiled('madeira', mix('#c59a63', '#8f6539', np.clip(0.45 * rings + 0.35 * vein + 0.35 * fibre - 0.1, 0, 1)), 0.8,
                fibre, 0.6, 0.0006)
# Capa: desempenada, com marcas largas da ferramenta.
sweep = noise(1024, 5, 6)
fine = noise(1024, 220, 2)
dots = pores(1024, 90, 0.1, 0.22)
CAPA = tiled('capa', mix('#b9b8b3', '#a6a49e', np.clip((sweep - 0.25) * 1.5 + (fine - 0.5) * 0.4, 0, 1)) * (1 - 0.3 * dots[..., None]),
             0.9, sweep * 0.5 + fine * 0.18 - dots * 0.5, 2.0, 0.004)
# Corte: brita de 1 a 2 cm na argamassa.
d1, d2, who = cells(1024, 30, 0.95)
shade = rng.random(900)[who]
size_of = (0.34 + 0.3 * rng.random(900))[who]
warp = noise(1024, 60, 3) * 0.16
stone = np.clip((np.minimum(d2 - d1 - 0.1, (size_of - d1)) - warp + 0.08) * 14, 0, 1)
sand = noise(1024, 300, 2)
body = mix('#8f8d85', '#b9b6ac', sand)
rock = mix('#5f6163', '#c9c3b6', np.clip(shade * 0.8 + (noise(1024, 40, 3) - 0.5) * 0.4, 0, 1))
CORTE = tiled('corte', body * (1 - stone[..., None]) + rock * stone[..., None], 0.92, stone * 0.7 + sand * 0.3, 0.5, 0.0012)

ACO = L.material('aco', '#77736c', 0.42, 0.85)
VERGALHAO = L.material('vergalhao', '#8e8981', 0.45, 0.6)
TELA = L.material('tela', '#c9c5bc', 0.4, 0.5)
TINTA = L.material('tinta', '#fdda0d', 0.42)


def project(obj):
    """UV `Cor` por projeção em caixa, em escala real."""
    mesh = obj.data
    # As primitivas trazem um UVMap próprio, que tomaria o nome do atlas da oclusão.
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    layer = mesh.uv_layers.new(name='Cor')
    for poly in mesh.polygons:
        side = mesh.materials[poly.material_index].get('lado', 1.0)
        n = [abs(c) for c in poly.normal]
        axis = n.index(max(n))
        for i in poly.loop_indices:
            co = mesh.vertices[mesh.loops[i].vertex_index].co
            u, v = ((co.y, co.z), (co.x, co.z), (co.x, co.y))[axis]
            if axis == 0:
                u, v = v, u  # o comprimento sempre em V
            layer.data[i].uv = (u / side + 0.13, v / side + 0.29)
    return obj


def named(parts, name):
    return project(L.join(parts if isinstance(parts, list) else [parts], name))


def along(outline, length, mat, holes=(), bevel=0.0):
    """Perfil no plano XZ, extrudado no comprimento (Y) e centrado."""
    return L.extrude(outline, length, mat, loc=(0, length / 2, 0), rot=(math.pi / 2, 0, 0), holes=holes, bevel=bevel)


# --- Vigota --------------------------------------------------------------------------------------
V = B['vigota']
VW, VB, STEP, TB = V['largura'] * CM, V['base'] * CM, V['passo'] * CM, V['banzo'] * CM
FOOT = VB / 2
e = 0.004
pieces = [named(along([(-VW / 2 + e, 0), (VW / 2 - e, 0), (VW / 2, e), (VW / 2, VB), (-VW / 2, VB), (-VW / 2, e)], STEP, CONCRETO), 'vigota')]
for item in B['alturas']:
    top = FOOT + item['trelica'] * CM
    parts = [L.rod((0, -STEP / 2, top), (0, STEP / 2, top), 0.003, VERGALHAO, verts=8)]
    for side in (-1, 1):
        # A diagonal é um fio só, dobrado: sobe até o banzo e volta à base.
        x = side * TB / 2
        pts = [(x, -STEP / 2, FOOT), (side * 0.0055, -0.006, top - 0.002), (side * 0.0055, 0.006, top - 0.002), (x, STEP / 2, FOOT)]
        for a, b in zip(pts, pts[1:]):
            parts.append(L.rod(a, b, 0.0021, VERGALHAO, verts=6))
    pieces.append(named(parts, f"trelica-{item['trelica']}"))
# Pontas de aço que saem da vigota, para a frente (-Y).
pieces.append(named([L.rod((x, 0.01, FOOT), (x, -0.045, FOOT), 0.0025, VERGALHAO, verts=8, bevel=0.0006)
                     for x in (-TB / 2, 0, TB / 2)], 'ponta'))


# --- Enchimentos ---------------------------------------------------------------------------------
def body_outline(width, height, tooth, chamfer, groove=0.0):
    """Contorno com o dente que assenta na vigota, o chanfro de cima e as ranhuras."""
    w, t, h, c = width / 2, tooth, height, chamfer
    right = [(w - 0.001, 0), (w - 0.001, VB + 0.0005), (w + t, VB + 0.0005), (w + t, h - c), (w + t - c, h)]
    top = []
    if groove:
        n = 11
        span = 2 * (w + t - c)
        for i in range(1, n):
            x = w + t - c - span * i / n
            top += [(x + 0.003, h), (x, h - groove), (x - 0.003, h)]
    return right + top + [(-x, y) for x, y in reversed(right)]


def round_hole(x0, x1, z0, z1, r, arc=3):
    pts = []
    for k, (cx, cz) in enumerate(((x1 - r, z1 - r), (x0 + r, z1 - r), (x0 + r, z0 + r), (x1 - r, z0 + r))):
        for i in range(arc + 1):
            a = math.pi / 2 * (k + i / arc)
            pts.append((cx + math.cos(a) * r, cz + math.sin(a) * r))
    return pts


C, E = B['enchimentos']['ceramica'], B['enchimentos']['eps']
clay = []
for item in B['alturas']:
    h = item['enchimento'] * CM
    w = C['largura'] * CM
    wall = 0.009
    rows = 1 if h < 0.1 else 2
    columns = 4
    cw, ch = (w - wall * (columns + 1)) / columns, (h - wall * (rows + 1)) / rows
    holes = [round_hole(-w / 2 + wall + i * (cw + wall), -w / 2 + wall + i * (cw + wall) + cw,
                        wall + j * (ch + wall), wall + j * (ch + wall) + ch, 0.009)
             for i in range(columns) for j in range(rows)]
    # A junta de 2 mm entre as peças deixa cada lajota aparecer.
    clay.append(named(along(body_outline(w, h, C['encaixe'] * CM, C['chanfro'] * CM, 0.0025), C['comprimento'] * CM - 0.002,
                            CERAMICA, holes), f"ceramica-{item['enchimento']}"))
    pieces.append(clay[-1])
    foam = along(body_outline(E['largura'] * CM, h, E['encaixe'] * CM, E['chanfro'] * CM), E['comprimento'] * CM - 0.003, EPS, bevel=0.002)
    pieces.append(named(foam, f"eps-{item['enchimento']}"))

# --- Escoramento e parede ------------------------------------------------------------------------
P = B['parede']
wall_h = P['fiada'] * P['fiadas'] * CM
beam_h = 0.12
drop = wall_h - beam_h
prop = [
    L.cyl(0.030, 0.12, (0, 0, 0.06), TINTA, verts=28, bevel=0.002),
    L.lathe([(0.0, 0.112), (0.037, 0.112), (0.040, 0.116), (0.040, 0.142), (0.037, 0.146), (0.0, 0.146)], ACO, steps=28),
    L.cyl(0.024, drop - 0.13, (0, 0, 0.13 + (drop - 0.13) / 2 - 0.004), ACO, verts=24),
    L.rod((-0.075, 0, 0.129), (0.075, 0, 0.129), 0.006, ACO, verts=10, bevel=0.002),
    L.box((0.13, 0.12, 0.008), (0, 0, drop - 0.004), ACO, 0.002),
    L.box((0.13, 0.006, 0.07), (0, 0.044, drop + 0.031), ACO, 0.002),
    L.box((0.13, 0.006, 0.07), (0, -0.044, drop + 0.031), ACO, 0.002),
]
prop.append(L.cyl(0.0055, 0.004, (0, -0.0245, 0.18), VERGALHAO, rot=(math.pi / 2, 0, 0), verts=12))
prop.append(L.cyl(0.0055, 0.004, (0, -0.0245, 0.23), VERGALHAO, rot=(math.pi / 2, 0, 0), verts=12))
escora = named(prop, 'escora')
pieces.append(escora)
pieces.append(named(L.box((1.0, 0.075, beam_h), (0, 0, -beam_h / 2), MADEIRA, 0.004), 'guia'))
pieces.append(named(L.box((1.0, 0.16, 0.025), (0, 0, -0.0125), MADEIRA, 0.002), 'tabua'))
bloco = named(L.box((P['largura'] * CM, P['bloco'] * CM - 0.01, P['fiada'] * CM - 0.01), (0, 0, 0), BLOCO, 0.004), 'bloco')
pieces.append(bloco)

# --- Oclusão: onde há furo, dobra ou quina funda ---
shaded = [*clay, escora]
for obj in pieces:
    plain = obj.data.uv_layers.new(name='UVMap')
    plain.active = plain.active_render = True
for i, obj in enumerate(shaded):
    # Longe da origem, onde as outras peças estão empilhadas e fariam sombra.
    obj.location = ((i + 1) * 2.0, 0, 0)
L.select_only(*shaded)
bpy.context.view_layer.update()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.003, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
ao = L.bake(shaded, 'oclusao', 1024, samples=16 if DRAFT else 256, distance=0.08, margin=4)
ao.pack()
own = {}
for obj in shaded:
    for slot in obj.material_slots:
        # Cópia própria: a mesma cor, agora com oclusão.
        name = slot.material.name.split('.')[0]
        if name not in own:
            own[name] = slot.material.copy()
            own[name].name = name + '-ao'
        slot.material = own[name]
    obj.location = (0, 0, 0)
for mat in own.values():
    tree = mat.node_tree
    uv = tree.nodes.new('ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = ao
    group = tree.nodes.new('ShaderNodeGroup')
    group.node_tree = L._occlusion_group()
    tree.links.new(uv.outputs['UV'], tex.inputs['Vector'])
    tree.links.new(tex.outputs['Color'], group.inputs['Occlusion'])
bpy.context.view_layer.update()

# Materiais que a cena usa em geometria própria.
for mat in (CAPA, CORTE):
    side = mat['lado']
    bpy.ops.mesh.primitive_plane_add(size=side)
    plane = bpy.context.active_object
    plane.name = plane.data.name = 'tex-' + mat.name
    plane.data.uv_layers[0].name = 'Cor'
    plane.data.materials.append(mat)
    pieces.append(plane)

L.export(OUT, pieces, quality=82)

if PREVIEW:
    # Pôster: o exemplo da página montado, com as camadas recuadas, na câmera e na luz da cena.
    model = {obj.name: obj for obj in pieces}
    ex, cut = B['exemplo'], B['corte']
    span, width = ex['vao'] * CM, ex['largura'] * CM
    size = next(a for a in B['alturas'] if a['total'] == ex['altura'])
    fill = B['enchimentos'][ex['enchimento']]
    total, he = size['total'] * CM, size['enchimento'] * CM
    fw, fl = fill['largura'] * CM, fill['comprimento'] * CM
    pitch = fw + VW
    wide = P['largura'] * CM
    n = max(1, math.ceil((width - fw) / pitch - 1e-6))
    first = -(n - 1) * pitch / 2
    side_w = (width - (n - 1) * pitch - VW) / 2
    rest = V['apoio'] * CM

    def put(name, x, z, y=0.0, scale=(1, 1, 1), turn=0.0, tint=None):
        """Cópia ligada, em coordenadas do Three.js (z cresce para a frente)."""
        obj = bpy.data.objects.new(name, model[name].data)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = L.three(x, y, z)
        obj.scale = scale
        obj.rotation_euler = (0, 0, turn)
        return obj

    for obj in pieces:
        obj.hide_render = True
    front = span / 2
    length = span + 2 * rest
    count = round(length / STEP)
    for i in range(n):
        x = first + i * pitch
        for j in range(count):
            z = -length / 2 + (j + 0.5) * length / count
            for name in ('vigota', f"trelica-{size['trelica']}"):
                put(name, x, z, scale=(1, length / count / STEP, 1))
        put('ponta', x, length / 2)
    rows = [(-width / 2 + side_w / 2, side_w / fw)] + [(first + (i + 0.5) * pitch, 1) for i in range(n - 1)]
    rows.append((width / 2 - side_w / 2, side_w / fw))
    for x, k in rows:
        for j in range(math.ceil(span / fl - 1e-6)):
            if (j + 1) * fl <= span * cut['enchimento'] + 1e-6:
                put(f"{ex['enchimento']}-{size['enchimento']}", x, -front + (j + 0.5) * fl, scale=(k, 1, 1))
    # Malha.
    mesh_y, gap, r = he + B['capa'] * CM / 2, B['malha']['passo'] * CM, B['malha']['fio'] * CM / 2
    back, end = -front - wide + 0.03, -front + span * cut['malha']
    half = width / 2 + wide - 0.03
    x = -half
    while x <= half + 1e-6:
        L.rod(L.three(x, mesh_y, back), L.three(x, mesh_y, end), r, TELA, verts=8)
        x += gap
    z = back
    while z <= end + 1e-6:
        L.rod(L.three(-half, mesh_y + 2 * r, z), L.three(half, mesh_y + 2 * r, z), r, TELA, verts=8)
        z += gap
    # Concreto: o contorno do corte, extrudado do fundo até a frente da capa.
    outer = width / 2 + wide
    outline = [(-outer, 0), (-width / 2, 0)]
    t, c = fill['encaixe'] * CM, fill['chanfro'] * CM
    for x, k in rows:
        a, b = x - fw * k / 2, x + fw * k / 2
        outline += [(max(a - t * k, -width / 2) if x == rows[0][0] else a - t * k, VB), (a - t * k, he - c), (a - t * k + c * k, he),
                    (b + t * k - c * k, he), (b + t * k, he - c), (b + t * k, VB)]
    outline += [(width / 2, VB), (width / 2, 0), (outer, 0)]
    outline = [(-outer, 0), (-width / 2 - t, 0), *[p for p in outline[2:-3]], (width / 2 + t, 0), (outer, 0), (outer, total), (-outer, total)]
    depth = span * cut['capa']
    pour = L.extrude(outline, depth, CAPA, loc=L.three(0, 0, -front), rot=(math.pi / 2, 0, 0))
    pour.data.materials.append(CORTE)
    for poly in pour.data.polygons:
        poly.material_index = 0 if poly.normal.z > 0.5 or abs(poly.normal.x) > 0.5 else 1
    # extrude aplica a rotação: o corte da frente olha para -Y.
    ring = L.slab(-outer, outer, front, front + wide, 0, total, CAPA)
    for obj in (pour, ring):
        project(obj)
    # Paredes e escoras.
    block = P['bloco'] * CM

    def course(run, odd):
        """Blocos de uma fiada, com a junta desencontrada da de baixo: [(centro, comprimento)]."""
        m = math.ceil(run / block - 1e-6)
        size = run / m
        edges = [-run / 2, *(-run / 2 + (j + (0.5 if odd else 1)) * size for j in range(m if odd else m - 1)), run / 2]
        return [((lo + hi) / 2, hi - lo) for lo, hi in zip(edges, edges[1:])]

    for f in range(P['fiadas']):
        y = -P['fiada'] * CM * (f + 0.5)
        for side in (-1, 1):
            for at, size_b in course(span + 2 * wide, f % 2):
                put('bloco', side * (width / 2 + wide / 2), at, y, scale=(1, size_b / block, 1))
            for at, size_b in course(width, f % 2):
                put('bloco', at, side * (front + wide / 2), y, scale=(1, size_b / block, 1), turn=math.pi / 2)
    lines = math.ceil(span / (fill['escoras'] * CM)) - 1
    for i in range(1, lines + 1):
        z = -front + span * i / (lines + 1)
        put('guia', 0, z, scale=(width - 0.04, 1, 1))
        m = max(2, math.ceil(width / 1.2))
        for j in range(m):
            put('escora', -width / 2 + (j + 0.5) * width / m, z, -wall_h)
    floor = L.material('piso', '#2b2d27', 0.9)
    L.cyl(9, 0.02, (0, 0, -wall_h - 0.012), floor, verts=96)
    nodes, links = floor.node_tree.nodes, floor.node_tree.links
    where = nodes.new('ShaderNodeNewGeometry')
    away = nodes.new('ShaderNodeVectorMath')
    away.operation = 'LENGTH'
    fade = nodes.new('ShaderNodeMapRange')
    fade.interpolation_type = 'SMOOTHSTEP'
    for key, value in (('From Min', 2.6), ('From Max', 6), ('To Min', 1), ('To Max', 0)):
        fade.inputs[key].default_value = value
    links.new(where.outputs['Position'], away.inputs[0])
    links.new(away.outputs['Value'], fade.inputs['Value'])
    links.new(fade.outputs['Result'], nodes['Principled BSDF'].inputs['Alpha'])

    cam = B['camera']
    az, el = math.radians(cam['giro']), math.radians(cam['inclinacao'])
    radius = math.hypot(span + 2 * wide, width + 2 * wide) / 2
    target = L.three(0, cam['alvo'], 0)
    eye = L.three(math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el))
    L.camera(target + eye * radius * cam['distancia'], target, cam['abertura'])
    L.studio_light(0.5, [('sol', B['sol'], (0, 0, 0), 3.0, '#fff7ea')])
    scene = bpy.context.scene
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    L.render(PREVIEW, 24 if DRAFT else 128, 1280, 720)
