"""CS09. Prova de montagem e render em pasta vazia."""

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import studio_pilot as pilot
import studio_rooms as rooms


def main():
    path = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
    if not bpy.app.background or path.is_relative_to(pilot.ROOT):
        raise ValueError('Use uma pasta externa com Blender em segundo plano.')
    path.mkdir(exist_ok=True, parents=True)
    if any(path.iterdir()):
        raise ValueError('A pasta deve estar vazia.')
    args = SimpleNamespace(
        amostras=8,
        dispositivo='METAL' if 'METAL' in sys.argv else 'CPU',
        percentual=50,
    )
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = pilot.lab3d.blueprint('cafeinaStudio')
    p = json.loads((pilot.ROOT / pilot.LIGHTS).read_text())['cafeinaStudio']
    scene = bpy.context.scene
    pilot.configure(scene, args, p)
    report = {
        'modulos': {},
        'cameras': {},
        'blender': bpy.app.version_string,
        'config': vars(args),
    }
    owners = pilot.assemble(s, p, report)
    before = {o: o.matrix_world.copy() for o in scene.objects}
    cols = rooms.build(s)
    assert all(o.matrix_world == m for o, m in before.items())
    for key, col in cols.items():
        owners.update({o.name: key for o in col.objects})
    pilot.intersections(owners, report)
    report['mapa'] = {key: sorted(o.name for o in col.objects) for key, col in cols.items()}

    def save():
        (path / 'checagem.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')

    save()
    if report['intersecoesParaInspecao']:
        raise RuntimeError(str(report['intersecoesParaInspecao'][:10]))
    pilot.cameras(scene, s, args, report)
    for key, at, aim, angle in [
        ('D', (7.79, 11.38, 2.32), (5.7, 2.1, 2.18), 80),
        ('E', (6, 9, 22), (6, 9, 0), 74),
        ('F', (3.22, 8.75, 1.69), (-12, 8.75, 1.19), 62),
        ('G', (3.22, 9.75, 1.69), (-12, 9.75, 1.19), 62),
        ('H', (5.68, 12.51, 5.27), (4.16, 14.80, 4.55), 82),
        ('I', (7.57, 14.28, 5.29), (8, 16.73, 4.68), 78),
        ('J', (10.28, 14.16, 5.11), (11, 17.78, 4.85), 76),
    ]:
        view = scene.copy()
        view.use_fake_user = True
        view.name = key
        view.camera = pilot.blockout.camera(
            key, {'posicao': at, 'alvo': aim, 'abertura': angle, 'formato': '16:9'}, 36
        )
        if key not in view.objects:
            view.collection.objects.link(view.camera)
        view.render.resolution_x, view.render.resolution_y = 1920, 1080
        if key == 'E':
            view.camera.data.type = 'ORTHO'
            view.camera.data.ortho_scale = 22
            view.camera.data.clip_start = 15.42
            view.render.resolution_x, view.render.resolution_y = 1440, 2000
        view.render.filepath = '//' + key + '.png'
    bpy.context.view_layer.update()
    views = {sc.camera.name: sc for sc in bpy.data.scenes}

    def project(view, point):
        return world_to_camera_view(view, view.camera, Vector(point)).x

    report['paralaxePx'] = [
        round((project(views['F'], point) - project(views['G'], point)) * 960, 2)
        for point in [(-0.93, 8.7, 0), (-15.73, 8, 0.71), (-24.5, 9.75, 3)]
    ]
    save()
    bpy.ops.wm.save_as_mainfile(
        filepath=str(path / 'ambientes.blend'), relative_remap=False, compress=True
    )
    if 'CHECK' in sys.argv:
        return
    report['renders'] = {}
    for key in 'IHJABCDEFG':
        bpy.ops.render.render(scene=views[key].name, write_still=True)
        report['renders'][key] = pilot.sha(path / (key + '.png'))
        save()


if __name__ == '__main__':
    main()
