"""
Base comum dos modelos 3D do Lab: materiais, primitivas com quina chanfrada, torno, tubos,
extrusões e o atlas de oclusão assado no Cycles, ligado ao glTF como occlusionTexture.

As medidas de cada cena ficam em creative/3d/blueprint.json (blueprint()).
"""
import json
import math
import os

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SEED = 0


def blueprint(scene):
    with open(os.path.join(ROOT, 'creative/3d/blueprint.json'), encoding='utf8') as file:
        return json.load(file)[scene]


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, metallic=0.0, coat=0.0, emission=None, strength=1.0, alpha=1.0,
             specular=0.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Coat Weight'].default_value = coat
    bsdf.inputs['Specular IOR Level'].default_value = specular
    if emission:
        bsdf.inputs['Emission Color'].default_value = hex_color(emission)
        bsdf.inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        bsdf.inputs['Alpha'].default_value = alpha
        mat.surface_render_method = 'BLENDED'
    return mat


def select_only(*objects):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def new_object(name, mesh):
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def finish(obj, mat, bevel=0.0, segments=2, angle=35):
    """Aplica escala e rotação, chanfra as quinas e divide as normais só nas quinas vivas."""
    select_only(obj)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel:
        mod = obj.modifiers.new('chanfro', 'BEVEL')
        mod.width = bevel
        mod.segments = segments
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(30)
        mod.harden_normals = False
        bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    return obj


def box(size, loc, mat, bevel=0.0, rot=(0, 0, 0), segments=2):
    """Caixa pelo centro (loc) e tamanho em x, y, z."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot, scale=size)
    return finish(bpy.context.active_object, mat, bevel, segments)


def slab(x0, x1, y0, y1, z0, z1, mat, bevel=0.0, segments=2):
    """Caixa pelos limites em cada eixo."""
    return box((x1 - x0, y1 - y0, z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
               mat, bevel, segments=segments)


def cyl(radius, depth, loc, mat, rot=(0, 0, 0), verts=32, bevel=0.0, top=None, segments=2):
    if top is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth,
                                            location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius, radius2=top, depth=depth,
                                        location=loc, rotation=rot)
    return finish(bpy.context.active_object, mat, bevel, segments)


def ball(radius, loc, mat, scale=(1, 1, 1), subdivisions=3):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=radius, location=loc,
                                          scale=scale)
    return finish(bpy.context.active_object, mat, angle=80)


def rod(a, b, radius, mat, verts=12, bevel=0.0):
    """Cilindro entre dois pontos."""
    a, b = Vector(a), Vector(b)
    turn = (b - a).to_track_quat('Z', 'Y').to_euler()
    return cyl(radius, (b - a).length, (a + b) / 2, mat, rot=turn, verts=verts, bevel=bevel)


def ring(major, minor, loc, mat, rot=(0, 0, 0), segments=48, sides=10):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=segments,
                                     minor_segments=sides, location=loc, rotation=rot)
    return finish(bpy.context.active_object, mat, angle=60)


def lathe(profile, mat, steps=48, loc=(0, 0, 0), rot=(0, 0, 0), angle=35):
    """Torno: perfil [(raio, altura)] girado em Z."""
    mesh = bpy.data.meshes.new('torno')
    mesh.from_pydata([(r, 0, z) for r, z in profile], [(i, i + 1) for i in range(len(profile) - 1)], [])
    obj = new_object('torno', mesh)
    mod = obj.modifiers.new('torno', 'SCREW')
    mod.steps = mod.render_steps = steps
    mod.use_merge_vertices = True
    mod.use_normal_calculate = True
    select_only(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.location, obj.rotation_euler = loc, rot
    return finish(obj, mat, angle=angle)


def tube(points, radius, mat, resolution=8, sides=3, cyclic=False):
    """Tubo por uma Bézier suave; radius pode ser uma lista com o raio em cada ponto."""
    curve = bpy.data.curves.new('tubo', 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u = resolution
    curve.bevel_depth = 1.0 if isinstance(radius, (list, tuple)) else radius
    curve.bevel_resolution = sides
    curve.use_fill_caps = not cyclic
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for i, (bp, co) in enumerate(zip(spline.bezier_points, points)):
        bp.co = co
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
        bp.radius = radius[i] if isinstance(radius, (list, tuple)) else 1.0
    spline.use_cyclic_u = cyclic
    obj = new_object('tubo', curve)
    select_only(obj)
    bpy.ops.object.convert(target='MESH')
    return finish(bpy.context.active_object, mat, angle=60)


def extrude(outline, depth, mat, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, holes=(), segments=2):
    """Contorno 2D (x, y), com furos opcionais, extrudado em Z a partir de zero."""
    curve = bpy.data.curves.new('perfil', 'CURVE')
    curve.dimensions = '2D'
    curve.fill_mode = 'BOTH'
    curve.extrude = depth / 2
    for points in (outline, *holes):
        spline = curve.splines.new('POLY')
        spline.points.add(len(points) - 1)
        for p, (x, y) in zip(spline.points, points):
            p.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
    obj = new_object('perfil', curve)
    select_only(obj)
    bpy.ops.object.convert(target='MESH')
    obj = bpy.context.active_object
    obj.data.transform(Matrix.Translation((0, 0, depth / 2)))
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts, edges=bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.location, obj.rotation_euler = loc, rot
    return finish(obj, mat, bevel, segments)


def surface(fn, nu, nv, mat, thickness=0.0, angle=60):
    """Malha paramétrica fn(u, v) com u e v de 0 a 1, com espessura opcional."""
    verts = [fn(i / nu, j / nv) for j in range(nv + 1) for i in range(nu + 1)]
    faces = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i)
             for j in range(nv) for i in range(nu)]
    mesh = bpy.data.meshes.new('superficie')
    mesh.from_pydata(verts, [], faces)
    obj = new_object('superficie', mesh)
    if thickness:
        mod = obj.modifiers.new('espessura', 'SOLIDIFY')
        mod.thickness = thickness
        mod.offset = 0
        select_only(obj)
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return finish(obj, mat, angle=angle)


def move(parts, offset=(0, 0, 0), turn=0.0):
    """Gira em Z em torno da origem e desloca um conjunto de peças."""
    matrix = Matrix.Translation(offset) @ Matrix.Rotation(turn, 4, 'Z')
    for obj in parts:
        obj.matrix_world = matrix @ obj.matrix_world
    bpy.context.view_layer.update()
    return parts


def join(parts, name):
    select_only(*parts)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = obj.data.name = name
    return obj


def bounds(obj):
    vs = np.empty(len(obj.data.vertices) * 3, np.float32)
    obj.data.vertices.foreach_get('co', vs)
    vs = vs.reshape(-1, 3)
    return Vector(vs.min(axis=0).tolist()), Vector(vs.max(axis=0).tolist())


def use_cycles(samples):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.seed = SEED  # semente fixa registrada no manifesto de procedência (#120)
    scene.cycles.use_animated_seed = False


def unwrap(objects, margin=0.004, angle=66):
    """Um só atlas UV (UVMap) para todos os objetos."""
    for obj in objects:
        while obj.data.uv_layers:
            obj.data.uv_layers.remove(obj.data.uv_layers[0])
        obj.data.uv_layers.new(name='UVMap')
    select_only(*objects)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin,
                             area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def _occlusion_group():
    """Grupo que o exportador glTF lê para achar a occlusionTexture."""
    name = 'glTF Material Output'
    group = bpy.data.node_groups.get(name)
    if not group:
        group = bpy.data.node_groups.new(name, 'ShaderNodeTree')
        group.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    return group


def bake(objects, name, size, kind='AO', samples=128, distance=0.3, margin=6, **options):
    """Assa AO (ou outra passada do Cycles) dos objetos na imagem `name` pelo atlas UVMap."""
    use_cycles(samples)
    scene = bpy.context.scene
    if not scene.world:
        scene.world = bpy.data.worlds.new('mundo')
    scene.world.light_settings.distance = distance
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=kind != 'AO')
    if kind == 'AO':
        image.colorspace_settings.name = 'Non-Color'
    mats = {slot.material for obj in objects for slot in obj.material_slots}
    targets = []
    for mat in mats:
        nodes = mat.node_tree.nodes
        node = nodes.new('ShaderNodeTexImage')
        node.image = image
        nodes.active = node
        targets.append((mat, node))
    select_only(*objects)
    bpy.ops.object.bake(type=kind, margin=margin, margin_type='EXTEND', use_clear=True, **options)
    for mat, node in targets:
        mat.node_tree.nodes.remove(node)
    return image


def pixels(image):
    data = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def from_pixels(name, data, alpha=False, srgb=True):
    """Imagem de 8 bits a partir de um array (altura, largura, 4) já no espaço da imagem."""
    h, w = data.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=alpha)
    if not srgb:
        image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.ascontiguousarray(np.clip(data, 0, 1), dtype=np.float32).ravel())
    image.update()
    image.pack()
    return image


def add_occlusion(objects, image, skip=()):
    """Liga a imagem de AO a cada material dos objetos, como o glTF espera."""
    image.pack()
    for mat in {slot.material for obj in objects for slot in obj.material_slots}:
        if mat.name in skip:
            continue
        tree = mat.node_tree
        tex = tree.nodes.new('ShaderNodeTexImage')
        tex.image = image
        group = tree.nodes.new('ShaderNodeGroup')
        group.node_tree = _occlusion_group()
        tree.links.new(tex.outputs['Color'], group.inputs['Occlusion'])


def base_texture(mat, image, alpha=False):
    """Liga a imagem à cor (e, se pedido, ao alfa) do material."""
    tree = mat.node_tree
    tex = tree.nodes.new('ShaderNodeTexImage')
    tex.image = image
    bsdf = tree.nodes['Principled BSDF']
    tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if alpha:
        tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
        mat.surface_render_method = 'BLENDED'
    return tex


def blur(data, radius):
    """Desfoque gaussiano separável, com borda repetida."""
    size = int(radius * 3)
    x = np.arange(-size, size + 1)
    kernel = np.exp(-(x**2) / (2 * radius**2))
    kernel /= kernel.sum()
    for axis in (0, 1):
        pad = [(size, size) if a == axis else (0, 0) for a in (0, 1)]
        data = np.apply_along_axis(lambda m: np.convolve(m, kernel, 'valid'), axis,
                                   np.pad(data, pad, mode='edge'))
    return data


def contact_shadow(objects, z, half, center=(0, 0), size=256, strength=0.85, distance=0.5):
    """Plano com a sombra de contato (AO do Cycles) no alfa, para pousar o objeto no chão."""
    bpy.ops.mesh.primitive_plane_add(size=2 * half, location=(center[0], center[1], z))
    plane = bpy.context.active_object
    plane.name = plane.data.name = 'Sombra'
    mat = material('sombra', '#000000', 1.0)
    plane.data.materials.append(mat)
    image = bake([plane], 'ao-chao', size, samples=512, distance=distance, margin=0)
    dark = blur((1 - pixels(image)[:, :, 0]) * strength, 1.5)
    bpy.data.images.remove(image)
    # Some antes da borda do plano, para o recorte não aparecer.
    axis = np.abs(np.linspace(-1, 1, size))
    edge = np.clip((1 - np.maximum(axis[:, None], axis[None, :])) / 0.25, 0, 1)
    rgba = np.zeros((size, size, 4), np.float32)
    rgba[:, :, 3] = dark * edge * edge * (3 - 2 * edge)
    base_texture(mat, from_pixels('sombra', rgba, alpha=True), alpha=True)
    return plane


def area_light(name, energy, loc, size, color='#ffffff', target=(0, 0, 0), size_y=None):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy = energy
    data.size = size
    if size_y:
        data.shape = 'RECTANGLE'
        data.size_y = size_y
    data.color = hex_color(color)[:3]
    obj = new_object(name, data)
    obj.location = loc
    obj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return obj


def three(x, y, z):
    """Three.js (Y para cima) → Blender (Z para cima)."""
    return Vector((x, -z, y))


def studio_light(intensity=1.0, keys=()):
    """
    O mesmo estúdio do Three.js (apps/lab/studio-lights.json): painéis emissivos bem longe, como
    um ambiente, e as luzes direcionais como sóis. Com isso o pôster e a cena ao vivo saem com a
    mesma luz. keys: [(nome, posição no Three.js, alvo, intensidade, cor)].
    """
    with open(os.path.join(ROOT, 'apps/lab/studio-lights.json'), encoding='utf8') as file:
        lights = json.load(file)
    scene = bpy.context.scene
    world = scene.world or bpy.data.worlds.new('estudio')
    scene.world = world
    background = world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (*lights['room'], 1)
    background.inputs['Strength'].default_value = intensity
    far = 8  # o ambiente do Three.js fica no infinito
    panels = [(p['at'], p['size'], p['power'], hex_color(p['color'])) for p in lights['softboxes']]
    panels.append(([0, -3, 0], [12, 12], 1, (*lights['floor'], 1)))
    for at, size, power, color in panels:
        loc = three(*at) * far
        bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
        panel = bpy.context.active_object
        panel.name = 'painel'
        panel.scale = (size[0] * far, size[1] * far, 1)
        panel.rotation_euler = (-loc).to_track_quat('Z', 'Y').to_euler()
        mat = material('painel', '#000000', 1.0)
        bsdf = mat.node_tree.nodes['Principled BSDF']
        bsdf.inputs['Emission Color'].default_value = color
        bsdf.inputs['Emission Strength'].default_value = power * intensity
        panel.data.materials.append(mat)
        panel.visible_camera = False
        panel.visible_shadow = False
    suns = {}
    for name, at, target, power, color in keys:
        data = bpy.data.lights.new(name, 'SUN')
        data.energy, data.color, data.angle = power, hex_color(color)[:3], math.radians(6)
        obj = new_object(name, data)
        obj.rotation_euler = (three(*target) - three(*at)).to_track_quat('-Z', 'Y').to_euler()
        suns[name] = data
    scene.view_settings.exposure = math.log2(lights['exposure'])
    return suns


def export(path, objects, quality=80):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    select_only(*objects)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=True, export_animations=False, export_image_format='WEBP',
        export_image_quality=quality,
    )
    count = sum(len(o.data.polygons) for o in objects)
    print(f'GLB: {path} ({os.path.getsize(path)} B, {count} faces)')


def camera(location, target, fov, clip_end=100):
    data = bpy.data.cameras.new('camera')
    data.sensor_fit = 'VERTICAL'
    data.angle_y = math.radians(fov)
    data.clip_end = clip_end
    cam = new_object('camera', data)
    cam.location = location
    cam.rotation_euler = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam
    return cam


def render(path, samples, width=1280, height=720):
    use_cycles(samples)
    scene = bpy.context.scene
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.filepath = path
    scene.view_settings.view_transform = 'Khronos PBR Neutral'  # o NeutralToneMapping do renderer
    bpy.ops.render.render(write_still=True)
    print(f'Pôster: {path}')
