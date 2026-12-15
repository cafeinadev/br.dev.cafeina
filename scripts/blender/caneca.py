"""
Caneca Cafeína Dev (2.9 / #71): modelo do produto 3D do Creative Lab, gerado no Blender.

Uso (Blender 4.2+ ou o módulo bpy do PyPI):
  blender -b -P scripts/blender/caneca.py -- <saida.glb> [<poster.png>] [--storyboard <pasta>]
  python scripts/blender/caneca.py <saida.glb> [<poster.png>] [--storyboard <pasta>]

Com --storyboard, renderiza um quadro por cena da narrativa de rolagem (#73) a partir de
src/design-system/lab/scroll-narrative-shots.json, com a mesma câmera do Three.js.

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

mat_body = material('corpo', '#333530', 0.42, clearcoat=0.35)
mat_emblem = material('emblema', '#fdda0d', 0.32, metallic=0.15, clearcoat=0.5)
mat_coffee = material('cafe', '#2b1a10', 0.12)

# Corpo: perfil (raio, altura) girado 360° em torno de Z.
profile = [
    (0.0, 0.0), (0.36, 0.0), (0.395, 0.012), (0.405, 0.04), (0.425, 0.5),
    (0.43, 0.9), (0.428, 0.95), (0.415, 0.965), (0.4, 0.955), (0.392, 0.9),
    (0.375, 0.12), (0.34, 0.085), (0.0, 0.085),
]
mesh = bpy.data.meshes.new('corpo')
mesh.from_pydata([(r, 0.0, z) for r, z in profile], [(i, i + 1) for i in range(len(profile) - 1)], [])
body = bpy.data.objects.new('Caneca', mesh)
scene.collection.objects.link(body)
screw = body.modifiers.new('torno', 'SCREW')
screw.steps = 64
screw.render_steps = 64
screw.use_merge_vertices = True
screw.use_smooth_shade = True
apply_all(body)
body.data.materials.append(mat_body)

# Alça: toro achatado, metade enterrada na parede.
bpy.ops.mesh.primitive_torus_add(
    major_radius=0.2, minor_radius=0.042, major_segments=40, minor_segments=14,
    location=(0.44, 0.0, 0.5), rotation=(math.pi / 2, 0.0, 0.0),
)
handle = bpy.context.active_object
handle.name = 'Alca'
handle.scale = (0.85, 1.0, 1.15)
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
bm = bmesh.new()
bm.from_mesh(handle.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (v.co + handle.location).xy.length < 0.36], context='VERTS')
bm.to_mesh(handle.data)
bm.free()
bpy.ops.object.shade_smooth()
handle.data.materials.append(mat_body)

# Café: disco logo abaixo da borda.
bpy.ops.mesh.primitive_circle_add(vertices=64, radius=0.388, fill_type='NGON', location=(0, 0, 0.82))
coffee = bpy.context.active_object
coffee.name = 'Cafe'
coffee.data.materials.append(mat_coffee)

# Emblema: símbolo oficial importado do SVG.
before = set(bpy.data.objects)
bpy.ops.import_curve.svg(filepath=os.path.join(ROOT, 'public/brand/logos/simbolo-amarelo.svg'))
curves = [o for o in bpy.data.objects if o not in before and o.type == 'CURVE']
for curve in curves:
    curve.data.extrude = 0.00012
    curve.data.bevel_depth = 0.00002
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
xs = [v.co.x for v in bm.verts]
ys = [v.co.y for v in bm.verts]
zs = [v.co.z for v in bm.verts]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
zmin, zmax = min(zs), max(zs)
scale = EMBLEM_W / (max(xs) - min(xs))
# Fatias verticais para a curvatura não cortar a parede.
geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
x = min(xs)
while x < max(xs):
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    x += 0.024 / scale
for v in bm.verts:
    u = (v.co.x - cx) * scale  # largura ao longo da parede
    h = (v.co.y - cy) * scale + EMBLEM_Z  # altura
    depth = 0.002 + (v.co.z - zmin) / max(zmax - zmin, 1e-9) * 0.014  # relevo
    theta = u / R_OUT
    r = R_OUT - 0.004 + depth
    v.co = Vector((r * math.sin(theta), -r * math.cos(theta), h))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
bm.to_mesh(emblem.data)
bm.free()
emblem.data.materials.clear()
emblem.data.materials.append(mat_emblem)
bpy.ops.object.shade_flat()

# Tudo junto: um nó, três materiais.
bpy.ops.object.select_all(action='DESELECT')
for obj in (body, handle, coffee, emblem):
    obj.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
caneca = bpy.context.active_object
bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
caneca.location = (0, 0, 0)

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=False, export_animations=False,
)
print(f'GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} B, {len(caneca.data.vertices)} vértices, {len(caneca.data.polygons)} faces)')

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

    light('chave', 'AREA', 260, (-1.6, -2.0, 1.9), 1.6, '#fff4e0')
    light('recorte', 'AREA', 160, (1.9, 1.2, 1.4), 1.0, '#fdda0d')
    light('preenchimento', 'AREA', 60, (1.6, -2.2, 0.2), 2.0)

    cam_data = bpy.data.cameras.new('camera')
    cam_data.lens = 42
    cam = bpy.data.objects.new('camera', cam_data)
    cam.location = (-1.05, -3.0, 1.15)
    cam.rotation_euler = (Vector((0.06, 0, -0.02)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam

    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.filepath = OUT_POSTER
    scene.view_settings.view_transform = 'AgX'
    bpy.ops.render.render(write_still=True)
    print(f'Pôster: {OUT_POSTER}')

if OUT_POSTER and STORYBOARD:
    import json

    shots = json.load(open(os.path.join(ROOT, 'src/design-system/lab/scroll-narrative-shots.json')))
    finishes = {
        'grafite': ('#333530', 0.42, '#fdda0d'),
        'amarelo': ('#fdda0d', 0.34, '#333530'),
        'branco': ('#efece4', 0.5, '#fdda0d'),
    }
    lights = {name: bpy.data.objects[name].data for name in ('chave', 'recorte', 'preenchimento')}
    base = {name: data.energy for name, data in lights.items()}
    dims = caneca.dimensions
    base_distance = max(dims) * 2.6
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = math.radians(32)  # mesma abertura vertical da PerspectiveCamera
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.cycles.samples = 48
    os.makedirs(STORYBOARD, exist_ok=True)
    for shot in shots['shots']:
        az, el = math.radians(shot['azimuth']), math.radians(shot['elevation'])
        d = base_distance / shot['zoom']
        # Three.js (Y para cima, emblema em +Z) → Blender (Z para cima, emblema em -Y).
        target = Vector((shot['panX'], 0, 0))
        cam.location = target + Vector((math.sin(az) * math.cos(el) * d, -math.cos(az) * math.cos(el) * d, math.sin(el) * d))
        cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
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
