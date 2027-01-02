"""CS14 · Derivados web do Cafeína Studio: um GLB por ambiente, com a luz da hora azul assada.

A cena é a mesma de CS12 (piloto, ambientes, elenco, preset e acabamento). Cada ambiente vira uma
malha só, sem as faces que ninguém vê, com um atlas próprio. O atlas guarda a imagem final: luz,
sombra, cor e brilho do Cycles, já passados pelo AgX e pela exposição do preset. No navegador não
há luz nem conversão de cor, e o quadro bate com o render.

O brilho depende de onde se olha. Ele é assado a partir da câmera da casa de cada ambiente
(web.json), e é exato só nela. Os vidros guardam o reflexo num atlas à parte, somado ao fundo.
A cidade e as copas são uma panorâmica e um recorte, renderizados da própria cena.

  python scripts/blender/studio_web.py <pasta> [--so cafe,lounge] [--amostras N] [--ensaio]
      [--etapas malha,assar,cidade,exportar,quadros]

A pasta recebe malha.blend, os PNG dos atlas, os <ambiente>.glb brutos, web-cena.json e os quadros
das câmeras. As etapas podem rodar em separado: cada uma lê o que a anterior gravou.
"""

import argparse
import json
import math
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d as L
import studio_characters as characters
import studio_finish as finish
import studio_pilot as pilot
import studio_presets as presets
import studio_rooms as rooms
from bpy_extras.bmesh_utils import bmesh_linked_uv_islands

CONFIG = json.loads(
    (pilot.ROOT / 'creative/3d/cafeina-studio/web.json').read_text(encoding='utf8')
)
ENVS = [key for key in CONFIG['ambientes'] if key != 'cidade']
GLASS = ('CS05.Vidro extra claro', 'CS06.Vidro', 'CS10.Vidro')
LOCAL, LUCK, GENERATED, NORMAL, PIECE = (
    'CS14.local',
    'CS14.acaso',
    'CS14.gerada',
    'CS14.normal',
    'CS14.peca',
)
# Malhas que só precisam de menos triângulos: nome e fração que fica.
HEAVY = (
    ('CS12.Poltrona.Almofada.Pontos', 0.45),
    ('CS12.Poltrona.Encosto.Pontos', 0.45),
    ('CS06.close.koar', 0.3),
    ('CS06.close.jarra', 0.3),
    ('CS06.close.caneca', 0.45),
    ('CS06.close.chaleira', 0.45),
    ('CS06.close.moedor', 0.4),
    ('CS05.Simbolo', 0.35),
)


def log(*parts):
    print(f'[{time.strftime("%H:%M:%S")}]', *parts, flush=True)


# ---------------------------------------------------------------- cena e malhas


def assemble():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec = L.blueprint('cafeinaStudio')
    profile = json.loads((pilot.ROOT / pilot.LIGHTS).read_text())['cafeinaStudio']
    scene = bpy.context.scene
    pilot.configure(scene, SimpleNamespace(amostras=64, dispositivo='CPU'), profile)
    pilot.assemble(spec, profile, {'modulos': {}})
    rooms.build(spec)
    for obj in [obj for obj in scene.objects if obj.name.startswith('cafe.barista')]:
        bpy.data.objects.remove(obj, do_unlink=True)
    characters.install(spec, ['barista'], pose='repouso', natal=False)
    for obj in [obj for obj in scene.objects if obj.type == 'CAMERA']:
        bpy.data.objects.remove(obj, do_unlink=True)
    for key in CONFIG['cameras']:
        presets.camera(key, spec).data.dof.use_dof = False
    presets.apply([scene], profile, presets.catalog()['referencia'], None)
    finish.apply()
    bpy.context.view_layer.update()
    return spec


def chance(name):
    """Mesmo sorteio do nó Object Info: hash do nome, como no Cycles."""
    mask, key = 0xFFFFFFFF, 0
    for byte in name.encode():
        key = (key * 37 + byte) & mask
    a = b = c = (0xDEADBEEF + (2 << 2) + 13) & mask
    a = (a + key) & mask

    def mix(x, y, bits):
        x ^= y
        return (x - (((y << bits) | (y >> (32 - bits))) & mask)) & mask

    c = mix(c, b, 14)
    a = mix(a, c, 11)
    b = mix(b, a, 25)
    c = mix(c, b, 16)
    a = mix(a, c, 4)
    b = mix(b, a, 14)
    return mix(c, b, 24) / mask


def match(name, prefixes):
    return any(name.startswith(prefix) for prefix in prefixes)


def owner(name):
    return next(env for env, prefixes in CONFIG['origens'].items() if match(name, prefixes))


def simplify(obj):
    """O chanfro em três voltas existe para o close do Cycles. Assado, uma volta basta."""
    for mod in obj.modifiers:
        if mod.type == 'BEVEL':
            mod.segments = 4 if mod.segments > 8 else (2 if mod.width > 0.02 else 1)
        elif mod.type == 'SUBSURF':
            mod.levels = mod.render_levels = 1


def own_mesh(source, matrix, random, name):
    """Malha avaliada, no mundo, com o que os materiais procedurais liam do objeto."""
    obj = bpy.data.objects.new(name, source)
    bpy.context.scene.collection.objects.link(obj)
    ratio = next((r for prefix, r in HEAVY if name.startswith(prefix)), None)
    if ratio:
        mod = obj.modifiers.new('reduz', 'DECIMATE')
        mod.ratio = ratio
        L.select_only(obj)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mesh = obj.data
    count = len(mesh.vertices)
    co = np.empty(count * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    points = co.reshape(-1, 3)
    low, size = points.min(0), np.ptp(points, axis=0)
    for key, kind, domain, data in (
        (LOCAL, 'FLOAT_VECTOR', 'POINT', co),
        (GENERATED, 'FLOAT_VECTOR', 'POINT', ((points - low) / np.maximum(size, 1e-6)).ravel()),
        (LUCK, 'FLOAT', 'POINT', np.full(count, random, np.float32)),
    ):
        layer = mesh.attributes.new(key, kind, domain)
        layer.data.foreach_set('vector' if kind == 'FLOAT_VECTOR' else 'value', data.astype(np.float32))
    mesh.transform(matrix)
    if matrix.determinant() < 0:
        mesh.flip_normals()
    mesh.update()
    normals = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.corner_normals.foreach_get('vector', normals)
    mesh.attributes.new(NORMAL, 'FLOAT_VECTOR', 'CORNER').data.foreach_set('vector', normals)
    # Uma só camada de UV com nome fixo, para a junção não criar várias.
    if mesh.uv_layers:
        mesh.uv_layers[0].name = 'imagem'
        while len(mesh.uv_layers) > 1:
            mesh.uv_layers.remove(mesh.uv_layers[-1])
    return obj


def by_attribute(mat):
    """Troca coordenada de objeto e sorteio por atributos gravados na malha."""
    tree = mat.node_tree
    for node in list(tree.nodes):
        if node.bl_idname == 'ShaderNodeTexCoord':
            pairs = (('Object', LOCAL, 'Vector'), ('Generated', GENERATED, 'Vector'))
        elif node.bl_idname == 'ShaderNodeObjectInfo':
            pairs = (('Random', LUCK, 'Fac'),)
        else:
            continue
        for output, name, kind in pairs:
            links = list(node.outputs[output].links)
            if not links:
                continue
            reader = tree.nodes.new('ShaderNodeAttribute')
            reader.attribute_name = name
            for link in links:
                tree.links.new(reader.outputs[kind], link.to_socket)


def viewpoints():
    """De onde a pessoa olha: presets, peças e uma malha de pontos dentro do estúdio."""
    views = [(bpy.data.objects[key].matrix_world.translation.copy(), True) for key in CONFIG['cameras']]
    views += [(Vector(piece['posicao']), True) for piece in CONFIG['pecas'].values()]
    for x in np.arange(1.2, 11.5, 2.2):
        for y in np.arange(0.8, 17.9, 2.2):
            views.append((Vector((x, y, 1.5)), False))
            if y > 12.2:
                views.append((Vector((x, y, 5.2)), False))
    return views


def visible(obj, tree, views):
    """Peso de cada face: 0 quando ninguém vê, maior quanto mais perto de uma câmera."""
    mesh = obj.data
    weights = np.zeros(len(mesh.polygons), np.float32)
    verts = mesh.vertices
    for face in mesh.polygons:
        center, normal = face.center, face.normal
        spots = [center]
        if face.area > 2e-4:
            spots += [center.lerp(verts[i].co, 0.85) for i in face.vertices]
        best = 0.0
        for eye, main in views:
            if not main and best:
                break
            for spot in spots:
                way = eye - spot
                distance = way.length
                score = (1 / max(distance, 0.7)) if main else 0.07
                if score <= best:
                    break
                way /= distance
                side = normal if normal.dot(way) > 0 else -normal
                if tree.ray_cast(spot + side * 4e-4, way, distance)[0] is None:
                    best = score
                    break
        weights[face.index] = best
    return weights


def keep_faces(obj, mask):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f, ok in zip(bm.faces, mask) if not ok], context='FACES')
    bm.to_mesh(obj.data)
    bm.free()


def restore_normals(obj):
    mesh = obj.data
    data = np.empty(len(mesh.loops) * 3, np.float32)
    mesh.attributes[NORMAL].data.foreach_get('vector', data)
    mesh.normals_split_custom_set(data.reshape(-1, 3).tolist())


def copy(obj, name):
    other = obj.copy()
    other.data = obj.data.copy()
    other.name = other.data.name = name
    bpy.context.scene.collection.objects.link(other)
    return other


def atlas(obj, weights, size):
    """Abre a malha, dá a cada ilha o tamanho que ela tem na tela e empacota."""
    mesh = obj.data
    mesh.uv_layers.new(name='atlas')
    mesh.uv_layers.active = mesh.uv_layers['atlas']
    L.select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0, correct_aspect=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    layer = bm.loops.layers.uv['atlas']
    islands = bmesh_linked_uv_islands(bm, layer)
    for island in islands:
        real = sum(f.calc_area() for f in island)
        flat = sum(
            abs(sum(a.x * b.y - b.x * a.y for a, b in zip(uv, uv[1:] + uv[:1]))) / 2
            for uv in ([loop[layer].uv.copy() for loop in f.loops] for f in island)
        )
        want = max(weights[f.index] for f in island)
        factor = want * math.sqrt(max(real, 1e-12) / max(flat, 1e-12))
        for face in island:
            for loop in face.loops:
                loop[layer].uv *= factor
    bm.to_mesh(mesh)
    bm.free()
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(
        rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION',
        margin=2.5 / size, shape_method='CONVEX',
    )
    bpy.ops.object.mode_set(mode='OBJECT')
    data = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers['atlas'].data.foreach_get('uv', data)
    log(obj.name, len(islands), 'ilhas, UV', data.min().round(3), data.max().round(3))


def triangles(mesh):
    return sum(len(f.vertices) - 2 for f in mesh.polygons)


def build_meshes(out):
    """Troca os objetos do interior por uma malha por ambiente e grava malha.blend."""
    assemble()
    scene = bpy.context.scene
    for obj in bpy.data.objects:
        simplify(obj)
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    found, originals = [], []
    for item in graph.object_instances:
        source = item.object
        if source.type not in {'MESH', 'CURVE', 'FONT'} or source.original.hide_render:
            continue
        name = source.original.name
        env = owner((item.parent.original.name + '/' + name) if item.is_instance else name)
        if env in ('panorama', 'copas'):
            continue
        random = item.random_id / 0xFFFFFFFF if item.is_instance else chance(name)
        if item.is_instance and item.parent.original.name == name:
            continue
        mesh = bpy.data.meshes.new_from_object(source, preserve_all_data_layers=True, depsgraph=graph)
        if not mesh.polygons:
            continue
        label = item.parent.original.name if item.is_instance else name
        found.append((mesh, item.matrix_world.copy(), random, name, label, env))
        if not item.is_instance:
            originals.append(name)
    empties = [o.name for o in scene.objects if o.instance_type == 'COLLECTION']
    pieces = list(CONFIG['pecas'])
    parts = {}
    # Textos viram uma instância do próprio objeto: o nome repetido conta uma vez.
    seen = set()
    for mesh, matrix, random, name, label, env in found:
        key = (name, tuple(round(v, 4) for row in matrix for v in row))
        if key in seen:
            continue
        seen.add(key)
        obj = own_mesh(mesh, matrix, random, name + '.web')
        piece = next(
            (i for i, p in enumerate(pieces) if match(label, CONFIG['pecas'][p]['objetos'])), -1
        )
        layer = obj.data.attributes.new(PIECE, 'INT', 'FACE')
        layer.data.foreach_set('value', np.full(len(obj.data.polygons), piece, np.int32))
        glass = obj.data.materials and obj.data.materials[0].name in GLASS
        parts.setdefault((env, bool(glass)), []).append(obj)
    for name in {*originals, *empties}:
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    for mat in bpy.data.materials:
        if mat.node_tree and not mat.name.startswith('CS05.Horizonte'):
            by_attribute(mat)
    joined = {}
    for (env, glass), objs in parts.items():
        joined[env, glass] = L.join(
            objs, 'web.' + env + ('.vidro' if glass else '')
        )
        log('junta', env, glass, triangles(joined[env, glass].data))
    solid = [obj for (_, glass), obj in joined.items() if not glass]
    bm = bmesh.new()
    for obj in solid:
        bm.from_mesh(obj.data)
    tree = BVHTree.FromBMesh(bm, epsilon=0.0)
    bm.free()
    views = viewpoints()
    report = {}
    for (env, glass), obj in joined.items():
        before = triangles(obj.data)
        weights = visible(obj, tree, views)
        rest = copy(obj, obj.name + '.resto')
        keep_faces(rest, weights == 0)
        restore_normals(rest)
        keep_faces(obj, weights > 0)
        restore_normals(obj)
        weights = weights[weights > 0]
        info = CONFIG['ambientes'][env]
        atlas(obj, weights, info.get('reflexo', 512) if glass else info['atlas'])
        report[obj.name] = {'antes': before, 'triangulos': triangles(obj.data)}
        log(obj.name, report[obj.name])
    (out / 'malha.json').write_text(json.dumps(report, indent=2))
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'malha.blend'), compress=True)


# ---------------------------------------------------------------- luz assada


def develop(scene, pixels, path, guide=None):
    """Redutor de ruído e AgX pelo compositor. Recebe luz linear e grava PNG de 8 bits."""
    height, width = pixels.shape[:2]

    def image(name, data):
        img = bpy.data.images.new(name, width, height, alpha=True, float_buffer=True)
        img.pixels.foreach_set(np.ascontiguousarray(data, np.float32).ravel())
        img.update()
        return img

    source = image('assada', pixels)
    lab = bpy.data.scenes.new('revelar')
    tree = bpy.data.node_groups.new('revelar', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    lab.compositing_node_group = tree
    lab.render.engine = 'CYCLES'
    lab.render.compositor_device = 'CPU'
    node = tree.nodes.new('CompositorNodeImage')
    node.image = source
    denoise = tree.nodes.new('CompositorNodeDenoise')
    tree.links.new(node.outputs['Image'], denoise.inputs['Image'])
    images = [source]
    if guide is not None:
        images.append(image('guia', guide))
        albedo = tree.nodes.new('CompositorNodeImage')
        albedo.image = images[1]
        tree.links.new(albedo.outputs['Image'], denoise.inputs['Albedo'])
    end = tree.nodes.new('NodeGroupOutput')
    tree.links.new(denoise.outputs['Image'], end.inputs[0])
    lab.render.resolution_x, lab.render.resolution_y = width, height
    lab.render.resolution_percentage = 100
    lab.render.image_settings.file_format = 'PNG'
    lab.render.image_settings.color_mode = 'RGB'
    for key in ('view_transform', 'look', 'exposure', 'gamma'):
        setattr(lab.view_settings, key, getattr(scene.view_settings, key))
    lab.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=lab.name)
    bpy.data.scenes.remove(lab)
    bpy.data.node_groups.remove(tree)
    for img in images:
        bpy.data.images.remove(img)


def bake(obj, size, kind, samples, **options):
    scene = bpy.context.scene
    image = bpy.data.images.new('atlas', size, size, alpha=True, float_buffer=True)
    image.generated_color = (0, 0, 0, 0)
    targets = []
    for mat in {slot.material for slot in obj.material_slots}:
        node = mat.node_tree.nodes.new('ShaderNodeTexImage')
        node.image = image
        mat.node_tree.nodes.active = node
        targets.append((mat, node))
    scene.cycles.samples = samples
    L.select_only(obj)
    settings = scene.render.bake
    settings.view_from = 'ACTIVE_CAMERA'
    bpy.ops.object.bake(
        type=kind, margin=16, margin_type='EXTEND', use_clear=True, uv_layer='atlas', **options
    )
    for mat, node in targets:
        mat.node_tree.nodes.remove(node)
    data = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(data)
    bpy.data.images.remove(image)
    return data.reshape(size, size, 4)


def light(scene):
    """O que o assado repete do perfil Master, com menos quiques."""
    scene.render.engine = 'CYCLES'
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 2
    scene.cycles.seed = L.SEED


def bake_all(out, only, samples, rehearsal):
    bpy.ops.wm.open_mainfile(filepath=str(out / 'malha.blend'))
    scene = bpy.context.scene
    light(scene)
    for env in only:
        info = CONFIG['ambientes'][env]
        scene.camera = bpy.data.objects[info['casa']]
        start = time.perf_counter()
        size = info['atlas'] // (4 if rehearsal else 1)
        obj = bpy.data.objects['web.' + env]
        raw = bake(obj, size, 'COMBINED', samples)
        albedo = bake(obj, size, 'DIFFUSE', 4, pass_filter={'COLOR'})
        raw[..., 3] = albedo[..., 3] = 1
        develop(scene, raw, out / f'{env}.png', albedo)
        log('assado', env, size, round(time.perf_counter() - start), 's')
        glass = bpy.data.objects.get(f'web.{env}.vidro')
        if glass:
            start = time.perf_counter()
            size = info.get('reflexo', 512) // (2 if rehearsal else 1)
            raw = bake(glass, size, 'GLOSSY', samples * 2, pass_filter={'DIRECT', 'INDIRECT', 'COLOR'})
            raw[..., 3] = 1
            develop(scene, raw, out / f'{env}-reflexo.png')
            log('reflexo', env, size, round(time.perf_counter() - start), 's')


# ---------------------------------------------------------------- cidade


def bake_city(out, samples, rehearsal):
    """Panorâmica cilíndrica do horizonte e recorte das copas, vistas do meio do estúdio."""
    bpy.ops.wm.open_mainfile(filepath=str(out / 'malha.blend'))
    scene = bpy.context.scene
    light(scene)
    scene.cycles.samples = samples
    plan = CONFIG['panorama']
    near = [o for o in scene.objects if o.type != 'LIGHT' and owner_of_scene(o) == 'copas']
    inside = [o for o in scene.objects if o.type == 'MESH' and o.name.startswith('web.')]
    center, radius = Vector(plan['centro']), plan['raio']
    cut = 4 if rehearsal else 1
    # As faixas somam a panorâmica: cada uma é uma câmera em perspectiva estreita na vertical.
    data = bpy.data.cameras.new('panoramica')
    eye = bpy.data.objects.new('panoramica', data)
    scene.collection.objects.link(eye)
    scene.camera = eye
    data.type = 'PANO'
    data.panorama_type = 'CENTRAL_CYLINDRICAL'
    a0, a1 = (math.radians(v) for v in plan['azimute'])
    low, high = (v / radius for v in plan['altura'])
    data.central_cylindrical_radius = 1.0
    data.central_cylindrical_range_u_min = -(a1 - a0) / 2
    data.central_cylindrical_range_u_max = (a1 - a0) / 2
    data.central_cylindrical_range_v_min = low
    data.central_cylindrical_range_v_max = high
    eye.location = center
    # Azimute medido de +Y para -X: 180° olha para... o meio da faixa fica no rio (-X).
    middle = (a0 + a1) / 2
    way = Vector((math.cos(middle), math.sin(middle), 0))
    eye.rotation_euler = way.to_track_quat('-Z', 'Y').to_euler()
    for obj in near + inside:
        obj.visible_camera = False
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 3072 // cut
    scene.render.resolution_y = int(3072 * (high - low) / (a1 - a0) // 16 * 16) // cut
    scene.render.filepath = str(out / 'horizonte.png')
    bpy.ops.render.render(write_still=True)
    log('horizonte', scene.render.resolution_x, scene.render.resolution_y)
    # Copas: câmera ortográfica de frente para a janela, com fundo transparente.
    for obj in scene.objects:
        if obj.type == 'MESH':
            obj.visible_camera = obj in near
    plane = CONFIG['copas']
    data = bpy.data.cameras.new('copas')
    eye = bpy.data.objects.new('copas', data)
    scene.collection.objects.link(eye)
    data.type = 'ORTHO'
    wide, tall = plane['y'][1] - plane['y'][0], plane['z'][1] - plane['z'][0]
    data.ortho_scale = wide
    eye.location = (-0.02, sum(plane['y']) / 2, sum(plane['z']) / 2)
    eye.rotation_euler = Vector((-1, 0, 0)).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = eye
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.resolution_x = 2048 // cut
    scene.render.resolution_y = int(2048 * tall / wide // 16 * 16) // cut
    scene.render.filepath = str(out / 'copas.png')
    bpy.ops.render.render(write_still=True)
    log('copas')


def owner_of_scene(obj):
    return owner(obj.name) if obj.name.startswith('CS') else None


# ---------------------------------------------------------------- exportação


def textured(name, file):
    mat = L.material(name, '#ffffff', 1.0)
    image = bpy.data.images.load(str(file))
    image.name = name
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = image
    mat.node_tree.links.new(
        tex.outputs['Color'], mat.node_tree.nodes['Principled BSDF'].inputs['Base Color']
    )
    if name == 'copas':
        mat.node_tree.links.new(
            tex.outputs['Alpha'], mat.node_tree.nodes['Principled BSDF'].inputs['Alpha']
        )
    return mat


def split(obj, names, mat):
    """Uma malha por peça do catálogo, e o que sobra do ambiente em <ambiente>-base."""
    values = np.empty(len(obj.data.polygons), np.int32)
    obj.data.attributes[PIECE].data.foreach_get('value', values)
    result = []
    for piece in np.unique(values):
        part = copy(obj, names[piece])
        keep_faces(part, values == piece)
        part.data.materials.clear()
        part.data.materials.append(mat)
        part.data.polygons.foreach_set('material_index', np.zeros(len(part.data.polygons), np.int32))
        part.data.uv_layers.active = part.data.uv_layers['atlas']
        part.data.uv_layers['atlas'].active_render = True
        for layer in [layer for layer in part.data.uv_layers if layer.name != 'atlas']:
            part.data.uv_layers.remove(layer)
        result.append(part)
    bpy.data.objects.remove(obj, do_unlink=True)
    return result


def write(path, objects):
    L.select_only(*objects)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', use_selection=True, export_yup=True,
        export_normals=False, export_animations=False, export_image_format='WEBP',
        export_image_quality=100, export_attributes=False,
    )
    log(path.name, path.stat().st_size)


def panel(name, verts, faces, uvs, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new(name='atlas')
    for loop in mesh.loops:
        layer.data[loop.index].uv = uvs[loop.vertex_index]
    mesh.materials.append(mat)
    return L.new_object(name, mesh)


def export_all(out, only):
    names = {i: key for i, key in enumerate(CONFIG['pecas'])}
    boxes = {}
    for env in only:
        bpy.ops.wm.open_mainfile(filepath=str(out / 'malha.blend'))
        objs = split(
            bpy.data.objects['web.' + env], {**names, -1: env + '-base'}, textured(env, out / f'{env}.png')
        )
        for obj in objs:
            low, high = L.bounds(obj)
            boxes[obj.name] = [[round(v, 3) for v in low], [round(v, 3) for v in high]]
        glass = bpy.data.objects.get(f'web.{env}.vidro')
        if glass:
            glass.data.attributes[PIECE].data.foreach_set(
                'value', np.full(len(glass.data.polygons), -1, np.int32)
            )
            objs += split(
                glass, {-1: env + '-vidro'}, textured('reflexo', out / f'{env}-reflexo.png')
            )
        write(out / f'{env}.glb', objs)
    if boxes:
        (out / 'caixas.json').write_text(
            json.dumps(
                {**(json.loads((out / 'caixas.json').read_text()) if (out / 'caixas.json').exists() else {}), **boxes},
                indent=2,
            )
        )


def export_city(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    plan = CONFIG['panorama']
    a0, a1 = (math.radians(v) for v in plan['azimute'])
    cx, cy, cz = plan['centro']
    steps, verts, faces, uvs = 48, [], [], []
    for i in range(steps + 1):
        t = i / steps
        angle = a0 + (a1 - a0) * t
        for v, z in enumerate(plan['altura']):
            verts.append(
                (cx + math.cos(angle) * plan['raio'], cy + math.sin(angle) * plan['raio'], cz + z)
            )
            # De dentro, o azimute cresce para a esquerda.
            uvs.append((1 - t, v))
    for i in range(steps):
        a = i * 2
        faces.append((a, a + 1, a + 3, a + 2))
    sky = panel('cidade-horizonte', verts, faces, uvs, textured('horizonte', out / 'horizonte.png'))
    c = CONFIG['copas']
    (y0, y1), (z0, z1), x = c['y'], c['z'], c['x']
    # Da janela para fora (-X), o norte fica à direita: Y cresce para a direita.
    trees = panel(
        'cidade-copas',
        [(x, y0, z0), (x, y1, z0), (x, y1, z1), (x, y0, z1)],
        [(0, 1, 2, 3)],
        [(0, 0), (1, 0), (1, 1), (0, 1)],
        textured('copas', out / 'copas.png'),
    )
    write(out / 'cidade.glb', [sky, trees])


# ---------------------------------------------------------------- quadros estáticos


def frames(out, samples, rehearsal):
    """As sete câmeras em Cycles, com a mesma malha que vai para o GLB."""
    bpy.ops.wm.open_mainfile(filepath=str(out / 'malha.blend'))
    scene = bpy.context.scene
    light(scene)
    scene.cycles.samples = samples
    scene.cycles.glossy_bounces = 4
    for key in CONFIG['cameras']:
        scene.camera = bpy.data.objects[key]
        size = (720, 1280) if key == 'bancada' else (1280, 720)
        scene.render.resolution_x, scene.render.resolution_y = size
        scene.render.resolution_percentage = 25 if rehearsal else 100
        scene.render.filepath = str(out / f'quadro-{key}.png')
        start = time.perf_counter()
        bpy.ops.render.render(write_still=True)
        log('quadro', key, round(time.perf_counter() - start), 's')


def main():
    args = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
    parser = argparse.ArgumentParser()
    parser.add_argument('pasta', type=lambda value: Path(value).resolve())
    parser.add_argument('--so', default=','.join(ENVS))
    parser.add_argument('--amostras', type=int, default=96)
    parser.add_argument('--ensaio', action='store_true')
    parser.add_argument('--etapas', default='malha,assar,cidade,exportar,quadros')
    opt = parser.parse_args(args)
    only, steps = opt.so.split(','), opt.etapas.split(',')
    if set(only) - set(ENVS):
        raise ValueError(f'Ambiente desconhecido: {opt.so}')
    opt.pasta.mkdir(parents=True, exist_ok=True)
    samples = 8 if opt.ensaio else opt.amostras
    if 'malha' in steps:
        build_meshes(opt.pasta)
    if 'assar' in steps:
        bake_all(opt.pasta, only, samples, opt.ensaio)
    if 'cidade' in steps:
        bake_city(opt.pasta, samples, opt.ensaio)
    if 'exportar' in steps:
        export_all(opt.pasta, only)
        export_city(opt.pasta)
    if 'quadros' in steps:
        frames(opt.pasta, samples, opt.ensaio)


main()
