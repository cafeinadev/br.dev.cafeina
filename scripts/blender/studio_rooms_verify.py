"""CS09. Confere a montagem reaberta e os três percursos contra os acréscimos."""

import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import itertools

import studio_pilot as pilot
import studio_rooms as rooms
from studio_pilot_check import check_backdrop


def circulation(spec, objects):
    # Distância em planta de cada segmento ortogonal à caixa de cada acréscimo.
    # As faixas metálicas são o próprio piso de cada degrau.
    bounds = []
    for obj in objects:
        if obj.name == 'CS09.escada.Nariz' or obj.type != 'MESH':
            continue
        corners = [obj.matrix_world @ Vector(p) for p in obj.bound_box]
        lo, hi = zip(*[(min(v[i] for v in corners), max(v[i] for v in corners)) for i in range(3)])
        if hi[2] > 0:
            bounds.append((lo, hi, obj.name))
    checks = {}
    for key, path in spec['percursos'].items():
        gaps = []
        for a, b in itertools.pairwise(path):
            assert a[0] == b[0] or a[1] == b[1]
            for lo, hi, name in bounds:
                if key != 'escada' and lo[2] > spec['apresentador']['altura']:
                    continue
                distances = [
                    max(min(a[i], b[i]) - hi[i], lo[i] - max(a[i], b[i]), 0) for i in range(2)
                ]
                gaps.append((math.hypot(*distances) - spec['apresentador']['diametro'] / 2, name))
        gap, name = min(gaps)
        assert gap > 0, (key, gap, name)
        checks[key] = [round(gap * 1000), name]
    return checks


def verify():
    path = Path(bpy.data.filepath).parent
    report = json.loads((path / 'checagem.json').read_text())
    s = pilot.lab3d.blueprint('cafeinaStudio')
    scenes = {sc.camera.name: sc for sc in bpy.data.scenes}
    assert set(scenes) == set(report['renders']) == set('ABCDEFGHIJ')
    for key, scene in scenes.items():
        assert pilot.sha(path / (key + '.png')) == report['renders'][key]
        if key in 'ABC':
            cfg = s['cameras'][key]
            assert (scene.camera.location - Vector(cfg['posicao'])).length < 1e-5
            assert abs(math.degrees(scene.camera.data.angle_x) - cfg['abertura']) < 1e-4
            assert (Vector(scene.camera['alvo']) - Vector(cfg['alvo'])).length < 1e-5
        for id, names in report['mapa'].items():
            col = scene.collection.children['CS09.' + id]
            assert sorted(obj.name for obj in col.objects) == names
    near, bridge, far = map(abs, report['paralaxePx'])
    assert near > bridge > far > 0
    assert not report['intersecoesParaInspecao']
    additions = [o for o in scenes['A'].objects if o.name.startswith('CS09.')]
    result = {
        'master': len(additions),
        'folgasMm': circulation(s, additions),
        'retornoMm': check_backdrop(scenes['A'], s),
    }
    # Teste de seleção e perfil na memória. O arquivo aberto permanece intacto.
    for obj in additions:
        bpy.data.objects.remove(obj, do_unlink=True)
    for key in report['mapa']:
        bpy.data.collections.remove(bpy.data.collections['CS09.' + key])
    chosen = rooms.build(s, ['audio'], profile='Web')
    assert list(chosen) == ['audio']
    chosen.update(rooms.build(s, [k for k in report['mapa'] if k != 'audio'], profile='Web'))
    result['web'] = sum(len(c.objects) for c in chosen.values())
    assert 0 < result['web'] < result['master']
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    assert bpy.app.background and bpy.data.filepath
    verify()
