"""
Estúdio virtual Cafeína Dev (2.9 / #74): seis objetos sobre plintos hexagonais, cada um
ligado a um projeto do portfólio. Os nós do glTF se chamam obj-<id> (o objeto) e anel-<id>
(o filete amarelo do plinto, aceso no destaque); o visualizador projeta um botão HTML sobre
cada objeto (Tab, foco visível e nome anunciado).

Uso (chamado por npm run model:build, depois do caneca.py):
  python scripts/blender/estudio.py <caneca-bruta.glb> <saida.glb> <poster.png>

Todos os objetos seguem a mesma linguagem: volumes simples com quinas chanfradas, branco
cerâmico, grafite e o amarelo da marca como acento. Cada objeto é normalizado para a mesma
altura visual e tem a origem no centro da base, então pousa exatamente sobre o plinto.
"""
import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import math
import os
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_prep  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
CANECA, OUT_GLB, OUT_POSTER = (os.path.abspath(a) for a in argv[:3])

# Ordem da esquerda para a direita; ids iguais aos da lista HTML em /lab/spatial/#studio-3d.
OBJECTS = ['casa', 'bandeja', 'engrenagem', 'luz', 'sacola', 'caneca']
ARC_RADIUS = 1.75
ARC_SPAN = math.radians(100)
PLINTH_RADIUS = 0.27
OBJECT_SIZE = 0.5  # maior lado de cada objeto, para todos lerem na mesma escala


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, metallic=0.0, emission=None, strength=4.0):
    mat = bpy.data.materials.new(name)
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emission:
        bsdf.inputs['Emission Color'].default_value = hex_color(emission)
        bsdf.inputs['Emission Strength'].default_value = strength
    return mat


def active():
    return bpy.context.active_object


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def finish(obj, mat, smooth=True, bevel=0.0, segments=2):
    """Material, sombreamento e (opcional) chanfro aplicado: quinas que pegam luz."""
    select_only(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        mod = obj.modifiers.new('chanfro', 'BEVEL')
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    if smooth:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    else:
        bpy.ops.object.shade_flat()
    return obj


def join(objects, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    obj = active()
    obj.name = name
    return obj


def ground(obj, size=OBJECT_SIZE):
    """Normaliza a escala e põe a origem no centro da base (o objeto pousa em z = 0)."""
    vs = [v.co for v in obj.data.vertices]
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    k = size / max(hi - lo)
    shift = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    obj.data.transform(Matrix.Scale(k, 4) @ Matrix.Translation(-shift))
    obj.location = (0, 0, 0)
    return obj


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

M = {
    'chao': material('chao', '#1b1c19', 0.6),
    'fundo': material('fundo', '#22231f', 0.85),
    'plinto': material('plinto', '#2b2d28', 0.72),
    'anel': material('anel', '#6e6214', 0.5, emission='#fdda0d', strength=0.0),  # ouro apagado; acende no destaque
    'amarelo': material('amarelo', '#fdda0d', 0.35),
    'grafite': material('grafite', '#33352f', 0.45),
    'metal': material('metal', '#c9c6bd', 0.28, 1.0),
    'branco': material('branco', '#efece4', 0.5),
    'vidro': material('lampada', '#fff4e0', 0.1, emission='#ffd27a', strength=6.0),
}

# Ciclorama: chão amplo e uma parede que nasce do chão numa curva (sem quina nem vão).
bpy.ops.mesh.primitive_circle_add(vertices=96, radius=5.6, fill_type='TRIFAN', location=(0, 0.4, 0))
finish(active(), M['chao'])
active().name = 'chao'
COVE_START, COVE_R, WALL_H = 3.6, 1.0, 3.2
cove = [(COVE_START - 0.02, -0.002)]
cove += [
    (COVE_START + math.sin(t) * COVE_R, COVE_R - math.cos(t) * COVE_R)
    for t in (math.pi / 2 * k / 12 for k in range(13))
]
cove.append((COVE_START + COVE_R, WALL_H))
mesh = bpy.data.meshes.new('ciclorama')
mesh.from_pydata([(r, 0, z) for r, z in cove], [(i, i + 1) for i in range(len(cove) - 1)], [])
wall = bpy.data.objects.new('ciclorama', mesh)
scene.collection.objects.link(wall)
wall.location = (0, 0.4, 0)
wall.rotation_euler = (0, 0, math.radians(-40))  # o arco de 260° fica atrás, aberto para a câmera
screw = wall.modifiers.new('torno', 'SCREW')
screw.angle = math.radians(260)
screw.steps = 72
screw.render_steps = 72
screw.use_smooth_shade = True
select_only(wall)
bpy.ops.object.modifier_apply(modifier='torno')
finish(wall, M['fundo'])


def casa():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.16), scale=(0.34, 0.26, 0.32))
    base = finish(active(), M['branco'], bevel=0.006)
    # Telhado de duas águas: prisma triangular com beiral.
    bm = bmesh.new()
    w, d, h = 0.21, 0.16, 0.16
    pts = [(-w, -d, 0), (w, -d, 0), (0, -d, h), (-w, d, 0), (w, d, 0), (0, d, h)]
    v = [bm.verts.new(p) for p in pts]
    for f in ((0, 1, 2), (3, 5, 4), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)):
        bm.faces.new([v[i] for i in f])
    me = bpy.data.meshes.new('telhado')
    bm.to_mesh(me)
    bm.free()
    roof = bpy.data.objects.new('telhado', me)
    scene.collection.objects.link(roof)
    roof.location = (0, 0, 0.32)
    mod = roof.modifiers.new('espessura', 'SOLIDIFY')
    mod.thickness = 0.02
    select_only(roof)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    finish(roof, M['grafite'], smooth=False, bevel=0.004)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.07, -0.131, 0.09), scale=(0.07, 0.01, 0.17))
    door = finish(active(), M['amarelo'], smooth=False, bevel=0.003)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.07, -0.131, 0.19), scale=(0.09, 0.01, 0.08))
    window = finish(active(), M['grafite'], smooth=False, bevel=0.003)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.1, 0.03, 0.42), scale=(0.05, 0.05, 0.12))
    chimney = finish(active(), M['branco'], smooth=False, bevel=0.004)
    return [base, roof, door, window, chimney]


def bandeja():
    # Bandeja do RU com borda alta, prato, cumbuca e copo.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.03), scale=(0.5, 0.36, 0.06))
    tray = active()
    select_only(tray)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new()
    bm.from_mesh(tray.data)
    top = [f for f in bm.faces if f.normal.z > 0.9]
    inset = bmesh.ops.inset_region(bm, faces=top, thickness=0.02)
    bmesh.ops.translate(bm, verts=[v for f in top for v in f.verts], vec=(0, 0, -0.04))
    bm.to_mesh(tray.data)
    bm.free()
    del inset
    finish(tray, M['amarelo'], smooth=False, bevel=0.005)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.12, depth=0.02, location=(-0.09, 0, 0.03))
    plate = finish(active(), M['branco'], bevel=0.006)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.075, location=(-0.09, 0, 0.115))
    bowl = active()
    select_only(bowl)
    bm = bmesh.new()
    bm.from_mesh(bowl.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > 0.0001], context='VERTS')
    bm.to_mesh(bowl.data)
    bm.free()
    mod = bowl.modifiers.new('espessura', 'SOLIDIFY')
    mod.thickness = 0.008
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bowl.scale = (1, 1, 0.8)
    finish(bowl, M['grafite'])
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.045, depth=0.13, location=(0.14, 0.06, 0.085))
    cup = finish(active(), M['branco'], bevel=0.004)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.14, -0.08, 0.03), scale=(0.13, 0.07, 0.02))
    napkin = finish(active(), M['grafite'], smooth=False, bevel=0.004)
    return [tray, plate, bowl, cup, napkin]


def engrenagem():
    # Engrenagem de verdade (dentes trapezoidais, furo e cubo), em pé num suporte.
    teeth, r_root, r_tip, thick = 12, 0.17, 0.215, 0.06
    bm = bmesh.new()
    outline = []
    for i in range(teeth):
        a = i / teeth * math.tau
        step = math.tau / teeth
        for frac, r in ((0.0, r_root), (0.18, r_root), (0.3, r_tip), (0.7, r_tip), (0.82, r_root)):
            outline.append((math.cos(a + step * frac) * r, math.sin(a + step * frac) * r))
    front = [bm.verts.new((x, y, 0)) for x, y in outline]
    face = bm.faces.new(front)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, verts=[e for e in ext['geom'] if isinstance(e, bmesh.types.BMVert)], vec=(0, 0, thick))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('engrenagem')
    bm.to_mesh(me)
    bm.free()
    gear = bpy.data.objects.new('engrenagem', me)
    scene.collection.objects.link(gear)
    # Furo central por booleano.
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.075, depth=0.3, location=(0, 0, 0))
    hole = active()
    mod = gear.modifiers.new('furo', 'BOOLEAN')
    mod.object = hole
    mod.operation = 'DIFFERENCE'
    select_only(gear)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(hole)
    gear.rotation_euler = (math.pi / 2, 0, 0)
    gear.location = (0, thick / 2, 0.245)
    finish(gear, M['metal'], smooth=False, bevel=0.004)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.075, depth=0.09, location=(0, 0, 0.245), rotation=(math.pi / 2, 0, 0))
    hub = finish(active(), M['amarelo'], bevel=0.006)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.03, depth=0.11, location=(0, 0, 0.245), rotation=(math.pi / 2, 0, 0))
    axle = finish(active(), M['grafite'], bevel=0.004)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.02), scale=(0.3, 0.14, 0.04))
    stand = finish(active(), M['grafite'], smooth=False, bevel=0.008)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.075, 0.13), scale=(0.05, 0.04, 0.22))
    post = finish(active(), M['grafite'], smooth=False, bevel=0.006)
    return [gear, hub, axle, stand, post]


def luz():
    # Refletor de estúdio num tripé, apontado para a frente e um pouco para baixo.
    parts = []
    hub_z = 0.2
    for i in range(3):
        a = i / 3 * math.tau + math.pi / 2
        foot = Vector((math.cos(a) * 0.17, math.sin(a) * 0.17, 0.0))
        top = Vector((0, 0, hub_z))
        mid = (foot + top) / 2
        length = (top - foot).length
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.008, depth=length, location=mid)
        leg = active()
        leg.rotation_euler = (top - foot).to_track_quat('Z', 'Y').to_euler()
        parts.append(finish(leg, M['grafite']))
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.009, depth=0.2, location=(0, 0, hub_z + 0.1))
    parts.append(finish(active(), M['metal']))
    tilt = math.radians(-18)
    head = Vector((0, 0, hub_z + 0.22))
    # Lata do refletor: cilindro curto, aro amarelo e lente emissiva na frente (-Y).
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.085, depth=0.13, location=head, rotation=(math.pi / 2 + tilt, 0, 0))
    parts.append(finish(active(), M['grafite'], bevel=0.006))
    face = head + Vector((0, -0.066 * math.cos(tilt), 0.066 * math.sin(-tilt)))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.085, minor_radius=0.012, major_segments=40, minor_segments=8, location=face, rotation=(math.pi / 2 + tilt, 0, 0))
    parts.append(finish(active(), M['amarelo']))
    bpy.ops.mesh.primitive_circle_add(vertices=40, radius=0.078, fill_type='TRIFAN', location=face, rotation=(math.pi / 2 + tilt, 0, 0))
    parts.append(finish(active(), M['vidro']))
    # Abas (barn doors) em cima e embaixo.
    for sign in (1, -1):
        bpy.ops.mesh.primitive_cube_add(size=1, location=face + Vector((0, -0.03, sign * 0.1)), scale=(0.16, 0.06, 0.006), rotation=(tilt + sign * math.radians(25), 0, 0))
        parts.append(finish(active(), M['grafite'], smooth=False, bevel=0.002))
    bpy.ops.mesh.primitive_cube_add(size=1, location=head + Vector((0, 0, -0.01)), scale=(0.2, 0.012, 0.012))
    parts.append(finish(active(), M['metal'], smooth=False))
    return parts


def sacola():
    # Sacola de compras levemente afunilada, com fole lateral, alças e etiqueta.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0.17), scale=(0.3, 0.14, 0.34))
    bag = active()
    select_only(bag)
    bpy.ops.object.transform_apply(scale=True)
    for v in bag.data.vertices:
        if v.co.z < 0:
            v.co.x *= 0.92
    bm = bmesh.new()
    bm.from_mesh(bag.data)
    top = [f for f in bm.faces if f.normal.z > 0.9]
    bmesh.ops.delete(bm, geom=top, context='FACES_ONLY')
    bm.to_mesh(bag.data)
    bm.free()
    mod = bag.modifiers.new('espessura', 'SOLIDIFY')
    mod.thickness = 0.006
    bpy.ops.object.modifier_apply(modifier=mod.name)
    finish(bag, M['amarelo'], smooth=False, bevel=0.003)
    parts = [bag]
    for y in (-0.071, 0.071):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.065, minor_radius=0.009, major_segments=32, minor_segments=8, location=(0, y, 0.34), rotation=(math.pi / 2, 0, 0))
        handle = active()
        select_only(handle)
        bm = bmesh.new()
        bm.from_mesh(handle.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.012], context='VERTS')
        bm.to_mesh(handle.data)
        bm.free()
        parts.append(finish(handle, M['grafite']))
    # Etiqueta: hexágono do símbolo, achatado na frente da sacola.
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.06, depth=0.008, location=(0, -0.074, 0.17), rotation=(math.pi / 2, math.pi / 6, 0))
    parts.append(finish(active(), M['grafite'], smooth=False, bevel=0.002))
    return parts


def caneca():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=CANECA)
    imported = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    obj = imported[0]
    select_only(obj)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # A caneca aparece pequena no estúdio: um terço dos triângulos basta.
    mod = obj.modifiers.new('leve', 'DECIMATE')
    mod.ratio = 0.35
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return [obj]


def plinth(oid, pos, height):
    """Plinto hexagonal fosco (o hexágono do símbolo) com filete amarelo apagado no topo."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=PLINTH_RADIUS, depth=height, location=(pos.x, pos.y, height / 2))
    obj = finish(active(), M['plinto'], smooth=False, bevel=0.014, segments=3)
    obj.name = f'plinto-{oid}'
    bpy.ops.mesh.primitive_torus_add(
        major_radius=PLINTH_RADIUS - 0.035, minor_radius=0.006, major_segments=6, minor_segments=6,
        location=(pos.x, pos.y, height + 0.002), rotation=(0, 0, math.pi / 6),
    )
    ring = finish(active(), M['anel'], smooth=False)
    ring.name = f'anel-{oid}'
    return obj, ring


BUILDERS = {'casa': casa, 'bandeja': bandeja, 'engrenagem': engrenagem, 'luz': luz, 'sacola': sacola, 'caneca': caneca}
SIZES = {'bandeja': 0.54, 'luz': 0.54, 'caneca': 0.42}  # a bandeja é larga e baixa; a caneca, compacta

for i, oid in enumerate(OBJECTS):
    a = -ARC_SPAN / 2 + ARC_SPAN * i / (len(OBJECTS) - 1)
    pos = Vector((math.sin(a) * ARC_RADIUS, math.cos(a) * ARC_RADIUS - ARC_RADIUS + 0.9, 0))
    height = 0.2 if i % 2 else 0.14
    plinth(oid, pos, height)
    obj = ground(join(BUILDERS[oid](), f'obj-{oid}'), SIZES.get(oid, OBJECT_SIZE))
    obj.location = (pos.x, pos.y, height)
    obj.rotation_euler = (0, 0, -a * 0.7)

for obj in list(scene.objects):
    if obj.type == 'MESH' and obj.modifiers:
        select_only(obj)
        for mod in list(obj.modifiers):
            bpy.ops.object.modifier_apply(modifier=mod.name)

# Web: some com as faces que ninguém vê (base dos plintos, peças dentro de peças).
meshes = [o for o in scene.objects if o.type == 'MESH']
CULLED = web_prep.cull_hidden(meshes, keep=('chao', 'ciclorama'))
print(f'Web: {CULLED} faces escondidas removidas')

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


def light(name, energy, loc, size, color='#ffffff', target=(0, 0.6, 0.3)):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.size = size
    data.color = hex_color(color)[:3]
    obj = bpy.data.objects.new(name, data)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(obj)


# Mesmas direções das luzes do Three.js (studio-3d-scene.ts), em coordenadas do Blender.
light('chave', 700, (-2.2, -2.4, 3.2), 2.5, '#fff4e0')
light('recorte', 300, (2.6, 2.6, 2.4), 2.0, '#fff1cc')
light('preenchimento', 140, (2.4, -2.8, 1.0), 3.0, '#dfe6ff')

cam_data = bpy.data.cameras.new('camera')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = math.radians(32)
cam = bpy.data.objects.new('camera', cam_data)
scene.collection.objects.link(cam)
# Mesmo enquadramento inicial do Three.js (HOME_TARGET e INITIAL_STUDIO_VIEW em studio-3d-scene.ts).
HOME_TARGET = Vector((0, 0.45, 0.4))  # (0, 0.4, -0.45) em Y para cima
HOME_ELEVATION, HOME_DISTANCE = math.radians(18.4), 4.2
cam.location = HOME_TARGET + Vector((0, -math.cos(HOME_ELEVATION), math.sin(HOME_ELEVATION))) * HOME_DISTANCE
cam.rotation_euler = (HOME_TARGET - cam.location).to_track_quat('-Z', 'Y').to_euler()
scene.camera = cam
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 64
scene.cycles.seed = 0  # semente fixa registrada no manifesto de procedência (#120)
scene.cycles.use_animated_seed = False
scene.cycles.use_denoising = True
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.filepath = OUT_POSTER
scene.view_settings.view_transform = 'Khronos PBR Neutral'  # o NeutralToneMapping do renderer
bpy.ops.render.render(write_still=True)
print(f'Pôster: {OUT_POSTER}')
