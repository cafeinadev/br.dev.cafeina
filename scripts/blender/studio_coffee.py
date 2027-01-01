"""CS06 · Biblioteca de bancada e utensílios. Sem câmera, luzes ou alteração do mundo."""

import json
import math
from pathlib import Path

import bmesh
import bpy
import lab3d
from mathutils import Vector

VERSION = '0.5.0'
# Segmentos por volta e subdivisões dos tubos. Medidas dos perfis em milímetros.
DETAIL = {'mestre': (256, 16), 'close': (160, 10), 'web': (48, 4)}
JAR_HEIGHT = 146
MM = 0.001


def _materials(lod):
    tokens = json.loads((Path(lab3d.ROOT) / 'public/brand/tokens.json').read_text())['color']
    yellow = tokens['brand-energy']['$value']['hex']

    def make(name, color, rough, metal=0, coat=0):
        m = lab3d.material('CS06.' + name, color, rough, metallic=metal, coat=coat)
        m.diffuse_color = lab3d.hex_color(color)
        return m

    def grain(mat, shadow, highlight, scales, relief):
        if lod == 'web':  # Variante geométrica para o futuro bake.
            return
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        tex = nodes.new('ShaderNodeTexCoord')
        stretch = nodes.new('ShaderNodeVectorMath')
        stretch.operation = 'MULTIPLY'
        stretch.inputs[1].default_value = scales
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = 1
        noise.inputs['Detail'].default_value = 5
        noise.inputs['Roughness'].default_value = 0.65
        ramp = nodes.new('ShaderNodeValToRGB')
        for entry, pos, color in zip(ramp.color_ramp.elements, (0.27, 0.73), (shadow, highlight)):
            entry.position = pos
            entry.color = lab3d.hex_color(color)
        normal = nodes.new('ShaderNodeBump')
        normal.inputs['Strength'].default_value = 0.28
        normal.inputs['Distance'].default_value = relief * MM
        shader = nodes['Principled BSDF']
        links.new(tex.outputs['Object'], stretch.inputs[0])
        links.new(stretch.outputs[0], noise.inputs['Vector'])
        links.new(noise.outputs['Fac'], ramp.inputs[0])
        links.new(ramp.outputs[0], shader.inputs['Base Color'])
        links.new(noise.outputs['Fac'], normal.inputs['Height'])
        links.new(normal.outputs[0], shader.inputs['Normal'])

    mats = {
        'stone': make('Basalto', '#373539', 0.31, coat=0.12),
        'wood': make('Nogueira', '#865136', 0.41, coat=0.16),
        'brass': make('Latão', '#d79a56', 0.26, 0.87),
        'steel': make('Inox', '#c1bebe', 0.23, 0.93),
        'black': make('Aço fosco', '#262729', 0.32, 0.52),
        'coal': make('Borracha', '#161415', 0.69),
        'koar': make('Barro vidrado', '#c56d32', 0.22, coat=0.43),
        'cup': make('Amarelo Energia', yellow, 0.19, coat=0.50),
        'glass': make('Vidro', '#fbfeff', 0.032),
        'drink': make('Café', '#5a2310', 0.104),
    }
    grain(mats['stone'], '#232325', '#545052', (78, 78, 78), 0.15)
    grain(mats['wood'], '#472111', '#b06c3a', (5, 55, 160), 0.21)
    grain(mats['koar'], '#ae5222', '#dc8f49', (590, 590, 590), 0.034)
    for name, ior, transmission in [('glass', 1.47, 1.0), ('drink', 1.333, 0.82)]:
        mat = mats[name]
        shader = mat.node_tree.nodes['Principled BSDF']
        shader.inputs['IOR'].default_value = ior
        shader.inputs['Transmission Weight'].default_value = transmission
    if lod != 'web':
        mat = mats['drink']
        nodes = mat.node_tree.nodes
        absorb = nodes.new('ShaderNodeVolumeAbsorption')
        absorb.inputs['Color'].default_value = lab3d.hex_color('#cf6f1c')
        absorb.inputs['Density'].default_value = 22
        mat.node_tree.links.new(absorb.outputs[0], nodes['Material Output'].inputs['Volume'])
    return mats


def _arc(x, z, r, start, end, steps=8):
    return [
        (x + r * math.cos(t), z + r * math.sin(t))
        for t in [math.radians(start + (end - start) * i / steps) for i in range(steps + 1)]
    ]


class Library:
    """Cada coleção conserva seu próprio pivô. As instâncias definem a montagem em metros."""

    def __init__(self, spec, lod='close'):
        self.sides, self.smooth = DETAIL[lod]
        self.lod = lod
        self.mat = _materials(lod)
        self.sources = {}
        self.cafe = spec['pecas']['cafe']
        self.supports = spec['apoiosCafe']
        self._cabinet()
        self._jar()
        self._koar()
        self._mug()
        self._kettle()
        self._grinder()

    def _part(self, key, name, obj):
        if key not in self.sources:
            self.sources[key] = bpy.data.collections.new(f'CS06.{self.lod}.{key}')
        obj.name = f'{self.sources[key].name}.{name}'
        obj.data.name = obj.name
        self.sources[key].objects.link(obj)
        for owner in tuple(obj.users_collection):
            if owner != self.sources[key]:
                owner.objects.unlink(obj)
        return obj

    def _lathe(self, key, name, profile, material, *, ribs=False):
        # Perfis fechados fora do eixo conservam o furo passante do coador.
        obj = lab3d.lathe([(r * MM, z * MM) for r, z in profile], self.mat[material], self.sides)
        if ribs:
            for p in obj.data.vertices:
                x, y, z = p.co / MM
                h = max(0.0, min(1.0, (z - 18) / 104))
                if not 0 < h < 1:
                    continue
                a = math.atan2(y, x)
                # As duas faces ondulam juntas. Os canais morrem antes da borda e do pé.
                wave = math.cos(16 * (a - 0.18 * h))
                d = 2.35 * wave * math.sin(math.pi * h) ** 0.48
                p.co.x += MM * d * math.cos(a)
                p.co.y += MM * d * math.sin(a)
            obj.data.update()
        return self._part(key, name, obj)

    def _tube(self, key, name, path, radii, material):
        pts = [Vector(p) * MM for p in path]
        obj = lab3d.tube(
            pts,
            [r * MM for r in radii],
            self.mat[material],
            resolution=self.smooth,
            sides=max(2, self.smooth // 2),
        )
        # A conversão de Bézier cria tampas com um segundo anel de vértices.
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
        bm.free()
        return self._part(key, name, obj)

    def _cylinder(self, key, name, r, z0, z1, material, x=0, bevel=0.7):
        obj = lab3d.cyl(
            r * MM,
            (z1 - z0) * MM,
            (x * MM, 0, (z0 + z1) * MM / 2),
            self.mat[material],
            verts=self.sides // 2,
            bevel=bevel * MM,
            segments=3,
        )
        return self._part(key, name, obj)

    def _cabinet(self):
        w, d, h = self.cafe['dimensoes']

        def slab(name, material, box, bevel):
            obj = lab3d.slab(*box, self.mat[material], bevel=bevel, segments=4)
            self._part('bancada', name, obj)

        slab('tampo', 'stone', (0, w, 0, d, h - 0.07, h), 0.005)
        slab('soco', 'black', (0.12, w - 0.12, 0.12, d - 0.12, 0, 0.09), 0.006)
        slab('caixa', 'wood', (0.04, w - 0.04, 0.065, d - 0.065, 0.09, h - 0.07), 0.004)
        slab('filete', 'brass', (0.04, w - 0.04, 0.04, 0.065, h - 0.082, h - 0.07), 0.001)
        # Frentes com junta negativa e pega recuada, em ambos os lados.
        step = (w - 0.08) / 6
        for i in range(6):
            x = 0.04 + i * step
            for name, low, high in [('frente', 0.04, 0.065), ('porta', d - 0.065, d - 0.04)]:
                slab(
                    f'{name}.{i}',
                    'wood',
                    (x + 0.002, x + step - 0.002, low, high, 0.09, h - 0.101),
                    0.002,
                )

    def _jar(self):
        # Base reforçada, parede de 2,5 mm e lábio arredondado de diâmetro 88 mm.
        self._lathe(
            'jarra',
            'vidro',
            [
                (0, 1.5),
                (46, 1.5),
                (57, 0),
                (64, 0),
                (67, 0.5),
                (69.3, 2.3),
                (70.8, 4.6),
                (71, 7),
                (69, 24),
                (62, 63),
                (52, 98),
                (46, 116),
                (43, 131),
                (43, 139),
                (44, 143),
                *_arc(42.75, JAR_HEIGHT - 1.25, 1.25, 0, 180),
                (41.5, 143),
                (40.5, 139),
                (40.5, 131),
                (43.5, 116),
                (49.5, 98),
                (59.5, 63),
                (66.5, 24),
                (68.5, 7),
                (68, 5.8),
                (66, 4.5),
                (0, 4.5),
            ],
            'glass',
        )
        self._tube(
            'jarra',
            'alca',
            [
                (45.5, 0, 114),
                (58, 0, 113),
                (88, 0, 112),
                (100, 0, 99),
                (102, 0, 71),
                (98, 0, 54),
                (84, 0, 42),
                (65, 0, 39),
            ],
            [8.2, 6, 5.3, 5.3, 5.3, 5.3, 5.5, 8],
            'glass',
        )
        self._lathe(
            'cafe.jarra',
            'infusao',
            [
                (0, 4.6),
                (65.9, 4.6),
                (67.9, 5.9),
                (68.4, 7),
                (66.4, 24),
                (59.4, 63),
                (58.65, 65.65),
                (58.33, 64.6),
                (57.5, 64.12),
                (56.4, 64),
                (0, 64),
            ],
            'drink',
        )

    def _koar(self):
        # Base anular encosta no lábio. O centro permanece aberto para o gotejamento.
        outer = [(28 + 48 * i / 26, 18 + 104 * i / 26) for i in range(27)]
        inner = [(r - 4.8, z) for r, z in outer]
        self._lathe(
            'koar',
            'coador',
            [
                (13, -9),
                (18, -9),
                (19, -8),
                (19, -1),
                (20, 0),
                (56, 0),
                (58, 0.8),
                (59, 2.8),
                (59, 4),
                (58, 5.8),
                (56, 6.5),
                (29, 6.5),
                (26, 8),
                (25, 11),
                *outer,
                *_arc(73.6, 124, 2.4, 0, 180),
                *reversed(inner),
                (19, 12),
                (14, 9),
                (12, 7),
                (12, -8),
                (13, -9),
            ],
            'koar',
            ribs=True,
        )

    def _mug(self):
        self._lathe(
            'caneca',
            'louca',
            [
                (0, 3),
                (39, 3),
                (42, 0),
                (48, 0),
                (50.6, 0.8),
                (52.7, 3.1),
                (54.7, 7),
                (55.5, 12),
                (57.5, 128),
                *_arc(55.5, 128, 2, 0, 180)[1:],
                (51.5, 16),
                (50.8, 13),
                (49, 10.5),
                (46.6, 9.3),
                (43, 9),
                (0, 9),
            ],
            'cup',
        )
        self._tube(
            'caneca',
            'alca',
            [
                (55.1, 0, 106),
                (67, 0, 106),
                (85, 0, 99),
                (93, 0, 82),
                (93, 0, 62),
                (85, 0, 43),
                (67, 0, 34),
                (54.3, 0, 34),
            ],
            [11, 8, 7.4, 7.4, 7.4, 7.4, 8, 10],
            'cup',
        )
        self._lathe(
            'cafe.caneca',
            'infusao',
            [
                (0, 9.1),
                (43, 9.1),
                (46.5, 9.4),
                (48.9, 10.6),
                (50.7, 13.1),
                (51.4, 16),
                (53.25, 119),
                (52.9, 118.1),
                (52.4, 117.6),
                (51.6, 117.15),
                (50.4, 117),
                (0, 117),
            ],
            'drink',
        )

    def _kettle(self):
        key = 'chaleira'
        self._cylinder(key, 'base', 80, 0, 6, 'coal', bevel=2)
        self._lathe(
            key,
            'corpo',
            [
                (0, 6),
                (80, 6),
                (85, 8),
                (88, 12),
                (89, 18),
                (88, 31),
                (66, 139),
                (62, 150),
                (57, 155),
                (51, 157),
                (0, 157),
            ],
            'black',
        )
        self._cylinder(key, 'aro', 55, 157, 159, 'brass')
        self._cylinder(key, 'tampa', 54, 159, 163, 'black', bevel=1.5)
        self._cylinder(key, 'pino', 8, 163, 172, 'brass')
        self._cylinder(key, 'puxador', 16, 172, 184, 'wood', bevel=3.5)
        self._tube(
            key,
            'pega',
            [(57, 0, 139), (78, 0, 141), (122, 0, 129), (141, 0, 112), (149, 0, 77), (143, 0, 36)],
            [11, 10, 12, 13, 13, 12],
            'black',
        )
        self._tube(
            key,
            'bico',
            [
                (-78, 0, 37),
                (-104, 0, 41),
                (-133, 0, 66),
                (-148, 0, 117),
                (-157, 0, 151),
                (-174, 0, 172),
                (-189, 0, 188),
            ],
            [14, 11, 8, 6.8, 6.4, 6, 5.8],
            'black',
        )
        # Filete de inox e rebaixo escuro no terminal do bico.
        angle = -math.atan2(15, 16)
        lip = lab3d.ring(0.0052, 0.0008, (-0.189, 0, 0.188), self.mat['steel'], (0, angle, 0))
        self._part(key, 'borda', lip)

    def _grinder(self):
        key = 'moedor'
        for name, r, z0, z1, mat in [
            ('base', 32, 0, 3, 'coal'),
            ('copo', 33, 3, 64, 'black'),
            ('junta', 32, 64, 67, 'brass'),
            ('corpo', 33, 67, 177, 'black'),
            ('ajuste', 35, 177, 193, 'brass'),
            ('tampa', 34, 193, 200, 'black'),
            ('eixo', 7, 200, 213, 'steel'),
        ]:
            self._cylinder(key, name, r, z0, z1, mat)
        for i in range(12):
            t = math.tau * i / 12
            mark = lab3d.box(
                (0.001, 0.001, 0.009 if i % 3 == 0 else 0.005),
                (0.035 * math.cos(t), 0.035 * math.sin(t), 0.185),
                self.mat['black'],
                bevel=0.0002,
                rot=(0, 0, t),
            )
            self._part(key, f'escala.{i}', mark)
        self._tube(
            key,
            'manivela',
            [(0, 0, 209), (-45, 0, 209), (-70, 0, 221), (-106, 0, 221)],
            [5, 4, 4, 4],
            'steel',
        )
        self._cylinder(key, 'pino', 4, 218, 238, 'steel', x=-106)
        knob = self._lathe(
            key,
            'puxador',
            [(0, 233), (11, 233), (16, 237), (18, 243), (16, 254), (11, 260), (0, 261)],
            'wood',
        )
        knob.location.x = -0.106

    def mount(self, isolated=False):
        """Instancia o conjunto na origem do modelo ou sobre o encaixe CS05.Encaixe.Bancada."""
        x, y, z = self.cafe['posicao']
        h = self.cafe['dimensoes'][2]
        anchor = Vector((0, 0, 0) if isolated else (x, y, z))
        offsets = dict(self.supports)
        offsets['jarra'] = offsets['koar']
        offsets['moedor'] = (offsets['koar'][0] - 0.24, offsets['koar'][1])
        objects = {}
        for key, collection in self.sources.items():
            obj = lab3d.new_object('CS06.' + key, None)
            obj.instance_type = 'COLLECTION'
            obj.instance_collection = collection
            obj.empty_display_size = 0.025
            obj['id'] = 'CS06.' + key
            obj['versao'] = VERSION
            obj['lod'] = self.lod
            if key == 'bancada':
                obj.location = anchor
            elif key.startswith('cafe.'):
                obj.parent = objects[key.split('.')[1]]
            elif key == 'koar':
                obj.parent = objects['jarra']
                obj.location.z = JAR_HEIGHT * MM
            else:
                obj.parent = objects['bancada']
                a, b = offsets[key]
                obj.location = (a - x, b - y, h)
                if key == 'chaleira':
                    obj.rotation_euler.z = math.radians(-32)
            objects[key] = obj
        bpy.context.view_layer.update()
        return objects


def build(spec, lod='close', isolated=False):
    """Adiciona somente a CS06, em escala 1:1 e coordenadas globais do blueprint."""
    return Library(spec, lod).mount(isolated)
