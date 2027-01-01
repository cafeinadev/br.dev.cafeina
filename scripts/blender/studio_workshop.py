"""CS07 · montagem da oficina na origem comum do Cafeína Studio. Sem luzes nem câmeras."""

from math import cos, pi, sin, tau

import bmesh
import bpy
import lab3d
import numpy as np
import studio_workshop_rig as rig
from mathutils import Vector


class Part:
    """Peças com ID estável e medidas em metros no referencial do pivô pai."""

    def __init__(self, group):
        self.collection = bpy.data.collections.new('CS07.' + group)
        bpy.context.scene.collection.children.link(self.collection)

    def add(self, name, data, xyz, parent=None):
        obj = bpy.data.objects.new('CS07.' + name, data)
        self.collection.objects.link(obj)
        obj.parent = parent
        obj.location = xyz
        if data is None:
            obj.empty_display_size = 0.035
        return obj

    def mesh(self, name, bm, point, material, parent, edge):
        data = bpy.data.meshes.new('CS07.' + name)
        bm.to_mesh(data)
        bm.free()
        obj = self.add(name, data, point, parent)
        data.materials.append(material)
        if edge:
            bevel = obj.modifiers.new('Chanfro', 'BEVEL')
            bevel.width = edge
            bevel.segments = 3
            bevel.harden_normals = True
        return obj

    def box(self, name, point, size, mat, parent=None, edge=0.003):
        bm = bmesh.new()
        verts = bmesh.ops.create_cube(bm, size=1)['verts']
        bmesh.ops.scale(bm, verts=verts, vec=size)
        return self.mesh(name, bm, point, mat, parent, edge)

    def rod(self, name, a, b, r, mat, parent=None, tip=None, edge=0.002, n=48):
        start, end = Vector(a), Vector(b)
        delta = end - start
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm,
            cap_ends=True,
            segments=n,
            radius1=r,
            radius2=tip if tip is not None else r,
            depth=delta.length,
        )
        for face in bm.faces:
            face.smooth = len(face.verts) == 4
        obj = self.mesh(name, bm, (start + end) / 2, mat, parent, edge)
        obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
        return obj


def materials():
    def mat(name, color, rough=0.32, metal=0.0, **kwargs):
        return lab3d.material('CS07.' + name, color, rough, metal, **kwargs)

    result = {
        'shell': mat('ceramica', 'eef2ed', 0.21, 0.16, coat=0.22),
        'steel': mat('inox', 'a6b1bc', 0.27, 0.82),
        'rail': mat('perfil', '48515a', 0.31, 0.74),
        'joint': mat('junta', '20262b', 0.25, 0.55),
        'dark': mat('borracha', '111519', 0.55),
        'amber': mat('sinal', 'd98328', 0.31, 0.42),
        'pilot': mat('indicador', 'eead49', emission='ffac2f', strength=3),
        'piece': mat('titanio', 'e2c3a3', 0.25, 0.62),
        'wood': mat('madeira', '85543b', 0.52),
        'code': mat('fonte', 'd1f4ff', emission='bde4ff', strength=1.65),
        'cyan': mat('modelo', '55d5ff', emission='54d2fc', strength=1.9),
        'display': mat('pixel', '101923', emission='101923', strength=0.6),
    }
    # Microrriscos do aço, orientados pelo eixo longo do tampo.
    tree = result['steel'].node_tree
    coord = tree.nodes.new('ShaderNodeTexCoord')
    scale = tree.nodes.new('ShaderNodeVectorMath')
    scale.operation = 'MULTIPLY'
    scale.inputs[1].default_value = (0.5, 34.0, 8.0)
    texture = tree.nodes.new('ShaderNodeTexNoise')
    texture.inputs['Scale'].default_value = 34.0
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.17
    bump.inputs['Distance'].default_value = 0.00028
    tree.links.new(coord.outputs['Generated'], scale.inputs[0])
    tree.links.new(scale.outputs[0], texture.inputs['Vector'])
    tree.links.new(texture.outputs['Fac'], bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'], tree.nodes['Principled BSDF'].inputs['Normal'])
    return result


def arm(spec, m):
    g = Part('braco')
    root, axes, tcp, ctrl = rig.controls(g.add, spec)
    turn, shoulder, elbow, pitch, tilt, wrist = axes
    white, steel, rubber, dark, orange = (
        m[k] for k in ('shell', 'steel', 'dark', 'joint', 'amber')
    )
    L, F = rig.UPPER, rig.FOREARM

    def zrod(name, o, z1, z2, r, mat, tip=None):
        return g.rod(name, (0, 0, z1), (0, 0, z2), r, mat, o, tip)

    def xrod(name, o, x1, x2, r, mat, tip=None):
        return g.rod(name, (x1, 0, 0), (x2, 0, 0), r, mat, o, tip)

    def cap(name, o, x, r, span):
        for i, side in enumerate((-1, 1)):
            for k, (d, depth, radius, mat) in enumerate(
                (
                    (0, 0.011, r, white),
                    (0.011, 0.010, r * 0.78, dark),
                    (0.021, 0.004, r * 0.59, steel),
                    (0.025, 0.008, r * 0.54, rubber),
                    (0.033, 0.004, r * 0.31, dark),
                )
            ):
                y = side * (span + d)
                g.rod(f'{name}.flange.{i}.{k}', (x, y, 0), (x, y + side * depth, 0), radius, mat, o)
            for k in range(6):
                angle = k * pi / 3
                u, v = x + r * 0.68 * cos(angle), r * 0.68 * sin(angle)
                g.rod(
                    f'{name}.parafuso.{i}.{k}',
                    (u, side * (span + 0.021), v),
                    (u, side * (span + 0.025), v),
                    0.0048,
                    steel,
                    o,
                    n=6,
                    edge=0.0007,
                )

    zrod('base.sapata', root, 0, 0.025, 0.225, dark)
    zrod('base.cone', root, 0.025, 0.119, 0.197, white, 0.154)
    zrod('base.anel', root, 0.119, 0.136, 0.159, steel)
    zrod('base.rotor', root, 0.136, 0.147, 0.148, rubber)
    for k in range(10):
        a = k * tau / 10
        x, y = 0.209 * cos(a), 0.209 * sin(a)
        g.rod(f'base.chumbador.{k}', (x, y, 0.025), (x, y, 0.036), 0.010, steel, root, n=6)
    zrod('torre.cintura', turn, 0.007, 0.022, 0.148, orange)
    zrod('torre.carenagem', turn, 0.022, 0.134, 0.153, white, 0.088)
    for name, parent, r, d in [
        ('ombro', shoulder, 0.137, 0.105),
        ('cotovelo', elbow, 0.105, 0.088),
        ('punho', pitch, 0.087, 0.072),
    ]:
        g.rod(name + '.motor', (0, -d, 0), (0, d, 0), r, white, parent, edge=0.009)
        cap(name, parent, 0, r, d)
    xrod('superior.casco', shoulder, 0.068, L - 0.097, 0.113, white, 0.055)
    xrod('superior.junta', shoulder, 0.157, 0.166, 0.113, dark)
    xrod('superior.anel', shoulder, L - 0.153, L - 0.136, 0.065, steel)
    g.box('superior.tampa', (L * 0.51, -0.070, 0), (0.283, 0.076, 0.061), dark, shoulder)
    for i in range(6):
        g.box(
            f'superior.respiro.{i}',
            (0.294 + i * 0.024, -0.11, 0),
            (0.009, 0.005, 0.037),
            steel,
            shoulder,
        )
    xrod('antebraco.encaixe', elbow, 0.096, 0.151, 0.046, white, 0.091)
    xrod('antebraco.casco', elbow, 0.151, F - 0.080, 0.099, white, 0.063)
    xrod('antebraco.capa', elbow, 0.147, 0.173, 0.099, dark)
    xrod('antebraco.anel', elbow, F - 0.296, F - 0.268, 0.082, steel)
    xrod('antebraco.rotor', elbow, F - 0.268, F - 0.248, 0.08, dark)
    g.box('antebraco.frisado', (F * 0.51, -0.081, 0), (0.584, 0.031, 0.042), dark, elbow)
    g.box('antebraco.faixa', (F * 0.51, -0.097, 0), (0.536, 0.002, 0.011), orange, elbow, 0.001)
    zrod('cardan.mancal', tilt, -0.132, -0.061, 0.055, white, 0.049)
    zrod('cardan.anel', tilt, -0.16, -0.132, 0.069, dark)
    zrod('cardan.acoplamento', tilt, -0.165, -0.16, 0.068, steel)
    zrod('ferramenta.rotor', wrist, -0.055, 0, 0.059, steel)
    zrod('ferramenta.anel', wrist, -0.067, -0.055, 0.064, orange)
    zrod('ferramenta.haste', wrist, -0.135, -0.067, 0.044, dark, 0.061)
    g.box('pinca.motor', (0, 0, 0.184), (0.194, 0.104, 0.076), dark, tcp, 0.012)
    g.box('pinca.placa', (0, -0.052, 0.184), (0.143, 0.004, 0.046), steel, tcp)
    g.box('pinca.luz', (0, -0.055, 0.184), (0.072, 0.003, 0.012), m['pilot'], tcp)
    g.box('pinca.trilho', (0, 0, 0.139), (0.215, 0.065, 0.014), steel, tcp)
    for k, side in enumerate((-1, 1)):
        name = f'mordente.{k}'
        slide = g.add(name, None, (0, 0, 0), tcp)
        rig.drive(
            slide,
            'location',
            f'{side}*(.015+min(160,max(0,gap))/2000)',
            {'gap': (ctrl, '["abertura_mm"]')},
            0,
        )
        g.box(name + '.carro', (0, 0, 0.121), (0.041, 0.077, 0.022), dark, slide)
        g.box(name + '.dedo', (side * 0.004, 0, 0.064), (0.022, 0.031, 0.092), steel, slide)
        g.box(name + '.encaixe', (side * 0.004, 0, 0.022), (0.022, 0.039, 0.042), steel, slide)
        g.box(
            name + '.sapata', (-side * 0.011, 0, 0.022), (0.008, 0.039, 0.044), rubber, slide, 0.001
        )
    g.box('torre.tomada', (-0.112, -0.119, 0.059), (0.05, 0.09, 0.062), dark, turn, 0.008)
    g.box('cardan.tomada', (0.069, -0.044, -0.117), (0.062, 0.091, 0.043), dark, tilt, 0.006)
    # Cada ponto acompanha um elo, incluindo os dois laços de folga nas juntas.
    anchors = [
        (turn, (-0.134, -0.108, 0.059)),
        (turn, (-0.164, -0.165, 0.182)),
        (shoulder, (0.199, -0.18, 0.126)),
        (shoulder, (L - 0.14, -0.159, 0.129)),
        (elbow, (-0.049, -0.159, 0.152)),
        (elbow, (0.175, -0.107, 0.137)),
        (elbow, (0.6, -0.06, 0.121)),
        (elbow, (F - 0.14, -0.087, 0.147)),
        (pitch, (0.089, -0.142, 0.119)),
        (pitch, (0.164, -0.123, -0.033)),
        (tilt, (0.145, -0.046, -0.094)),
        (tilt, (0.097, -0.034, -0.117)),
    ]
    for k, (radius, offset) in enumerate([(0.013, 0), (0.006, -0.040)]):
        data = bpy.data.curves.new(f'CS07.cabo.{k}', 'CURVE')
        data.dimensions = '3D'
        data.bevel_depth = radius
        data.bevel_resolution = 3
        data.resolution_u = 9
        data.use_fill_caps = True
        data.materials.append(rubber if k == 0 else orange)
        spline = data.splines.new('NURBS')
        spline.points.add(len(anchors) - 1)
        spline.order_u = 3
        spline.use_endpoint_u = True
        for i, ((parent, (x, y, z)), pt) in enumerate(zip(anchors, spline.points)):
            anchor = g.add(f'guia.{k}.{i}', None, (x, y + offset, z), parent)
            anchor.hide_select = True
            pt.co = (0, 0, 0, 1)
            rig.cable_point(pt, anchor)
        g.add(f'cabo.{k}', data, (0, 0, 0))
    rig.position(rig.poses(spec)['inspecao'])


def frame(g, name, part, m, technical):
    x, y, z = part['posicao']
    w, d, h = part['dimensoes']
    root = g.add(name, None, (x + w / 2, y + d / 2, z + h))
    g.box(
        name + '.tampo',
        (0, 0, -0.026),
        (w, d, 0.052),
        m['steel' if technical else 'wood'],
        root,
        0.008,
    )
    for i, side in enumerate((-1, 1)):
        dx, dy = side * (w / 2 - 0.12), side * (d / 2 - 0.11)
        for j, v in enumerate((-d / 2 + 0.11, d / 2 - 0.11)):
            g.box(
                f'{name}.pe.{i}.{j}',
                (dx, v, (-h - 0.016) / 2),
                (0.084, 0.084, h - 0.088),
                m['rail'],
                root,
            )
            g.rod(
                f'{name}.nivelador.{i}.{j}',
                (dx, v, -h),
                (dx, v, -h + 0.036),
                0.063,
                m['dark'],
                root,
            )
        for j, level in enumerate((-0.098, 0.19 - h)):
            g.box(
                f'{name}.travessa.{i}.{j}',
                (dx, 0, level),
                (0.075, d - 0.22, 0.082),
                m['rail'],
                root,
            )
        g.box(f'{name}.saia.{i}', (0, dy, -0.098), (w - 0.24, 0.078, 0.088), m['joint'], root)
        if technical:
            g.box(
                f'{name}.trilho.{i}',
                (0, dy + side * 0.041, -0.082),
                (w - 0.36, 0.004, 0.009),
                m['steel'],
                root,
            )
    if technical:
        g.box('bancada.prateleira', (0, 0, 0.18 - h), (w - 0.31, d - 0.28, 0.06), m['rail'], root)
        for i in range(3):
            u = -0.74 + 0.51 * i
            g.box(
                f'bancada.gaveta.{i}',
                (u, -0.055, 0.335 - h),
                (0.476, 1, 0.25),
                m['joint'],
                root,
                0.018,
            )
            g.box(
                f'bancada.puxador.{i}',
                (u, -0.562, 0.37 - h),
                (0.26, 0.025, 0.038),
                m['steel'],
                root,
            )
            g.box(
                f'bancada.etiqueta.{i}',
                (u - 0.16, -0.557, 0.305 - h),
                (0.038, 0.007, 0.025),
                m['amber'],
                root,
            )
    return root


def lattice():
    """As mesmas barras formam a peça física e sua projeção no monitor."""
    for i in range(4):
        t = pi / 4 + i * pi / 2
        a = (0.242 * cos(t), 0.203 * sin(t), 0.057)
        b = (0.115 * cos(t + 0.49), 0.115 * sin(t + 0.49), 0.172)
        c = (0.034 * cos(t), 0.034 * sin(t), 0.293)
        neighbor = (0.115 * cos(t + 0.49 + pi / 2), 0.115 * sin(t + 0.49 + pi / 2), 0.172)
        yield a, b, 0.017
        yield b, c, 0.013
        yield a, neighbor, 0.010
        yield neighbor, c, 0.008
        yield b, neighbor, 0.012


def workbench(spec, m):
    g = Part('bancada')
    part = spec['pecas']['robotica']
    frame(g, 'bancada', part, m, True)
    height = part['dimensoes'][2]
    mount = g.add('peca', None, (*spec['braco']['peca'], height))
    g.box('peca.gabarito', (0, 0, 0.017), (0.51, 0.39, 0.034), m['joint'], mount, 0.007)
    g.box('peca.placa', (0, 0, 0.045), (0.462, 0.356, 0.022), m['steel'], mount, 0.005)
    for i, (a, b, r) in enumerate(lattice()):
        g.rod(f'peca.barra.{i}', a, b, r, m['piece'], mount, tip=r * 0.82)
    for k in range(4):
        t = pi / 4 + k * pi / 2
        for j, (rad, z1, z2) in enumerate([(0.031, 0.056, 0.071), (0.013, 0.071, 0.08)]):
            x, y = 0.242 * cos(t), 0.203 * sin(t)
            g.rod(
                f'peca.fixacao.{k}.{j}',
                (x, y, z1),
                (x, y, z2),
                rad,
                m['joint' if j else 'piece'],
                mount,
                n=6 if j else 32,
            )
    for k, (z1, z2, r, mat) in enumerate(
        [
            (0.276, 0.287, 0.047, 'joint'),
            (0.287, 0.34, 0.055, 'piece'),
            (0.34, 0.3401, 0.027, 'dark'),
        ]
    ):
        g.rod(f'peca.coroa.{k}', (0, 0, z1), (0, 0, z2), r, m[mat], mount, n=64, edge=0.001)
    # Base magnética, chaves de seis faces, paquímetro e ponteiras alojadas no estojo.
    x, y = spec['braco']['peca']
    tray = g.add('estojo', None, (x + 0.61, y - 0.09, height))
    g.box('estojo.base', (0, 0, 0.016), (0.417, 0.46, 0.032), m['joint'], tray, 0.009)
    g.box('estojo.tapete', (0, 0, 0.032), (0.391, 0.434, 0.005), m['dark'], tray)
    for i in range(5):
        v = 0.167 - i * 0.041
        u = -0.053 - i * 0.018
        g.rod(
            f'estojo.chave.{i}',
            (-0.157, v, 0.041),
            (0.128 - i * 0.024, v, 0.041),
            0.008,
            m['steel'],
            tray,
            n=6,
        )
        g.rod(
            f'estojo.dobra.{i}',
            (-0.153, v, 0.041),
            (-0.153, v - 0.03, 0.041),
            0.008,
            m['steel'],
            tray,
            n=6,
        )
        g.rod(f'estojo.cor.{i}', (u, v, 0.041), (u + 0.025, v, 0.041), 0.009, m['amber'], tray, n=6)
        g.rod(
            f'estojo.ponteira.{i}',
            (0.169, v, 0.034),
            (0.169, v, 0.062 - i * 0.002),
            0.013,
            m['rail'],
            tray,
            n=6,
        )
    g.box('estojo.escala', (0, -0.131, 0.04), (0.305, 0.02, 0.01), m['steel'], tray)
    for j, u in enumerate([-0.14, -0.055]):
        g.box(f'estojo.mordente.{j}', (u, -0.105, 0.045), (0.014, 0.104, 0.015), m['steel'], tray)
    g.box('estojo.paquímetro', (-0.055, -0.131, 0.053), (0.066, 0.046, 0.019), m['rail'], tray)
    g.box('estojo.visor', (-0.055, -0.131, 0.064), (0.044, 0.026, 0.003), m['display'], tray)
    for i in range(2):
        g.box(
            f'estojo.trava.{i}',
            (-0.126 + i * 0.252, -0.23, 0.021),
            (0.046, 0.018, 0.026),
            m['amber'],
            tray,
        )


def desktop(spec, m):
    g = Part('estacao')
    desk = spec['pecas']['desenvolvimento']
    frame(g, 'mesa', desk, m, False)
    center = spec['painel']['x']
    _, y, _ = desk['posicao']
    _, d, h = desk['dimensoes']
    for i, offset in enumerate([-0.36, 0.36]):
        name = ['codigo', 'modelo'][i]
        root = g.add(name, None, (center + offset, y + 0.69 * d, h))
        g.box(name + '.pedestal', (0, 0.037, 0.011), (0.28, 0.21, 0.022), m['joint'], root, 0.009)
        g.box(name + '.coluna', (0, 0.07, 0.179), (0.047, 0.037, 0.318), m['rail'], root)
        g.box(name + '.carcaca', (0, 0.025, 0.319), (0.664, 0.054, 0.383), m['joint'], root, 0.008)
        g.box(
            name + '.tela', (0, -0.003, 0.319), (0.648, 0.002, 0.3645), m['display'], root, 0.0006
        )
        g.box(name + '.piloto', (0.279, -0.003, 0.132), (0.015, 0.002, 0.003), m['pilot'], root)
        if i == 0:
            lines = [
                '// bancada virtual · 07',
                'const perfil = [',
                '  aro(0.055),',
                '  trelica(4, 0.17),',
                '  placa(0.46, 0.35)',
                '];',
                '',
                'const peca = unir(perfil);',
                'visualizar(peca);',
            ]
            for j, txt in enumerate(lines):
                data = bpy.data.curves.new(f'CS07.linha.{j}', 'FONT')
                data.body = txt
                data.size = 0.032
                data.materials.append(m['code' if j % 3 else 'cyan'])
                obj = g.add(f'codigo.linha.{j}', data, (-0.28, -0.0045, 0.459 - j * 0.036), root)
                obj.rotation_euler.x = pi / 2
        else:

            def project(point):
                u, v, t = point
                return (0.87 * u + 0.44 * v, -0.007, 0.181 + t * 0.86 + 0.107 * v - 0.054 * u)

            for j, (a, b, r) in enumerate(lattice()):
                g.rod(
                    f'modelo.barra.{j}',
                    project(a),
                    project(b),
                    r * 0.23,
                    m['cyan'],
                    root,
                    n=10,
                    edge=0,
                )
            for i in range(4):
                t = pi / 4 + i * pi / 2
                g.rod(
                    f'modelo.coroa.{i}',
                    project((0.034 * cos(t), 0.034 * sin(t), 0.293)),
                    project(
                        (
                            0.048 * (1 if cos(t) > 0 else -1),
                            0.046 * (1 if sin(t) > 0 else -1),
                            0.326,
                        )
                    ),
                    0.002,
                    m['code'],
                    root,
                    n=8,
                    edge=0,
                )
            for j, level in enumerate((0.056, 0.326)):
                w, b = (0.23, 0.178) if j == 0 else (0.048, 0.046)
                corners = [project((u, v, level)) for u, v in [(-w, -b), (w, -b), (w, b), (-w, b)]]
                for k in range(4):
                    g.rod(
                        f'modelo.borda.{j}.{k}',
                        corners[k],
                        corners[(k + 1) % 4],
                        0.002,
                        m['code'],
                        root,
                        n=8,
                        edge=0,
                    )
    board = g.add('teclado', None, (center, y + 0.32 * d, h))
    g.box('teclado.base', (0, 0, 0.009), (0.465, 0.177, 0.018), m['joint'], board)
    for j in range(5):
        for i in range(17):
            g.box(
                f'teclado.tecla.{i}.{j}',
                (0.026 * (i - 8), 0.031 * (j - 2), 0.022),
                (0.023, 0.027, 0.009),
                m['rail'] if i + j else m['amber'],
                board,
                0.002,
            )
    g.box('mouse', (0.332, 0, 0.019), (0.076, 0.113, 0.038), m['joint'], board, 0.018)


def panorama(variant):
    """Duas artes originais, uma só textura em cada composição de 48:18."""
    name = 'CS07.' + variant
    if variant not in ('ambar', 'ondas'):
        raise ValueError('Artes disponíveis: ambar, ondas.')
    if name in bpy.data.images:
        return bpy.data.images[name]
    width, height = 1536, 576
    y, x = np.ogrid[:height, :width]

    def band(u):
        return height * (0.48 + 0.15 * np.sin(u * 0.005) + 0.11 * np.cos(0.009 * u + 0.1))

    glow = np.exp(-(((y - band(x)) / 164.0) ** 2)) * 0.13
    if variant == 'ambar':
        rng = np.random.default_rng(7)
        nodes = []
        for u in np.arange(-10, width + 26, 34):
            for _ in range(3):
                a = int(u + rng.normal(0, 22))
                nodes.append((a, int(band(a) + rng.normal(0, 93))))
        for i, (a, b) in enumerate(nodes):
            for c, d in nodes[i + 1 : i + 12]:
                dist = np.hypot(c - a, d - b)
                if not 10 < dist < 124:
                    continue
                steps = int(dist * 1.7)
                u = np.linspace(a, c, steps).astype(int)
                v = np.linspace(b, d, steps).astype(int)
                valid = (0 <= v) & (v < height) & (0 <= u) & (u < width)
                glow[v[valid], u[valid]] += 0.9 - dist / 158
            sy, sx = slice(max(0, b - 42), max(0, b + 43)), slice(max(0, a - 42), max(0, a + 43))
            r = (x[:, sx] - a) ** 2 + (y[sy, :] - b) ** 2
            glow[sy, sx] += np.exp(-r / 245) * 0.42 + np.exp(-r / rng.uniform(4, 25)) * 4
    else:
        for j in range(25):
            v = height * (0.26 + 0.02 * j + 0.17 * np.sin(0.008 * x + j * 0.1))
            glow += np.exp(-(((y - v) / 1.7) ** 2)) * 0.86
    rgb = np.array([0.98, 0.285, 0.038] if variant == 'ambar' else [0.025, 0.32, 0.71])
    pixels = np.ones((height, width, 4), dtype=np.float32)
    pixels[:, :, :3] = glow[:, :, None] * rgb + [0.009, 0.008, 0.013]
    img = bpy.data.images.new(name, width, height, float_buffer=True)
    img.pixels.foreach_set(pixels.ravel())
    img.update()
    img.pack()
    return img


def set_content(variant):
    """Atualiza o painel inteiro com uma única atribuição de imagem, sem substituir malhas."""
    tree = bpy.data.materials['CS07.panorama'].node_tree
    tree.nodes['Conteudo'].image = panorama(variant)


def panel(spec, m):
    g = Part('painel')
    p = spec['painel']
    w, h, nx, ny, gap = (p[k] for k in ('largura', 'altura', 'colunas', 'linhas', 'junta'))
    mat = lab3d.material('CS07.panorama', '07080b', 0.34)
    tree = mat.node_tree
    image = tree.nodes.new('ShaderNodeTexImage')
    image.name = 'Conteudo'
    image.extension = 'EXTEND'
    shader = tree.nodes['Principled BSDF']
    tree.links.new(image.outputs['Color'], shader.inputs['Emission Color'])
    shader.inputs['Emission Strength'].default_value = 1.85
    set_content('ambar')
    mount = g.add('painel', None, (p['x'], spec['profundidade'] - 0.07, p['z']))
    for row in range(ny):
        for col in range(nx):
            x = (col - (nx - 1) / 2) * (w + gap)
            z = (row - (ny - 1) / 2) * (h + gap)
            name = f'painel.{row * nx + col + 1}'
            g.box(name + '.encaixe', (x, 0.061, z), (w * 0.65, 0.018, h * 0.48), m['rail'], mount)
            g.box(
                name + '.moldura',
                (x, -0.004, z),
                (w + 0.008, 0.112, h + 0.008),
                m['joint'],
                mount,
                0.003,
            )
            data = bpy.data.meshes.new('CS07.' + name)
            corners = ((0, 0), (1, 0), (1, 1), (0, 1))
            data.from_pydata(
                [((u - 0.5) * w, 0, (v - 0.5) * h) for u, v in corners], [], [(0, 1, 2, 3)]
            )
            uv = data.uv_layers.new()
            for i, (u, v) in enumerate(corners):
                uv.data[i].uv = ((col + u) / nx, (row + v) / ny)
            data.materials.append(mat)
            g.add(name, data, (x, -0.0602, z), mount)


def build(spec):
    """Monta em metros sobre os pontos de CS04 e deixa a pinça em inspeção."""
    if spec['unidade'] != 'm' or 'CS07.origem' in bpy.data.objects:
        raise ValueError('Use uma cena sem a oficina CS07 e medidas em metros.')
    m = materials()
    arm(spec, m)
    workbench(spec, m)
    desktop(spec, m)
    panel(spec, m)
    bpy.context.view_layer.update()
