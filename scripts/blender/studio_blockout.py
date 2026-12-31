"""CS04 · estudo local. Execute no Blender em segundo plano, nunca no build web.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/studio_blockout.py -- \
    --out /tmp/cs04 --provas
"""

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_volume


def setup(scene, spec, samples):
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1
    scene.world = bpy.data.worlds.new('Exterior neutro')
    bg = scene.world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = (1, 1, 1, 1)
    bg.inputs['Strength'].default_value = 0.65
    lab3d.use_cycles(samples)
    scene.cycles.max_bounces = 5
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.view_settings.exposure = -1.15
    scene.view_settings.look = 'AgX - Medium High Contrast'
    # Luz de estudo. As quatro fontes são compartilhadas por todas as tomadas.
    targets = {
        'L1': (3500, 9, 5, (5, 9, 1.5)),
        'L2': (245, 3, 2, spec['apresentador']['posicao'][:2] + [1.1]),
        'L3': (490, 4, 3, spec['braco']['base'] + [1.1]),
        'L4': (340, 7, 1, (spec['painel']['x'], spec['profundidade'] - 1, 1.5)),
    }
    for key, props in spec['luzes'].items():
        power, width, height, target = targets[key]
        lab3d.area_light(key, power, props['posicao'], width, target=target, size_y=height)


def camera(key, props, sensor):
    # O sensor horizontal vale também para o quadro vertical. Evita o recálculo
    # automático de FOV do Blender ao trocar a proporção do render.
    data = bpy.data.cameras.new(key)
    data.sensor_fit = 'HORIZONTAL'
    data.sensor_width = sensor
    data.lens = sensor / (2 * math.tan(math.radians(props['abertura']) / 2))
    data.clip_start = 0.02
    data.clip_end = 100
    cam = lab3d.new_object(key, data)
    cam.location = props['posicao']
    delta = Vector(props['alvo']) - cam.location
    cam.rotation_euler = delta.to_track_quat('-Z', 'Y').to_euler()
    cam['alvo'] = props['alvo']
    cam['formato'] = props['formato']
    data.dof.focus_distance = delta.length
    return cam


def projected(scene, point):
    p = world_to_camera_view(scene, scene.camera, Vector(point))
    if p.z <= 0:
        raise ValueError('Referência atrás da câmera')
    return [round(p.x * 100, 3), round((1 - p.y) * 100, 3)]


def bounds(scene, name):
    obj = scene.objects[name]
    points = [projected(scene, obj.matrix_world @ Vector(p)) for p in obj.bound_box]
    xs, ys = zip(*points)
    return [min(xs), min(ys), max(xs), max(ys)]


def validate(scene, spec):
    def extent(name, axis):
        obj = scene.objects[name]
        values = [(obj.matrix_world @ Vector(p))[axis] for p in obj.bound_box]
        return min(values), max(values)

    for name in ('cafe', 'robotica', 'desenvolvimento'):
        part = spec['pecas'][name]
        for axis in (0, 1):
            a, b = extent(name, axis)
            assert abs(a - part['posicao'][axis]) < 1e-5
            assert abs(b - a - part['dimensoes'][axis]) < 1e-5
        assert abs(extent(name, 2)[1] - part['dimensoes'][2]) < 1e-5
    for side in (0, 1):
        for joint in ('cotovelo', 'mao'):
            assert abs(extent(f'apresentador.{side}.{joint}', 2)[0] - extent('cafe', 2)[1]) < 1e-4
    assert sum(o.name.startswith('tela.') for o in scene.objects) == 6
    assert (
        sum(o.name.startswith('escada.') and o.name[7:].isdigit() for o in scene.objects)
        == spec['escada']['espelhos'] - 1
    )
    assert all(o.hide_render == o.name.startswith('guia.') for o in scene.objects)
    gap = (
        min(extent('braco.dedo.' + str(i), 2)[0] for i in (0, 1))
        - extent('braco.trelica.topo', 2)[1]
    )
    assert gap > 0
    return round(gap, 5)


def framing(scene, key, props, spec):
    # Limites conservadores das caixas locais, em % do quadro, a partir do canto superior esquerdo.
    focus = {
        'A': ('apresentador.cabeca', 'cafe.barista', 'cafe.caneca', 'cafe.alca'),
        'B': ('robotica', 'tela.', 'cafe.koar', 'cafe.caneca', 'lounge'),
        'C': ('braco.',),
    }
    boxes = {
        obj.name: bounds(scene, obj.name)
        for obj in scene.objects
        if obj.name.startswith(focus[key[0]])
    }
    left, top, right, bottom = zip(*boxes.values())
    margins = [min(left), min(top), 100 - max(right), 100 - max(bottom)]
    cam = scene.camera
    result = {
        **props,
        'sensorMm': cam.data.sensor_width,
        'lenteMm': round(cam.data.lens, 3),
        'limitesPct': boxes,
        'margensPct': [round(v, 3) for v in margins],
    }
    if key[0] == 'A':
        p = spec['pecas']['cafe']
        x, y, _ = p['posicao']
        w, _, height = p['dimensoes']
        edge = [projected(scene, (a, y, height)) for a in (x, x + w)]
        (u, v), (a, b) = edge
        result['bordaPct'] = [round(v + (t - u) * (b - v) / (a - u), 3) for t in (0, 100)]
        m = spec['mezanino']
        result['linhaLajePct'] = projected(
            scene,
            (
                props['alvo'][0],
                spec['profundidade'] - m['profundidade'],
                m['nivel'] - m['espessura'],
            ),
        )[1]
        for obj in ['pilar.1', 'pilar.2', 'tela.1', 'tela.6', 'braco.base']:
            result[obj] = bounds(scene, obj)
    return result


def main():
    if not bpy.app.background:
        raise RuntimeError('O estudo requer uma sessão Blender em segundo plano (-b).')
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--provas', action='store_true', help='Comparar as câmeras da CS03.')
    parser.add_argument('--amostras', type=int, default=16)
    parser.add_argument('--percentual', type=int, choices=[25, 50, 100], default=100)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if args.amostras < 1:
        parser.error('Use ao menos uma amostra por pixel.')
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    spec = lab3d.blueprint('cafeinaStudio')
    views = spec['cameras'].copy()
    if args.provas:
        views.update({k + '-CS03': v for k, v in spec['camerasCS03'].items()})
        views['C-ensaio'] = spec['ensaioC']
    files = ['studio.blend', 'medidas.json'] + [key + '.png' for key in views]
    if any((out / name).exists() for name in files):
        raise FileExistsError('Use outro diretório para preservar o estudo anterior.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    master = bpy.context.scene
    setup(master, spec, args.amostras)
    studio_volume.build(spec)
    cams = {key: camera(key, props, spec['sensorHorizontalMm']) for key, props in views.items()}
    bpy.context.view_layer.update()
    # Cada cena guarda a resolução nativa de sua câmera e compartilha a mesma
    # coleção de objetos, sem remontar, mover ou ocultar o mobiliário.
    report = {
        'blender': bpy.app.version_string,
        'amostras': args.amostras,
        'percentual': args.percentual,
        'semente': master.cycles.seed,
        'sha256Cena': hashlib.sha256(json.dumps(spec, sort_keys=True).encode()).hexdigest(),
        'folgaGarraM': validate(master, spec),
        'cameras': {},
    }
    scenes = []
    for key, props in views.items():
        scene = master if key == 'A' else master.copy()
        # O arquivo salvo em segundo plano descarta cópias sem uma janela ativa.
        scene.use_fake_user = True
        scene.name = key + ' · ' + props['nome']
        scene.camera = cams[key]
        scene.render.resolution_percentage = args.percentual
        w, h = map(int, props['formato'].split(':'))
        scene.render.resolution_x, scene.render.resolution_y = w * 120, h * 120
        scene.render.filepath = '//' + key + '.png'
        if any(obj != master.objects[obj.name] for obj in scene.objects):
            raise RuntimeError(f'{key} não compartilha o conjunto de objetos do piloto.')
        result = framing(scene, key, props, spec)
        if key in spec['cameras'] and min(result['margensPct']) <= 0:
            raise ValueError(f'{key} corta um volume de controle: {result["margensPct"]}')
        report['cameras'][key] = result
        scenes.append(scene.name)
    (out / 'medidas.json').write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8'
    )
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.region_3d.view_perspective = 'CAMERA'
                view.shading.color_type = 'MATERIAL'
                view.overlay.show_overlays = False
    blend = str(out / 'studio.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend, relative_remap=False, compress=True)
    # Renderizar o que o artista vai abrir também testa a persistência das cenas.
    bpy.ops.wm.open_mainfile(filepath=blend)
    objects = set(bpy.data.scenes[scenes[0]].objects)
    for key, name in zip(views, scenes):
        scene = bpy.data.scenes[name]
        if scene.camera.name != key or set(scene.objects) != objects:
            raise RuntimeError(f'Câmera ou objetos divergentes ao reabrir {name}.')
        bpy.ops.render.render(scene=name, write_still=True)


if __name__ == '__main__':
    main()
