"""CS08 · Reabre o piloto e confere os três quadros sem alterar o arquivo."""

import hashlib
import json
import math
from pathlib import Path

import bpy
from mathutils import Vector


def check_backdrop(scene, spec):
    """Verifica o encontro das paredes e os corredores junto à marcenaria."""

    def limits(name, axis):
        obj = scene.objects['CS05.' + name]
        values = [(obj.matrix_world @ Vector(corner))[axis] for corner in obj.bound_box]
        return min(values), max(values)

    height = spec['mezanino']['nivel'] - spec['mezanino']['espessura'] - 0.05
    for wall in ['Parede.Janela', 'Parede.Retorno', 'Parede.Estante']:
        low, high = limits(wall, 2)
        assert abs(low) < 1e-5 and abs(high - height) < 1e-5, wall
    assert abs(limits('Parede.Janela', 1)[1] - limits('Parede.Retorno', 1)[0]) < 1e-5
    assert abs(limits('Parede.Retorno', 1)[1] - limits('Fundo', 1)[0]) < 1e-5
    assert abs(limits('Parede.Estante', 0)[0] - limits('Pilar.1', 0)[1]) < 1e-5
    assert abs(limits('Balcao.Pedra', 0)[1] - limits('Balcao.Pedra.Retorno', 0)[0]) < 1e-5
    # Folga além do corpo de 60 cm em cada trecho reto do percurso de CS02.
    x, y = spec['percursos']['jardim'][5]
    radius = spec['apresentador']['diametro'] / 2
    clearances = [
        x - limits('Balcao.Pedra', 0)[1],
        limits('Balcao.Pedra.Retorno', 1)[0] - y,
        y - limits('Parede.Estante', 1)[1],
        limits('Estante.Guarnicao', 0)[0] - x,
    ]
    assert min(clearances) > radius + 0.1
    return [round(1000 * (gap - radius)) for gap in clearances]


def main():
    assert bpy.app.background and bpy.data.filepath
    root = Path(__file__).resolve().parents[2]
    out = Path(bpy.data.filepath).parent
    report = json.loads((out / 'checagem.json').read_text())
    spec = json.loads((root / 'creative/3d/blueprint.json').read_text())['cafeinaStudio']
    assert report['percentual'] == 100 and not report['intersecoesParaInspecao']
    for path, digest in report['base'].items():
        assert hashlib.sha256((root / path).read_bytes()).hexdigest() == digest, path
    scenes = {s.camera.name: s for s in bpy.data.scenes}
    assert set(scenes) == set(report['renders']) == set('ABC')
    master = scenes['A']
    for key, scene in scenes.items():
        path = out / (key + '.png')
        assert hashlib.sha256(path.read_bytes()).hexdigest() == report['renders'][key]['sha256']
        assert set(scene.objects) == set(master.objects)
        assert scene.view_settings.exposure == master.view_settings.exposure
        camera = spec['cameras'][key]
        assert (scene.camera.location - Vector(camera['posicao'])).length < 1e-5
        assert abs(math.degrees(scene.camera.data.angle_x) - camera['abertura']) < 1e-4

    graph = bpy.context.evaluated_depsgraph_get()
    groups = {
        'cabeca': 'apresentador.cabeca',
        'barista': 'cafe.barista',
        'caneca': 'CS06.close.caneca.',
        'koar': 'CS06.close.koar.',
        'painel': 'CS07.painel.',
        'sapatas': ('CS07.mordente.0.sapata', 'CS07.mordente.1.sapata'),
        'coroa': 'CS07.peca.coroa.',
    }
    vertices = {key: [] for key in groups}
    for instance in graph.object_instances:
        obj = instance.object
        for key, prefix in groups.items():
            if obj.type != 'MESH' or not obj.name.startswith(prefix):
                continue
            matrix = instance.matrix_world
            vertices[key].extend(matrix @ v.co for v in obj.data.vertices)
    assert all(vertices.values())

    def project(key, names):
        scene = scenes[key]
        cam = scene.camera
        projection = (
            cam.calc_matrix_camera(graph, x=scene.render.resolution_x, y=scene.render.resolution_y)
            @ cam.matrix_world.inverted()
        )
        result = {}
        for name in names:
            points = [projection @ v.to_4d() for v in vertices[name]]
            assert all(p.w > 0 for p in points)
            x, y = zip(*[(50 * (1 + p.x / p.w), 50 * (1 - p.y / p.w)) for p in points])
            result[name] = [round(v, 3) for v in (min(x), min(y), max(x), max(y))]
        return result

    a = project('A', ['cabeca', 'barista', 'caneca', 'koar', 'painel'])
    b = project('B', ['koar', 'caneca', 'painel'])
    c = project('C', ['sapatas', 'coroa'])
    assert a['koar'][2] < 0
    for box in [a['cabeca'], a['barista'], a['caneca'], *b.values(), *c.values()]:
        assert min(box) > 0 and max(box) < 100, box
    gap = min(v.z for v in vertices['sapatas']) - max(v.z for v in vertices['coroa'])
    # O disco sobre a coroa tem 0,1 mm de espessura.
    assert abs(gap - 0.0549) < 1e-5, gap
    assert c['sapatas'][3] < c['coroa'][1]
    # Teste óptico com o mesmo eixo. A escala no sensor é proporcional à distância focal.
    ratio = math.tan(master.camera.data.angle_x / 2) / math.tan(math.radians(34 / 2))
    alternative = 50 + ratio * (a['caneca'][2] - 50)
    result = {
        'limitesPct': {'A': a, 'B': b, 'C': c},
        'folgasMarcenariaMm': check_backdrop(master, spec),
        'bordaDireitaCanecaA34Pct': round(alternative, 3),
        'folgaGarraMm': round(1000 * gap, 3),
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
