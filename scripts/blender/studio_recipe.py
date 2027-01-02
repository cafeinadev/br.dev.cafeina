"""CS15 · uma única câmera e uma montagem limpa por tarefa validada por studio.mjs."""

import json
import platform
import re
import sys
from pathlib import Path
from types import SimpleNamespace

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import studio_pilot as pilot
import studio_presets as presets

ROOT = pilot.ROOT
STUDIO = 'creative/3d/cafeina-studio/'


def read(file):
    return json.loads(file.read_text(encoding='utf8'))


def select(scene, recipe, task, spec):
    # CS06 usa instâncias de coleções. Líquidos acompanham o recipiente.
    keep = set(recipe['objetos'])
    for parent in ('jarra', 'caneca'):
        if 'CS06.' + parent in keep:
            keep.add('CS06.cafe.' + parent)
    remove = []
    for obj in scene.objects:
        name = obj.name
        if (
            name.startswith('CS06.')
            and name not in keep
            or name.startswith('CS07.')
            and 'robotica' not in recipe['ambientes']
            or (name.startswith('apresentador.') and 'apresentador' not in recipe['personagens'])
            or (
                name.startswith('cafe.barista')
                and 'cafe.barista' not in recipe['personagens']
                and not task['cast']
            )
        ):
            remove.append(obj)
    for obj in remove:
        bpy.data.objects.remove(obj, do_unlink=True)
    assert all(name in scene.objects for name in keep)
    if task['rooms']:
        import studio_rooms

        rooms = studio_rooms.build(spec, rooms=task['rooms'], profile=recipe['perfil'])
        assert set(rooms) == set(task['rooms'])
    if task['cast']:
        import studio_characters

        cast = studio_characters.install(
            spec, task['cast'], pose=recipe['pose'], natal=recipe['natal']
        )
        assert set(cast) == set(task['cast'])


def inventory(scene):
    """Avalia também os substitutos ocultos, sem mudar a visibilidade salva."""
    hidden = {obj.name: obj for obj in scene.objects if obj.hide_viewport}
    # O Blender não recompõe matrix_world de objetos desativados ao reabrir.
    try:
        for obj in hidden.values():
            obj.hide_viewport = False
        bpy.context.view_layer.update()
        return snapshot(scene, hidden)
    finally:
        for obj in hidden.values():
            obj.hide_viewport = True
        if hidden:
            bpy.context.view_layer.update()


def snapshot(scene, hidden):
    result = {}
    for obj in sorted(scene.objects, key=lambda o: o.name):
        assert obj.name not in result
        # O sufixo .001 costuma indicar cópia acidental no Blender.
        if re.search(r'\.\d{3}$', obj.name) and obj.name[:-4] in scene.objects:
            raise ValueError(f'ID duplicado na montagem: {obj.name}')
        result[obj.name] = {
            'tipo': obj.type,
            'matriz': [[round(v, 6) for v in row] for row in obj.matrix_world],
        }
        if obj.name in hidden or obj.hide_render:
            result[obj.name].update(hide_viewport=obj.name in hidden, hide_render=obj.hide_render)
    return result


def main(out):
    assert bpy.app.background and not out.is_relative_to(ROOT)
    assert {p.name for p in out.iterdir()} == {'receita.json', 'tarefa.json'}
    task = read(out / 'tarefa.json')
    recipe = read(out / 'receita.json')
    lock = 'scripts/pipelines.lock.json'
    expected = read(ROOT / lock)['tools']['blender']['version']
    if bpy.app.version_string != expected:
        raise RuntimeError(f'Blender {expected} necessário. Encontrado {bpy.app.version_string}.')
    spec = pilot.lab3d.blueprint('cafeinaStudio')
    profile = read(ROOT / pilot.LIGHTS)[recipe['iluminacao']]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = 'CS15'
    args = SimpleNamespace(
        dispositivo=task['device'], amostras=64 if recipe['perfil'] == 'Master' else 16
    )
    devices = pilot.configure(scene, args, profile)
    pilot.assemble(spec, profile, {'modulos': {}})
    select(scene, recipe, task, spec)
    key = recipe['camera']
    if key in spec['cameras']:
        scene.camera = pilot.blockout.camera(key, spec['cameras'][key], spec['sensorHorizontalMm'])
    else:
        scene.camera = presets.camera(key, spec)
    rain = recipe.get('chuva', 'nenhuma')
    if recipe['clima'] != 'hora-azul' or rain != 'nenhuma':
        if rain == 'animada':
            # A cena da receita é nova: aqui a timeline recebe o ciclo de um segundo.
            scene.render.fps = presets.catalog()['chuva']['quadrosPorSegundo']
            scene.frame_start, scene.frame_end = 1, scene.render.fps
        presets.apply([scene], profile, recipe['clima'], None if rain == 'nenhuma' else rain)
    if recipe.get('acabamento', 'nenhum') != 'nenhum':
        import studio_finish

        # Vem por último: os presets procuram os materiais pelos nomes originais.
        studio_finish.apply()
    scene.render.resolution_x, scene.render.resolution_y = recipe['resolucao']
    scene.render.resolution_percentage = 100
    layer = scene.view_layers[0]
    layer.use_pass_z = 'Z' in recipe['passes']
    layer.use_pass_normal = 'Normal' in recipe['passes']
    layer.use_pass_cryptomatte_object = 'Objeto' in recipe['passes']
    suffix = 'png'
    if len(recipe['passes']) > 1:
        scene.render.image_settings.media_type = 'MULTI_LAYER_IMAGE'
        scene.render.image_settings.file_format = 'OPEN_EXR_MULTILAYER'
        scene.render.image_settings.color_depth = '32'
        suffix = 'exr'
    scene.render.filepath = f'//{key}.{suffix}'
    objects = inventory(scene)
    assert sum(entry['tipo'] == 'CAMERA' for entry in objects.values()) == 1
    with (out / 'objetos.json').open('x') as f:
        json.dump(objects, f, ensure_ascii=False)
    inputs = [
        lock,
        pilot.LIGHTS,
        'creative/3d/blueprint.json',
        STUDIO + 'receitas/schema.json',
        STUDIO + 'presets.json',
        'public/brand/logos/simbolo-amarelo.svg',
        'public/brand/tokens.json',
        'apps/lab/media/estudio.glb',
        'scripts/studio.mjs',
    ]
    if recipe.get('acabamento', 'nenhum') != 'nenhum':
        inputs.append(STUDIO + 'acabamento.json')
    if task['rooms']:
        inputs.append(STUDIO + 'ambientes.json')
    if task['cast']:
        inputs.append(STUDIO + 'cs10/catalogo.json')
    inputs.extend(
        sorted(
            {
                str(Path(m.__file__).resolve().relative_to(ROOT))
                for m in list(sys.modules.values())
                if getattr(m, '__file__', None)
                and Path(m.__file__).resolve().parent == Path(__file__).resolve().parent
            }
        )
    )
    report = {
        'blender': bpy.app.version_string,
        'python': platform.python_version(),
        'sistema': platform.platform(),
        'entradas': {name: pilot.sha(ROOT / name) for name in inputs},
        'dispositivos': devices,
        'amostras': scene.cycles.samples,
        'semente': scene.cycles.seed,
        'exposicao': scene.view_settings.exposure,
        'objetos': len(objects),
        'lenteMm': scene.camera.data.lens,
        'focoM': scene.camera.data.dof.focus_distance if scene.camera.data.dof.use_dof else None,
        'fStop': scene.camera.data.dof.aperture_fstop if scene.camera.data.dof.use_dof else None,
    }
    action = task['action']
    if action == 'build':
        path = str(out / 'cena.blend')
        bpy.ops.wm.save_as_mainfile(filepath=path, relative_remap=False, compress=True)
        bpy.ops.wm.open_mainfile(filepath=path, use_scripts=False)
        assert inventory(bpy.context.scene) == objects, 'Inventário alterado na reabertura'
    elif action == 'render':
        path = out / f'{key}.{suffix}'
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        assert path.stat().st_size
    elif action == 'export':
        # Derivado geométrico para inspeção. Atlas e publicação pertencem à CS14.
        bpy.ops.export_scene.gltf(
            filepath=str(out / 'referencia.glb'),
            export_format='GLB',
            export_apply=True,
            export_yup=True,
            export_animations=False,
            export_cameras=True,
            export_materials='EXPORT',
            export_image_format='NONE',
            use_visible=True,
        )
    else:
        raise ValueError(action)
    with (out / 'cena.json').open('x') as f:
        json.dump(report, f, ensure_ascii=False, indent=2)


if __name__ == '__main__':
    main(Path(sys.argv[sys.argv.index('--') + 1]).resolve())
