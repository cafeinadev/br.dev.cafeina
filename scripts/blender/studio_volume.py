"""CS04 · Volumes de estudo em metros. Uso exclusivo no blockout, sem exportação web."""

import itertools
import math

import bmesh
import bpy
import lab3d
from mathutils import Vector


def _mesh(name, geometry, center, mat, bevel=0):
    mesh = bpy.data.meshes.new(name)
    geometry.to_mesh(mesh)
    geometry.free()
    obj = lab3d.new_object(name, mesh)
    obj.location = center
    mesh.materials.append(mat)
    if bevel:
        edge = obj.modifiers.new('Quina', 'BEVEL')
        edge.width = bevel
        edge.segments = 3
        edge.harden_normals = True
    return obj


def _box(name, center, size, mat, bevel=0.008):
    bm = bmesh.new()
    verts = bmesh.ops.create_cube(bm, size=1)['verts']
    bmesh.ops.scale(bm, verts=verts, vec=size)
    return _mesh(name, bm, center, mat, bevel)


def _rod(name, start, end, radius, mat, top=None):
    a, b = Vector(start), Vector(end)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=32,
        radius1=radius,
        radius2=radius if top is None else top,
        depth=(b - a).length,
    )
    for face in bm.faces:
        face.smooth = len(face.verts) == 4
    obj = _mesh(name, bm, (a + b) / 2, mat, min(radius / 9, 0.006))
    obj.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    return obj


def _ball(name, center, radii, mat):
    bm = bmesh.new()
    verts = bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=1)['verts']
    bmesh.ops.scale(bm, verts=verts, vec=radii)
    for face in bm.faces:
        face.smooth = True
    return _mesh(name, bm, center, mat)


def _path(name, points, radius, mat, guide=False):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    curve.use_fill_caps = True
    spline = curve.splines.new('POLY')
    spline.points.add(len(points) - 1)
    for p, xyz in zip(spline.points, points):
        p.co = (*xyz, 1)
    obj = lab3d.new_object(name, curve)
    curve.materials.append(mat)
    obj.hide_render = guide
    obj.show_in_front = guide
    return obj


def _room(s, wall, mid, dark, glass):
    w, d, h = s['largura'], s['profundidade'], s['altura']
    m, j, door = s['mezanino'], s['janela'], s['entrada']
    z, front = m['nivel'], d - m['profundidade']
    _box('piso', (w / 2, d / 2, -0.08), (w, d, 0.16), mid)
    _box('teto', (w / 2, d / 2, h + 0.08), (w, d, 0.16), wall)
    _box('fundo', (w / 2, d + 0.08, h / 2), (w, 0.16, h), wall)
    _box('direita', (w + 0.08, d / 2, h / 2), (0.16, d, h), wall)
    for i, (a, b) in enumerate([(0, door['x']), (door['x'] + door['largura'], w)]):
        _box(f'frente.{i}', ((a + b) / 2, -0.08, h / 2), (b - a, 0.16, h), wall)
    _box(
        'verga',
        (door['x'] + door['largura'] / 2, -0.08, (door['altura'] + h) / 2),
        (door['largura'], 0.16, h - door['altura']),
        wall,
    )
    y0, y1 = j['y'], j['y'] + j['largura']
    z0, z1 = j['peitoril'], j['peitoril'] + j['altura']
    for i, (a, b) in enumerate([(0, y0), (y1, d)]):
        _box(f'janela.parede.{i}', (-0.08, (a + b) / 2, h / 2), (0.16, b - a, h), wall)
    for i, (a, b) in enumerate([(0, z0), (z1, h)]):
        _box(f'janela.faixa.{i}', (-0.08, (y0 + y1) / 2, (a + b) / 2), (0.16, y1 - y0, b - a), wall)
    for i in range(7):
        _box(
            f'janela.montante.{i}',
            (0, y0 + (y1 - y0) * i / 6, (z0 + z1) / 2),
            (0.11, 0.07, z1 - z0),
            dark,
        )
    for i, level in enumerate([z0, z, z1]):
        _box(f'janela.travessa.{i}', (0, (y0 + y1) / 2, level), (0.13, y1 - y0, 0.09), dark)
    for i, (px, py) in enumerate(s['pilares'], 1):
        height = h if i == 1 else z - m['espessura']
        _box(f'pilar.{i}', (px, py, height / 2), (s['secaoPilar'], s['secaoPilar'], height), wall)
    _box(
        'mezanino',
        (w / 2, (front + d) / 2, z - m['espessura'] / 2),
        (w, d - front, m['espessura']),
        mid,
    )
    e = s['escada']
    _box(
        'guarda',
        (e['x'] / 2, front + 0.03, z + m['guarda'] / 2),
        (e['x'], 0.02, m['guarda']),
        glass,
        0.002,
    )
    for i in range(7):
        _box(
            f'guarda.poste.{i}',
            (0.02 + (e['x'] - 0.04) * i / 6, front + 0.03, z + m['guarda'] / 2),
            (0.045, 0.05, m['guarda']),
            dark,
        )
    _box(
        'guarda.topo',
        (e['x'] / 2, front + 0.03, z + m['guarda'] - 0.02),
        (e['x'], 0.07, 0.04),
        dark,
    )
    _box('guarda.base', (w / 2, front - 0.02, z - 0.04), (w, 0.04, 0.08), dark)
    rise, run, count = z / e['espelhos'], e['piso'], e['espelhos'] - 1
    x, width, y = e['x'], e['largura'], front - count * run
    for i in range(count):
        _box(
            f'escada.{i + 1:02}',
            (x + width / 2, y + (i + 0.5) * run, (i + 1) * rise - 0.045),
            (width, run, 0.09),
            mid,
        )
    for i, edge in enumerate([x + 0.04, x + width - 0.04], 1):
        _rod(f'escada.longarina.{i}', (edge, y, 0.05), (edge, front, z - 0.13), 0.07, dark)
        _rod(f'corrimao.{i}', (edge, y, 0.95 + rise), (edge, front, z + 0.95), 0.028, dark)
        for k in [*range(0, count, 3), count]:
            _rod(
                f'corrimao.{i}.{k}',
                (edge, y + k * run, (k + 1) * rise - 0.1),
                (edge, y + k * run, (k + 1) * rise + 0.95),
                0.018,
                dark,
            )
    room = s['pecas']['audio']
    x, y, z = room['posicao']
    a, b, c = room['dimensoes']
    door = s['portaAudio']
    for i, u in enumerate([x, x + a]):
        _box(f'audio.lado.{i}', (u, y + b / 2, z + c / 2), (0.09, b, c), wall)
    for i, (start, end) in enumerate([(x, door['x']), (door['x'] + door['largura'], x + a)]):
        _box(f'audio.frente.{i}', ((start + end) / 2, y, z + c / 2), (end - start, 0.09, c), mid)
    _box(
        'audio.verga',
        (door['x'] + door['largura'] / 2, y, z + (door['altura'] + c) / 2),
        (door['largura'], 0.09, c - door['altura']),
        mid,
    )


def _tables(s, mid, dark, black):
    for name in ['cafe', 'robotica', 'desenvolvimento']:
        piece = s['pecas'][name]
        x, y, z = piece['posicao']
        w, d, h = piece['dimensoes']
        _box(
            name,
            (x + w / 2, y + d / 2, z + h - 0.035),
            (w, d, 0.07),
            dark if name == 'cafe' else mid,
        )
        if name == 'cafe':
            _box(
                'cafe.base',
                (x + w / 2, y + d / 2, (h - 0.07) / 2),
                (w - 0.16, d - 0.16, h - 0.07),
                mid,
            )
        else:
            for i, u in enumerate([x + 0.1, x + w - 0.1]):
                for j, v in enumerate([y + 0.1, y + d - 0.1]):
                    _box(f'{name}.pe.{i}.{j}', (u, v, (h - 0.07) / 2), (0.09, 0.09, h - 0.07), dark)
            if name == 'robotica':
                _box(
                    'robotica.prateleira',
                    (x + w / 2, y + d / 2, 0.2),
                    (w - 0.12, d - 0.12, 0.06),
                    dark,
                )
    p = s['painel']
    for row in range(p['linhas']):
        for col in range(p['colunas']):
            cx = p['x'] + (col - (p['colunas'] - 1) / 2) * (p['largura'] + p['junta'])
            cz = p['z'] + (row - (p['linhas'] - 1) / 2) * (p['altura'] + p['junta'])
            _box(
                f'tela.{row * p["colunas"] + col + 1}',
                (cx, s['profundidade'] - 0.07, cz),
                (p['largura'], 0.12, p['altura']),
                black,
            )
    desk = s['pecas']['desenvolvimento']
    y, d, h = desk['posicao'][1], *desk['dimensoes'][1:]
    for i, u in enumerate([p['x'] + 0.36, p['x'] + 1.1]):
        _box(f'monitor.{i}', (u, y + d * 0.75, h + 0.34), (0.68, 0.05, 0.39), dark)
        _box(f'monitor.pe.{i}', (u, y + d * 0.75, h + 0.1), (0.045, 0.05, 0.2), dark)


def _arm(s, pale, mid, dark):
    arm = s['braco']
    x, y = arm['base']
    a, b = arm['peca']
    h = s['pecas']['robotica']['dimensoes'][2]
    _rod('braco.base', (x, y, h), (x, y, h + 0.16), 0.22, pale, 0.16)
    joints = [
        (x, y, h + 0.14),
        (x + 0.06, y, h + 0.39),
        (x - 0.13, y, h + 0.94),
        (x + 0.07, y, h + 1.11),
        (a - 0.09, b, h + 0.99),
        (a, b, h + 0.90),
        (a, b, h + 0.61),
    ]
    for i, (u, v) in enumerate(itertools.pairwise(joints)):
        _rod(f'braco.elo.{i}', u, v, [0.12, 0.095, 0.08, 0.085, 0.075, 0.054][i], pale)
    for i, (u, v, t) in enumerate(joints[1:-1]):
        r = [0.139, 0.108, 0.094, 0.089, 0.082][i]
        _rod(f'braco.pivo.{i}', (u, v - 0.105, t), (u, v + 0.105, t), r, pale)
        _rod(f'braco.miolo.{i}', (u, v - 0.113, t), (u, v - 0.102, t), 0.65 * r, dark)
    cable = lab3d.tube(
        [
            (x - 0.15, y - 0.12, h + 0.04),
            (x - 0.09, y - 0.12, h + 0.37),
            (x - 0.22, y - 0.12, h + 0.97),
            (x + 0.02, y - 0.12, h + 1.195),
            (x + 0.26, y - 0.10, h + 1.185),
            (a - 0.26, b - 0.09, h + 1.14),
            (a - 0.03, b - 0.12, h + 1.10),
            (a + 0.07, b, h + 0.91),
        ],
        0.021,
        dark,
        resolution=6,
    )
    cable.name = 'braco.cabo'
    _rod('braco.garra', (a, b, h + 0.56), (a, b, h + 0.66), 0.084, dark)
    for i, side in enumerate([-1, 1]):
        _path(
            f'braco.dedo.{i}',
            [
                (a + side * 0.055, b, h + 0.57),
                (a + side * 0.074, b, h + 0.47),
                (a + side * 0.048, b, h + 0.40),
            ],
            0.014,
            dark,
        )
    _box('braco.peca', (a, b, h + 0.03), (0.51, 0.39, 0.06), mid)
    for i in range(4):
        t = math.pi / 4 + i * math.pi / 2
        _rod(
            f'braco.trelica.{i}',
            (a + 0.23 * math.cos(t), b + 0.18 * math.sin(t), h + 0.06),
            (a + 0.04 * math.cos(t), b + 0.04 * math.sin(t), h + 0.31),
            0.024,
            pale,
        )
    _rod('braco.trelica.topo', (a, b, h + 0.30), (a, b, h + 0.34), 0.065, pale)
    _path(
        'guia.alcance',
        [
            (
                x + arm['raio'] * math.cos(t * math.pi / 48),
                y + arm['raio'] * math.sin(t * math.pi / 48),
                h + 0.01,
            )
            for t in range(97)
        ],
        0.012,
        dark,
        True,
    )


def _form(name, center, scale, rings, mat):
    """Perfis horizontais do manequim [altura, deslocamento Y, raios X e Y]."""
    bm = bmesh.new()
    previous = None
    for z, y, a, b in rings:
        loop = [
            bm.verts.new(
                Vector((a * math.cos(i * math.tau / 24), y + b * math.sin(i * math.tau / 24), z))
                * scale
            )
            for i in range(24)
        ]
        if previous is None:
            bm.faces.new(loop[::-1])
        else:
            for i in range(24):
                bm.faces.new((previous[i - 1], previous[i], loop[i], loop[i - 1])).smooth = True
        previous = loop
    bm.faces.new(previous)
    return _mesh(name, bm, center, mat)


def _host(s, mid, dark, pale):
    """Manequim inclinado sobre o tampo. A altura no blueprint é a da postura ereta."""
    host, cafe = s['apresentador'], s['pecas']['cafe']
    x, y, z = host['posicao']
    k = host['altura'] / 1.75
    top = cafe['dimensoes'][2]
    edge = y - 0.50 * k

    def point(a, b, c):
        return (x + k * a, y + k * b, z + k * c)

    _ball('apresentador.quadril', point(0, 0, 0.9), (0.17 * k, 0.12 * k, 0.13 * k), dark)
    _form(
        'apresentador.tronco',
        (x, y, z),
        k,
        [
            (0.86, 0, 0.161, 0.119),
            (0.97, -0.02, 0.168, 0.125),
            (1.11, -0.108, 0.16, 0.121),
            (1.25, -0.217, 0.184, 0.127),
            (1.345, -0.27, 0.217, 0.130),
            (1.39, -0.266, 0.194, 0.107),
            (1.425, -0.256, 0.097, 0.081),
        ],
        mid,
    )
    _rod('apresentador.pescoco', point(0, -0.255, 1.39), point(0, -0.30, 1.55), 0.067 * k, pale)
    head = _form(
        'apresentador.cabeca',
        point(0, -0.32, 1.57),
        k,
        [
            (-0.13, -0.064, 0.023, 0.026),
            (-0.107, -0.037, 0.057, 0.061),
            (-0.062, -0.012, 0.076, 0.095),
            (-0.015, -0.003, 0.089, 0.113),
            (0.045, 0, 0.096, 0.111),
            (0.084, 0.003, 0.087, 0.10),
            (0.11, 0.004, 0.06, 0.078),
            (0.126, 0.004, 0.038, 0.044),
            (0.13, 0.004, 0.016, 0.019),
        ],
        pale,
    )
    head.rotation_euler = (0.32, 0, 0.32)
    for i, side in enumerate([-1, 1]):
        prefix = f'apresentador.{i}'
        _rod(
            prefix + '.coxa',
            point(0.095 * side, 0, 0.90),
            point(0.11 * side, -0.07, 0.48),
            0.084 * k,
            dark,
            0.065 * k,
        )
        _rod(
            prefix + '.perna',
            point(0.11 * side, -0.07, 0.48),
            point(0.14 * side, 0.02, 0.06),
            0.066 * k,
            dark,
            0.045 * k,
        )
        _ball(
            prefix + '.pe', point(0.14 * side, -0.04, 0.054), (0.063 * k, 0.14 * k, 0.054 * k), dark
        )
        shoulder = point(0.184 * side, -0.30, 1.331)
        elbow = (x + 0.221 * side * k, edge - 0.01, top + 0.057 * k)
        wrist = (x + 0.121 * side * k, edge - 0.26 + i * 0.085, top + 0.046 * k)
        _ball(prefix + '.ombro', shoulder, (0.087 * k, 0.092 * k, 0.088 * k), mid)
        _rod(
            prefix + '.manga',
            shoulder,
            (Vector(shoulder) + Vector(elbow)) / 2,
            0.088 * k,
            mid,
            0.072 * k,
        )
        _rod(prefix + '.braco', shoulder, elbow, 0.069 * k, pale, 0.057 * k)
        _ball(prefix + '.cotovelo', elbow, (0.057 * k, 0.057 * k, 0.057 * k), pale)
        _rod(prefix + '.antebraco', elbow, wrist, 0.057 * k, pale, 0.038 * k)
        _ball(
            prefix + '.mao',
            (x + 0.065 * side * k, wrist[1] - 0.021, top + 0.041 * k),
            (0.084 * k, 0.054 * k, 0.041 * k),
            pale,
        )


def _coffee(s, pale, mid, dark, black):
    cafe = s['pecas']['cafe']
    h = cafe['dimensoes'][2]
    x, y = s['apoiosCafe']['koar']
    _rod('cafe.jarro', (x, y, h), (x, y, h + 0.16), 0.084, mid, 0.043)
    _rod('cafe.koar', (x, y, h + 0.16), (x, y, h + 0.30), 0.033, pale, 0.104)
    x, y = s['apoiosCafe']['chaleira']
    _rod('cafe.chaleira', (x, y, h), (x, y, h + 0.19), 0.087, dark, 0.061)
    _path(
        'cafe.bico',
        [(x - 0.07, y, h + 0.04), (x - 0.12, y, h + 0.08), (x - 0.18, y, h + 0.18)],
        0.012,
        dark,
    )
    a, b = s['apoiosCafe']['barista']
    _box('cafe.barista', (a, b, h + 0.226), (0.2, 0.145, 0.148), mid, 0.017)
    _box('cafe.barista.visor', (a, b - 0.075, h + 0.226), (0.159, 0.015, 0.093), black, 0.006)
    _box('cafe.barista.base', (a, b, h + 0.017), (0.196, 0.14, 0.034), mid)
    _box('cafe.barista.coluna', (a, b + 0.045, h + 0.093), (0.173, 0.04, 0.12), mid)
    for i, side in enumerate([-1, 1]):
        _path(
            f'cafe.barista.braco.{i}',
            [
                (a + side * 0.085, b, h + 0.156),
                (a + side * 0.125, b, h + 0.141),
                (a + side * 0.125, b - 0.023, h + 0.086),
            ],
            0.011,
            mid,
        )
        _ball(
            f'cafe.barista.mao.{i}',
            (a + side * 0.125, b - 0.023, h + 0.086),
            (0.018, 0.018, 0.021),
            dark,
        )
    _rod('cafe.barista.copo', (a, b - 0.02, h + 0.034), (a, b - 0.02, h + 0.133), 0.044, pale)
    a, b = s['apoiosCafe']['caneca']
    _rod('cafe.caneca', (a, b, h), (a, b, h + 0.13), 0.0575, pale)
    _rod('cafe.bebida', (a, b, h + 0.13), (a, b, h + 0.132), 0.048, dark)
    _path(
        'cafe.alca',
        [
            (
                a + 0.05 + 0.046 * math.sin(i * math.pi / 16),
                b,
                h + 0.07 + 0.046 * math.cos(i * math.pi / 16),
            )
            for i in range(17)
        ],
        0.009,
        pale,
    )


def _garden(s, mid, dark):
    garden = s['pecas']['jardim']
    x, y, _ = garden['posicao']
    w, d, h = garden['dimensoes']
    for i in range(8):
        _box(
            f'cobogo.x.{i}',
            (x + 0.04 + i * (w - 0.08) / 7, y + d - 0.48, h / 2),
            (0.08, 0.15, h),
            mid,
        )
    for j in range(9):
        _box(
            f'cobogo.z.{j}',
            (x + w / 2, y + d - 0.48, 0.04 + j * (h - 0.08) / 8),
            (w, 0.14, 0.08),
            mid,
        )
    _rod('jardim.vaso', (x + 0.36, y + 0.45, 0), (x + 0.36, y + 0.45, 0.65), 0.21, dark, 0.31)
    for i in range(9):
        t = i * math.tau / 9
        end = (x + 0.36 + 0.38 * math.cos(t), y + 0.45 + 0.37 * math.sin(t), 1.15 + 0.22 * (i % 3))
        _rod(f'jardim.haste.{i}', (x + 0.36, y + 0.45, 0.61), end, 0.022, dark)
        leaf = _ball(f'jardim.folha.{i}', end, (0.026, 0.126, 0.29), dark)
        leaf.rotation_euler = (0, 0.98, t)
    seat = s['pecas']['lounge']
    x, y, _ = seat['posicao']
    w, d, h = seat['dimensoes']
    _box('lounge', (x + w / 2, y + d / 2, 0.36), (0.8, 0.72, 0.16), mid, 0.06)
    _box(
        'lounge.encosto',
        (x + w / 2, y + d / 2 + 0.32, (0.42 + h) / 2),
        (0.8, 0.14, h - 0.42),
        mid,
        0.05,
    )
    for i, side in enumerate([-1, 1]):
        u = x + w / 2 + side * 0.4
        _box(f'lounge.apoio.{i}', (u, y + d / 2, 0.59), (0.07, 0.71, 0.05), dark)
        for j, offset in enumerate([-0.29, 0.29]):
            _box(f'lounge.pe.{i}.{j}', (u, y + d / 2 + offset, 0.29), (0.05, 0.05, 0.58), dark)


def build(spec):
    """Preenche a cena já limpa sem alterar luzes, câmeras nem parâmetros do render."""

    def matte(name, gray, alpha=1):
        mat = lab3d.material('CS04.' + name, f'{gray:02x}' * 3, 0.68, alpha=alpha)
        mat.diffuse_color = (*lab3d.hex_color(f'{gray:02x}' * 3)[:3], alpha)
        return mat

    wall, pale, mid = matte('parede', 176), matte('claro', 198), matte('medio', 113)
    dark, black, glass = matte('grafite', 52), matte('telas', 30), matte('vidro', 92, 0.12)
    _room(spec, wall, mid, dark, glass)
    _tables(spec, mid, dark, black)
    _coffee(spec, pale, mid, dark, black)
    _arm(spec, pale, mid, dark)
    _garden(spec, mid, dark)
    _host(spec, mid, dark, pale)
    for name, path in spec['percursos'].items():
        # Nas guias, a rampa representa a subida dos degraus.
        z = spec['mezanino']['nivel']
        end = spec['profundidade'] - spec['mezanino']['profundidade']
        start = end - (spec['escada']['espelhos'] - 1) * spec['escada']['piso']
        points = [(x, y, 0.02) for x, y in path]
        if name == 'escada':
            points[-1:] = [(path[-1][0], start, 0.02), (path[-1][0], end, z + 0.02)]
        _path('guia.' + name, points, 0.02, dark, True)
    bpy.context.view_layer.update()
