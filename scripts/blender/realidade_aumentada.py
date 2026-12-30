"""
Variantes USDZ em metros para o Quick Look do iPhone e do iPad (#209).

Uso: python scripts/blender/realidade_aumentada.py <jobs.json>  (chamado por scripts/ar-build.mjs)

Recebe as malhas dos .glb publicados já descomprimidas e as medidas das plantas. Para cada modelo:
  - acerta o lado das faces, porque o Quick Look não desenha materiais dupla face;
  - nas plantas, assa no Cycles a oclusão das paredes e a sombra de contato no piso;
  - escreve o USD (UsdPreviewSurface, eixo Y para cima, 1 unidade = 1 metro) num .usdz sem
    compressão, alinhado em 64 bytes e com data fixa, para o arquivo sair igual a cada execução;
  - renderiza a miniatura do link com a luz de estúdio do Lab.
A sombra no chão fica por conta do Quick Look.
"""
import json
import math
import os
import random
import sys
import tempfile
import zipfile

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

bpy.utils.expose_bundled_modules()
from pxr import Gf, Kind, Sdf, Tf, Usd, UsdGeom, UsdShade, UsdUtils, Vt  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402

THUMB = (480, 360)
DRAFT = bool(os.environ.get('RASCUNHO'))


class Part:
    """Malha indexada por vértice, em Y para cima, com um material."""

    def __init__(self, name, material, position, normal, index, uv=None):
        self.name, self.material = name, material
        self.position = np.asarray(position, np.float64).reshape(-1, 3)
        self.normal = np.asarray(normal, np.float64).reshape(-1, 3)
        self.index = np.asarray(index, np.int64).reshape(-1, 3)
        self.uv = None if uv is None else np.asarray(uv, np.float64).reshape(-1, 2)

    def pick(self, triangles, name=None, material=None):
        """Subconjunto de triângulos, só com os vértices usados."""
        used, index = np.unique(triangles, return_inverse=True)
        return Part(name or self.name, material or self.material, self.position[used],
                    self.normal[used], index.reshape(-1, 3), None if self.uv is None else self.uv[used])


def merge(parts, name, material):
    offset, index = 0, []
    for part in parts:
        index.append(part.index + offset)
        offset += len(part.position)
    uv = None if parts[0].uv is None else np.concatenate([p.uv for p in parts])
    return Part(name, material, np.concatenate([p.position for p in parts]),
                np.concatenate([p.normal for p in parts]), np.concatenate(index), uv)


def plain(name, color, roughness, metallic=0.0, opacity=1.0):
    """Material liso; color em RGB linear."""
    return {'name': name, 'color': [*color[:3], opacity], 'map': None, 'occlusion': None,
            'roughness': roughness, 'metallic': metallic, 'clearcoat': 0, 'emissive': [0, 0, 0],
            'blend': opacity < 1}


def load_kit(path):
    """{nó: [Part]} e os materiais de um .glb descomprimido por ar-build.mjs."""
    with open(path, encoding='utf8') as file:
        kit = json.load(file)
    nodes = {}
    for mesh in kit['meshes']:
        matrix = np.array(mesh['matrix'], np.float64).reshape(4, 4).T
        position = np.array(mesh['position'], np.float64).reshape(-1, 3) @ matrix[:3, :3].T
        normal = np.array(mesh['normal'], np.float64).reshape(-1, 3) @ np.linalg.inv(matrix[:3, :3])
        normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-9)
        material = kit['materials'][mesh['material']]
        info = material['map'] or material['occlusion']
        uv = None
        if info and mesh['uv']:
            uv = np.array(mesh['uv'], np.float64).reshape(-1, 2) * info['scale'] + info['offset']
            uv[:, 1] = 1 - uv[:, 1]  # no USD o V cresce para cima
        nodes.setdefault(mesh['node'], []).append(
            Part(material['name'], material, position + matrix[:3, 3], normal, mesh['index'], uv))
    return nodes


def islands(part):
    """Triângulos agrupados por peça solta (vértices na mesma posição contam como um só)."""
    size = np.ptp(part.position, axis=0).max()
    _, weld = np.unique(np.round(part.position / (size * 1e-5)).astype(np.int64), axis=0,
                        return_inverse=True)
    weld = weld.ravel()
    parent = list(range(weld.max() + 1))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b, c in weld[part.index]:
        ra = root(a)
        parent[root(b)] = ra
        parent[root(c)] = root(ra)
    groups = {}
    for t, (a, _, _) in enumerate(weld[part.index]):
        groups.setdefault(root(a), []).append(t)
    return [part.index[g] for g in groups.values()]


def orient(parts):
    """
    Vira para fora as peças com a face do avesso e duplica as folhas finas, vistas dos dois lados.
    O lado certo é o que enxerga o céu: raios saem dos dois lados de faces sorteadas.
    """
    vertices, faces, offset = [], [], 0
    for part in parts:
        vertices.extend(part.position.tolist())
        faces.extend((part.index + offset).tolist())
        offset += len(part.position)
    tree = BVHTree.FromPolygons(vertices, faces)
    size = np.ptp(np.array(vertices), axis=0).max()
    rng = random.Random(0)
    out = []
    for part in parts:
        front, back = [], []
        for triangles in islands(part):
            corners = part.position[triangles]
            cross = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
            area = np.linalg.norm(cross, axis=1)
            if area.sum() < 1e-14:
                continue
            open_sides = [0, 0]
            for t in rng.choices(range(len(triangles)), weights=area.tolist(), k=48):
                if area[t] < 1e-14:
                    continue
                normal = Vector((cross[t] / area[t]).tolist())
                center = Vector(corners[t].mean(axis=0).tolist())
                for side, sign in enumerate((1, -1)):
                    for _ in range(8):
                        ray = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
                        ray = (ray + normal * sign * 1.02).normalized()
                        if tree.ray_cast(center + normal * sign * size * 2e-5, ray)[0] is None:
                            open_sides[side] += 1
            seen, hidden = max(open_sides), min(open_sides)
            if open_sides[0] >= open_sides[1] or hidden > seen * 0.3:
                front.append(triangles)
            if open_sides[1] > open_sides[0] or hidden > seen * 0.3:
                back.append(triangles[:, ::-1])
        if front:
            out.append(part.pick(np.concatenate(front)))
        if back:
            flipped = part.pick(np.concatenate(back))
            # A normal acompanha a face: do lado de fora ela precisa apontar para quem olha.
            flipped.normal = -flipped.normal
            out.append(flipped)
    # A normal gravada pode já estar certa mesmo com a face do avesso: vale o lado da face.
    for part in out:
        corners = part.position[part.index]
        cross = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
        facing = np.zeros(len(part.position))
        for k in range(3):
            np.add.at(facing, part.index[:, k], (cross * part.normal[part.index[:, k]]).sum(axis=1))
        part.normal[facing < 0] *= -1
    return out


# ---------- Blender: miniaturas e oclusão ----------

def blender_material(info):
    mat = L.material(info['name'], '#000000', info['roughness'], info['metallic'],
                     coat=info['clearcoat'])
    bsdf = mat.node_tree.nodes['Principled BSDF']
    links, nodes = mat.node_tree.links, mat.node_tree.nodes
    bsdf.inputs['Base Color'].default_value = (*info['color'][:3], 1)
    if any(info['emissive']):
        bsdf.inputs['Emission Color'].default_value = (*info['emissive'], 1)
        bsdf.inputs['Emission Strength'].default_value = 1
    if info['blend']:
        bsdf.inputs['Alpha'].default_value = info['color'][3]
    color = None
    if info['map']:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(info['map']['image'], check_existing=True)
        color = tex.outputs['Color']
        if info['blend']:
            links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    if info['occlusion']:
        tex = nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(info['occlusion']['image'], check_existing=True)
        tex.image.colorspace_settings.name = 'Non-Color'
        mix = nodes.new('ShaderNodeMix')
        mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
        mix.inputs[0].default_value = 1
        mix.inputs[6].default_value = (*info['color'][:3], 1)
        if color:
            links.new(color, mix.inputs[6])
        links.new(tex.outputs['Color'], mix.inputs[7])
        color = mix.outputs[2]
    if color:
        links.new(color, bsdf.inputs['Base Color'])
    return mat


def blender_object(part, materials):
    mesh = bpy.data.meshes.new(part.name)
    p = part.position
    mesh.from_pydata(np.column_stack((p[:, 0], -p[:, 2], p[:, 1])).tolist(), [], part.index.tolist())
    if part.uv is not None:
        layer = mesh.uv_layers.new(name='UVMap')
        layer.data.foreach_set('uv', part.uv[part.index.ravel()].astype(np.float32).ravel())
    n = part.normal
    mesh.normals_split_custom_set_from_vertices(np.column_stack((n[:, 0], -n[:, 2], n[:, 1])).tolist())
    key = part.material['name']
    if key not in materials:
        materials[key] = blender_material(part.material)
    mesh.materials.append(materials[key])
    return L.new_object(part.name, mesh)


def save_png(image_pixels, path):
    image = L.from_pixels('saida', image_pixels, alpha=True, srgb=False)
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    bpy.data.images.remove(image)


# ---------- Plantas ----------

def color_name(color):
    names = {'#f2eee6': 'parede', '#b9b2a4': 'parede', '#33342f': 'corte', '#b98a5a': 'porta',
             '#2a2b27': 'caixilho', '#8f8a7e': 'laje', '#ffffff': 'vidro'}
    return min(names, key=lambda n: sum((a - b) ** 2 for a, b in zip(L.hex_color(n), color)))


def by_color(raw, roughness):
    """Separa a malha por cor de vértice: cada cor da maquete vira um material."""
    whole = Part('malha', None, raw['position'], raw['normal'], raw['index'])
    colors = np.array(raw['color']).reshape(-1, 3)
    groups = {}
    for tri in whole.index:
        # A base escurecida das paredes sai da oclusão assada: vale a cor do vértice mais alto.
        top = tri[np.argmax(whole.position[tri, 1])]
        key = color_name(colors[top])
        key = '#f2eee6' if key == '#b9b2a4' else key
        groups.setdefault(key, []).append(tri)
    labels = {'#f2eee6': 'parede', '#33342f': 'corte', '#b98a5a': 'porta', '#2a2b27': 'caixilho',
              '#8f8a7e': 'laje'}
    return [whole.pick(np.array(tris), labels[key], plain(labels[key], L.hex_color(key), roughness))
            for key, tris in sorted(groups.items())]


def build_plan(layout, kit, temp):
    """Peças da planta em metros, com as paredes e a sombra do piso assadas."""
    parts, materials = [], {}
    pieces = {}
    for item in layout['furniture']:
        name = item['piece']
        if name not in pieces:
            pieces[name] = orient(kit[name])
        c, s = math.cos(item['turn']), math.sin(item['turn'])
        turn = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
        for part in pieces[name]:
            parts.append(Part(part.name, part.material, part.position @ turn.T + [item['x'], 0, item['z']],
                              part.normal @ turn.T, part.index, part.uv))
    furniture = [merge([p for p in parts if p.name == name], name,
                       next(p.material for p in parts if p.name == name))
                 for name in sorted({p.name for p in parts})]

    walls = by_color(layout['walls'], 0.9)
    trim = by_color(layout['trim'], 0.5)
    base = by_color(layout['base'], 0.95) if layout['base'] else []
    glass = Part('vidro-janela', plain('vidro-janela', L.hex_color('#bcd7e0'), 0.05, opacity=0.22),
                 layout['glass']['position'], layout['glass']['normal'], layout['glass']['index'])
    floors = {}
    for floor in layout['floors']:
        source = kit[floor['kind']][0].material
        uv = np.array(floor['uv']).reshape(-1, 2)
        part = Part(floor['kind'], {**source, 'occlusion': None}, floor['position'], floor['normal'],
                    floor['index'], np.column_stack((uv[:, 0], -uv[:, 1])))
        part.position += [floor['at'][0], 0, floor['at'][1]]
        floors.setdefault(floor['kind'], []).append(part)
    floors = [merge(group, name, group[0].material) for name, group in sorted(floors.items())]

    solids = [blender_object(p, materials) for p in (*furniture, *trim) if not p.material['blend']]
    wall_objects = [blender_object(p, materials) for p in walls]
    samples = 16 if DRAFT else 128

    # Paredes: um atlas só para as faces, com o canto e o encontro com o piso escurecidos.
    ground = blender_object(merge([Part('g', None, f.position, f.normal, f.index) for f in floors],
                                  'g', plain('g', (0.5, 0.5, 0.5), 1)), materials)
    L.unwrap(wall_objects, margin=0.002)
    image = L.bake(wall_objects, 'oclusao-paredes', 1024, samples=samples, distance=0.6, margin=4)
    path = os.path.join(temp, 'oclusao-paredes.png')
    shade = L.pixels(image).copy()
    # Preto total é face escondida dentro de outra parede ou espaço vazio do atlas. Clareia os dois,
    # senão o preto vaza para as faces vizinhas quando a textura encolhe com a distância.
    shade[shade[:, :, 0] < 0.04, :3] = 0.9
    save_png(shade, path)
    baked = []
    for part, obj in zip(walls, wall_objects):
        uv = np.empty(len(obj.data.loops) * 2, np.float32)
        obj.data.uv_layers['UVMap'].data.foreach_get('uv', uv)
        flat = part.index.ravel()
        # O corte é escuro e tem quinas sobrepostas: fica liso.
        info = part.material if part.name == 'corte' else {**part.material, 'occlusion': {'image': path}}
        baked.append(Part(part.name, info, part.position[flat], part.normal[flat],
                          np.arange(len(flat)), uv.reshape(-1, 2)))
        # O pôster lê o atlas pelo material novo.
        obj.data.materials[0] = blender_material(info)

    # Piso: a textura se repete em metros, então a sombra vai numa película própria, 2 mm acima.
    width, depth = layout['size']
    film = merge([Part('f', None, f.position + [0, 0.002, 0], f.normal, f.index) for f in floors], 'sombra', None)
    film.uv = np.column_stack((film.position[:, 0] / width, 1 - film.position[:, 2] / depth))
    film.material = plain('sombra', (0, 0, 0), 1.0, metallic=1.0)
    bpy.data.objects.remove(ground)
    film_object = blender_object(film, materials)
    image = L.bake([film_object], 'sombra', 1024, samples=samples, distance=0.45, margin=4)
    dark = L.blur((1 - L.pixels(image)[:, :, 0]) * 0.8, 1.2)
    rgba = np.zeros((*dark.shape, 4), np.float32)
    rgba[:, :, 3] = dark
    path = os.path.join(temp, 'sombra.png')
    save_png(rgba, path)
    film.material = {**film.material, 'map': {'image': path}, 'blend': True}
    film_object.data.materials[0] = blender_material(film.material)
    for part in (*floors, *base, glass, *[p for p in furniture if p.material['blend']]):
        blender_object(part, materials)
    return [*floors, film, *base, *baked, *trim, *furniture, glass]


# ---------- USD ----------

def texture_file(path, keep_alpha, temp, cache):
    """Textura no formato aceito pelo Quick Look: JPEG, ou PNG quando o alfa importa."""
    if (path, keep_alpha) not in cache:
        name = os.path.splitext(os.path.basename(path))[0] + ('.png' if keep_alpha else '.jpg')
        image = bpy.data.images.load(path, check_existing=False)
        image.pixels[0]  # lê o arquivo antes de trocar o caminho
        target = os.path.join(temp, 'usd', name)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        image.filepath_raw = target
        image.file_format = 'PNG' if keep_alpha else 'JPEG'
        image.save(quality=88)
        bpy.data.images.remove(image)
        cache[path, keep_alpha] = name
    return cache[path, keep_alpha]


def usd_material(stage, path, info, temp, cache):
    material = UsdShade.Material.Define(stage, path)
    surface = UsdShade.Shader.Define(stage, f'{path}/Superficie')
    surface.CreateIdAttr('UsdPreviewSurface')
    material.CreateSurfaceOutput().ConnectToSource(surface.ConnectableAPI(), 'surface')

    def value(name, kind, data):
        surface.CreateInput(name, kind).Set(data)

    color = Gf.Vec3f(*info['color'][:3])
    value('roughness', Sdf.ValueTypeNames.Float, info['roughness'])
    value('metallic', Sdf.ValueTypeNames.Float, info['metallic'])
    value('emissiveColor', Sdf.ValueTypeNames.Color3f, Gf.Vec3f(*info['emissive']))
    if info['clearcoat']:
        value('clearcoat', Sdf.ValueTypeNames.Float, info['clearcoat'])
        value('clearcoatRoughness', Sdf.ValueTypeNames.Float, 0.03)
    if info['map'] or info['occlusion']:
        reader = UsdShade.Shader.Define(stage, f'{path}/Uv')
        reader.CreateIdAttr('UsdPrimvarReader_float2')
        reader.CreateInput('varname', Sdf.ValueTypeNames.String).Set('st')
        reader.CreateOutput('result', Sdf.ValueTypeNames.Float2)

    def texture(name, image, alpha, space, scale=None):
        shader = UsdShade.Shader.Define(stage, f'{path}/{name}')
        shader.CreateIdAttr('UsdUVTexture')
        shader.CreateInput('file', Sdf.ValueTypeNames.Asset).Set(
            Sdf.AssetPath(texture_file(image, alpha, temp, cache)))
        shader.CreateInput('sourceColorSpace', Sdf.ValueTypeNames.Token).Set(space)
        for axis in ('wrapS', 'wrapT'):
            shader.CreateInput(axis, Sdf.ValueTypeNames.Token).Set('repeat')
        shader.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(reader.ConnectableAPI(), 'result')
        if scale:
            shader.CreateInput('scale', Sdf.ValueTypeNames.Float4).Set(Gf.Vec4f(*scale))
        return shader

    if info['map']:
        scale = None if tuple(color) == (1, 1, 1) else (*color, 1)
        shader = texture('Cor', info['map']['image'], info['blend'], 'sRGB', scale)
        shader.CreateOutput('rgb', Sdf.ValueTypeNames.Float3)
        surface.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).ConnectToSource(
            shader.ConnectableAPI(), 'rgb')
        if info['blend']:
            shader.CreateOutput('a', Sdf.ValueTypeNames.Float)
            surface.CreateInput('opacity', Sdf.ValueTypeNames.Float).ConnectToSource(
                shader.ConnectableAPI(), 'a')
    else:
        value('diffuseColor', Sdf.ValueTypeNames.Color3f, color)
        if info['blend']:
            value('opacity', Sdf.ValueTypeNames.Float, info['color'][3])
    if info['occlusion']:
        shader = texture('Oclusao', info['occlusion']['image'], False, 'raw')
        shader.CreateOutput('r', Sdf.ValueTypeNames.Float)
        surface.CreateInput('occlusion', Sdf.ValueTypeNames.Float).ConnectToSource(
            shader.ConnectableAPI(), 'r')
    return material


def write_usdz(path, title, parts, scale, temp):
    everything = np.concatenate([p.position for p in parts])
    low, high = everything.min(axis=0), everything.max(axis=0)
    center = np.array([(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2])
    folder = os.path.join(temp, 'usd')
    os.makedirs(folder, exist_ok=True)
    layer = os.path.join(folder, 'modelo.usdc')
    stage = Usd.Stage.CreateNew(layer)
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    UsdGeom.SetStageMetersPerUnit(stage, 1)
    root = UsdGeom.Xform.Define(stage, '/Modelo')
    stage.SetDefaultPrim(root.GetPrim())
    Usd.ModelAPI(root).SetKind(Kind.Tokens.component)
    root.GetPrim().SetMetadata('displayName', title)
    # O Quick Look procura um plano horizontal (mesa ou chão) para pousar o objeto.
    root.GetPrim().SetMetadata(
        'apiSchemas', Sdf.TokenListOp.Create(prependedItems=['Preliminary_AnchoringAPI']))
    for name, token in (('preliminary:anchoring:type', 'plane'),
                        ('preliminary:planeAnchoring:alignment', 'horizontal')):
        root.GetPrim().CreateAttribute(name, Sdf.ValueTypeNames.Token, False,
                                       Sdf.VariabilityUniform).Set(token)
    cache, materials = {}, {}
    for i, part in enumerate(parts):
        name = Tf.MakeValidIdentifier(part.name)
        if name not in materials:
            materials[name] = usd_material(stage, f'/Modelo/Materiais/{name}', part.material, temp, cache)
        mesh = UsdGeom.Mesh.Define(stage, f'/Modelo/Malha_{i:02d}_{name}')
        position = ((part.position - center) * scale).astype(np.float32)
        mesh.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(position))
        mesh.CreateFaceVertexCountsAttr(Vt.IntArray.FromNumpy(np.full(len(part.index), 3, np.int32)))
        mesh.CreateFaceVertexIndicesAttr(
            Vt.IntArray.FromNumpy(part.index.astype(np.int32).ravel()))
        mesh.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(part.normal.astype(np.float32)))
        mesh.SetNormalsInterpolation(UsdGeom.Tokens.vertex)
        mesh.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
        mesh.CreateExtentAttr(Vt.Vec3fArray.FromNumpy(np.stack((position.min(axis=0), position.max(axis=0)))))
        if part.uv is not None:
            UsdGeom.PrimvarsAPI(mesh).CreatePrimvar(
                'st', Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.vertex,
            ).Set(Vt.Vec2fArray.FromNumpy(part.uv.astype(np.float32)))
        UsdShade.MaterialBindingAPI.Apply(mesh.GetPrim()).Bind(materials[name])
    stage.Save()
    del stage
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_STORED) as package:
        # O USD vem primeiro, e cada arquivo começa num múltiplo de 64 bytes.
        for name in ('modelo.usdc', *sorted(set(cache.values()))):
            info = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 0
            start = package.fp.tell() + 30 + len(name)
            pad = -(start + 4) % 64
            info.extra = b'\x86\x19' + pad.to_bytes(2, 'little') + bytes(pad)
            with open(os.path.join(folder, name), 'rb') as file:
                package.writestr(info, file.read())
    size = (high - low) * scale
    return [round(float(v), 4) for v in size], int(sum(len(p.index) for p in parts))


# ---------- Miniaturas ----------

def thumbnail(job, parts, layout):
    points = np.concatenate([p.position for p in parts])
    low, high = points.min(axis=0), points.max(axis=0)
    bpy.context.scene.render.film_transparent = True
    if layout is None:
        center = (low + high) / 2
        turn, tilt, fov = -8, 16, 32
        distance = max((high[0] - low[0]) * 1.95, (high[1] - low[1]) * 1.85)
    else:
        center, reach = (low + high) / 2, math.hypot(high[0] - low[0], high[2] - low[2])
        turn, tilt, fov, distance = -25, 48, 32, reach * 1.72
    a, e = math.radians(turn), math.radians(tilt)
    eye = center + distance * np.array([math.cos(e) * math.sin(a), math.sin(e), math.cos(e) * math.cos(a)])
    if layout and job['view'] == 'real':
        # Na altura dos olhos, do fundo da sala para a varanda.
        eye, center, fov = np.array(layout['eye']), np.array(layout['look']), 62
        # Céu claro só para a câmera: o alfa do vidro sairia granulado.
        bpy.ops.mesh.primitive_uv_sphere_add(radius=60, location=L.three(*center))
        sky = bpy.context.active_object
        sky.data.materials.append(L.material('ceu', '#000000', 1, emission='#cfe0ea'))
        for ray in ('diffuse', 'glossy', 'shadow'):
            setattr(sky, f'visible_{ray}', False)
    sun = (-1.6, 3, 1.8) if layout is None else (9, 11, 3.5)
    L.studio_light(0.95, [('sol', sun, (0, 0, 0), 2.2, '#fff4e0')])
    L.camera(L.three(*eye), L.three(*center), fov, clip_end=1000)
    L.render(job['thumb'], 8 if DRAFT else 48, *THUMB)


with open(sys.argv[-1], encoding='utf8') as jobs_file:
    JOBS = json.load(jobs_file)
for job in JOBS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    nodes = load_kit(job['kit'])
    with tempfile.TemporaryDirectory() as folder:
        plan = None
        if job.get('layout'):
            with open(job['layout'], encoding='utf8') as file:
                plan = json.load(file)
            pieces = build_plan(plan, nodes, folder)
        else:
            # A sombra assada do palco sai: na mesa real, a sombra é a do Quick Look.
            pieces = orient([p for group in nodes.values() for p in group if p.name != 'sombra'])
            shared = {}
            for piece in pieces:
                blender_object(piece, shared)
        thumbnail(job, pieces, plan)
        metres, triangles = write_usdz(job['usdz'], job['titulo'], pieces, job['scale'], folder)
    with open(job['report'], 'w', encoding='utf8') as file:
        json.dump({'blender': bpy.app.version_string, 'size': metres, 'triangles': triangles}, file)
    print(f"USDZ: {job['id']} {os.path.getsize(job['usdz'])} B, {triangles} triângulos, {metres} m")
