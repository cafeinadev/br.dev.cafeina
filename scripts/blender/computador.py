"""
Computador com página viva: caixa única de tubo, teclado e cabo, para a cena em que a tela mostra
HTML de verdade (HTML-in-Canvas).

Uso: blender -b -P scripts/blender/computador.py -- <saida.glb> [<poster.png>]

A tela é só a abertura: o Three.js põe nela um plano com as medidas de creative/3d/blueprint.json
(bloco `computador`), e o vidro abaulado (nó `vidro`) fica por cima. Frente em -Y, unidade em dm.
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402
import web_prep  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1:]
OUT = os.path.abspath(argv[0])
PREVIEW = os.path.abspath(argv[1]) if len(argv) > 1 else None
DRAFT = bool(os.environ.get('RASCUNHO'))
B = L.blueprint('computador')

bpy.ops.wm.read_factory_settings(use_empty=True)
CREME = L.material('caixa', '#e6dfce', 0.46)
ESCURO = L.material('moldura', '#24251f', 0.62)
FENDA = L.material('fenda', '#15160f', 0.9)
TECLA = L.material('tecla', '#f1ece0', 0.5)
MOD = L.material('modificadora', '#55574e', 0.52)
AMARELO = L.material('acento', '#fdda0d', 0.36)
LED = L.material('led', '#fdda0d', 0.4, emission='#fdda0d', strength=3)
BORRACHA = L.material('borracha', '#1b1c17', 0.85)


def rrect(w, h, r, cx=0.0, cz=0.0, y=0.0, arc=18):
    """Retângulo de cantos redondos no plano XZ, sempre com o mesmo número de pontos."""
    pts = []
    for k, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        ox, oz = cx + sx * (w / 2 - r), cz + sz * (h / 2 - r)
        for i in range(arc + 1):
            a = math.pi / 2 * (k + i / arc)
            pts.append((ox + math.cos(a) * r, y, oz + math.sin(a) * r))
    return pts


def loft(rings, mats, cap_start=True, cap_end=False, name='casca'):
    """Liga anéis de mesmo tamanho; mats dá o material de cada faixa."""
    n = len(rings[0])
    verts = [p for ring in rings for p in ring]
    faces, slots = [], []
    for j in range(len(rings) - 1):
        for i in range(n):
            k = (i + 1) % n
            faces.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
            slots.append(mats[j])
    if cap_start:
        faces.append(tuple(reversed(range(n))))
        slots.append(mats[0])
    if cap_end:
        faces.append(tuple((len(rings) - 1) * n + i for i in range(n)))
        slots.append(mats[-1])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = L.new_object(name, mesh)
    used = list(dict.fromkeys(slots))
    for mat in used:
        mesh.materials.append(mat)
    for poly, mat in zip(mesh.polygons, slots):
        poly.material_index = used.index(mat)
    L.select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    return obj


W, H, D, R = (B['caixa'][k] for k in ('largura', 'altura', 'profundidade', 'raio'))
TW, TH = B['tela']['largura'], B['tela']['altura']
_, TZ, TY = B['tela']['centro']  # no Three.js: altura e frente
FOOT = B['pe']
CZ = FOOT + H / 2
FRONT = -(TY + 0.2)  # face da moldura; a tela fica 0,2 dm para dentro

# --- Caixa: uma casca só, do fundo até a borda interna da tela ---
rings, mats = [], []


def add(w, h, r, cz, y, mat):
    rings.append(rrect(w, h, r, cz=cz, y=y))
    mats.append(mat)


back = FRONT + D
# Traseira: calota arredondada que cresce até a cintura, como o tubo pede.
for t in (0, 0.25, 0.5, 0.75, 1):
    a = t * math.pi / 2
    add(1.7 + 0.5 * math.sin(a), 1.5 + 0.5 * math.sin(a), 0.3, CZ - 0.12, back - 0.22 * (1 - math.cos(a)), CREME)
for t in (0.15, 0.35, 0.55, 0.75, 0.9, 1):
    s = t * t * (3 - 2 * t)
    add(2.2 + (W - 2.2) * s, 2.0 + (H - 2.0) * s, 0.3 + (R - 0.3) * s, CZ - 0.12 * (1 - s),
        back - 0.22 - t * 1.05, CREME)
# Friso: um vinco fino onde a tampa traseira encontra a frente.
seam = FRONT + 0.92
add(W, H, R, CZ, seam + 0.02, CREME)
add(W - 0.035, H - 0.035, R - 0.0175, CZ, seam + 0.012, FENDA)
add(W - 0.035, H - 0.035, R - 0.0175, CZ, seam - 0.012, FENDA)
add(W, H, R, CZ, seam - 0.02, CREME)
# Borda da frente em quarto de círculo.
E = 0.13
for k in range(7):
    a = k / 6 * math.pi / 2
    d = E * (1 - math.cos(a))
    add(W - 2 * d, H - 2 * d, max(R - d, 0.05), CZ, FRONT + E - E * math.sin(a), CREME)
# Face plana até a boca da tela, com a segunda quina arredondada para dentro.
MW, MH = TW + 0.36, TH + 0.36
e = 0.05
for k in range(5):
    a = k / 4 * math.pi / 2
    add(MW + 2 * e * (1 - math.sin(a)), MH + 2 * e * (1 - math.sin(a)), 0.22 + e * (1 - math.sin(a)),
        TZ, FRONT + e * (1 - math.cos(a)), CREME)
# Moldura escura em rampa até a borda do vidro.
add(MW - 0.01, MH - 0.01, 0.215, TZ, FRONT + e + 0.012, ESCURO)
add(TW + 0.03, TH + 0.03, 0.11, TZ, FRONT + 0.175, ESCURO)
add(TW - 0.02, TH - 0.02, 0.09, TZ, FRONT + 0.215, ESCURO)
mats_faces = [mats[j + 1] if mats[j + 1] is not CREME else mats[j] if mats[j] is CREME else CREME
              for j in range(len(mats) - 1)]
shell = loft(rings, mats_faces, name='casca')
monitor = [shell]

# --- Queixo: botão, luz, grade do alto-falante e a marca em relevo ---
chin = (CZ - H / 2 + TZ - MH / 2) / 2 + 0.015
monitor.append(L.cyl(0.115, 0.05, (W / 2 - 0.42, FRONT + 0.012, chin), ESCURO, rot=(math.pi / 2, 0, 0), verts=48, bevel=0.012))
monitor.append(L.cyl(0.088, 0.09, (W / 2 - 0.42, FRONT - 0.012, chin), AMARELO, rot=(math.pi / 2, 0, 0), verts=48, bevel=0.018, segments=3))
monitor.append(L.box((0.09, 0.02, 0.03), (W / 2 - 0.68, FRONT - 0.002, chin), LED, bevel=0.008))
for i in range(9):
    monitor.append(L.box((0.022, 0.03, 0.2), (0.32 + i * 0.062, FRONT + 0.0125, chin), FENDA, bevel=0.009))


def mark(width, depth, mat, loc):
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=os.path.join(L.ROOT, 'public/brand/logos/simbolo-amarelo.svg'))
    parts = [o for o in bpy.data.objects if o not in before]
    out = []
    for o in parts:
        o.data.extrude = 0
        L.select_only(o)
        bpy.ops.object.convert(target='MESH')
        out.append(bpy.context.active_object)
    obj = L.join(out, 'marca')
    lo, hi = L.bounds(obj)
    s = width / (hi.x - lo.x)
    obj.data.transform(Matrix.Diagonal((s, s, 1, 1)) @ Matrix.Translation(-(lo + hi) / 2))
    mod = obj.modifiers.new('esp', 'SOLIDIFY')
    mod.thickness, mod.offset = depth, 0
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.rotation_euler, obj.location = (math.pi / 2, 0, 0), loc
    return L.finish(obj, mat, angle=30)


monitor.append(mark(0.27, 0.03, AMARELO, (-W / 2 + 0.44, FRONT - 0.002, chin)))

# --- Respiros no alto, atrás ---
for i in range(13):
    x = -0.9 + i * 0.15
    monitor.append(L.box((0.05, 0.62, 0.05), (x, seam + 0.42, CZ + H / 2 - 0.004), FENDA, bevel=0.02))

# --- Vidro abaulado ---
bulge = B['tela']['abaulado']


def glass_at(u, v):
    x, z = (u * 2 - 1), (v * 2 - 1)
    lift = bulge * (1 - x**2) * (1 - z**2) ** 1.0
    return (x * (TW / 2 + 0.005), FRONT + 0.188 - lift, TZ + z * (TH / 2 + 0.005))


GLASS = L.material('vidro', '#0a0b08', 0.06)
glass = L.surface(glass_at, 24, 18, GLASS)
glass.name = glass.data.name = 'vidro'

# Tudo isso inclina junto; o pé fica no plano da mesa.
tilt = Matrix.Translation((0, FRONT, FOOT)) @ Matrix.Rotation(-math.radians(B['inclinacao']), 4, 'X') @ Matrix.Translation((0, -FRONT, -FOOT))
for obj in [*monitor, glass]:
    obj.matrix_world = tilt @ obj.matrix_world

foot = [L.extrude([(p[0], p[2]) for p in rrect(2.3, 1.7, 0.4)], 0.1, CREME, loc=(0, FRONT + 1.35, 0.0), bevel=0.03, segments=3),
        L.extrude([(p[0], p[2]) for p in rrect(1.9, 1.3, 0.35)], 0.3, ESCURO, loc=(0, FRONT + 1.35, 0.08), bevel=0.02)]

# --- Teclado ---
KW, KD = B['teclado']['largura'], B['teclado']['profundidade']
KX, KY = B['teclado']['centro'][0], -B['teclado']['centro'][1]
slope = math.radians(6)
keyboard = []
base = L.extrude([(p[0], p[2]) for p in rrect(KW, KD, 0.14)], 0.17, CREME, bevel=0.045, segments=4)
keyboard.append(base)
keyboard.append(L.extrude([(p[0], p[2]) for p in rrect(KW - 0.17, KD - 0.17, 0.07)], 0.02, FENDA, loc=(0, 0, 0.155), bevel=0.004))

U = (KW - 0.25) / 15
G = 0.024


def key(x, y, w, mat, row):
    """Tecla afunilada, com o topo levemente côncavo e inclinado conforme a fileira."""
    hw, hd, top = w * U / 2 - G / 2, U * 0.98 / 2 - G / 2, 0.052
    z0, z1 = 0.17, 0.17 + 0.145
    lean = (row - 2) * 0.008
    rr = lambda a, b, r, z, tip=0.0: [(p[0] + x, p[2] + y, z + tip * p[2] / hd) for p in rrect(a * 2, b * 2, r, arc=4)]
    rings = [rr(hw, hd, 0.02, z0), rr(hw - 0.008, hd - 0.008, 0.024, z0 + 0.05),
             rr(hw - top * 0.62, hd - top * 0.5, 0.036, z1 - 0.018, lean),
             rr(hw - top * 0.72, hd - top * 0.6, 0.036, z1 - 0.004, lean),
             rr(hw - top * 0.95, hd - top * 0.82, 0.034, z1, lean),
             rr((hw - top) * 0.45, (hd - top) * 0.45, 0.014, z1 - 0.007, lean * 0.5)]
    return loft(rings, [mat] * 5, cap_start=False, cap_end=True, name='tecla')


ROWS = [
    [(1, 'a')] + [(1, 't')] * 12 + [(2, 'm')],
    [(1.5, 'm')] + [(1, 't')] * 12 + [(1.5, 'm')],
    [(1.75, 'm')] + [(1, 't')] * 11 + [(2.25, 'a')],
    [(2.25, 'm')] + [(1, 't')] * 10 + [(1.75, 'm'), (1, 'm')],
    [(1.25, 'm'), (1.25, 'm'), (1.25, 'm'), (6.25, 't'), (1.25, 'm'), (1.25, 'm'), (1.25, 'm'), (1.25, 'm')],
]
for r, row in enumerate(ROWS):
    x = -KW / 2 + 0.125
    y = (2 - r) * U * 0.98
    for w, kind in row:
        keyboard.append(key(x + w * U / 2, y, w, {'a': AMARELO, 't': TECLA, 'm': MOD}[kind], r))
        x += w * U
place = Matrix.Translation((KX, KY, 0.055)) @ Matrix.Rotation(math.radians(3), 4, 'Z') @ Matrix.Rotation(slope, 4, 'X')
for obj in keyboard:
    obj.matrix_world = place @ obj.matrix_world
for sx in (-1, 1):
    keyboard.append(L.cyl(0.07, 0.13, (KX + sx * (KW / 2 - 0.35), KY + KD / 2 - 0.2, 0.065), BORRACHA, verts=20))
cable = L.tube([(KX - 1.2, KY + KD / 2 - 0.05, 0.13), (KX - 1.25, KY + KD / 2 + 0.2, 0.05), (KX - 1.75, KY + KD / 2 + 0.5, 0.035),
                (-1.98, FRONT + 0.75, 0.035), (-1.6, FRONT + 1.5, 0.035), (-0.9, FRONT + 1.7, 0.06)], 0.032, BORRACHA, resolution=12, sides=4)

body = L.join([*monitor, *foot], 'computador')
keys = L.join([*keyboard, cable], 'teclado')
bpy.context.view_layer.update()
print('faces removidas:', web_prep.cull_hidden([body, keys]))
for obj, size in ((body, 1024), (keys, 1024)):
    L.unwrap([obj], margin=0.003)
# Um atlas por peça: os materiais em comum viram cópias para receber a própria oclusão.
for slot in keys.material_slots:
    slot.material = slot.material.copy()
    slot.material.name = 'teclado-' + slot.material.name.split('.')[0]
samples = 16 if DRAFT else 256
for obj in (body, keys):
    ao = L.bake([obj], 'ao-' + obj.name, 1024, samples=samples, distance=0.5, margin=6)
    L.add_occlusion([obj], ao, skip=('led',))
shadow = L.contact_shadow([body, keys], 0.002, 3.4, center=(0, -0.6), size=512, distance=0.9)
L.export(OUT, [body, keys, glass, shadow])


if PREVIEW:
    # Pôster: a mesma câmera e a mesma luz da cena, com a foto da página na tela e a caneca ao lado.
    plane = L.surface(lambda u, v: ((u * 2 - 1) * TW / 2, FRONT + 0.196, TZ + (v * 2 - 1) * TH / 2), 1, 1,
                      L.material('pagina', '#000000', 1.0))
    plane.matrix_world = tilt @ plane.matrix_world
    uv = plane.data.uv_layers.new(name='UVMap')
    for loop in plane.data.loops:
        co = plane.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (co.x / TW + 0.5, (co.z - TZ) / TH + 0.5)
    tree = plane.data.materials[0].node_tree
    photo = tree.nodes.new('ShaderNodeTexImage')
    photo.image = bpy.data.images.load(os.path.join(L.ROOT, 'creative/3d/html-vivo-pagina.png'))
    bsdf = tree.nodes['Principled BSDF']
    bsdf.inputs['Emission Strength'].default_value = 1.0
    bsdf.inputs['Specular IOR Level'].default_value = 0
    tree.links.new(photo.outputs['Color'], bsdf.inputs['Emission Color'])
    # O vidro só reflete, como no navegador.
    GLASS.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.07
    before = set(bpy.data.objects)
    # O importador reaproveita este grupo pelo nome e espera todas as entradas do glTF, não só a oclusão.
    bpy.data.node_groups['glTF Material Output'].name = 'oclusao-computador'
    bpy.ops.import_scene.gltf(filepath=os.path.join(L.ROOT, 'apps/lab/media/caneca.glb'))
    pivot = L.new_object('caneca', None)
    for obj in set(bpy.data.objects) - before - {pivot}:
        if obj.parent is None:
            obj.parent = pivot
    x, z, turn = B['caneca']
    pivot.location, pivot.rotation_euler = L.three(x, 0.4828, z), (0, 0, math.radians(turn))
    c = B['camera']
    az, el, dist = math.radians(c['giro']), math.radians(c['inclinacao']), c['distancia']
    t = L.three(*c['alvo'])
    eye = L.three(math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)) * dist
    L.camera(t + eye, t, c['abertura'])
    L.studio_light(0.85, [('chave', (-4, 7.5, 5.5), (0, 0, 0), 2.3, '#fff4e0'),
                          ('recorte', (4, 4, -5), (0, 0, 0), 1.3, '#ffe7a3')])
    # Tampo redondo que some no fundo do palco, como na cena.
    desk = L.material('tampo', '#28241f', 0.42)
    disc = L.cyl(7.4, 0.02, (0, -0.6, -0.012), desk, verts=96)
    nodes, links = desk.node_tree.nodes, desk.node_tree.links
    where = nodes.new('ShaderNodeNewGeometry')
    offset = nodes.new('ShaderNodeVectorMath')
    offset.operation = 'DISTANCE'
    offset.inputs[1].default_value = (0, -0.6, 0)
    fade = nodes.new('ShaderNodeMapRange')
    fade.interpolation_type = 'SMOOTHSTEP'
    for name, value in (('From Min', 3.4), ('From Max', 7.2), ('To Min', 1), ('To Max', 0)):
        fade.inputs[name].default_value = value
    links.new(where.outputs['Position'], offset.inputs[0])
    links.new(offset.outputs['Value'], fade.inputs['Value'])
    links.new(fade.outputs['Result'], nodes['Principled BSDF'].inputs['Alpha'])
    bpy.context.scene.render.film_transparent = True
    bpy.context.scene.render.image_settings.color_mode = 'RGBA'
    L.render(PREVIEW, 24 if DRAFT else 96, 1280, 720)
