"""
Caneca Cafeína Dev (2.9 / #71): modelo do produto 3D do Creative Lab, gerado no Blender.

Uso (Blender 4.2+ ou o módulo bpy do PyPI):
  blender -b -P scripts/blender/caneca.py -- <saida.glb> [<poster.png>] [--storyboard <pasta>]
  python scripts/blender/caneca.py <saida.glb> [<poster.png>] [--storyboard <pasta>]

Com --storyboard, renderiza um quadro por cena da narrativa de rolagem (#73) a partir de
apps/lab/scroll-narrative-shots.json, com a mesma câmera do Three.js.

O corpo é um torno (Screw) de um perfil, a alça é um toro achatado e o emblema é o
public/brand/logos/simbolo-amarelo.svg importado, extrudado e curvado sobre a parede.
Materiais com nome fixo (corpo, emblema, cafe) para o visualizador trocar acabamentos.
Depois do export, `npm run model:build` comprime o GLB com meshopt (gltfpack).
"""
import math
import os
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_prep  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
STORYBOARD = None
if '--storyboard' in argv:
    i = argv.index('--storyboard')
    STORYBOARD = os.path.abspath(argv[i + 1])
    argv = argv[:i] + argv[i + 2 :]
OUT_GLB = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'inputs', 'caneca.glb')
OUT_POSTER = os.path.abspath(argv[1]) if len(argv) > 1 else None

R_OUT = 0.43  # raio externo da parede na altura do emblema
EMBLEM_W = 0.36
EMBLEM_Z = 0.5


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, metallic=0.0, clearcoat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if clearcoat:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
    return mat


def apply_all(obj):
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

mat_body = material('corpo', '#333530', 0.38, clearcoat=0.6)
mat_emblem = material('emblema', '#fdda0d', 0.28, metallic=0.1, clearcoat=0.8)
mat_coffee = material('cafe', '#21120a', 0.3)


def rounded(points, steps=6):
    """Polilinha (x, y, raio do canto) com cantos arredondados em arcos tangentes."""
    out = [points[0][:2]]
    for i in range(1, len(points) - 1):
        p0, p1, p2 = (Vector(points[j][:2]) for j in (i - 1, i, i + 1))
        radius = points[i][2]
        a, b = (p0 - p1), (p2 - p1)
        if radius <= 0 or a.length < 1e-9 or b.length < 1e-9:
            out.append(tuple(p1))
            continue
        a.normalize()
        b.normalize()
        half = a.angle(b) / 2
        if half < 1e-4 or half > math.pi / 2 - 1e-4:
            out.append(tuple(p1))
            continue
        cut = min(radius / math.tan(half), (Vector(points[i - 1][:2]) - p1).length * 0.49,
                  (Vector(points[i + 1][:2]) - p1).length * 0.49)
        radius = cut * math.tan(half)
        start, end = p1 + a * cut, p1 + b * cut
        bis = (a + b).normalized()
        center = p1 + bis * (radius / math.sin(half))
        a0 = math.atan2(start.y - center.y, start.x - center.x)
        a1 = math.atan2(end.y - center.y, end.x - center.x)
        delta = (a1 - a0 + math.pi) % math.tau - math.pi
        for k in range(steps + 1):
            t = a0 + delta * k / steps
            out.append((center.x + math.cos(t) * radius, center.y + math.sin(t) * radius))
    out.append(points[-1][:2])
    return out


# Corpo: perfil de cerâmica (raio, altura, raio do canto) girado 360° em torno de Z.
# Fundo côncavo com anel de apoio, parede levemente aberta, borda arredondada de 4 mm e
# fundo interno com concordância. Parede de ~3 cm na escala do modelo.
outer = rounded([
    (0.0, 0.014, 0),
    (0.30, 0.014, 0.02),     # fundo côncavo
    (0.335, 0.0, 0.012),     # anel de apoio
    (0.372, 0.0, 0.012),
    (0.398, 0.05, 0.05),     # calcanhar
    (0.418, 0.5, 0.4),
    (0.432, 0.948, 0.0),     # parede externa até a borda
    (0.432, 0.95, 0.0),
], steps=8)
lip = [(0.432 - 0.0155 + math.cos(t) * 0.0155, 0.95 + math.sin(t) * 0.0155)
       for t in (math.pi * k / 10 for k in range(11))]
inner = rounded([(0.401, 0.95, 0), (0.397, 0.85, 0.1), (0.384, 0.2, 0.0), (0.372, 0.13, 0.06),
                 (0.33, 0.098, 0.05), (0.0, 0.098, 0)], steps=8)
profile = outer + lip[1:] + inner[1:]
mesh = bpy.data.meshes.new('corpo')
mesh.from_pydata([(r, 0.0, z) for r, z in profile], [(i, i + 1) for i in range(len(profile) - 1)], [])
body = bpy.data.objects.new('Caneca', mesh)
scene.collection.objects.link(body)
screw = body.modifiers.new('torno', 'SCREW')
screw.steps = 96
screw.render_steps = 96
screw.use_merge_vertices = True
screw.use_smooth_shade = True
apply_all(body)
body.data.materials.append(mat_body)

# Alça em D: curva Bézier no plano XZ com seção oval (mais larga que espessa) e pontas que
# alargam e entram na parede, como a concordância de uma alça colada à mão.
handle_curve = bpy.data.curves.new('alca', 'CURVE')
handle_curve.dimensions = '3D'
handle_curve.resolution_u = 10
spline = handle_curve.splines.new('BEZIER')
pts = [  # (x, z, raio da seção); as pontas param dentro da espessura da parede
    (0.412, 0.8, 1.7),
    (0.5, 0.79, 1.08),
    (0.638, 0.62, 1.0),
    (0.615, 0.36, 1.0),
    (0.5, 0.25, 1.1),
    (0.396, 0.215, 1.75),
]
spline.bezier_points.add(len(pts) - 1)
for bp, (x, z, radius) in zip(spline.bezier_points, pts):
    bp.co = (x, 0.0, z)
    bp.handle_left_type = bp.handle_right_type = 'AUTO'
    bp.radius = radius
section = bpy.data.curves.new('secao', 'CURVE')
section.dimensions = '2D'
section.resolution_u = 5
ring = section.splines.new('BEZIER')
ring.bezier_points.add(3)
for bp, (x, y) in zip(ring.bezier_points, ((0.024, 0), (0, 0.04), (-0.024, 0), (0, -0.04))):
    bp.co = (x, y, 0)
    bp.handle_left_type = bp.handle_right_type = 'AUTO'
ring.use_cyclic_u = True
section_obj = bpy.data.objects.new('Secao', section)
scene.collection.objects.link(section_obj)
handle_curve.bevel_mode = 'OBJECT'
handle_curve.bevel_object = section_obj
handle_curve.use_fill_caps = True
handle = bpy.data.objects.new('Alca', handle_curve)
scene.collection.objects.link(handle)
bpy.ops.object.select_all(action='DESELECT')
handle.select_set(True)
bpy.context.view_layer.objects.active = handle
bpy.ops.object.convert(target='MESH')
handle = bpy.context.active_object
bpy.data.objects.remove(section_obj)
bpy.ops.object.shade_smooth()
handle.data.materials.append(mat_body)

# Café: superfície com menisco que sobe junto da parede interna.
bm = bmesh.new()
RINGS, SEG = 6, 96
bm.verts.new((0, 0, 0.0))
for ring_i in range(1, RINGS + 1):
    t = ring_i / RINGS
    r = 0.3955 * t
    z = 0.006 * t ** 8
    for k in range(SEG):
        a = k / SEG * math.tau
        bm.verts.new((r * math.cos(a), r * math.sin(a), z))
bm.verts.ensure_lookup_table()
for k in range(SEG):
    bm.faces.new((bm.verts[0], bm.verts[1 + k], bm.verts[1 + (k + 1) % SEG]))
for ring_i in range(1, RINGS):
    o0, o1 = 1 + (ring_i - 1) * SEG, 1 + ring_i * SEG
    for k in range(SEG):
        k1 = (k + 1) % SEG
        bm.faces.new((bm.verts[o0 + k], bm.verts[o1 + k], bm.verts[o1 + k1], bm.verts[o0 + k1]))
coffee_mesh = bpy.data.meshes.new('cafe')
bm.to_mesh(coffee_mesh)
bm.free()
coffee = bpy.data.objects.new('Cafe', coffee_mesh)
coffee.location = (0, 0, 0.84)
scene.collection.objects.link(coffee)
for poly in coffee.data.polygons:
    poly.use_smooth = True
coffee.data.materials.append(mat_coffee)

# Emblema: símbolo oficial importado do SVG, extrudado com chanfro e curvado sobre a parede.
EMBLEM_RELIEF = 0.005  # altura da face sobre a parede (sem o chanfro)
EMBLEM_CHAMFER = 0.003
before = set(bpy.data.objects)
bpy.ops.import_curve.svg(filepath=os.path.join(ROOT, 'public/brand/logos/simbolo-amarelo.svg'))
curves = [o for o in bpy.data.objects if o not in before and o.type == 'CURVE']
svg_scale = EMBLEM_W / max(
    max(p.co.x for c in curves for s in c.data.splines for p in s.bezier_points)
    - min(p.co.x for c in curves for s in c.data.splines for p in s.bezier_points), 1e-9)
for curve in curves:
    curve.data.extrude = (EMBLEM_RELIEF - EMBLEM_CHAMFER) / 2 / svg_scale
    curve.data.bevel_mode = 'ROUND'
    curve.data.bevel_depth = EMBLEM_CHAMFER / svg_scale
    curve.data.bevel_resolution = 1
    curve.data.offset = -EMBLEM_CHAMFER / svg_scale * 0.9  # o chanfro não engorda o contorno
    curve.data.resolution_u = 3
bpy.ops.object.select_all(action='DESELECT')
for curve in curves:
    curve.select_set(True)
bpy.context.view_layer.objects.active = curves[0]
bpy.ops.object.convert(target='MESH')
bpy.ops.object.join()
emblem = bpy.context.active_object
emblem.name = 'Emblema'
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bm = bmesh.new()
bm.from_mesh(emblem.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-7)
xs = [v.co.x for v in bm.verts]
ys = [v.co.y for v in bm.verts]
zs = [v.co.z for v in bm.verts]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
zmin = min(zs)
scale = EMBLEM_W / (max(xs) - min(xs))
# Fatias verticais para a curvatura não cortar a parede.
geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
x = min(xs)
while x < max(xs):
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    x += 0.022 / scale
# Parede externa na altura do emblema (perfil interpolado).
wall = [(z, r) for r, z in outer if 0.1 < z < 0.95]


def wall_radius(h):
    for (z0, r0), (z1, r1) in zip(wall, wall[1:]):
        if z0 <= h <= z1:
            return r0 + (r1 - r0) * (h - z0) / max(z1 - z0, 1e-9)
    return R_OUT


for v in bm.verts:
    u = (v.co.x - cx) * scale  # largura ao longo da parede
    h = (v.co.y - cy) * scale + EMBLEM_Z  # altura
    base = wall_radius(h)
    depth = (v.co.z - zmin) * scale - 0.002  # a base entra 2 mm na parede
    theta = u / base
    r = base + depth
    v.co = Vector((r * math.sin(theta), -r * math.cos(theta), h))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(emblem.data)
bm.free()
emblem.data.materials.clear()
emblem.data.materials.append(mat_emblem)
# Face e chanfro lisos, com quina viva entre eles (normais divididas a 35°).
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))

# Tudo junto: um nó, três materiais.
bpy.ops.object.select_all(action='DESELECT')
for obj in (body, handle, coffee, emblem):
    obj.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
caneca = bpy.context.active_object
bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
caneca.location = (0, 0, 0)

# Web: some com as faces que ninguém vê (web_prep.py).
CULLED = web_prep.cull_hidden([caneca])
print(f'Web: {CULLED} faces escondidas removidas')

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=False, export_animations=False,
)
print(f'GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} B, {len(caneca.data.vertices)} vértices, {len(caneca.data.polygons)} faces)')

POSTER_VIEW = (-18, 16)  # azimute e inclinação iniciais do visualizador (product-3d-scene.ts)
POSTER_FRAMING = 2.5  # FRAMING de apps/lab/product-3d.ts
dims = caneca.dimensions


def three_to_blender(x, y, z):
    """Three.js (Y para cima, emblema em +Z) → Blender (Z para cima, emblema em -Y)."""
    return Vector((x, -z, y))


def orbit(azimuth, elevation, distance, pan_x=0.0):
    az, el = math.radians(azimuth), math.radians(elevation)
    target = Vector((pan_x, 0, 0))
    cam.location = target + three_to_blender(
        math.sin(az) * math.cos(el) * distance, math.sin(el) * distance, math.cos(az) * math.cos(el) * distance
    )
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()


if OUT_POSTER:
    world = bpy.data.worlds.new('estudio')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = hex_color('#141513')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.6
    scene.world = world

    def light(name, kind, energy, loc, size=1.0, color='#ffffff'):
        data = bpy.data.lights.new(name, kind)
        data.energy = energy
        data.color = hex_color(color)[:3]
        if kind == 'AREA':
            data.size = size
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        obj.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(obj)

    # Mesmas direções das luzes do Three.js (chave, recorte e preenchimento).
    light('chave', 'AREA', 300, three_to_blender(-1.6, 3, 1.8), 1.8, '#fff4e0')
    light('recorte', 'AREA', 260, three_to_blender(2, 1.6, -2), 1.2, '#ffe7a3')
    light('preenchimento', 'AREA', 70, three_to_blender(2.4, 0.6, 1.6), 2.0, '#dfe6ff')

    # Chão que só recebe sombra; o pôster sai com fundo transparente sobre o gradiente do palco.
    bpy.ops.mesh.primitive_plane_add(size=8, location=(0, 0, -dims.z / 2))
    floor = bpy.context.active_object
    floor.is_shadow_catcher = True
    scene.render.film_transparent = True

    cam_data = bpy.data.cameras.new('camera')
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = math.radians(32)  # mesma abertura vertical da PerspectiveCamera
    cam = bpy.data.objects.new('camera', cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    orbit(*POSTER_VIEW, max(dims) * POSTER_FRAMING)

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 48
    scene.cycles.seed = 0  # semente fixa registrada no manifesto de procedência (#120)
    scene.cycles.use_animated_seed = False
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = OUT_POSTER
    # Mesmo tone mapping do renderer (NeutralToneMapping = Khronos PBR Neutral).
    scene.view_settings.view_transform = 'Khronos PBR Neutral'
    bpy.ops.render.render(write_still=True)
    print(f'Pôster: {OUT_POSTER}')

if OUT_POSTER and STORYBOARD:
    import json

    shots = json.load(open(os.path.join(ROOT, 'apps/lab/scroll-narrative-shots.json')))
    finishes = {
        'grafite': ('#333530', 0.42, '#fdda0d'),
        'amarelo': ('#fdda0d', 0.34, '#333530'),
        'branco': ('#efece4', 0.5, '#fdda0d'),
    }
    lights = {name: bpy.data.objects[name].data for name in ('chave', 'recorte', 'preenchimento')}
    base = {name: data.energy for name, data in lights.items()}
    base_distance = max(dims) * 2.6
    # Os quadros da narrativa são opacos, sobre o fundo do mundo, como antes.
    floor.hide_render = True
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.cycles.samples = 48
    os.makedirs(STORYBOARD, exist_ok=True)
    for shot in shots['shots']:
        orbit(shot['azimuth'], shot['elevation'], base_distance / shot['zoom'], shot['panX'])
        lights['chave'].energy = base['chave'] * shot['key']
        lights['preenchimento'].energy = base['preenchimento'] * shot['key']
        lights['recorte'].energy = base['recorte'] * shot['rim']
        body, rough, emblem_color = finishes[shot['finish']]
        nodes = (mat_body.node_tree.nodes['Principled BSDF'], mat_emblem.node_tree.nodes['Principled BSDF'])
        nodes[0].inputs['Base Color'].default_value = hex_color(body)
        nodes[0].inputs['Roughness'].default_value = rough
        nodes[1].inputs['Base Color'].default_value = hex_color(emblem_color)
        wire = None
        if shot['wire']:
            # Faces degeneradas do preenchimento do SVG viram espinhos no modificador Wireframe.
            bm = bmesh.new()
            bm.from_mesh(caneca.data)
            bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4)
            bm.to_mesh(caneca.data)
            bm.free()
            wire = caneca.modifiers.new('malha', 'WIREFRAME')
            wire.thickness = 0.003
            wire.use_even_offset = False  # sem espinhos nos ângulos agudos do emblema
        scene.render.filepath = os.path.join(STORYBOARD, f"narrativa-{shot['id']}.png")
        bpy.ops.render.render(write_still=True)
        if wire:
            caneca.modifiers.remove(wire)
        print(f"Quadro: {scene.render.filepath}")
