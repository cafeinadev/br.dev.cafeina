"""CS12 · Acabamento arquitetônico sobre a montagem aprovada.

apply() troca materiais por versões CS12 e acrescenta costuras e vivos no estofado.
Nenhum objeto do cenário sai do lugar e nenhum vértice muda. Os materiais que os presets
de CS11 controlam (céu, água, difusores, vidro e telas) ficam como estão.
"""

import json
import math
from pathlib import Path
from random import Random

import bmesh
import bpy
import lab3d
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / 'creative/3d/cafeina-studio/acabamento.json'
PREFIX = 'CS12.'
GRAIN = 'CS12.veio'
CHANCE = 'CS12.sorte'
# O cais troca de material com a chuva em studio_presets.
KEEP = {'CS09.recife.Cais'}


def catalog():
    return json.loads(CATALOG.read_text(encoding='utf8'))


class _Graph:
    """Atalhos de nós. Cada método devolve a saída que interessa."""

    def __init__(self, mat):
        self.tree = mat.node_tree
        self.shader = self.tree.nodes['Principled BSDF']

    def node(self, kind, **inputs):
        node = self.tree.nodes.new('ShaderNode' + kind)
        for key, value in inputs.items():
            self.set(node.inputs[key], value)
        return node

    def set(self, socket, value):
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = value

    def math(self, op, a, b=0.0, clamp=False):
        node = self.tree.nodes.new('ShaderNodeMath')
        node.operation, node.use_clamp = op, clamp
        self.set(node.inputs[0], a)
        if len(node.inputs) > 1 and op not in ('SINE', 'ABSOLUTE', 'FRACT'):
            self.set(node.inputs[1], b)
        return node.outputs[0]

    def vec(self, op, a, b=None, scale=None):
        node = self.tree.nodes.new('ShaderNodeVectorMath')
        node.operation = op
        self.set(node.inputs[0], a)
        if b is not None:
            self.set(node.inputs[1], b)
        if scale is not None:
            self.set(node.inputs['Scale'], scale)
        return node.outputs['Value' if op in ('DOT_PRODUCT', 'LENGTH') else 'Vector']

    def noise(self, where, scale, detail=4.0, rough=0.55):
        node = self.node('TexNoise', Vector=where, Scale=scale, Detail=detail, Roughness=rough)
        return node.outputs['Fac']

    def range(self, value, a, b, c, d):
        node = self.node('MapRange', Value=value)
        for key, v in (('From Min', a), ('From Max', b), ('To Min', c), ('To Max', d)):
            self.set(node.inputs[key], v)
        return node.outputs['Result']

    def mix(self, factor, a, b, mode='MIX'):
        node = self.tree.nodes.new('ShaderNodeMix')
        node.data_type, node.blend_type = 'RGBA', mode
        self.set(node.inputs[0], factor)
        for socket, value in ((node.inputs[6], a), (node.inputs[7], b)):
            self.set(socket, lab3d.hex_color(value) if isinstance(value, str) else value)
        return node.outputs[2]

    def bump(self, height, distance, normal=None, strength=1.0):
        node = self.node('Bump', Height=height, Distance=distance, Strength=strength)
        if normal:
            self.set(node.inputs['Normal'], normal)
        return node.outputs[0]

    def place(self, unit):
        """Posição local em metros, deslocada por peça para o desenho não se repetir."""
        chance = self.tree.nodes.new('ShaderNodeAttribute')
        chance.attribute_name = CHANCE
        who = self.tree.nodes.new('ShaderNodeObjectInfo').outputs['Random']
        luck = self.math('FRACT', self.math('ADD', chance.outputs['Fac'], who))
        self.luck = luck
        white = self.node('TexWhiteNoise')
        white.noise_dimensions = '1D'
        self.set(white.inputs['W'], luck)
        shift = self.vec('SCALE', white.outputs['Color'], scale=7.0)
        where = self.tree.nodes.new('ShaderNodeTexCoord').outputs['Object']
        if unit != 1:
            where = self.vec('SCALE', where, scale=unit)
        self.local = where
        self.at = self.vec('ADD', where, shift)
        return self.at

    def tone(self, color, hue, value):
        """Diferença de tom entre peças do mesmo material."""
        node = self.node('HueSaturation', Color=color)
        second = self.math('FRACT', self.math('MULTIPLY', self.luck, 17.3))
        self.set(node.inputs['Hue'], self.range(second, 0, 1, 0.5 - hue, 0.5 + hue))
        self.set(node.inputs['Value'], self.range(self.luck, 0, 1, 1 - value, 1 + value))
        return node.outputs[0]

    def finish(self, color=None, rough=None, normal=None):
        for key, value in (('Base Color', color), ('Roughness', rough), ('Normal', normal)):
            if value is not None:
                self.set(self.shader.inputs[key], value)


def _wood(g, p):
    at = g.place(1)
    axis = g.tree.nodes.new('ShaderNodeAttribute')
    axis.attribute_name = GRAIN
    along = g.vec('DOT_PRODUCT', at, axis.outputs['Vector'])
    across = g.vec('SUBTRACT', at, g.vec('SCALE', axis.outputs['Vector'], scale=along))

    def stretched(side, length):
        return g.vec(
            'ADD',
            g.vec('SCALE', across, scale=side),
            g.vec('SCALE', axis.outputs['Vector'], scale=g.math('MULTIPLY', along, length)),
        )

    # Anéis em volta de um miolo fora da peça, entortados por um ruído longo.
    bend = g.noise(stretched(5, 0.55), 1, 3)
    heart = g.vec('LENGTH', g.vec('MODULO', across, (0.9, 0.9, 0.9)))
    rings = g.math('ADD', g.math('MULTIPLY', heart, 1 / p['anelM']), g.math('MULTIPLY', bend, 9.0))
    ring = g.range(g.math('SINE', g.math('MULTIPLY', rings, math.tau)), -1, 1, 0, 1)
    ring = g.math('POWER', ring, 1.7)
    fiber = g.noise(stretched(420, 7), 1, 3, 0.65)
    pore = g.range(g.noise(stretched(900, 16), 1, 1), 0.60, 0.70, 0, 1)
    cloud = g.noise(stretched(7, 0.9), 1, 3)
    shade = g.math('MULTIPLY', ring, 0.42)
    shade = g.math('ADD', shade, g.range(fiber, 0.25, 0.75, 0, 0.36))
    shade = g.math('ADD', shade, g.range(cloud, 0.3, 0.7, 0, 0.3), clamp=True)
    color = g.mix(shade, p['claro'], p['escuro'])
    color = g.mix(g.math('MULTIPLY', pore, 0.45), color, p['poro'])
    color = g.tone(color, 0.006, p['variacao'])
    rough = g.math(
        'ADD',
        g.range(fiber, 0.3, 0.7, p['rugosidade'] - 0.05, p['rugosidade'] + 0.07),
        g.math('MULTIPLY', pore, 0.12),
    )
    height = g.math('SUBTRACT', g.math('MULTIPLY', fiber, 0.35), pore)
    g.finish(color, rough, g.bump(height, p['relevoM']))


def _pits(g, at, scale, chance, size):
    """Bolhas de ar esparsas: 1 no fundo do poro, 0 fora."""
    cells = g.node('TexVoronoi', Vector=at, Scale=scale)
    rnd = g.node('SeparateColor', Color=cells.outputs['Color'])
    radius = g.math('MULTIPLY', g.math('SUBTRACT', rnd.outputs[0], 1 - chance), size / chance)
    return g.math('MULTIPLY', g.math('SUBTRACT', radius, cells.outputs['Distance']), 9, clamp=True)


def _concrete(g, p):
    at = g.place(1)
    cloud = g.noise(at, 1.1, 5, 0.6)
    patch = g.noise(at, 6.5, 4, 0.6)
    sand = g.noise(at, 240, 3, 0.7)
    tone = g.math('ADD', g.range(cloud, 0.3, 0.7, 0, 0.62), g.range(patch, 0.3, 0.7, 0, 0.3))
    tone = g.math('ADD', tone, g.range(sand, 0.3, 0.7, -0.06, 0.1), clamp=True)
    color = g.mix(tone, p['claro'], p['escuro'])
    wobble = g.vec(
        'ADD',
        at,
        g.vec('SCALE', g.node('TexNoise', Vector=at, Scale=90.0).outputs['Color'], scale=0.006),
    )
    pits = g.math('MAXIMUM', _pits(g, wobble, 24, 0.34, 0.16), _pits(g, wobble, 75, 0.3, 0.24))
    color = g.mix(g.math('MULTIPLY', pits, 0.72), color, p['poro'])
    color = g.tone(color, 0.003, p['variacao'])
    rough = g.range(patch, 0.3, 0.7, p['rugosidade'] - 0.07, p['rugosidade'] + 0.08)
    fine = g.bump(sand, 0.00035)
    normal = g.bump(g.math('SUBTRACT', g.math('MULTIPLY', patch, 0.25), pits), p['relevoM'], fine)
    g.finish(color, rough, normal)


def _floor(g, p):
    at = g.place(1)
    cloud = g.noise(at, 0.8, 6, 0.62)
    patch = g.noise(at, 4.5, 5, 0.62)
    grit = g.noise(at, 170, 3, 0.7)
    tone = g.math('ADD', g.range(cloud, 0.28, 0.72, 0, 0.6), g.range(patch, 0.3, 0.7, 0, 0.34))
    tone = g.math('ADD', tone, g.range(grit, 0.3, 0.7, -0.08, 0.1), clamp=True)
    color = g.mix(tone, p['claro'], p['escuro'])
    # Agregado miúdo que aparece no polimento.
    stone = g.node('TexVoronoi', Vector=at, Scale=120.0)
    rnd = g.node('SeparateColor', Color=stone.outputs['Color'])
    chip = g.math(
        'MULTIPLY',
        g.range(rnd.outputs[0], 0.78, 0.84, 0, 1),
        g.range(stone.outputs['Distance'], 0.24, 0.34, 1, 0),
    )
    color = g.mix(g.math('MULTIPLY', chip, 0.34), color, p['agregado'])
    color = g.tone(color, 0.002, p['variacao'])
    smear = g.noise(g.vec('MULTIPLY', at, (1.0, 1.5, 1.0)), 2.2, 5, 0.6)
    rough = g.range(smear, 0.28, 0.72, p['rugosidade'] - 0.05, p['rugosidade'] + 0.1)
    g.finish(color, rough, g.bump(g.noise(at, 11, 2), p['relevoM']))


def _leather(g, p):
    at = g.place(1)
    warp = g.vec(
        'ADD',
        at,
        g.vec('SCALE', g.node('TexNoise', Vector=at, Scale=160.0).outputs['Color'], scale=0.0022),
    )
    cell = g.node('TexVoronoi', Vector=warp, Scale=p['graoPorM'])
    cell.feature = 'DISTANCE_TO_EDGE'
    grain = g.range(cell.outputs['Distance'], 0, 0.22, 0, 1)
    crease = g.noise(g.vec('MULTIPLY', at, (1.0, 1.0, 2.0)), 26, 5, 0.6)
    cloud = g.noise(at, 5, 4)
    color = g.mix(g.range(cloud, 0.3, 0.7, 0, 1), p['claro'], p['escuro'])
    color = g.mix(g.math('MULTIPLY', g.math('SUBTRACT', 1.0, grain), 0.4), color, p['poro'])
    color = g.tone(color, 0.004, p['variacao'])
    rough = g.range(crease, 0.3, 0.7, p['rugosidade'] - 0.06, p['rugosidade'] + 0.1)
    normal = g.bump(crease, 0.0016, None)
    g.finish(color, rough, g.bump(grain, p['relevoM'], normal))


def _weave(g, p):
    at = g.place(1)
    turn = math.tau * p['fiosPorM'] / 2
    parts = g.node(
        'SeparateXYZ',
        Vector=g.vec(
            'ADD',
            g.local,
            g.vec(
                'SCALE', g.node('TexNoise', Vector=at, Scale=55.0).outputs['Color'], scale=0.0016
            ),
        ),
    )
    waves = [g.math('SINE', g.math('MULTIPLY', axis, turn)) for axis in parts.outputs]
    knot = g.math('ADD', g.math('ADD', waves[0], waves[1]), waves[2])
    knot = g.range(knot, -2, 2, 0, 1)
    fuzz = g.noise(at, 900, 2, 0.7)
    cloud = g.noise(at, 9, 4)
    tone = g.math('ADD', g.math('MULTIPLY', knot, 0.5), g.math('MULTIPLY', cloud, 0.5))
    color = g.mix(tone, p['escuro'], p['claro'])
    color = g.tone(color, 0.004, p['variacao'])
    height = g.math('ADD', knot, g.math('MULTIPLY', fuzz, 0.5))
    g.finish(color, p['rugosidade'], g.bump(height, p['relevoM']))
    g.shader.inputs['Sheen Weight'].default_value = p.get('penugem', 0.18)


def _ceramic(g, p):
    at = g.place(p.get('unidade', 1))
    body = g.noise(at, 16, 5, 0.6)
    speck = _pits(g, at, 260, 0.16, 0.3)
    dry = p.get('poroso', False)
    color = g.mix(g.range(body, 0.3, 0.7, 0, 1), p['claro'], p['escuro'])
    if p.get('pinta'):
        color = g.mix(g.math('MULTIPLY', speck, p['pinta']), color, p['poro'])
    color = g.tone(color, 0.004, p['variacao'])
    rough = g.range(g.noise(at, 48, 4), 0.3, 0.7, p['rugosidade'] - 0.04, p['rugosidade'] + 0.06)
    wave = g.bump(g.noise(at, 34 if not dry else 120, 3), p['relevoM'])
    if dry:
        wave = g.bump(g.math('SUBTRACT', 1.0, speck), 0.0006, wave)
    g.finish(color, rough, wave)
    if g.shader.inputs['Coat Weight'].default_value:
        g.set(g.shader.inputs['Coat Normal'], wave)


def _stone(g, p):
    at = g.place(1)
    cloud = g.noise(at, 14, 5, 0.65)
    grit = g.noise(at, 210, 4, 0.75)
    grain = g.noise(at, 95, 3, 0.6)
    cells = g.node('TexVoronoi', Vector=at, Scale=420.0)
    rnd = g.node('SeparateColor', Color=cells.outputs['Color'])
    fleck = g.math(
        'MULTIPLY',
        g.range(rnd.outputs[0], 0.90, 0.95, 0, 1),
        g.range(cells.outputs['Distance'], 0.25, 0.4, 1, 0),
    )
    tone = g.math('ADD', g.range(cloud, 0.3, 0.7, 0, 0.2), g.range(grit, 0.35, 0.65, 0, 0.25))
    tone = g.math('ADD', tone, g.range(grain, 0.4, 0.6, 0, 0.55))
    color = g.mix(tone, p['escuro'], p['claro'])
    color = g.mix(g.math('MULTIPLY', fleck, 0.45), color, p['poro'])
    rough = g.range(grit, 0.3, 0.7, p['rugosidade'] - 0.05, p['rugosidade'] + 0.08)
    g.finish(color, rough, g.bump(grit, p['relevoM']))


def _worn(g, p):
    """Uso leve em metal, plástico e papel: o brilho varia e a cor muda pouco entre peças."""
    at = g.place(p.get('unidade', 1))
    base = g.shader.inputs['Roughness'].default_value
    smear = g.noise(at, 9, 5, 0.65)
    fine = g.noise(at, 130, 3, 0.7)
    spread = p['rugosidade']
    rough = g.math(
        'ADD',
        g.range(smear, 0.3, 0.7, base - spread, base + spread),
        g.range(fine, 0.3, 0.7, -spread / 3, spread / 3),
    )
    color = tuple(g.shader.inputs['Base Color'].default_value)
    shaded = g.mix(g.range(smear, 0.3, 0.7, 0, p['cor']), color, '#101010')
    shaded = g.tone(shaded, 0.002, p['variacao'])
    normal = None
    if not g.shader.inputs['Normal'].is_linked:
        normal = g.bump(fine, p['relevoM'])
    g.finish(shaded, rough, normal)


def _leaf(g, p):
    """Mantém a cor da folha e deixa parte da luz atravessar a lâmina."""
    at = g.place(1)
    source = g.shader.inputs['Base Color']
    color = source.links[0].from_socket if source.is_linked else tuple(source.default_value)
    color = g.tone(color, 0.018, p['variacao'])
    g.finish(color, g.range(g.noise(at, 30), 0.3, 0.7, 0.3, 0.5))
    thin = g.node('BsdfTranslucent', Color=g.mix(0.35, color, '#b7d36a', 'MIX'))
    mix = g.node('MixShader', Fac=p['luz'])
    out = g.tree.nodes['Material Output'].inputs['Surface']
    g.tree.links.new(g.shader.outputs[0], mix.inputs[1])
    g.tree.links.new(thin.outputs[0], mix.inputs[2])
    g.tree.links.new(mix.outputs[0], out)


KINDS = {
    'madeira': _wood,
    'concreto': _concrete,
    'piso': _floor,
    'couro': _leather,
    'trama': _weave,
    'ceramica': _ceramic,
    'pedra': _stone,
    'uso': _worn,
    'folha': _leaf,
}


def _clean(mat):
    """Tira a textura anterior e conserva os valores fixos do Principled."""
    tree = mat.node_tree
    for node in list(tree.nodes):
        if node.type not in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
            tree.nodes.remove(node)


def _islands(mesh):
    parent = list(range(len(mesh.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for a, b in mesh.edge_keys:
        parent[find(a)] = find(b)
    return [find(i) for i in range(len(parent))]


def _mark(mesh):
    """Grava por face o eixo longo e um número por peça solta. Os vértices não mudam."""
    if GRAIN in mesh.attributes:
        return
    roots = _islands(mesh)
    low, high = {}, {}
    for root, vertex in zip(roots, mesh.vertices):
        a = low.setdefault(root, list(vertex.co))
        b = high.setdefault(root, list(vertex.co))
        for i, value in enumerate(vertex.co):
            a[i], b[i] = min(a[i], value), max(b[i], value)
    rng = Random(mesh.name)
    chance = {root: rng.random() for root in low}
    axes = {}
    for root in low:
        size = [b - a for a, b in zip(low[root], high[root])]
        axis = [0.0, 0.0, 0.0]
        axis[size.index(max(size))] = 1.0
        axes[root] = axis
    faces = [roots[face.vertices[0]] for face in mesh.polygons]
    grain = mesh.attributes.new(GRAIN, 'FLOAT_VECTOR', 'FACE')
    grain.data.foreach_set('vector', [v for root in faces for v in axes[root]])
    luck = mesh.attributes.new(CHANCE, 'FLOAT', 'FACE')
    luck.data.foreach_set('value', [chance[root] for root in faces])


def _materials(data):
    """Uma versão CS12 por material do catálogo. Os originais seguem no arquivo."""
    swap = {}
    for name, entry in data['materiais'].items():
        source = bpy.data.materials.get(name)
        if not source:
            continue
        mat = source.copy()
        mat.name = PREFIX + name
        params = {**data['tipos'].get(entry['tipo'], {}), **entry}
        if entry['tipo'] not in ('uso', 'folha'):
            _clean(mat)
        elif (
            entry['tipo'] == 'uso'
            and mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].is_linked
        ):
            raise ValueError(name + ' já tem textura de cor')
        KINDS[entry['tipo']](_Graph(mat), params)
        swap[source] = mat
    return swap


def _assign(swap):
    for obj in bpy.data.objects:
        if obj.type not in {'MESH', 'CURVE'} or obj.name in KEEP:
            continue
        used = False
        for slot in obj.material_slots:
            if slot.material in swap:
                slot.material = swap[slot.material]
                used = True
            elif slot.material in swap.values():
                used = True
        if used and obj.type == 'MESH':
            _mark(obj.data)


def _put(name, bm, mat, matrix):
    mesh = bpy.data.meshes.new(PREFIX + name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(PREFIX + name, mesh)
    obj.matrix_world = matrix
    collection = bpy.data.collections.get(PREFIX + 'Acabamento')
    if not collection:
        collection = bpy.data.collections.new(PREFIX + 'Acabamento')
        bpy.context.scene.collection.children.link(collection)
    collection.objects.link(obj)
    return obj


def _loop(half, radius, angle, lift=0.0):
    """Contorno da almofada na altura em que a quina arredondada tem o ângulo dado.

    Devolve pontos e normais no espaço local, a cada milímetro aproximadamente.
    """
    flat, rise = (radius + lift) * math.cos(angle), (radius + lift) * math.sin(angle)
    x, y = half.x - radius, half.y - radius
    points = []
    for i, (cx, cy) in enumerate(((x, y), (-x, y), (-x, -y), (x, -y))):
        for j in range(25):
            turn = math.pi / 2 * (i + j / 24)
            out = Vector((math.cos(turn), math.sin(turn), 0))
            center = Vector((cx, cy, half.z - radius + rise))
            normal = out * math.cos(angle) + Vector((0, 0, math.sin(angle)))
            points.append((center + out * flat, normal))
    return points


def _walk(points, step):
    """Anda pelo contorno fechado em passos iguais. Devolve ponto, direção e normal."""
    total = 0.0
    spans = []
    for (a, n), (b, _) in zip(points, points[1:] + points[:1]):
        spans.append((total, a, b, n))
        total += (b - a).length
    count = round(total / step)
    index = 0
    for i in range(count):
        want = total * i / count
        while index + 1 < len(spans) and spans[index + 1][0] <= want:
            index += 1
        start, a, b, n = spans[index]
        way = (b - a).normalized()
        yield a + way * (want - start), way, n


def _upholstery(data, mats):
    """Vivo e costura dupla nas quinas do estofado. A malha original fica como está."""
    sew = data['costura']
    for name in sew['pecas']:
        cushion = bpy.data.objects.get(name)
        if not cushion:
            continue
        bevel = cushion.modifiers['Chanfro']
        # A quina em três segmentos mostra facetas em close. O raio continua o mesmo.
        bevel.segments = 12
        radius = bevel.width
        half = Vector(max(abs(v.co[i]) for v in cushion.data.vertices) for i in range(3))
        thin = min(range(3), key=lambda i: half[i])
        # Gira o contorno para a face larga da almofada.
        turn = {
            0: Matrix.Rotation(math.pi / 2, 4, 'Y'),
            1: Matrix.Rotation(math.pi / 2, 4, 'X'),
            2: Matrix.Identity(4),
        }[thin]
        size = Vector(tuple(abs(v) for v in turn.inverted() @ half))
        where = cushion.matrix_world @ turn
        cord, thread = bmesh.new(), bmesh.new()
        for face in (1, -1):
            # Espelha o contorno sem inverter as faces: meia volta em torno de X.
            flip = Matrix.Identity(4) if face == 1 else Matrix.Rotation(math.pi, 4, 'X')
            ring = [p for p, _ in _loop(size, radius, math.radians(45))]
            normals = [n for _, n in _loop(size, radius, math.radians(45))]
            sides, rows = 10, []
            count = len(ring)
            for i in range(count):
                way = (ring[(i + 1) % count] - ring[i - 1]).normalized()
                side = way.cross(normals[i]).normalized()
                rows.append(
                    [
                        cord.verts.new(
                            flip
                            @ (
                                ring[i]
                                + sew['vivoM']
                                * (
                                    side * math.cos(math.tau * j / sides)
                                    + normals[i] * math.sin(math.tau * j / sides)
                                )
                            )
                        )
                        for j in range(sides)
                    ]
                )
            for i in range(count):
                a, b = rows[i], rows[(i + 1) % count]
                for j in range(sides):
                    k = (j + 1) % sides
                    cord.faces.new((a[j], a[k], b[k], b[j])).smooth = True
            for angle in (45 - sew['afastamentoGraus'], 45 + sew['afastamentoGraus']):
                path = _loop(size, radius, math.radians(angle), sew['linhaM'] * 0.3)
                for spot, way, normal in _walk(path, sew['passoM']):
                    side = normal.cross(way).normalized()
                    basis = Matrix((way, side, normal)).transposed().to_4x4()
                    basis.translation = spot
                    shape = Matrix.Diagonal((sew['pontoM'] / 2, sew['linhaM'], sew['linhaM'], 1))
                    made = bmesh.ops.create_icosphere(
                        thread, subdivisions=1, radius=1, matrix=flip @ basis @ shape
                    )
                    for vertex in made['verts']:
                        for f in vertex.link_faces:
                            f.smooth = True
        bmesh.ops.recalc_face_normals(cord, faces=cord.faces[:])
        label = name.split('.', 1)[1]
        _put(label + '.Vivo', cord, mats[bpy.data.materials['CS05.Couro caramelo']], where)
        line = bpy.data.materials.get(PREFIX + 'Linha') or lab3d.material(
            PREFIX + 'Linha', sew['cor'], 0.72
        )
        _put(label + '.Pontos', thread, line, where)


def _supports(data, swap):
    """Fixações que faltavam: tirantes, espaçadores e calços. Nada que já existia se move."""
    for item in data['apoios']:
        target = bpy.data.objects.get(item['peca'])
        if not target:
            continue
        mesh = bmesh.new()
        low, high = Vector(item['de']), Vector(item['ate'])
        way = high - low
        for dx, dy, dz in item.get('repeticoes', [[0, 0, 0]]):
            bmesh.ops.create_cone(
                mesh,
                cap_ends=True,
                segments=24,
                radius1=item['raioM'],
                radius2=item['raioM'],
                depth=way.length,
                matrix=Matrix.Translation((low + high) / 2 + Vector((dx, dy, dz)))
                @ way.to_track_quat('Z', 'Y').to_matrix().to_4x4(),
            )
        mat = bpy.data.materials[item['material']]
        _put('Apoio.' + item['nome'], mesh, swap.get(mat, mat), Matrix.Identity(4))


def _replace(data):
    """Detalhe antigo que o acabamento refez. O objeto continua na cena, fora do render."""
    for name in data['substitui']:
        old = bpy.data.objects.get(name)
        if old:
            old.hide_render = True


def _rounds(data):
    """Assento redondo com 24 lados mostra quinas no contorno. A malha original não muda."""
    for name in data['arredondar']:
        seat = bpy.data.objects.get(name)
        if seat:
            smooth = seat.modifiers.new(PREFIX + 'Contorno', 'SUBSURF')
            smooth.levels = smooth.render_levels = 2


def edges(width, depth, height):
    """As doze arestas da envoltória: nome, eixo, início, fim e lado de fora de cada uma."""
    size, found = (width, depth, height), []
    for axis in range(3):
        a, b = [i for i in range(3) if i != axis]
        for at_a in (0, size[a]):
            for at_b in (0, size[b]):
                start = [0.0, 0.0, 0.0]
                start[a], start[b] = at_a, at_b
                end = list(start)
                end[axis] = size[axis]
                out = {a: -1 if at_a == 0 else 1, b: -1 if at_b == 0 else 1}
                found.append((f'{"xyz"[a]}{at_a:g}{"xyz"[b]}{at_b:g}', axis, start, end, out))
    return found


def _seals(data, swap):
    """Mata-junta por fora das arestas: o chanfro das paredes deixava passar luz nos cantos."""
    spec = lab3d.blueprint('cafeinaStudio')
    seal, mesh = data['vedacao'], bmesh.new()
    gap, reach, grip = seal['recuoM'], seal['abaM'], seal['encaixeM']
    for _, axis, start, end, out in edges(spec['largura'], spec['profundidade'], spec['altura']):
        for flat in out:
            other = next(i for i in out if i != flat)
            low, high = list(start), list(end)
            low[axis], high[axis] = start[axis] - reach, end[axis] + reach
            span = sorted((start[flat] + out[flat] * gap, start[flat] + out[flat] * reach))
            low[flat], high[flat] = span
            span = sorted((start[other] - out[other] * grip, start[other] + out[other] * reach))
            low[other], high[other] = span
            size = Vector(high) - Vector(low)
            bmesh.ops.create_cube(
                mesh,
                size=1,
                matrix=Matrix.Translation((Vector(low) + Vector(high)) / 2)
                @ Matrix.Diagonal((*size, 1)),
            )
    mat = bpy.data.materials[seal['material']]
    _put('Vedacao', mesh, swap.get(mat, mat), Matrix.Identity(4))


def apply(data=None):
    """Aplica o acabamento à cena montada. Chame depois dos ambientes, do elenco e do preset."""
    data = data or catalog()
    if any(mat.name.startswith(PREFIX) for mat in bpy.data.materials):
        raise ValueError('Acabamento CS12 já aplicado.')
    swap = _materials(data)
    _assign(swap)
    _upholstery(data, swap)
    _supports(data, swap)
    _seals(data, swap)
    _replace(data)
    _rounds(data)
    bpy.context.view_layer.update()
    return sorted(mat.name for mat in swap.values())
