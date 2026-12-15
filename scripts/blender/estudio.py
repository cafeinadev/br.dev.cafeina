"""
Estúdio virtual Cafeína Dev (2.9 / #74): seis objetos sobre pedestais, cada um ligado a um
projeto do portfólio. Os nós do glTF se chamam obj-<id> e o visualizador projeta um botão
HTML sobre cada um (Tab, foco visível e nome anunciado).

Uso (chamado por npm run model:build, depois do caneca.py):
  python scripts/blender/estudio.py <caneca-bruta.glb> <saida.glb> <poster.png>
"""
import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import math
import os
import sys

from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
CANECA, OUT_GLB, OUT_POSTER = (os.path.abspath(a) for a in argv[:3])

# Ordem da esquerda para a direita; ids iguais aos da lista HTML em /lab/spatial/#studio-3d.
OBJECTS = ['casa', 'bandeja', 'engrenagem', 'luz', 'sacola', 'caneca']
ARC_RADIUS = 1.75
ARC_SPAN = math.radians(100)


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, metallic=0.0, emission=None):
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission:
        bsdf.inputs['Emission Color'].default_value = hex_color(emission)
        bsdf.inputs['Emission Strength'].default_value = 4.0
    return mat


def active():
    return bpy.context.active_object


def finish(obj, mat, smooth=True):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        bpy.ops.object.shade_smooth()
    return obj


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    # Aplica rotação e escala antes de juntar: o objeto final começa sem transformação.
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.ops.object.join()
    obj = active()
    obj.name = name
    return obj


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

M = {
    'chao': material('chao', '#1d1e1b', 0.55),
    'fundo': material('fundo', '#24251f', 0.8),
    'pedestal': material('pedestal', '#333530', 0.35),
    'amarelo': material('amarelo', '#fdda0d', 0.32, 0.1),
    'grafite': material('grafite', '#3d3f39', 0.4, 0.2),
    'metal': material('metal', '#c9c6bd', 0.25, 1.0),
    'branco': material('branco', '#efece4', 0.5),
    'telha': material('telha', '#d2795e', 0.6),
    'vidro': material('lampada', '#fff4e0', 0.1, emission='#ffd27a'),
}

# Chão e fundo infinito (ciclorama).
bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=3.2, depth=0.06, location=(0, 0.4, -0.03))
finish(active(), M['chao'])
bpy.ops.mesh.primitive_cylinder_add(
    vertices=96, radius=3.4, depth=2.6, end_fill_type='NOTHING', location=(0, 0.4, 1.3)
)
wall = active()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='DESELECT')
bpy.ops.object.mode_set(mode='OBJECT')
for v in wall.data.vertices:
    v.select = v.co.y < -0.5  # abre a frente do cilindro
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.delete(type='VERT')
bpy.ops.object.mode_set(mode='OBJECT')
finish(wall, M['fundo'])
wall.modifiers.new('espessura', 'SOLIDIFY').thickness = 0.02


def casa():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.13), scale=(0.26, 0.2, 0.26))
    base = finish(active(), M['branco'], smooth=False)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.24, depth=0.16, location=(0, 0, 0.34), rotation=(0, 0, math.pi / 4))
    roof = active()
    roof.scale = (1.15, 0.85, 1)
    finish(roof, M['telha'], smooth=False)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.101, 0.07), scale=(0.06, 0.01, 0.12))
    door = finish(active(), M['grafite'], smooth=False)
    return [base, roof, door]


def bandeja():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.02), scale=(0.42, 0.3, 0.03))
    tray = active()
    tray.modifiers.new('borda', 'BEVEL').width = 0.01
    finish(tray, M['amarelo'], smooth=False)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.11, depth=0.025, location=(-0.07, 0, 0.05))
    plate = finish(active(), M['branco'])
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.045, depth=0.1, location=(0.13, 0.05, 0.085))
    cup = finish(active(), M['branco'])
    return [tray, plate, cup]


def engrenagem():
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.18, depth=0.06, location=(0, 0, 0.22), rotation=(math.pi / 2, 0, 0))
    disc = finish(active(), M['metal'], smooth=False)  # tampa lisa: suavizar vira cúpula
    parts = [disc]
    for i in range(12):
        a = i / 12 * math.tau
        bpy.ops.mesh.primitive_cube_add(
            size=1, location=(math.cos(a) * 0.2, 0, 0.22 + math.sin(a) * 0.2), scale=(0.06, 0.06, 0.05), rotation=(0, -a, 0)
        )
        parts.append(finish(active(), M['metal'], smooth=False))
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.06, depth=0.08, location=(0, 0, 0.22), rotation=(math.pi / 2, 0, 0))
    parts.append(finish(active(), M['amarelo'], smooth=False))
    return parts


def luz():
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.1, depth=0.02, location=(0, 0, 0.01))
    foot = finish(active(), M['grafite'])
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.01, depth=0.42, location=(0, 0, 0.22))
    pole = finish(active(), M['metal'])
    bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=0.13, radius2=0.04, depth=0.14, location=(0, 0, 0.47), rotation=(math.radians(25), 0, 0))
    shade = finish(active(), M['amarelo'])
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.045, location=(0, -0.025, 0.42))
    bulb = finish(active(), M['vidro'])
    return [foot, pole, shade, bulb]


def sacola():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.17), scale=(0.28, 0.12, 0.34))
    bag = finish(active(), M['amarelo'], smooth=False)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.07, minor_radius=0.01, location=(0, 0, 0.34), rotation=(math.pi / 2, 0, 0))
    handle = finish(active(), M['grafite'])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.061, 0.18), scale=(0.1, 0.004, 0.1))
    tag = finish(active(), M['grafite'], smooth=False)
    return [bag, handle, tag]


def caneca():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=CANECA)
    imported = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    obj = imported[0]
    obj.scale = (0.42, 0.42, 0.42)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    zmin = min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
    for v in obj.data.vertices:
        v.co.z -= zmin
    return [obj]


BUILDERS = {'casa': casa, 'bandeja': bandeja, 'engrenagem': engrenagem, 'luz': luz, 'sacola': sacola, 'caneca': caneca}

for i, oid in enumerate(OBJECTS):
    a = -ARC_SPAN / 2 + ARC_SPAN * i / (len(OBJECTS) - 1)
    pos = Vector((math.sin(a) * ARC_RADIUS, math.cos(a) * ARC_RADIUS - ARC_RADIUS + 0.9, 0))
    height = 0.34 if i % 2 else 0.24
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.24, depth=height, location=(pos.x, pos.y, height / 2))
    pedestal = finish(active(), M['pedestal'])
    pedestal.modifiers.new('chanfro', 'BEVEL').width = 0.012
    pedestal.name = f'pedestal-{oid}'
    parts = BUILDERS[oid]()
    obj = join(parts, f'obj-{oid}')
    obj.scale = (1.35, 1.35, 1.35)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.location = (pos.x, pos.y, height)
    obj.rotation_euler = (0, 0, -a * 0.6)

for obj in list(scene.objects):
    if obj.type == 'MESH' and obj.modifiers:
        bpy.context.view_layer.objects.active = obj
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=False, export_animations=False,
)
print(f'GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} B)')

world = bpy.data.worlds.new('estudio')
world.node_tree.nodes['Background'].inputs['Color'].default_value = hex_color('#141513')
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.5
scene.world = world


def light(name, energy, loc, size, color='#ffffff'):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.size = size
    data.color = hex_color(color)[:3]
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    obj.rotation_euler = (Vector((0, 0.6, 0.3)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(obj)


light('chave', 900, (-2.2, -2.4, 3.0), 2.5, '#fff4e0')
light('recorte', 500, (2.6, 2.4, 2.4), 2.0, '#fdda0d')
light('preenchimento', 180, (2.4, -2.8, 1.0), 3.0)

cam_data = bpy.data.cameras.new('camera')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = math.radians(32)
cam = bpy.data.objects.new('camera', cam_data)
scene.collection.objects.link(cam)
cam.location = (0, -4.3, 2.0)  # mesmo enquadramento inicial do Three.js (studio-3d-scene.ts)
cam.rotation_euler = (Vector((0, 0.45, 0.42)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.filepath = OUT_POSTER
scene.view_settings.view_transform = 'AgX'
bpy.ops.render.render(write_still=True)
print(f'Pôster: {OUT_POSTER}')
