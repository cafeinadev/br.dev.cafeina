"""Canto da janela e fundo da oficina. Cenografia em metros para o piloto CS08."""

import math
from random import Random

import bmesh
from mathutils import Vector
from studio_architecture import _geometry, _material, _plant


def _case(k, x0, x1, y0, y1, z0, z1, name, material, bevel=0.003):
    k.box(
        name,
        ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2),
        (x1 - x0, y1 - y0, z1 - z0),
        material,
        bevel,
    )


def _bookcase(k, x, y, z):
    # O flanco do primeiro pilar vira a ombreira esquerda da estante.
    k.group('Marcenaria')
    wall = x + 0.93
    _case(k, x, wall, y + 0.4, y + 0.57, 0, z, 'Parede.Estante', 'concreto')
    _case(k, x, wall, y + 0.355, y + 0.4, 0, z, 'Estante.Fundo', 'nogueira')
    _case(k, x - 0.266, x + 0.035, y - 0.142, y - 0.09, 0.071, z, 'Estante.Guarnicao', 'ripado')
    _case(k, x, x + 0.035, y - 0.09, y, 0.071, z, 'Estante.Dobra', 'ripado')
    _case(k, x, wall, y, y + 0.355, 0, 0.9, 'Estante.Armario', 'ripado')
    for side, i in ((x, 0), (wall - 0.045, 1)):
        _case(k, side, side + 0.045, y, y + 0.355, 0.90, z, f'Estante.Lateral.{i}', 'ripado')
    _case(k, wall, wall + 0.09, y, y + 0.57, 0, z, 'Estante.Painel', 'ripado')
    k.boxes(
        'Estante.Prateleiras',
        [
            ((x + 0.465, y + 0.18, h - 0.02), (0.84, 0.35, 0.04))
            for h in (0.94, 1.36, 1.79, 2.24, 2.73, 3.20)
        ],
        'nogueira',
    )
    k.boxes(
        'Estante.Luz',
        [((x + 0.465, y + 0.063, h - 0.043), (0.81, 0.009, 0.006)) for h in (1.79, 2.73, 3.20)],
        'led',
        0.001,
    )
    for row, h in enumerate((0.94, 1.79, 2.24, 2.73)):
        a = x + (0.47 if row == 2 else 0.088)
        for i in range([6, 10, 6, 8][row]):
            w = k.rng.uniform(0.021, 0.054)
            height = k.rng.uniform(0.185, 0.333)
            k.box(
                f'Livros.{row}.{i}',
                (a + w / 2, y + 0.176, h + height / 2),
                (w, 0.205, height),
                k.rng.choice(('papel', 'capa', 'aco', 'barro0', 'capa')),
                0.002,
            )
            k.box(
                f'Lombada.{row}.{i}',
                (a + w / 2, y + 0.072, h + height * 0.76),
                (w * 0.77, 0.003, 0.014),
                'metal',
                0.0006,
            )
            a += w + 0.003
    for j in range(3):
        k.box(
            f'Cadernos.{j}',
            (x + 0.57, y + 0.157, 1.38 + 0.04 * j),
            (0.376, 0.247, 0.04),
            'capa' if j != 1 else 'papel',
        ).rotation_euler.z = 0.05 * j
    _plant(k, 'Jiboia', (x + 0.214, y + 0.175, 2.24), 0.24)
    for j in range(4):
        start = Vector((x + 0.18 + j * 0.035, y + 0.17, 2.37))
        for n in range(13 + j * 2):
            tip = Vector(
                (
                    x + 0.16 + j * 0.048 + 0.027 * math.sin(n),
                    y - 0.065 - 0.018 * j,
                    2.33 - n * 0.045,
                )
            )
            k.bar(f'Ramo.{j}.{n}', start, tip, 0.003, 'hastes', bevel=0.0005)
            start = tip
            _leaf(k, f'Pendente.{j}.{n}', tip, Vector(((-1) ** n * 0.056, -0.02, -0.078)), 0.037, j)


def _leaf(k, name, base, axis, width, index):
    bm = bmesh.new()
    u = axis.normalized().cross(Vector((0, 1, 0))).normalized()
    rows = []
    for j in range(7):
        t = j / 6
        half = width * (0.015 + math.sin(t * math.pi) ** 0.7)
        row = [
            bm.verts.new(
                base + axis * t + u * a * half + Vector((0, abs(a) * half * 0.35, half * 0.4))
            )
            for a in (-1, 0, 1)
        ]
        if rows:
            last = rows[-1]
            for i in (0, 1):
                bm.faces.new((last[i], last[i + 1], row[i + 1], row[i])).smooth = True
        rows.append(row)
    ob = k.put(name, _geometry(bm, name, k.mats['folha' + str(index % 4)]))
    ob.modifiers.new('Espessura', 'SOLIDIFY').thickness = 0.0008


def _sideboard(k, x, y, z, depth):
    k.group('Balcao.Janela')
    # Deixa a circulação longitudinal em X=2 e a transversal em Y=13,50 livres.
    _case(k, 0.19, x, y, y + 0.16, 0, z, 'Parede.Janela', 'concreto', 0.006)
    _case(k, 0.008, 0.19, y, y + 0.16, 0.40, z, 'Parede.Arremate', 'concreto', 0.002)
    _case(k, 0.08, x, y - 0.10, y, 3.16, z, 'Balcao.Sanca', 'nogueira')
    _case(k, 0.11, x - 0.02, y - 0.072, y - 0.05, 3.15, 3.16, 'Balcao.Filete', 'led', 0.001)
    _case(k, x - 0.15, x, y + 0.16, depth, 0, z, 'Parede.Retorno', 'concreto')
    _case(k, 1.92, x - 0.35, y - 0.06, y, 0.92, 3.16, 'Parede.Freijo', 'ripado')

    _case(k, 0.20, 0.84, 6.6, y - 0.06, 0, 0.87, 'Balcao.Caixa', 'nogueira')
    _case(k, 0.84, x, y - 0.70, y - 0.06, 0, 0.87, 'Balcao.Volta', 'nogueira')
    _case(k, 0.14, 0.92, 6.57, y - 0.06, 0.87, 0.92, 'Balcao.Pedra', 'basalto', 0.009)
    _case(
        k, 0.92, x + 0.02, y - 0.76, y - 0.06, 0.87, 0.92, 'Balcao.Pedra.Retorno', 'basalto', 0.009
    )
    n = 14
    d = (y - 0.06 - 6.6) / n
    k.boxes(
        'Balcao.Portas',
        [((0.854, 6.6 + (i + 0.5) * d, 0.454), (0.028, d - 0.005, 0.772)) for i in range(n)],
        'ripado',
    )
    k.boxes(
        'Balcao.Gavetas',
        [
            (
                (0.87 + (x - 0.87) * (i + 0.5) / 4, y - 0.715, 0.454),
                ((x - 0.87) / 4 - 0.006, 0.03, 0.772),
            )
            for i in range(4)
        ],
        'ripado',
    )
    # Xícaras de serviço e potes de inox, sem mexer nos objetos da bancada frontal.
    for i in range(4):
        for j in range((3, 4, 4, 3)[i]):
            a = (0.635 + 0.022 * (i % 2), 9.25 + i * 0.139, 0.92 + j * 0.081)
            k.bar(f'Xicara.{i}.{j}', a, (a[0], a[1], a[2] + 0.081), 0.033, 'papel', 0.048, 0.006)
            k.bar(
                f'Xicara.Asa.{i}.{j}',
                (a[0], a[1] + 0.032, a[2] + 0.042),
                (a[0], a[1] + 0.063, a[2] + 0.042),
                0.016,
                'papel',
                bevel=0.006,
            )
    for i, h in enumerate((0.135, 0.156, 0.118)):
        a, b = 0.55, 9.98 + i * 0.17
        k.bar(f'Pote.{i}', (a, b, 0.92), (a, b, 0.92 + h), 0.069, 'inox', bevel=0.005)
        k.bar(f'Tampa.{i}', (a, b, 0.92 + h), (a, b, 0.94 + h), 0.07, 'inox', bevel=0.003)
    _plant(k, 'Janela.Verde', (1.37, y - 0.405, 0.92), 0.72)


def _office(k, s, z):
    k.group('Oficina.Fundo')
    x, y = s['pilares'][1]
    side = s['secaoPilar'] / 2
    depth = s['profundidade']
    _case(k, x - 0.49, x - side, y - side, y + side, 0, z, 'Pilar.Aba.E', 'concreto')
    _case(k, x + side, x + 0.49, y - side, y + side, 0, z, 'Pilar.Aba.D', 'concreto')
    _case(k, x - 0.49, x + 0.49, y + side, depth, 0, z, 'Pilar.Fundo', 'concreto')
    _case(k, 3.01, x - 0.5, depth - 0.15, depth, 3.18, z - 0.05, 'Painel.Verga', 'nogueira')
    _case(
        k, 3.02, x - 0.52, depth - 0.158, depth - 0.15, 3.203, 3.218, 'Painel.Sanca', 'led', 0.001
    )
    desk = s['pecas']['desenvolvimento']
    left, front, _ = desk['posicao']
    w, _, h = desk['dimensoes']
    # Gaveteiros e luz de tarefa sob as seis telas.
    for j, cx in enumerate((left + 0.56, left + w - 0.56)):
        k.box(f'Gaveteiro.{j}', (cx, front + 0.5, 0.300), (0.626, 0.76, 0.60), 'capa', 0.009)
        for i in range(4):
            k.box(
                f'Gaveta.{j}.{i}',
                (cx, front + 0.108, 0.094 + i * 0.14),
                (0.61, 0.022, 0.135),
                'aco',
            )
            k.box(
                f'Puxador.{j}.{i}',
                (cx, front + 0.089, 0.135 + i * 0.14),
                (0.26, 0.016, 0.014),
                'inox',
            )
    cx, cy = 4.35, front + 0.53
    k.bar('Luminaria.Base', (cx, cy, h), (cx, cy, h + 0.024), 0.115, 'aco', bevel=0.006)
    p = (cx - 0.14, cy, h + 0.41)
    q = (cx + 0.19, cy, h + 0.62)
    k.bar('Luminaria.Braco', (cx, cy, h + 0.024), p, 0.013, 'aco')
    k.bar('Luminaria.Cotovelo', p, q, 0.012, 'aco')
    k.bar('Luminaria.Cupula', q, (q[0], cy, q[2] - 0.102), 0.042, 'aco', 0.112, 0.006)
    k.bar('Luminaria.Luz', (q[0], cy, q[2] - 0.107), (q[0], cy, q[2] - 0.102), 0.097, 'led')
    for i in range(3):
        k.box(
            f'Arquivo.{i}',
            (7.38, front + 0.53, h + 0.055 + i * 0.11),
            (0.358, 0.384, 0.108),
            'aco',
            0.008,
        )
        k.box(
            f'Arquivo.Etiqueta.{i}',
            (7.38, front + 0.336, h + 0.055 + i * 0.11),
            (0.105, 0.004, 0.024),
            'metal',
            0.001,
        )
    _plant(k, 'Mesa.Verde', (6.84, front + 0.48, h), 0.265)


def _canopy(k):
    """Ramos externos em três planos de profundidade. Vão central para a ponte."""
    k.group('Janela.Copa')
    rng = Random(288)
    colors = ('16352f', '355737', '295349', '344d24')
    foliage = [bmesh.new() for _ in colors]
    wood = bmesh.new()

    def branch(a, b, radius):
        vec = b - a
        matrix = vec.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        matrix.translation = (a + b) * 0.5
        bmesh.ops.create_cone(
            wood,
            cap_ends=True,
            segments=8,
            radius1=radius,
            radius2=radius * 0.65,
            depth=vec.length,
            matrix=matrix,
        )

    for j, y in enumerate((7.8, 12.3, 16.1)):
        root = Vector((-1.9 - j * 0.41, y, -2.14))
        fork = Vector((root.x + 0.12, y - 0.36, 2.1 + j * 0.18))
        branch(root, fork, 0.116)
        for n in range(12):
            end = fork + Vector(
                (rng.uniform(-0.86, 0.72), rng.uniform(-2, 2), rng.uniform(0.55, 3.5))
            )
            mid = fork.lerp(end, 0.44) + Vector((-0.11, 0.07, 0.29))
            branch(fork, mid, 0.055)
            branch(mid, end, 0.035)
            for i in range(10):
                a = mid.lerp(end, rng.uniform(0.25, 1))
                b = a + Vector(
                    (rng.uniform(-0.46, 0.42), rng.uniform(-0.62, 0.66), rng.uniform(-0.38, 0.43))
                )
                branch(a, b, 0.009)
                for t in range(16):
                    p = a.lerp(b, 0.25 + t * 0.05)
                    phi = t * 2.40
                    direction = Vector((math.cos(phi), math.sin(phi), rng.uniform(-1.8, 0.12)))
                    tip = p + direction * rng.uniform(0.11, 0.24)
                    across = Vector(
                        (-direction.y, direction.x, rng.uniform(-0.68, 0.68))
                    ) * rng.uniform(0.03, 0.061)
                    center = p.lerp(tip, 0.48)
                    bm = foliage[rng.randrange(len(colors))]
                    verts = [
                        bm.verts.new(v)
                        for v in [
                            p,
                            center + across,
                            tip,
                            center - across,
                            center + Vector((0, 0, 0.035)),
                        ]
                    ]
                    for l in range(4):
                        bm.faces.new((verts[l], verts[(l + 1) % 4], verts[4])).smooth = True
    k.put('Copa.Galhos', _geometry(wood, 'Galhos', k.mats['nogueira']), bevel=0.001)
    for i, (bm, c) in enumerate(zip(foliage, colors)):
        mat = _material('Copa.' + str(i), c, 0.36, emission=c, strength=0.23)
        obj = k.put(f'Copa.Folhas.{i}', _geometry(bm, 'Foliagem', mat))
        obj.modifiers.new('Espessura', 'SOLIDIFY').thickness = 0.0005


def _chair(k, s):
    k.group('Estacao.Assento')
    x, y = 6.17, s['pecas']['desenvolvimento']['posicao'][1] - 0.48
    k.bar('Cadeira.Eixo', (x, y, 0.055), (x, y, 0.43), 0.048, 'inox')
    k.bar('Cadeira.Capa', (x, y, 0.08), (x, y, 0.28), 0.065, 'aco')
    for i in range(5):
        a = math.tau * i / 5
        u, v = x + 0.305 * math.cos(a), y + 0.305 * math.sin(a)
        k.bar(f'Cadeira.Pé.{i}', (x, y, 0.132), (u, v, 0.081), 0.031, 'aco', 0.024)
        k.bar(
            f'Cadeira.Roda.{i}',
            (u - 0.024, v, 0.045),
            (u + 0.024, v, 0.045),
            0.045,
            'capa',
            bevel=0.005,
        )
    k.box('Cadeira.Assento', (x, y, 0.452), (0.518, 0.49, 0.099), 'capa', 0.048)
    k.box(
        'Cadeira.Dorso', (x, y - 0.262, 0.774), (0.498, 0.085, 0.505), 'aco', 0.04
    ).rotation_euler.x = 0.14
    k.box(
        'Cadeira.Encosto', (x, y - 0.245, 0.782), (0.45, 0.098, 0.465), 'capa', 0.043
    ).rotation_euler.x = 0.14
    for j, side in enumerate((-1, 1)):
        k.bar(
            f'Cadeira.Estrutura.{j}',
            (x + 0.11 * side, y - 0.09, 0.41),
            (x + 0.195 * side, y - 0.289, 0.77),
            0.017,
            'aco',
        )
        k.bar(
            f'Cadeira.Apoio.{j}',
            (x + 0.235 * side, y - 0.07, 0.46),
            (x + 0.285 * side, y - 0.07, 0.649),
            0.018,
            'aco',
        )
        k.box(
            f'Cadeira.Braço.{j}',
            (x + 0.285 * side, y - 0.07, 0.66),
            (0.058, 0.28, 0.034),
            'capa',
            0.016,
        )


def _editing(k, s):
    """A baia que aparece através do guarda-corpo, no limite da área de edição."""
    k.group('Mezanino.Edicao')
    z = s['mezanino']['nivel']
    x, y = 4.25, s['pecas']['edicao']['posicao'][1] + 0.78
    h = z + 0.745
    k.box('Edicao.Mesa', (x, y, h - 0.026), (2.55, 0.816, 0.052), 'nogueira', 0.009)
    for side in (-1, 1):
        k.box(
            'Edicao.Suporte.' + str(side),
            (x + side * 1.108, y, z + 0.3465),
            (0.063, 0.71, 0.693),
            'aco',
        )
        u = x + 0.427 * side
        k.box(f'Edicao.Base.{side}', (u, y, h + 0.016), (0.31, 0.192, 0.032), 'aco')
        k.box(f'Edicao.Pedestal.{side}', (u, y + 0.036, h + 0.213), (0.066, 0.045, 0.383), 'aco')
        k.box(
            f'Edicao.Tela.{side}', (u, y - 0.029, h + 0.415), (0.834, 0.067, 0.484), 'capa', 0.012
        )
        k.box(
            f'Edicao.Video.{side}', (u, y - 0.064, h + 0.415), (0.788, 0.003, 0.435), 'lcd', 0.001
        )
        for i in range(5):
            k.box(
                f'Edicao.Faixa.{side}.{i}',
                (u, y - 0.066, h + 0.241 + i * 0.031),
                (0.752, 0.001, 0.022),
                'aco',
                0.0004,
            )
        for i in range(14):
            k.box(
                f'Edicao.Clipe.{side}.{i}',
                (u - 0.339 + (i % 7) * 0.105, y - 0.067, h + 0.241 + 0.031 * (i % 5)),
                (0.087, 0.001, 0.022),
                'coral' if i % 3 == 0 else 'frio',
                0.0003,
            )
        k.box(
            f'Edicao.Previa.{side}',
            (u + 0.09, y - 0.067, h + 0.494),
            (0.409, 0.002, 0.225),
            'frio',
            0.0007,
        )
        k.box(
            f'Edicao.Plano.{side}',
            (u + 0.09, y - 0.069, h + 0.472),
            (0.405, 0.002, 0.135),
            'aco',
            0.0004,
        )
        a = x + 1.025 * side
        k.box(f'Edicao.Som.{side}', (a, y, h + 0.19), (0.221, 0.235, 0.38), 'capa', 0.012)
        for i, r in enumerate((0.082, 0.039)):
            b = h + 0.121 + i * 0.16
            k.bar(
                f'Edicao.Cone.{side}.{i}', (a, y - 0.119, b), (a, y - 0.133, b), r, 'aco', r * 0.78
            )
            k.bar(
                f'Edicao.Calota.{side}.{i}', (a, y - 0.133, b), (a, y - 0.14, b), r * 0.55, 'capa'
            )
    _plant(k, 'Edicao.Vaso', (5.61, 14.12, z), 0.83)
    # Luz indireta nas juntas e um friso escuro junto à viga.
    k.box('Edicao.Sanca', (3.04, 17.883, 6.72), (5.75, 0.054, 0.038), 'led')
    k.box('Edicao.Painel', (3.04, 17.96, 5.17), (5.75, 0.075, 3.14), 'ripado')
    k.box('Edicao.Perfil', (6.748, 11.8355, 3.47), (7.556, 0.009, 0.15), 'capa')
    for n in range(6):
        for top in (0, 1):
            k.box(
                f'Guarda.Ferragem.{n}.{top}',
                (3.006 + n * 1.275, 12.025, 3.761 + top * 0.785),
                (0.047, 0.027, 0.071),
                'inox',
                0.006,
            )


def _service(k):
    # Moedor de serviço sobre o tampo lateral.
    x, y = 0.6, 11.78
    k.box('Moedor.Pe', (x, y, 0.938), (0.237, 0.364, 0.036), 'capa', 0.013)
    k.box('Moedor.Coluna', (x, y + 0.07, 1.11), (0.166, 0.166, 0.31), 'aco', 0.021)
    k.bar('Moedor.Motor', (x, y + 0.125, 1.22), (x, y - 0.071, 1.22), 0.107, 'capa', bevel=0.009)
    k.bar('Moedor.Seletor', (x, y - 0.071, 1.22), (x, y - 0.097, 1.22), 0.075, 'inox')
    k.bar('Moedor.Bocal', (x, y, 1.312), (x, y, 1.37), 0.06, 'aco')
    k.bar('Moedor.Graos', (x, y, 1.37), (x, y, 1.475), 0.055, 'nogueira', 0.108)
    k.bar('Moedor.Tremonha', (x, y, 1.37), (x, y, 1.592), 0.066, 'vidro', 0.155)
    k.bar('Moedor.Tampa', (x, y, 1.592), (x, y, 1.604), 0.159, 'aco')
    for i in range(3):
        for j in range(3 - i % 2):
            a, b = x + 0.012 * i, y + 0.32 + i * 0.114
            k.bar(
                f'Servico.{i}.{j}',
                (a, b, 0.92 + 0.085 * j),
                (a, b, 1.005 + 0.085 * j),
                0.033,
                'papel',
                0.049,
                0.004,
            )


def build(k, s):
    # Nogueira escura do retorno. O acabamento vale apenas para esta montagem.
    k.mats['ripado'] = _material(
        'Marcenaria', '804326', 0.45, grain=('2f1a10', (62, 55, 1.6), 0.0015)
    )
    for name in ('Painel.Friso', 'Audio.Paineis', 'Audio.Verga'):
        slab = k.root.all_objects['CS05.' + name]
        slab.data.materials[0] = k.mats['ripado']
    k.mats.update(
        {
            'lcd': _material('LCD', '182233', 0.43, emission='4d6273', strength=0.42),
            'coral': _material('Clipes', 'd69162', 0.43, emission='f59866', strength=0.55),
            'frio': _material('Faixas', '6293c1', 0.43, emission='95bad7', strength=0.45),
            'capa': _material('Grafite', '242224', 0.52),
            'papel': _material('Marfim', 'e0d6bc', 0.36),
            'inox': _material('Inox', 'a4a39f', 0.22, metallic=0.92),
            'basalto': _material('Pedra', '423c35', 0.21, grain=('191817', (45, 45, 45), 0.0007)),
        }
    )
    x, y = s['pilares'][0]
    m = s['mezanino']
    z = m['nivel'] - m['espessura'] - 0.05
    right = x + s['secaoPilar'] / 2
    # Fechamento em L com afastamento para o percurso de CS02.
    cross = s['percursos']['jardim'][5][1]
    _sideboard(k, right, cross + 1.29, z, s['profundidade'])
    _bookcase(k, right, y - 0.16, z)
    _office(k, s, z)
    _chair(k, s)
    _editing(k, s)
    _service(k)
    _canopy(k)
