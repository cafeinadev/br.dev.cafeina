"""CS09. Coleções aditivas sobre o piloto aprovado, em metros."""

import json
from math import cos, pi, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Matrix, Vector
from studio_architecture import _plant, _Structure

CATALOG = Path(__file__).resolve().parents[2] / 'creative/3d/cafeina-studio/ambientes.json'


class Room(_Structure):
    """Compartilha materiais e primitivas, sem reinicializar a arquitetura."""

    def __init__(self, key, catalog, profile):
        self.rng = Random(289)
        self.full = profile == 'Master'
        self.mats = {
            name: bpy.data.materials['CS05.' + title]
            for name, title in {
                'aco': 'Aço oxidado',
                'metal': 'Latão escovado',
                'led': 'Difusor',
                'vidro': 'Vidro extra claro',
                'nogueira': 'Nogueira',
                'ripado': 'Freijó',
                'papel': 'Marfim',
                'capa': 'Grafite',
                'couro': 'Couro caramelo',
                'juta': 'Juta',
                'vaso': 'Cerâmica vidrada',
                'sombra': 'Terra',
                'hastes': 'Hastes',
                'barro': 'Terracota 0',
                'torre': 'Contraluz',
                'cidade': 'Reflexos',
                'concreto': 'Concreto aparente',
                **{f'folha{i}': f'Folha {i}' for i in range(4)},
            }.items()
        }
        self.col = bpy.data.collections.new('CS09.' + key)
        self.col['versao'] = catalog['versao']
        self.col['perfil'] = profile
        self.families = set(catalog['ambientes'][key]['pecas'])
        bpy.context.scene.collection.children.link(self.col)

    def put(self, name, data=None, loc=(0, 0, 0), bevel=0):
        if name.split('.')[0] not in self.families:
            raise ValueError(name)
        obj = super().put(name, data, loc, bevel)
        del obj['cs05']
        obj.name = self.col.name + '.' + name
        data.name = obj.name
        if not self.full and bevel:
            obj.modifiers['Chanfro'].segments = 1
        return obj


def lounge(k, s):
    seat = s['pecas']['lounge']
    x, y, _ = seat['posicao']
    w, d, _ = seat['dimensoes']

    def point(a, b, c):
        return Vector((x + w / 2, y + d / 2, 0)) + Matrix.Rotation(-0.35, 3, 'Z') @ Vector(
            (a, b, c)
        )

    for i, t in enumerate((-0.318, 0.266)):
        k.bar(
            f'Travessa.{i}',
            point(-0.367, t, 0.195),
            point(0.367, t, 0.195),
            0.018,
            'nogueira',
        )
    # Vivo na face frontal do couro e aro escovado na mesa lateral.
    for i, h in enumerate((0.378, 0.428)):
        k.bar(
            f'Costura.{i}',
            point(-0.30, -0.384, h),
            point(0.30, -0.384, h),
            0.002,
            'juta',
        )
    k.bar('Aro', point(-0.66, -0.33, 0.50), point(-0.66, -0.33, 0.504), 0.202, 'metal')
    for name, z, t, mat in [
        ('Livro', 0.519, 0.03, 'papel'),
        ('Capa', 0.536, 0.004, 'capa'),
    ]:
        k.box(name, point(-0.66, -0.33, z), (0.166, 0.224, t), mat, 0.0015).rotation_euler.z = -0.52


def jardim(k, s):
    x, y, _ = s['pecas']['jardim']['posicao']
    for i in range(3 if k.full else 1):
        p = (x + 1.03 + 0.37 * i, y - 0.77 + 0.05 * i, 0)
        _plant(k, f'Maranta.{i}', (*p[:2], 0.02), 0.38 + 0.08 * (i % 2))
        k.bar(f'Ceramica.{i}', p, (*p[:2], 0.02), 0.107, 'barro', 0.124)


def escada(k, s):
    e = s['escada']
    n = e['espelhos']
    x = e['x'] + e['largura'] / 2
    y = s['profundidade'] - s['mezanino']['profundidade']
    z = s['mezanino']['nivel']
    k.boxes(
        'Nariz',
        [
            (
                (x, y - (n - i) * e['piso'] + 0.038, z * i / n + 0.0012),
                (e['largura'] - 0.20, 0.021, 0.002),
            )
            for i in range(1, n)
        ],
        'metal',
        0.0006,
    )
    for i in range(1, n, 3):
        p = (s['largura'] - 0.016, y - (n - i) * e['piso'] + 0.12, z * i / n + 0.19)
        k.box(f'Perfil.{i}', p, (0.028, 0.185, 0.07), 'aco')
        k.box(
            f'Balizador.{i}',
            (p[0] - 0.016, *p[1:]),
            (0.004, 0.148, 0.021),
            'led',
            0.001,
        )


def fachada(k, s):
    e = s['entrada']
    w, h = e['largura'], e['altura']
    x = e['x'] + w / 2
    for i, side in enumerate((-1, 1)):
        u = x + side * w / 4
        k.box(f'Porta.{i}', (u, -0.10, h / 2), (w / 2 - 0.08, 0.024, h - 0.12), 'vidro')
        for j, dx in enumerate((-1, 1)):
            k.box(
                f'Caixilho.{i}.{j}',
                (u + dx * (w / 4 - 0.02), -0.10, h / 2),
                (0.0395, 0.074, h - 0.0005),
                'aco',
            )
        for j, z in enumerate((0.03, h - 0.03)):
            k.box(
                f'Caixilho.Trilho.{i}.{j}',
                (u, -0.10, z),
                (w / 2 - 0.08, 0.074, 0.0595),
                'aco',
            )
        a = x + side * 0.17
        k.bar(f'Puxador.{i}', (a, -0.015, 0.8), (a, -0.015, 1.6), 0.016, 'metal')
        for j, z in enumerate((0.84, 1.56)):
            k.bar(f'Puxador.Apoio.{i}.{j}', (a, -0.088, z), (a, -0.031, z), 0.012, 'metal')
        for j in range(2):
            y = 0.044 if j == 0 else -0.246
            k.box(
                f'Painel.{i}.{j}',
                (x + side * (w / 2 + 1.25), y, h / 2),
                (2.45, 0.084, h),
                'nogueira',
            )
            k.boxes(
                f'Brise.{i}.{j}',
                [
                    (
                        (
                            x + side * (w / 2 + 0.09 + t * 0.096),
                            y + (0.071 if j == 0 else -0.071),
                            h / 2,
                        ),
                        (0.047, 0.058, h),
                    )
                    for t in range(25)
                ],
                'ripado',
            )
    k.box('Marquise', (x, -0.95, h + 0.13), (w + 5, 1.5, 0.20), 'aco', 0.016)
    k.box('Luz', (x, -1.55, h + 0.02), (w + 4, 0.03, 0.02), 'led')
    k.box('Soleira', (x, -1, -0.09), (s['largura'], 2, 0.18), 'concreto')


def stool(k, x, y, z):
    for i in range(4):
        a = pi / 4 + i * pi / 2
        k.bar(
            f'Banco.Pe.{i}',
            (x + 0.225 * cos(a), y + 0.225 * sin(a), z + 0.0028),
            (x + 0.15 * cos(a), y + 0.15 * sin(a), z + 0.448),
            0.016,
            'nogueira',
            0.023,
        )
    k.bar(
        'Banco.Assento',
        (x, y, z + 0.448),
        (x, y, z + 0.512),
        0.24,
        'couro',
        bevel=0.025,
    )


def edicao(k, s):
    _, y, z = s['pecas']['edicao']['posicao']
    p = Vector(bpy.data.objects['CS05.Edicao.Mesa'].location)
    p.y -= 0.273
    p.z += 0.034
    k.box('Teclado', p, (0.483, 0.158, 0.016), 'aco')
    k.boxes(
        'Teclas',
        [
            (p + Vector((i * 0.02, j * 0.024, 0.011)), (0.018, 0.021, 0.006))
            for i in range(-11, 12)
            for j in range(-2, 3)
        ],
        'papel',
        0.001,
    )
    stool(k, p.x, y + 0.033, z)
    k.boxes(
        'Friso',
        [
            ((0.55 + i * 0.14, s['profundidade'] - 0.1, z + 1.60), (0.045, 0.04, 2.54))
            for i in range(34)
        ],
        'nogueira',
    )


def panel(k, source, position, target):
    # Compartilha a luz calibrada da CS08 e mantém os controles de receita.
    light = bpy.data.objects['CS08.' + source].copy()
    light.name = k.col.name + '.Luz.Area'
    light.location = position
    light.rotation_euler = (Vector(target) - Vector(position)).to_track_quat('-Z', 'Y').to_euler()
    k.col.objects.link(light)


def audio(k, s):
    a = s['pecas']['audio']
    u, v, z = a['posicao']
    w, d, _ = a['dimensoes']
    x, y = u + w / 2, v + d * 0.69
    for i in range(6):
        k.box(
            f'Absorvedor.{i}',
            (x + (i - 2.5) * 0.58, v + d - 0.078, z + 1.51),
            (0.50, 0.15, 2.3),
            'capa' if i % 2 else 'juta',
            0.035,
        )
    k.box('Nuvem', (x, v + d / 2, z + 2.94), (2.8, 1.9, 0.11), 'capa', 0.04)
    k.box('Luz', (x, v + d / 2, z + 2.878), (2.5, 0.08, 0.014), 'led')
    k.box('Tampo', (x, y, z + 0.73), (2.2, 0.79, 0.06), 'nogueira', 0.014)
    for side in (-1, 1):
        k.box(f'Base.{side}', (x + side * 0.95, y, z + 0.35), (0.058, 0.65, 0.70), 'aco')
    k.bar('Pedestal.Base', (x + 0.56, y, z + 0.76), (x + 0.56, y, z + 0.79), 0.135, 'aco')
    k.bar(
        'Pedestal.Haste',
        (x + 0.56, y, z + 0.79),
        (x + 0.56, y, z + 1.17),
        0.014,
        'metal',
    )
    k.bar(
        'Pedestal.Braco',
        (x + 0.56, y, z + 1.17),
        (x + 0.13, y - 0.22, z + 1.30),
        0.012,
        'aco',
    )
    k.bar(
        'Microfone',
        (x + 0.13, y - 0.22, z + 1.20),
        (x + 0.13, y - 0.22, z + 1.34),
        0.037,
        'capa',
        bevel=0.01,
    )
    k.bar(
        'Grade',
        (x + 0.13, y - 0.22, z + 1.10),
        (x + 0.13, y - 0.22, z + 1.20),
        0.036,
        'metal',
        bevel=0.015,
    )
    k.box('Canal.Mesa', (x - 0.28, y - 0.12, z + 0.797), (0.75, 0.41, 0.074), 'aco', 0.014)
    for i in range(12):
        xx = x - 0.61 + i * 0.06
        k.box(f'Canal.{i}', (xx, y - 0.12, z + 0.836), (0.012, 0.27, 0.004), 'capa', 0.001)
        k.box(
            f'Fader.{i}',
            (xx, y - 0.12 + k.rng.uniform(-0.10, 0.10), z + 0.848),
            (0.038, 0.043, 0.02),
            'barro' if i % 4 == 0 else 'papel',
        )
    stool(k, x, y - 0.84, z)
    panel(k, 'Edicao', (x, v + d / 2, z + 2.85), (x, y, z + 0.76))


def biblioteca(k, s):
    x, y, z = s['pecas']['biblioteca']['posicao']
    y = s['profundidade'] - 0.235
    for row in range(6):
        level = z + 0.2977 + row * 0.38
        for col in range(21 if k.full else 11):
            width = 0.075 if k.full else 0.145
            height = k.rng.uniform(0.205, 0.324)
            p = (x + 0.165 + col * (width + 0.005), y, level + height / 2)
            k.box(
                f'Volume.{row}.{col}',
                p,
                (width, 0.227, height),
                k.rng.choice(['couro', 'juta', 'papel', 'capa', 'vaso']),
            )
            if k.full:
                k.box(
                    f'Dourado.{row}.{col}',
                    (p[0], y - 0.1145, level + 0.071),
                    (width - 0.012, 0.002, 0.009),
                    'metal',
                    0.0004,
                )
        k.box(f'Luz.{row}', (x + 1, y - 0.141, level + 0.3395), (1.79, 0.02, 0.01), 'led')
    stool(k, x + 1, y - 1.15, z)
    panel(k, 'Estante', (x + 1, y - 1.46, z + 2.83), (x + 1, y, z + 1.25))


def recife(k, s):
    water = bpy.data.objects['CS05.Agua']
    level = water.location.z + 0.05
    k.box('Cais', (-0.81, 8, level + 0.53), (1.62, 23, 1.06), 'concreto')
    k.box('Margem', (-25.5, 38, level + 0.42), (6, 116, 0.84), 'torre')
    # Três planos adicionais, com varandas e janelas escalonadas.
    towers, ledges, windows = [], [], []
    for i in range(24):
        y = i * 4.55 - 13
        x = -24.5 - 0.73 * (i % 3)
        n = k.rng.randrange(4, 15)
        h = n * 0.94
        z = level + 0.84
        towers.append(((x, y, z + h / 2), (2.8, 3.38, h)))
        towers.append(((x, y, z + h + 0.22), (1.49, 1.67, 0.44)))
        for j in range(n):
            if k.full or j % 2 == 0:
                ledges.append(((x + 1.535, y, z + j * 0.94 + 0.05), (0.27, 3.32, 0.10)))
            for off in range(-2, 3):
                if k.rng.random() < 0.29:
                    windows.append(
                        (
                            (x + 1.418, y + off * 0.62, z + j * 0.94 + 0.49),
                            (0.036, 0.304, 0.416),
                        )
                    )
    k.boxes('Torre', towers, 'torre', 0.034)
    k.boxes('Varanda', ledges, 'concreto', 0.015)
    k.boxes('Janela', windows, 'cidade', 0.01)
    k.box('Guarda', (-15.54, 42, 0.027), (0.06, 114, 0.054), 'aco')
    k.boxes(
        'Guarda.Gradil',
        [((-15.54, t, -0.175), (0.046, 0.046, 0.35)) for t in range(-14, 99)],
        'metal',
    )
    for i, t in enumerate(range(-12, 97, 4)):
        k.bar(f'Poste.{i}', (-15.73, t, -0.35), (-15.73, t, 0.71), 0.034, 'aco', 0.021)
        k.bar(f'Lampada.{i}', (-15.73, t, 0.71), (-15.73, t, 0.83), 0.068, 'cidade', 0.093)
    # Vegetação ciliar junto à margem mais próxima, sob as copas da CS08.
    for i in range(14 if k.full else 6):
        _plant(
            k,
            f'Cais.Folhagem.{i}',
            (-0.93, 1 + i * 1.1, level + 1.06),
            k.rng.uniform(0.63, 0.93),
        )


BUILDERS = {
    f.__name__: f for f in (lounge, jardim, escada, fachada, edicao, audio, biblioteca, recife)
}


def build(spec, rooms=None, profile='Master'):
    catalog = json.loads(CATALOG.read_text())
    selected = list(BUILDERS if rooms is None else rooms)
    if (
        spec['unidade'] != catalog['unidade']
        or profile not in catalog['perfis']
        or set(selected) - BUILDERS.keys()
        or len(set(selected)) != len(selected)
    ):
        raise ValueError('Seleção de ambientes, unidade ou perfil inválidos.')
    if any('CS09.' + key in bpy.data.collections for key in selected):
        raise ValueError('Ambiente CS09 já montado.')
    result = {}
    for key in selected:
        kit = Room(key, catalog, profile)
        BUILDERS[key](kit, spec)
        result[key] = kit.col
    bpy.context.view_layer.update()
    return result
