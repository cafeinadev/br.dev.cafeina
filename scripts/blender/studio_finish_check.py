"""CS12. Prova do acabamento em pasta vazia: geometria fixa, inspeção, passes e custo por quadro.

blender -b --factory-startup --python-exit-code 1 -P scripts/blender/studio_finish_check.py -- \
    /tmp/cs12 [METAL] [CHECK] [ANTES] [AMOSTRAS] [RASCUNHO]

CHECK para antes dos renders. ANTES inclui as mesmas tomadas sem acabamento. AMOSTRAS mede ruído
e tempo em recortes. Rode sem outro trabalho pesado: os tempos são de um render por vez.
"""

import json
import platform
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import studio_characters as characters
import studio_finish as finish
import studio_inspect as inspect
import studio_pilot as pilot
import studio_presets as presets
import studio_rooms as rooms
from studio_presets_check import fixed

VIEWS = ('geral', 'bancada', 'braco', 'lounge', 'mezanino')
# Recortes com ruído difícil: reflexo no piso, vidro e sombra sob o mezanino.
CROPS = {'geral': (0.4, 0.6, 0.45, 0.65), 'mezanino': (0.2, 0.4, 0.45, 0.65)}
SAMPLES = ((32, 0.01), (64, 0.01), (64, 0.03), (128, 0.01), (256, 0.01))


def frame(scene, key, percent):
    scene.camera = bpy.data.objects[key]
    size = (1080, 1920) if key == 'bancada' else (1920, 1080)
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.resolution_percentage = percent


def shoot(scene, file):
    """Um render por vez. O EXR guarda os passes e o PNG sai do mesmo resultado."""
    layer, settings = scene.view_layers[0], scene.render.image_settings
    layer.use_pass_z = layer.use_pass_normal = layer.use_pass_cryptomatte_object = True
    settings.media_type = 'MULTI_LAYER_IMAGE'
    settings.file_format = 'OPEN_EXR_MULTILAYER'
    settings.color_depth, settings.exr_codec = '32', 'ZIP'
    scene.render.filepath = str(file.with_suffix('.exr'))
    start = time.perf_counter()
    bpy.ops.render.render(write_still=True)
    spent = time.perf_counter() - start
    settings.media_type, settings.file_format, settings.color_depth = 'IMAGE', 'PNG', '8'
    bpy.data.images['Render Result'].save_render(str(file), scene=scene)
    return round(spent, 1)


def pixels(file):
    image = bpy.data.images.load(str(file))
    data = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(data)
    bpy.data.images.remove(image)
    return data.reshape(-1, 4)[:, :3]


def sampling(scene, path, percent):
    """Erro de cada ajuste contra 1024 amostras, na imagem final de 8 bits."""
    render, cycles = scene.render, scene.cycles
    default = (cycles.samples, cycles.adaptive_threshold)
    result = {'limiarPadrao': round(default[1], 4)}
    render.use_border = render.use_crop_to_border = True
    for key, (x0, x1, y0, y1) in CROPS.items():
        frame(scene, key, percent)
        render.border_min_x, render.border_max_x = x0, x1
        render.border_min_y, render.border_max_y = y0, y1
        shots = {}
        for samples, limit in ((1024, 0.002), *SAMPLES):
            cycles.samples, cycles.adaptive_threshold = samples, limit
            file = path / f'amostras-{key}-{samples}-{limit:g}.png'
            render.filepath = str(file)
            start = time.perf_counter()
            bpy.ops.render.render(write_still=True)
            shots[samples, limit] = (time.perf_counter() - start, pixels(file))
        truth = shots.pop((1024, 0.002))
        result[key] = {'referenciaS': round(truth[0], 1)}
        for (samples, limit), (spent, image) in shots.items():
            error = np.abs(image - truth[1]) * 255
            result[key][f'{samples}@{limit:g}'] = {
                'segundos': round(spent, 1),
                'erroMedio': round(float(error.mean()), 2),
                'erroP99': round(float(np.percentile(error, 99)), 2),
            }
    render.use_border = render.use_crop_to_border = False
    cycles.samples, cycles.adaptive_threshold = default
    return result


def settings(scene):
    cycles, view = scene.cycles, scene.view_settings
    return {
        'amostras': cycles.samples,
        'limiarDeRuido': round(cycles.adaptive_threshold, 4),
        'amostragemAdaptativa': cycles.use_adaptive_sampling,
        'redutorDeRuido': cycles.denoiser if cycles.use_denoising else None,
        'semente': cycles.seed,
        'dispositivo': cycles.device,
        'quiques': {
            name: getattr(cycles, name + '_bounces')
            for name in ('max', 'diffuse', 'glossy', 'transmission', 'volume', 'transparent_max')
        },
        'limiteIndireto': cycles.sample_clamp_indirect,
        'causticas': [cycles.caustics_reflective, cycles.caustics_refractive],
        'cor': [view.view_transform, view.look, round(view.exposure, 3), view.gamma],
        'nucleos': scene.render.threads,
    }


def main():
    args = sys.argv[sys.argv.index('--') + 1 :]
    path = Path(args[0]).resolve()
    if not bpy.app.background or path.is_relative_to(pilot.ROOT):
        raise ValueError('Use uma pasta externa com Blender em segundo plano.')
    path.mkdir(exist_ok=True, parents=True)
    if any(path.iterdir()):
        raise ValueError('A pasta deve estar vazia.')
    config = SimpleNamespace(amostras=64, dispositivo='METAL' if 'METAL' in args else 'CPU')
    percent = 100
    if 'RASCUNHO' in args:
        config.amostras, percent = 4, 15
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec = pilot.lab3d.blueprint('cafeinaStudio')
    profile = json.loads((pilot.ROOT / pilot.LIGHTS).read_text())['cafeinaStudio']
    scene = bpy.context.scene
    devices = pilot.configure(scene, config, profile)
    pilot.assemble(spec, profile, {'modulos': {}})
    rooms.build(spec)
    for obj in [obj for obj in scene.objects if obj.name.startswith('cafe.barista')]:
        bpy.data.objects.remove(obj, do_unlink=True)
    characters.install(spec, ['barista'], pose='repouso', natal=False)
    for key in VIEWS:
        presets.camera(key, spec)
    presets.apply([scene], profile, presets.catalog()['referencia'], None)
    bpy.context.view_layer.update()
    reference = fixed()
    report = {
        'blender': bpy.app.version_string,
        'python': platform.python_version(),
        'sistema': platform.platform(),
        'dispositivos': devices,
        'catalogo': pilot.sha(finish.CATALOG),
        'configuracao': settings(scene),
        'percentual': percent,
        'objetosFixos': len(reference),
        'segundos': {},
        'picoRssMiB': {},
        'passes': {},
    }

    def save():
        (path / 'checagem.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')

    def survey():
        # Até 5 mm é junta de montagem. Acima disso a peça está mesmo solta no ar.
        return {
            'encosto2mm': inspect.floating(0.002),
            'flutuantes5mm': inspect.floating(0.005),
            'luz': inspect.leaks(spec),
        }

    def take(prefix):
        for key in VIEWS:
            frame(scene, key, percent)
            name = prefix + key
            file = path / (name + '.png')
            report['segundos'][name] = shoot(scene, file)
            report['picoRssMiB'][name] = pilot.peak_mib()
            if not prefix:
                report['passes'][key] = inspect.passes(scene, file.with_suffix('.exr'))
            else:
                file.with_suffix('.exr').unlink()
            save()

    report['antes'] = survey()
    save()
    if 'ANTES' in args:
        take('antes-')
    start = time.perf_counter()
    report['materiais'] = finish.apply()
    report['preparoS'] = round(time.perf_counter() - start, 1)

    def untouched():
        now = fixed()
        extra = {name for name in now if name not in reference}
        assert all(name.startswith(finish.PREFIX) for name in extra), extra
        assert {k: v for k, v in now.items() if k in reference} == reference, 'Objeto fixo mudou'
        return sorted(extra)

    report['acrescentados'] = untouched()
    file = str(path / 'acabamento.blend')
    bpy.ops.wm.save_as_mainfile(filepath=file, relative_remap=False, compress=True)
    bpy.ops.wm.open_mainfile(filepath=file, use_scripts=False)
    scene = bpy.context.scene
    bpy.context.view_layer.update()
    untouched()
    report['depois'] = after = survey()
    save()
    assert not after['flutuantes5mm']['soltas'], after['flutuantes5mm']['soltas']
    assert not after['luz']['frestas'] and not any(after['luz']['arestas'].values()), after['luz']
    report['emblema'] = logo = inspect.emblem(path)
    save()
    assert logo['areaComum'] > 0.99, logo
    if 'CHECK' in args:
        return
    if 'AMOSTRAS' in args:
        report['amostragem'] = sampling(scene, path, percent)
        save()
    take('')
    untouched()
    save()


if __name__ == '__main__':
    main()
