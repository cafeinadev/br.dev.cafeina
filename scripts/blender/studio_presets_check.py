"""CS11. Prova dos presets em pasta vazia: geometria fixa, folhas de contato e custo da chuva.

blender -b --factory-startup --python-exit-code 1 -P scripts/blender/studio_presets_check.py -- \
    /tmp/cs11 [METAL]
"""

import hashlib
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import studio_pilot as pilot
import studio_presets as presets
import studio_rooms as rooms

# Vista de prova da chuva, junto à janela. Não faz parte do catálogo de produção.
WINDOW = {
    'posicao': (2.2, 8.2, 1.69),
    'alvo': (-12, 10.5, 1.3),
    'abertura': 55,
    'formato': '16:9',
}


def fixed():
    """Matriz e malha de tudo que não é câmera, sol ou chuva."""
    result = {}
    for obj in bpy.data.objects:
        if obj.type == 'CAMERA' or obj.name.startswith(presets.PREFIX):
            continue
        data = [round(v, 6) for row in obj.matrix_world for v in row]
        if obj.type == 'MESH':
            points = [0.0] * (3 * len(obj.data.vertices))
            obj.data.vertices.foreach_get('co', points)
            data.append(hashlib.sha256(repr(points).encode()).hexdigest())
        result[obj.name] = data
    return result


def look(scene):
    """Luzes, entradas sem ligação dos materiais e gestão de cor, para comparar horários."""
    state = {
        'cor': [
            scene.view_settings.view_transform,
            scene.view_settings.look,
            scene.view_settings.exposure,
            scene.world.name if scene.world else None,
        ]
    }
    for lamp in bpy.data.lights:
        state[lamp.name] = [lamp.energy, *lamp.color]
    for mat in bpy.data.materials:
        for node in mat.node_tree.nodes if mat.node_tree else ():
            if node.type == 'VALTORGB':
                state[mat.name, node.name] = [list(s.color) for s in node.color_ramp.elements]
            for i, socket in enumerate(node.inputs):
                if hasattr(socket, 'default_value') and not socket.is_linked:
                    value = socket.default_value
                    state[mat.name, node.name, i] = (
                        list(value) if hasattr(value, '__len__') else value
                    )
        for node in mat.node_tree.nodes if mat.node_tree else ():
            if node.type == 'OUTPUT_MATERIAL':
                state[mat.name, 'saida'] = [
                    link.from_node.name for link in node.inputs['Surface'].links
                ]
    for obj in bpy.data.objects:
        if obj.type == 'MESH':
            state[obj.name, 'material'] = [
                slot.material.name if slot.material else None for slot in obj.material_slots
            ]
    return state


def timeline(scene):
    return [
        scene.render.fps,
        scene.render.fps_base,
        scene.frame_start,
        scene.frame_end,
        scene.frame_current,
    ]


def set_timeline(scene, values):
    scene.render.fps, scene.render.fps_base, scene.frame_start, scene.frame_end = values[:4]
    scene.frame_set(values[4])


def sweep(scenes, profile, data, reference):
    """Passa por todos os horários e modos de chuva e volta à hora azul."""
    count, actions = 0, len(bpy.data.actions)
    # Uma produção com outra duração e taxa de quadros não pode ser alterada pela chuva.
    saved = [timeline(scene) for scene in scenes]
    production = [30, 1.0, 1, 300, 40]
    for scene in scenes:
        set_timeline(scene, production)
    for hour in data['horarios']:
        for rain in (None, *data['chuva']['modos']):
            presets.apply(scenes, profile, hour, rain, data)
            assert all(timeline(scene) == production for scene in scenes), (hour, rain)
            # Chuva e filetes têm uma animação cada. Trocar de preset não deixa sobras.
            assert len(bpy.data.actions) == actions + 2 * (rain == 'animada'), (hour, rain)
            if rain == 'animada':
                presets.apply(scenes, profile, hour, rain, data)
                assert len(bpy.data.actions) == actions + 2
                for scene in scenes:
                    scene.frame_set(16)
                # Meio segundo a 30 quadros: metade da queda.
                half = data['chuva']['velocidadeMs'] / 2
                assert abs(bpy.data.objects['CS11.Chuva'].location.z + half) < 1e-4
            assert fixed() == reference, (hour, rain)
            count += 1
            for scene in scenes:
                scene.frame_set(production[4])
    presets.apply(scenes, profile, data['referencia'], None, data)
    assert all(timeline(scene) == production for scene in scenes)
    assert len(bpy.data.actions) == actions
    for scene, values in zip(scenes, saved):
        set_timeline(scene, values)
    return count


def main():
    args = sys.argv[sys.argv.index('--') + 1 :]
    path = Path(args[0]).resolve()
    if not bpy.app.background or path.is_relative_to(pilot.ROOT):
        raise ValueError('Use uma pasta externa com Blender em segundo plano.')
    path.mkdir(exist_ok=True, parents=True)
    if any(path.iterdir()):
        raise ValueError('A pasta deve estar vazia.')
    config = SimpleNamespace(
        amostras=48, dispositivo='METAL' if 'METAL' in args else 'CPU', percentual=50
    )
    if 'RASCUNHO' in args:
        config.amostras, config.percentual = 4, 15
    data = presets.catalog()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec = pilot.lab3d.blueprint('cafeinaStudio')
    profile = json.loads((pilot.ROOT / pilot.LIGHTS).read_text())['cafeinaStudio']
    main_scene = bpy.context.scene
    devices = pilot.configure(main_scene, config, profile)
    pilot.assemble(spec, profile, {'modulos': {}})
    rooms.build(spec)
    reference, approved = fixed(), look(main_scene)
    report = {
        'blender': bpy.app.version_string,
        'dispositivos': devices,
        'config': vars(config),
        'objetosFixos': len(reference),
        'catalogo': pilot.sha(presets.CATALOG),
        'cameras': {},
        'segundos': {},
        'renders': {},
    }

    def save():
        (path / 'checagem.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')

    # A hora azul do catálogo tem de ser a mesma cena aprovada em CS08, valor por valor.
    presets.apply([main_scene], profile, data['referencia'], None, data)
    assert look(main_scene) == approved
    scenes = {}
    for key in data['cameras']:
        scene = main_scene if not scenes else main_scene.copy()
        scene.use_fake_user = True
        scene.name = key
        scene.camera = presets.camera(key, spec, data)
        # Cada câmera fica só na sua cena. As demais coleções são compartilhadas.
        for col in scene.camera.users_collection:
            col.objects.unlink(scene.camera)
        scenes[key] = scene
    for key, scene in scenes.items():
        cam = bpy.data.objects[key]
        scene.collection.objects.link(cam)
        props = presets.resolve(key, spec, data)
        w, h = (120 * int(v) for v in props['formato'].split(':'))
        scene.render.resolution_x, scene.render.resolution_y = w, h
        scene.render.resolution_percentage = config.percentual
        report['cameras'][key] = {
            'posicao': props['posicao'],
            'alvo': props['alvo'],
            'sensorMm': cam.data.sensor_width,
            'lenteMm': round(cam.data.lens, 3),
            'focoM': round(cam.data.dof.focus_distance, 3),
            'fStop': round(cam.data.dof.aperture_fstop, 1),
            'formato': props['formato'],
        }
    views = list(scenes.values())
    report['combinacoes'] = sweep(views, profile, data, reference)
    assert look(main_scene) == approved, 'A volta à hora azul alterou a cena'
    blend = str(path / 'presets.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend, relative_remap=False, compress=True)
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    scenes = {key: bpy.data.scenes[key] for key in data['cameras']}
    views = list(scenes.values())
    bpy.context.view_layer.update()
    assert fixed() == reference, 'Objeto fixo alterado na reabertura'
    for key, scene in scenes.items():
        assert scene.camera.name == key and scene.camera.data.dof.use_dof
        assert abs(scene.camera.data.lens - report['cameras'][key]['lenteMm']) < 0.001
    report['combinacoesAposReabrir'] = sweep(views, profile, data, reference)
    save()
    if 'CHECK' in args:
        return

    def render(name, scene):
        file = path / (name + '.png')
        scene.render.filepath = str(file)
        start = time.perf_counter()
        bpy.ops.render.render(scene=scene.name, write_still=True)
        report['segundos'].setdefault(name, []).append(round(time.perf_counter() - start, 2))
        report['renders'][name] = pilot.sha(file)
        save()

    close = pilot.blockout.camera('janela', WINDOW, data['sensorMm'])
    for hour in data['horarios']:
        presets.apply(views, profile, hour, None, data)
        render('horario-' + hour, scenes['geral'])
        if hour == data['referencia']:
            for key, scene in scenes.items():
                if key != 'geral':
                    render('camera-' + key, scene)
    # Custo isolado: mesma câmera e horário, três repetições intercaladas.
    cost = report['chuva'] = {}
    for _ in range(3):
        for rain in (None, 'estatica', 'animada'):
            start = time.perf_counter()
            presets.apply(views, profile, data['referencia'], rain, data)
            cost.setdefault('preparo-' + str(rain), []).append(
                round(time.perf_counter() - start, 2)
            )
            render('chuva-geral-' + str(rain), scenes['geral'])
    geral = scenes['geral']
    geral.camera = close
    for hour in data['horarios']:
        presets.apply(views, profile, hour, 'estatica', data)
        render('chuva-janela-' + hour, geral)
    presets.apply(views, profile, data['referencia'], 'animada', data)
    for frame in (1, 7, 13):
        geral.frame_set(frame)
        render(f'chuva-quadro-{frame:02}', geral)
    animated = {report['renders'][f'chuva-quadro-{frame:02}'] for frame in (1, 7, 13)}
    assert len(animated) == 3, 'A chuva animada não se moveu'
    assert fixed() == reference
    report['picoRssMiB'] = pilot.peak_mib()
    save()


if __name__ == '__main__':
    main()
