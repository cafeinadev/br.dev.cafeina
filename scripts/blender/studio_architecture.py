"""CS05 · Estrutura em metros para as três tomadas do piloto.

build(spec) e lights(spec) substituem apenas os dados que criaram. As coordenadas
já estão no espaço global da CS04. Nada nesta montagem depende do exportador web.
"""

import math
from pathlib import Path
from random import Random

import bmesh
import bpy
import lab3d
from mathutils import Matrix, Vector

PREFIX = 'CS05.'


def _reset(name):
    """Descarta apenas os blocos de dados locais ao módulo, inclusive malhas instanciadas."""
    old = bpy.data.collections.get(name)
    if old:
        if not old.get('cs05'):
            raise ValueError(f'Coleção {name} já existe e não pertence ao módulo.')
        owned = [o for o in old.all_objects if o.get('cs05')]
        geometry = {o.data for o in owned if o.data}
        for obj in owned:
            bpy.data.objects.remove(obj, do_unlink=True)
        for col in [*old.children, old]:
            if col.get('cs05'):
                bpy.data.collections.remove(col)
        bpy.data.batch_remove([data for data in geometry if not data.users])
    col = bpy.data.collections.new(name)
    col['cs05'] = True
    bpy.context.scene.collection.children.link(col)
    return col


def _material(name, color, roughness=0.5, *, grain=None, **options):
    mat = lab3d.material(PREFIX + name, color, roughness, **options)
    mat['cs05'] = True
    mat.diffuse_color = lab3d.hex_color(color)
    if grain:
        # Coordenadas métricas globais mantêm a escala de veio/poro entre módulos.
        tint, scale, relief = grain
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        bsdf = nodes['Principled BSDF']
        pos = nodes.new('ShaderNodeNewGeometry')
        mul = nodes.new('ShaderNodeVectorMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = scale
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1
        noise.inputs['Detail'].default_value = 5
        noise.inputs['Roughness'].default_value = 0.7
        ramp = nodes.new('ShaderNodeValToRGB')
        for e, v, c in zip(ramp.color_ramp.elements, (0.25, 0.75), (tint, color)):
            e.position = v
            e.color = lab3d.hex_color(c)
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Distance'].default_value = relief
        bump.inputs['Strength'].default_value = 0.32
        links.new(pos.outputs['Position'], mul.inputs[0])
        links.new(mul.outputs[0], noise.inputs['Vector'])
        links.new(noise.outputs['Fac'], ramp.inputs[0])
        links.new(ramp.outputs[0], bsdf.inputs['Base Color'])
        links.new(noise.outputs['Fac'], bump.inputs['Height'])
        links.new(bump.outputs[0], bsdf.inputs['Normal'])
        for n, xy in zip(
            (pos, mul, noise, ramp, bump),
            ((-1100, 0), (-900, 0), (-700, 0), (-420, 0), (-420, -340)),
        ):
            n.location = xy
    return mat


def _palette():
    for mat in list(bpy.data.materials):
        if mat.get('cs05') and not mat.users:
            bpy.data.materials.remove(mat)
    materials = {
        'piso': _material('Concreto polido', '8f877e', 0.235, grain=('464441', (2, 2, 2), 0.0012)),
        'concreto': _material(
            'Concreto aparente', 'c4bfb6', 0.68, grain=('817e77', (4, 4, 4), 0.003)
        ),
        'aco': _material('Aço oxidado', '393734', 0.34, metallic=0.69),
        'metal': _material('Latão escovado', 'bb874e', 0.31, metallic=0.85),
        'ripado': _material('Freijó', 'c58855', 0.4, grain=('432619', (34, 22, 1), 0.003)),
        'nogueira': _material('Nogueira', '936140', 0.39, grain=('34180e', (1, 32, 27), 0.002)),
        'vidro': _material('Vidro extra claro', 'f9fdff', 0.035),
        'led': _material('Difusor', 'ffe6cb', 0.4, emission='ffbb78', strength=5),
        'couro': _material(
            'Couro caramelo', 'bc6c3f', 0.39, grain=('723718', (65, 65, 65), 0.001), coat=0.15
        ),
        'juta': _material('Juta', 'd8ba8b', 0.77, grain=('866448', (85, 85, 1), 0.004)),
        'vaso': _material('Cerâmica vidrada', '564621', 0.26, metallic=0.33, coat=0.38),
        'sombra': _material('Terra', '221912', 0.9),
        'hastes': _material('Hastes', '495e2a', 0.48),
        'marca': _material('Símbolo', 'fdda0d', 0.31, emission='fdda0d', strength=0.55),
    }
    for i, tone in enumerate(('b05b36', 'b9643b', 'bf6a43', 'c06d43')):
        materials[f'barro{i}'] = _material(
            f'Terracota {i}', tone, 0.69, grain=('8a4123', (34, 34, 34), 0.002)
        )
    for i, tone in enumerate(('3d652a', '224327', '6c873b', '315930')):
        materials[f'folha{i}'] = _material(
            f'Folha {i}', tone, 0.38, grain=('152b14', (23, 23, 23), 0.001)
        )
    glass = materials['vidro'].node_tree.nodes['Principled BSDF']
    glass.inputs['Transmission Weight'].default_value = 1
    glass.inputs['IOR'].default_value = 1.50
    return materials


def _geometry(bm, name, mat):
    data = bpy.data.meshes.new(name)
    bm.to_mesh(data)
    bm.free()
    data.materials.append(mat)
    return data


class _Structure:
    def __init__(self):
        self.root = _reset(PREFIX + 'Arquitetura')
        self.mats = _palette()
        self.rng = Random(285)

    def group(self, name):
        self.col = bpy.data.collections.new(PREFIX + name)
        self.col['cs05'] = True
        self.root.children.link(self.col)

    def put(self, name, data=None, loc=(0, 0, 0), bevel=0):
        obj = bpy.data.objects.new(PREFIX + name, data)
        self.col.objects.link(obj)
        obj['cs05'] = True
        obj.location = loc
        if bevel:
            edge = obj.modifiers.new('Chanfro', 'BEVEL')
            edge.width, edge.segments, edge.harden_normals = bevel, 3, True
        if not data:
            obj.empty_display_type = 'PLAIN_AXES'
            obj.empty_display_size = 0.17
        return obj

    def boxes(self, name, pieces, material, bevel=0.003):
        # Uma malha por família de peças repetidas, com os sólidos separados.
        bm = bmesh.new()
        for center, size in pieces:
            if min(size) <= 0:
                raise ValueError(f'Dimensão nula em {name}')
            matrix = Matrix.Translation(center) @ Matrix.Diagonal((*size, 1))
            bmesh.ops.create_cube(bm, size=1, matrix=matrix)
        return self.put(name, _geometry(bm, PREFIX + name, self.mats[material]), bevel=bevel)

    def box(self, name, center, size, material, bevel=0.003):
        obj = self.boxes(name, [((0, 0, 0), size)], material, bevel)
        obj.location = center
        return obj

    def bar(self, name, a, b, radius, material, top=None, bevel=0.001):
        a, b = Vector(a), Vector(b)
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            segments=24,
            radius1=radius,
            radius2=top if top is not None else radius,
            depth=(b - a).length,
        )
        for face in bm.faces:
            face.smooth = len(face.verts) == 4
        obj = self.put(name, _geometry(bm, PREFIX + name, self.mats[material]), (a + b) / 2, bevel)
        obj.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
        return obj


def _structure(k, s):
    w, d, h = s['largura'], s['profundidade'], s['altura']
    m, e, j, entry = s['mezanino'], s['escada'], s['janela'], s['entrada']
    deck = d - m['profundidade']
    z, slab = m['nivel'], m['espessura']
    base = z - slab
    k.group('Estrutura')
    # Placas niveladas em Z=0, com junta rebaixada e selante sobre a base.
    nx, ny = round(w / 3), round(d / 3)
    dx, dy = w / nx, d / ny
    k.box('Contrapiso', (w / 2, d / 2, -0.105), (w, d, 0.15), 'concreto')
    k.boxes(
        'Piso',
        [
            (((i + 0.5) * dx, (j + 0.5) * dy, -0.015), (dx - 0.004, dy - 0.004, 0.03))
            for i in range(nx)
            for j in range(ny)
        ],
        'piso',
        0.001,
    )
    k.boxes(
        'Juntas',
        [((i * dx, d / 2, -0.016), (0.004, d, 0.028)) for i in range(1, nx)]
        + [
            (((i + 0.5) * dx, j * dy, -0.016), (dx - 0.004, 0.004, 0.028))
            for i in range(nx)
            for j in range(1, ny)
        ],
        'aco',
        0.0005,
    )
    k.box('Cobertura', (w / 2, d / 2, h + 0.10), (w, d, 0.20), 'aco')
    k.box('Fundo', (w / 2, d + 0.10, h / 2), (w, 0.20, h), 'concreto')
    k.box('Leste', (w + 0.10, d / 2, h / 2), (0.20, d, h), 'concreto')
    k.boxes(
        'Juntas.Parede',
        [((w - 0.0008, y, h / 2), (0.0016, 0.006, h)) for y in range(2, int(d), 2)]
        + [((w - 0.0008, d / 2, level), (0.0016, d, 0.006)) for level in (1.8, 3.6, 5.4)],
        'aco',
        0.0003,
    )
    k.box('Rodape.Leste', (w - 0.014, (d - 1) / 2, 0.045), (0.028, d - 1, 0.09), 'aco')
    a, b = entry['x'], entry['x'] + entry['largura']
    k.boxes(
        'Frente',
        [
            ((a / 2, -0.1, h / 2), (a, 0.2, h)),
            (((w + b) / 2, -0.1, h / 2), (w - b, 0.2, h)),
            (((a + b) / 2, -0.1, (entry['altura'] + h) / 2), (b - a, 0.2, h - entry['altura'])),
        ],
        'concreto',
    )
    side = s['secaoPilar']
    for i, (x, y) in enumerate(s['pilares'], 1):
        height = h if i == 1 else base
        k.box(f'Pilar.{i}', (x, y, height / 2), (side, side, height), 'concreto', 0.013)
        k.box(f'Rodape.{i}', (x, y, 0.035), (side + 0.008, side + 0.008, 0.07), 'aco')
    # A primeira coluna atravessa o bordo da laje. A viga termina de cada lado.
    px, py = s['pilares'][0]
    left, right = px - side / 2, px + side / 2
    end = py + side / 2
    k.boxes(
        'Laje',
        [
            (((a + b) / 2, (deck + d) / 2, z - slab / 2), (b - a, d - deck, slab))
            for a, b in [(0, left), (right, w)]
        ]
        + [((px, (end + d) / 2, z - slab / 2), (side, d - end, slab))],
        'concreto',
    )
    k.boxes(
        'Viga.Mezanino',
        [
            (((a + b) / 2, deck - 0.08, z - slab / 2), (b - a, 0.16, slab))
            for a, b in [(0, left), (right, e['x'])]
        ],
        'aco',
        0.008,
    )
    k.boxes(
        'Vigas.Superiores',
        [((w / 2, y, h - 0.14), (w, 0.19, 0.28)) for y in (3, 7.5, 16.5)]
        + [
            (((a + b) / 2, deck, h - 0.14), (b - a, 0.19, 0.28)) for a, b in [(0, left), (right, w)]
        ],
        'aco',
        0.006,
    )
    # Abertura junto à janela e painéis de madeira até a cobertura.
    x, y = s['pilares'][0]
    k.boxes(
        'Painel.Ripado',
        [(((x - side / 2) / 2, deck - 0.06, z + (h - z) / 2), (x - side / 2, 0.06, h - z))],
        'nogueira',
    )
    count = round((x - side / 2) / 0.084)
    k.boxes(
        'Painel.Friso',
        [
            (
                ((i + 0.5) * (x - side / 2) / count, deck - 0.115, z + (h - z) / 2),
                (0.058, 0.05, h - z),
            )
            for i in range(count)
        ],
        'ripado',
    )
    k.group('Esquadrias')
    y0, y1 = j['y'], j['y'] + j['largura']
    z0, z1 = j['peitoril'], j['peitoril'] + j['altura']
    k.boxes(
        'Oeste',
        [((-0.09, (a + b) / 2, h / 2), (0.18, b - a, h)) for a, b in [(0, y0), (y1, d)]]
        + [
            ((-0.09, (y0 + y1) / 2, (a + b) / 2), (0.18, y1 - y0, b - a))
            for a, b in [(0, z0), (z1, h)]
        ],
        'concreto',
    )
    k.box('Peitoril', (0.03, (y0 + y1) / 2, z0 - 0.025), (0.32, y1 - y0, 0.05), 'nogueira')
    bays = 6
    pitch = (y1 - y0) / bays
    k.boxes(
        'Montantes',
        [((0, y0 + i * pitch, (z1 + z0) / 2), (0.125, 0.064, z1 - z0)) for i in range(bays + 1)],
        'aco',
    )
    k.boxes(
        'Travessas',
        [((0, (y1 + y0) / 2, level), (0.155, y1 - y0, 0.085)) for level in (z0, z, z1)],
        'aco',
    )
    k.boxes(
        'Janela.Vidro',
        [
            ((0, y0 + (i + 0.5) * pitch, (a + b) / 2), (0.014, pitch - 0.064, b - a - 0.085))
            for i in range(bays)
            for a, b in ((z0, z), (z, z1))
        ],
        'vidro',
        0.001,
    )
    x, y, audio_z = s['pecas']['audio']['posicao']
    length, depth, height = s['pecas']['audio']['dimensoes']
    door = s['portaAudio']
    k.boxes(
        'Audio.Divisorias',
        [
            ((u, y + depth / 2, audio_z + height / 2), (0.11, depth, height))
            for u in (x, x + length)
        ],
        'ripado',
    )
    k.boxes(
        'Audio.Paineis',
        [
            (((a + b) / 2, y, audio_z + height / 2), (b - a, 0.09, height))
            for a, b in [(x, door['x']), (door['x'] + door['largura'], x + length)]
        ],
        'ripado',
    )
    k.box(
        'Audio.Verga',
        (door['x'] + door['largura'] / 2, y, audio_z + (height + door['altura']) / 2),
        (door['largura'], 0.09, height - door['altura']),
        'ripado',
    )
    k.box(
        'Audio.Porta',
        (door['x'] + door['largura'] / 2, y, audio_z + door['altura'] / 2),
        (door['largura'], 0.05, door['altura']),
        'aco',
    )
    k.bar(
        'Audio.Puxador',
        (door['x'] + 0.12, y - 0.055, audio_z + 0.78),
        (door['x'] + 0.12, y - 0.055, audio_z + 1.26),
        0.015,
        'metal',
    )
    k.boxes(
        'Estante.Biblioteca',
        [((w - 1, d - 0.21, z + 0.28 + i * 0.38), (1.95, 0.40, 0.035)) for i in range(7)],
        'nogueira',
    )


def _ceiling(k, s):
    k.group('Forros')
    w, d, h = s['largura'], s['profundidade'], s['altura']
    m = s['mezanino']
    y = d - m['profundidade']
    underside = m['nivel'] - m['espessura']
    # Ripas contínuas separadas por duas canaletas de LED a cada forro.
    for label, front, back, height in [('Superior', 0, d, h), ('Inferior', y, d, underside)]:
        count = round((back - front) / 0.105)
        pitch = (back - front) / count
        channels = [int(count * n) for n in (0.22, 0.71)]
        k.boxes(
            'Freijo.' + label,
            [
                ((w / 2, front + (i + 0.5) * pitch, height - 0.025), (w, pitch - 0.013, 0.05))
                for i in range(count)
                if i not in channels
            ],
            'nogueira',
        )
        for i, index in enumerate(channels):
            cy = front + (index + 0.5) * pitch
            k.box(
                f'Canaleta.{label}.{i}',
                (w / 2, cy, height - 0.022),
                (w, pitch - 0.01, 0.044),
                'aco',
            )
            k.box(
                f'Rasgo.{label}.{i}',
                (w / 2, cy, height - 0.046),
                (w - 1.1, 0.042, 0.004),
                'led',
                0.001,
            )
    k.box('Sanca', (3.5, d - 0.1, m['nivel'] + 0.24), (6.8, 0.09, 0.046), 'led')


def _stairs(k, s):
    k.group('Escada')
    e, m = s['escada'], s['mezanino']
    z, top = m['nivel'], m['nivel'] + m['guarda']
    count = e['espelhos'] - 1
    rise, run = z / e['espelhos'], e['piso']
    x, w, y = e['x'], e['largura'], s['profundidade'] - m['profundidade']
    start = y - count * run
    k.boxes(
        'Degraus',
        [
            ((x + w / 2, start + (i + 0.5) * run, (i + 1) * rise - 0.0375), (w - 0.14, run, 0.075))
            for i in range(count)
        ],
        'nogueira',
        0.007,
    )
    k.boxes(
        'Bandejas',
        [
            (
                (x + w / 2, start + (i + 0.5) * run, (i + 1) * rise - 0.084),
                (w - 0.08, run - 0.02, 0.018),
            )
            for i in range(count)
        ],
        'aco',
    )
    for i, u in enumerate((x + 0.04, x + w - 0.04)):
        a, b = Vector((u, start, 0.08)), Vector((u, y, z - rise + 0.08))
        beam = k.box(f'Longarina.{i}', (a + b) / 2, (0.06, (b - a).length, 0.16), 'aco')
        beam.rotation_euler.x = math.atan2(rise, run)
        k.bar(f'Corrimao.{i}', (u, start, rise + 0.95), (u, y, z + 0.95), 0.028, 'aco')
        k.boxes(
            f'Balaustres.{i}',
            [
                ((u, start + j * run, rise * (j + 1) + 0.43), (0.035, 0.035, 1.04))
                for j in [*range(0, count, 2), count]
            ],
            'aco',
        )
    left = s['pilares'][0][0] + s['secaoPilar'] / 2
    section = (x - left) / 6
    mid = (left + x) / 2
    k.box('Guarda.Perfil', (mid, y + 0.045, z + 0.042), (x - left, 0.09, 0.084), 'aco')
    k.box('Guarda.Trilho', (mid, y + 0.045, top - 0.023), (x - left, 0.065, 0.046), 'aco')
    k.boxes(
        'Guarda.Postes',
        [
            ((left + i * section, y + 0.045, (top + z + 0.038) / 2), (0.033, 0.04, top - z - 0.13))
            for i in range(1, 6)
        ],
        'aco',
    )
    k.boxes(
        'Guarda.Vidro',
        [
            (
                (left + (i + 0.5) * section, y + 0.045, (top + z + 0.038) / 2),
                (section - 0.034, 0.016, top - z - 0.13),
            )
            for i in range(6)
        ],
        'vidro',
        0.001,
    )


def _cobogo(k, s):
    """Cada módulo é um sólido com furo passante. A curva abre mais em um canto."""
    k.group('Cobogo')
    garden = s['pecas']['jardim']
    x, y, _ = garden['posicao']
    w, d, h = garden['dimensoes']
    cols, rows = 10, 11
    sx, sz = w / cols, h / rows
    # Contornos externo e interno pareados, em dois planos separados por 12 cm.
    bm = bmesh.new()
    rings = []
    n = 32
    for depth in (-0.06, 0.06):
        outer, inner = [], []
        for i in range(n):
            angle = math.tau * i / n
            a, b = math.cos(angle), math.sin(angle)
            r = max(abs(a), abs(b))
            outer.append(bm.verts.new(((sx / 2 - 0.001) * a / r, depth, (sz / 2 - 0.001) * b / r)))
            power = 2.1 if a * b > 0 else 5
            r = (abs(a) ** power + abs(b) ** power) ** (1 / power)
            inner.append(bm.verts.new((sx * 0.364 * a / r, depth, sz * 0.364 * b / r)))
        rings.extend([outer, inner])
    for p, q in ((0, 1), (1, 3), (3, 2), (2, 0)):
        for i in range(n):
            bm.faces.new((rings[p][i - 1], rings[p][i], rings[q][i], rings[q][i - 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    tile = _geometry(bm, PREFIX + 'Ceramica', k.mats['barro0'])
    for j in range(rows):
        for i in range(cols):
            obj = k.put(
                f'Cobogo.{i:02}.{j:02}',
                tile,
                (x + (i + 0.5) * sx, y + d - 0.68, (j + 0.5) * sz),
                0.005,
            )
            obj.rotation_euler.y = math.pi * ((i + j) % 2)
            obj.material_slots[0].link = 'OBJECT'
            obj.material_slots[0].material = k.mats[f'barro{k.rng.randrange(4)}']


def _plant(k, name, base, scale):
    root = Vector(base)
    soil = root + Vector((0, 0, 0.49 * scale))
    k.bar(name + '.Vaso', root, soil, 0.17 * scale, 'vaso', 0.22 * scale, 0.012)
    k.bar(
        name + '.Aro', soil, soil + Vector((0, 0, 0.035 * scale)), 0.23 * scale, 'vaso', bevel=0.007
    )
    k.bar(
        name + '.Terra',
        soil + Vector((0, 0, 0.035 * scale)),
        soil + Vector((0, 0, 0.041 * scale)),
        0.204 * scale,
        'sombra',
    )
    for i in range(19):
        a = i * 2.40
        u = Vector((math.cos(a), math.sin(a), 0))
        v = Vector((-u.y, u.x, 0))
        length = scale * k.rng.uniform(0.29, 0.52)
        height = scale * (0.49 + 0.79 * (i / 18))
        p = soil + u * (0.24 * scale * (1 - i / 20)) + Vector((0, 0, height))
        k.bar(
            name + f'.Haste.{i}',
            soil + u * 0.055,
            p,
            0.007 * scale,
            'hastes',
            0.004 * scale,
            0.0004,
        )
        bm = bmesh.new()
        rows = []
        for j in range(13):
            t = j / 12
            bulge = 0.018 + math.sin(t * math.pi) ** 0.68
            center = p + length * (
                u * t + Vector((0, 0, (0.24 * math.sin(t * math.pi) - 0.31 * t)))
            )
            rows.append(
                [
                    bm.verts.new(
                        center + length * bulge * (v * q * 0.28 + Vector((0, 0, 0.079 * abs(q))))
                    )
                    for q in (-1, 0, 1)
                ]
            )
            if j:
                for l in range(2):
                    bm.faces.new(
                        (rows[-2][l], rows[-1][l], rows[-1][l + 1], rows[-2][l + 1])
                    ).smooth = True
        label = name + f'.Folha.{i}'
        leaf = k.put(label, _geometry(bm, PREFIX + label, k.mats[f'folha{k.rng.randrange(4)}']))
        leaf.modifiers.new('Espessura', 'SOLIDIFY').thickness = 0.0012


def _lounge(k, s):
    k.group('Jardim')
    x, y, _ = s['pecas']['jardim']['posicao']
    _plant(k, 'Costela', (x + 0.42, y + 0.43, 0), 0.93)
    _plant(k, 'Canto', (x + 2.5, y + 0.77, 0), 0.75)
    for i in range(5):
        _plant(k, f'Fundo.{i}', (x + 0.32 + i * 0.585, y + 1.64, 0), 0.58 + 0.15 * (i % 3))
    # Folhas trepadeiras entre o fundo e o cobogó, sem ocupar a face frontal.
    for i in range(12):
        a = x + 0.15 + i * 0.24
        b = y + 1.7
        height = k.rng.uniform(1.15, 2.55)
        k.bar(f'Ramo.{i}', (a, b, height), (a, b, 3.30), 0.005, 'hastes', bevel=0.0003)
        for j in range(round((3.30 - height) / 0.11)):
            p = Vector((a, b, height + j * 0.11))
            u = Vector(((-1) ** j, -0.4, -0.6)) * k.rng.uniform(0.10, 0.24)
            v = Vector((u.z, 0, -u.x)) * 0.4
            bm = bmesh.new()
            mid = p + u * 0.42
            vertices = [
                bm.verts.new(q) for q in [p, mid + v, p + u, mid - v, mid + Vector((0, -0.039, 0))]
            ]
            for t in range(4):
                bm.faces.new((vertices[t], vertices[(t + 1) % 4], vertices[4])).smooth = True
            label = f'Trepadeira.{i}.{j}'
            leaf = k.put(label, _geometry(bm, PREFIX + label, k.mats[f'folha{k.rng.randrange(4)}']))
            leaf.modifiers.new('Espessura', 'SOLIDIFY').thickness = 0.001
    k.group('Lounge')
    lounge = s['pecas']['lounge']
    x, y, _ = lounge['posicao']
    w, d, h = lounge['dimensoes']
    center = Vector((x + w / 2, y + d / 2, 0))
    k.box('Tapete', center + Vector((0, 0, 0.006)), (w, d, 0.012), 'juta', 0.005)
    rot = Matrix.Rotation(-0.35, 3, 'Z')

    def point(a, b, c):
        return center + rot @ Vector((a, b, c))

    for i, side in enumerate((-0.395, 0.395)):
        k.bar(
            f'Poltrona.Frente.{i}',
            point(side, -0.34, 0.012),
            point(side, -0.28, 0.56),
            0.027,
            'nogueira',
        )
        k.bar(
            f'Poltrona.Tras.{i}',
            point(side, 0.34, 0.012),
            point(side, 0.18, 0.56),
            0.028,
            'nogueira',
        )
        k.bar(
            f'Poltrona.Espaldar.{i}',
            point(side, 0.18, 0.32),
            point(side, 0.36, h - 0.052),
            0.025,
            'nogueira',
        )
        k.box(
            f'Poltrona.Apoio.{i}', point(side, -0.024, 0.57), (0.09, 0.68, 0.042), 'nogueira', 0.013
        ).rotation_euler.z = -0.35
    for label, c, size, mat, angle, edge in [
        ('Base', (0, 0.0, 0.303), (0.82, 0.65, 0.066), 'nogueira', 0, 0.012),
        ('Almofada', (0, -0.034, 0.403), (0.73, 0.70, 0.134), 'couro', 0, 0.06),
        ('Encosto', (0, 0.252, 0.665), (0.73, 0.135, 0.44), 'couro', -0.28, 0.055),
    ]:
        obj = k.box('Poltrona.' + label, point(*c), size, mat, edge)
        obj.rotation_euler = (angle, 0, -0.35)
    k.bar('Mesa.Pedestal', point(-0.66, -0.33, 0.012), point(-0.66, -0.33, 0.47), 0.035, 'metal')
    k.bar(
        'Mesa.Base', point(-0.66, -0.33, 0.012), point(-0.66, -0.33, 0.04), 0.15, 'aco', bevel=0.006
    )
    k.bar(
        'Mesa.Tampo',
        point(-0.66, -0.33, 0.47),
        point(-0.66, -0.33, 0.50),
        0.215,
        'nogueira',
        bevel=0.006,
    )


def _mark(k, socket, width):
    """Importa a curva oficial. Remove somente os dados temporários do importador."""
    source = Path(lab3d.ROOT) / 'public/brand/logos/simbolo-amarelo.svg'
    pools = [bpy.data.objects, bpy.data.collections, bpy.data.curves, bpy.data.materials]
    before = [set(pool) for pool in pools]
    bm = bmesh.new()
    try:
        bpy.ops.import_curve.svg(filepath=str(source))
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for obj in sorted(set(bpy.data.objects) - before[0], key=lambda o: o.name):
            if obj.type != 'CURVE':
                continue
            obj.data.resolution_u = 8
            obj.data.extrude = 0.001
            graph.update()
            part = obj.evaluated_get(graph)
            mesh = part.to_mesh()
            mesh.transform(obj.matrix_world)
            bm.from_mesh(mesh)
            part.to_mesh_clear()
    finally:
        for pool, saved in zip(pools, before):
            for item in set(pool) - saved:
                pool.remove(item, do_unlink=True)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-7)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    lo = Vector(min(v.co[j] for v in bm.verts) for j in range(3))
    hi = Vector(max(v.co[j] for v in bm.verts) for j in range(3))
    scale = width / (hi.x - lo.x)
    for v in bm.verts:
        v.co = (v.co - (lo + hi) / 2) * scale
        v.co.z *= 0.021 / ((hi.z - lo.z) * scale)
    logo = k.put('Simbolo', _geometry(bm, PREFIX + 'Marca', k.mats['marca']), bevel=0.0006)
    # Apenas a face frontal é amarela, a lateral escura revela o relevo.
    logo.data.materials.append(k.mats['aco'])
    for face in logo.data.polygons:
        face.material_index = 0 if face.normal.z > 0.95 else 1
    logo.parent = socket
    logo.location = (0, -0.0105, 0)
    logo.rotation_euler.x = math.pi / 2


def _sockets(k, s, width):
    k.group('Encaixes')
    p = s['painel']
    x, y = s['pilares'][1]
    positions = {
        'Bancada': s['pecas']['cafe']['posicao'],
        'Painel': (p['x'], s['profundidade'] - 0.07, p['z']),
        'Simbolo': (x, y - s['secaoPilar'] / 2, p['z']),
    }
    result = {name: k.put('Encaixe.' + name, loc=pos) for name, pos in positions.items()}
    _mark(k, result['Simbolo'], width)
    return result


def _horizon(k, s):
    """Silhuetas de luz para a janela. O entorno detalhado pertence à CS09."""
    k.group('Horizonte')
    k.mats['ceu'] = _material('Horizonte', '22334f', emission='779ff4', strength=0.38)
    k.mats['torre'] = _material('Contraluz', '162b44', emission='24395c', strength=0.29)
    k.mats['pontilhado'] = _material('Reflexos', 'fcd098', emission='ffd899', strength=1.8)
    k.mats['agua'] = _material(
        'Água', '1d3150', 0.13, grain=('0e1e35', (1, 8, 1), 0.04), metallic=0.64
    )
    k.box('Ceu', (-48, 60, 10), (0.1, 180, 68), 'ceu')
    k.box('Agua', (-23, 60, -2.2), (46, 180, 0.1), 'agua')
    towers, windows = [], []
    for i in range(34):
        y = -19 + i * 3.8
        height = k.rng.uniform(3, 16)
        x = k.rng.uniform(-40, -30)
        towers.append(((x, y, height / 2 - 2.2), (3, 3.4, height)))
        for level in range(2, int(height / 0.9)):
            for offset in (-0.95, 0, 0.95):
                if k.rng.random() < 0.21:
                    windows.append(((x + 1.52, y + offset, level * 0.9 - 2.2), (0.04, 0.36, 0.37)))
    k.boxes('Silhuetas', towers, 'torre', 0.024)
    k.boxes('Janelas.Distantes', windows, 'pontilhado', 0)
    k.box('Ponte', (-17, 42, -0.6), (3, 114, 0.5), 'torre')
    k.boxes(
        'Luzes.Ponte',
        [((-15.45, y, -0.32), (0.09, 0.14, 0.08)) for y in range(-10, 95, 2)],
        'pontilhado',
        0,
    )
    k.boxes(
        'Ponte.Pilares', [((-17, y, -1.5), (0.7, 0.76, 1.6)) for y in range(-10, 95, 5)], 'torre'
    )


def build(spec, *, interior=None):
    """Monta a estrutura e, no piloto, a marcenaria. Devolve os três encaixes globais."""
    if spec['unidade'] != 'm':
        raise ValueError('A estrutura espera a planta em metros.')
    kit = _Structure()
    sockets = _sockets(kit, spec, 0.40 if interior else spec['secaoPilar'] * 0.70)
    _structure(kit, spec)
    _ceiling(kit, spec)
    _stairs(kit, spec)
    _cobogo(kit, spec)
    _lounge(kit, spec)
    _horizon(kit, spec)
    if interior:
        interior(kit, spec)
    bpy.context.view_layer.update()
    return sockets


def lights(spec):
    """Luz de ensaio da hora azul. Mantém as luminárias de outros módulos."""
    root = _reset(PREFIX + 'Luzes')

    def area(name, power, loc, w, h, color, target):
        light = lab3d.area_light(PREFIX + name, power, loc, w, color=color, target=target, size_y=h)
        # A fonte retangular da janela não deve aparecer como um refletor no vidro.
        light.visible_camera = False
        light.visible_transmission = False
        light.visible_glossy = False
        light['cs05'] = True
        root.objects.link(light)
        bpy.context.scene.collection.objects.unlink(light)

    p = spec['luzes']
    area('Janela', 1700, p['L1']['posicao'], 10, 5, '9abfff', (5, 9, 1.1))
    area(
        'Cafe',
        185,
        p['L2']['posicao'],
        2.5,
        1.6,
        'ffdcad',
        (*spec['apresentador']['posicao'][:2], 1.1),
    )
    area('Oficina', 285, p['L3']['posicao'], 3, 2, 'ffe5c7', (*spec['braco']['base'], 1.1))
    area('Fita', 280, p['L4']['posicao'], 8, 0.42, 'ffb674', (5.5, 16, 1.2))
    area('Lounge', 185, (9.4, 11, 4.8), 2.2, 1, 'ffac66', (9.3, 11, 0))
    area('Pilar', 10, (8.15, 16.75, 0.13), 0.28, 0.2, 'ffa353', (8.5, 17.25, 1.65))
    area('Cobogo', 58, (10.7, 16.32, 3.18), 2, 0.2, 'ffc683', (10.3, 17.5, 1.1))
    area('Jardim', 92, (11.5, 17.93, 2.86), 0.3, 0.35, 'ffd283', (10, 15.7, 0))
    area('Superior', 270, (6, 11, 6.4), 7, 0.48, 'ffb16b', (5, 15, 4))
    area('Lavagem', 105, (1.9, 9.7, 5.5), 3, 0.5, 'ffc78c', (2.6, 12, 2))
    return root
