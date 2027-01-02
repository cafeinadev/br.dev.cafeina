"""CS08 · Piloto da hora azul em Cycles, separado dos pôsteres publicados.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/studio_pilot.py -- \
    --out /tmp/piloto --dispositivo METAL
"""

import argparse
import hashlib
import json
import platform
import struct
import sys
import time
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_architecture as architecture
import studio_backdrop as backdrop
import studio_blockout as blockout
import studio_coffee as coffee
import studio_volume as neutral
import studio_workshop as workshop

ROOT = Path(lab3d.ROOT)
LIGHTS = 'apps/lab/studio-lights.json'


def sha(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def configure(scene, args, profile):
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1
    lab3d.use_cycles(args.amostras)
    scene.cycles.max_bounces = 9
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 12
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = profile['exposure']
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    if args.dispositivo == 'CPU':
        return ['CPU']
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.refresh_devices()
    for device in prefs.devices:
        device.use = device.type == 'METAL'
    devices = [d.name for d in prefs.devices if d.use]
    if not devices:
        raise RuntimeError('Metal indisponível. Use --dispositivo CPU.')
    scene.cycles.device = 'GPU'
    return devices


def lighting(spec, profile):
    # As fontes de estúdio não devem aparecer como painéis brancos na vidraça.
    root = bpy.data.collections.new('CS08.Hora azul')
    bpy.context.scene.collection.children.link(root)
    for panel in profile['areas']:
        at = panel['at']
        if isinstance(at, str):
            at = spec['luzes'][at]['posicao']
        w, h = panel['size']
        obj = lab3d.area_light(
            'CS08.' + panel['name'],
            panel['power'],
            at,
            w,
            color=panel['color'],
            target=panel['target'],
            size_y=h,
        )
        obj.visible_camera = obj.visible_transmission = obj.visible_glossy = False
        root.objects.link(obj)
        bpy.context.scene.collection.objects.unlink(obj)

    def shader(name):
        return bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs

    # Horizonte de CS05. O azul clareia na linha d'água, sem textura externa.
    sky = bpy.data.materials['CS05.Horizonte'].node_tree
    geometry = sky.nodes.new('ShaderNodeNewGeometry')
    xyz = sky.nodes.new('ShaderNodeSeparateXYZ')
    height = sky.nodes.new('ShaderNodeMapRange')
    height.inputs['From Min'].default_value = 0
    height.inputs['From Max'].default_value = 20
    gradient = sky.nodes.new('ShaderNodeValToRGB')
    for stop, value in zip(gradient.color_ramp.elements, profile['sky'], strict=True):
        stop.color = lab3d.hex_color(value)
    for i, node in enumerate((geometry, xyz, height, gradient)):
        node.location = (-1100 + 250 * i, -300)
    sky.links.new(geometry.outputs['Position'], xyz.inputs[0])
    sky.links.new(xyz.outputs['Z'], height.inputs['Value'])
    sky.links.new(height.outputs['Result'], gradient.inputs['Fac'])
    sky.links.new(gradient.outputs['Color'], shader('CS05.Horizonte')['Emission Color'])

    # Separa as luminárias da ponte das janelas distantes. Os reflexos vêm das
    # próprias fontes através da superfície ondulada e das duas faces do vidro.
    lamps = bpy.data.objects['CS05.Luzes.Ponte']
    bridge = lamps.data.materials[0].copy()
    bridge.name = 'CS08.Ponte'
    lamps.data.materials[0] = bridge
    for name, key in (
        ('CS05.Horizonte', 'sky'),
        ('CS05.Difusor', 'strip'),
        ('CS07.panorama', 'screens'),
        (bridge.name, 'bridge'),
    ):
        shader(name)['Emission Strength'].default_value = profile['emission'][key]
    shader('CS05.Vidro extra claro')['Roughness'].default_value = 0.012
    water = shader('CS05.Água')
    water['Metallic'].default_value = 0
    water['IOR'].default_value = 1.333
    water['Roughness'].default_value = 0.045
    water['Emission Color'].default_value = lab3d.hex_color('467bc7')
    water['Emission Strength'].default_value = 0.17
    bump = water['Normal'].links[0].from_node
    bump.inputs['Strength'].default_value = 0.24
    bump.inputs['Distance'].default_value = 0.016


def standins(spec):
    """Cores de marcação da CS04. Sem substituir os adereços da CS06."""
    dark = lab3d.material('CS08.Grafite', '282a29', 0.7)
    shirt = lab3d.material('CS08.Camiseta', '3a3c39', 0.8)
    pale = lab3d.material('CS08.Manequim', 'c6ab93', 0.69)
    visor = lab3d.material('CS08.Visor', '111722', 0.22, coat=0.28)
    ochre = lab3d.material('CS08.Barista', 'b94c30', 0.32, coat=0.15)
    neutral._host(spec, shirt, dark, pale)
    before = set(bpy.data.objects)
    neutral._coffee(spec, pale, ochre, dark, visor)
    for obj in set(bpy.data.objects) - before:
        if not obj.name.startswith('cafe.barista'):
            bpy.data.objects.remove(obj, do_unlink=True)


def assemble(spec, profile, report):
    owners = {}
    for label, build in (
        ('CS05', lambda s: architecture.build(s, interior=backdrop.build)),
        ('CS06', coffee.build),
        ('CS07', workshop.build),
        ('CS04', standins),
        ('CS08', lambda s: lighting(s, profile)),
    ):
        before = {o: o.matrix_world.copy() for o in bpy.data.objects}
        build(spec)
        bpy.context.view_layer.update()
        after = set(bpy.data.objects)
        assert before.keys() < after, label
        for obj, matrix in before.items():
            assert obj.matrix_world == matrix, f'{label} deslocou {obj.name}'
        created = after - before.keys()
        report['modulos'][label] = len(created)
        owners.update({o.name: label for o in created})
    for anchor, target in [('Bancada', 'CS06.bancada'), ('Painel', 'CS07.painel')]:
        socket = bpy.data.objects['CS05.Encaixe.' + anchor]
        delta = socket.matrix_world.translation - bpy.data.objects[target].matrix_world.translation
        assert delta.length < 1e-5, anchor
    return owners


def intersections(owners, report):
    """Confronta os módulos em pose de inspeção, inclusive as instâncias de café."""
    dg = bpy.context.evaluated_depsgraph_get()
    geo = []
    for instance in dg.object_instances:
        obj = instance.object
        if obj.type not in {'MESH', 'CURVE', 'FONT', 'SURFACE'} or obj.hide_render:
            continue
        mat = instance.matrix_world.copy()
        corners = [mat @ Vector(p) for p in obj.bound_box]
        lo = tuple(min(v[i] for v in corners) for i in range(3))
        hi = tuple(max(v[i] for v in corners) for i in range(3))
        geo.append((owners[obj.original.name], obj.original.name, lo, hi, mat, obj.original))
    trees = {}

    def tree(index):
        if index not in trees:
            *_, mat, obj = geo[index]
            obj = obj.evaluated_get(dg)
            mesh = obj.to_mesh()
            try:
                trees[index] = BVHTree.FromPolygons(
                    [mat @ v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons]
                )
            finally:
                obj.to_mesh_clear()
        return trees[index]

    contacts = []
    tolerance = 0.0001
    for i, (a, name, lo, hi, _, _) in enumerate(geo):
        for j in range(i + 1, len(geo)):
            b, other, lower, upper = geo[j][:4]
            if a == b:
                continue
            if any(min(hi[k], upper[k]) - max(lo[k], lower[k]) < tolerance for k in range(3)):
                continue
            if tree(i).overlap(tree(j)):
                contacts.append([a, name, b, other])
    report.update(
        intersecoesParaInspecao=contacts, geometriasAvaliadas=len(geo), toleranciaM=tolerance
    )


def cameras(main, spec, args, report):
    cams = {
        k: blockout.camera(k, v, spec['sensorHorizontalMm']) for k, v in spec['cameras'].items()
    }
    bpy.context.view_layer.update()
    for key, cam in cams.items():
        cfg = spec['cameras'][key]
        scene = main if key == 'A' else main.copy()
        scene.use_fake_user = True
        scene.name = key + ' · ' + cfg['nome']
        scene.camera = cam
        scene.render.resolution_x, scene.render.resolution_y = [
            120 * int(v) for v in cfg['formato'].split(':')
        ]
        scene.render.resolution_percentage = args.percentual
        scene.render.filepath = '//' + key + '.png'
        center = world_to_camera_view(scene, cam, Vector(cfg['alvo']))
        assert abs(center.x - 0.5) < 1e-4 and abs(center.y - 0.5) < 1e-4
        report['cameras'][key] = {**cfg, 'lenteMm': round(cam.data.lens, 3)}


def peak_mib():
    # No macOS, ru_maxrss vem em bytes. No Linux, em KiB. Pico do processo
    # acumulado até o fim desta tomada, não uma estimativa de VRAM dedicada.
    if sys.platform == 'darwin' or sys.platform.startswith('linux'):
        import resource

        rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return round(rss / (1048576 if sys.platform == 'darwin' else 1024), 1)
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--dispositivo', choices=['METAL', 'CPU'], default='CPU')
    parser.add_argument('--amostras', type=int, default=32)
    parser.add_argument('--percentual', type=int, default=100)
    parser.add_argument('--vistas', default='ABC')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if not bpy.app.background or args.amostras < 1 or not 1 <= args.percentual <= 100:
        parser.error('Use o modo em segundo plano, amostras positivas e percentual de 1 a 100.')
    if (
        not args.vistas
        or set(args.vistas) - set('ABC')
        or len(set(args.vistas)) != len(args.vistas)
    ):
        parser.error('Vistas disponíveis: A, B, C.')
    out = args.out.resolve()
    if out.is_relative_to(ROOT):
        parser.error('Guarde os renders e o .blend fora do repositório.')
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        parser.error('A pasta de saída deve estar vazia.')
    spec = lab3d.blueprint('cafeinaStudio')
    profile = json.loads((ROOT / LIGHTS).read_text())['cafeinaStudio']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    devices = configure(scene, args, profile)
    inputs = [
        LIGHTS,
        'creative/3d/blueprint.json',
        'public/brand/logos/simbolo-amarelo.svg',
        'public/brand/tokens.json',
        'apps/lab/media/estudio.glb',
        *[
            f'scripts/blender/{name}.py'
            for name in (
                'lab3d',
                'studio_pilot',
                'studio_volume',
                'studio_blockout',
                'studio_architecture',
                'studio_backdrop',
                'studio_coffee',
                'studio_workshop',
                'studio_workshop_rig',
            )
        ],
    ]
    report = {
        'base': {f: sha(ROOT / f) for f in inputs},
        'blender': bpy.app.version_string,
        'sistema': platform.platform(),
        'dispositivo': args.dispositivo,
        'dispositivos': devices,
        'semente': scene.cycles.seed,
        'amostras': args.amostras,
        'percentual': args.percentual,
        'exposicao': profile['exposure'],
        'modulos': {},
        'cameras': {},
        'renders': {},
    }

    def save():
        (out / 'checagem.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')

    owners = assemble(spec, profile, report)
    intersections(owners, report)
    cameras(scene, spec, args, report)
    save()
    if report['intersecoesParaInspecao']:
        raise RuntimeError('Rever contatos em checagem.json antes de renderizar.')
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.region_3d.view_perspective = 'CAMERA'
                view.shading.color_type = 'MATERIAL'
                view.overlay.show_overlays = False
    blend = str(out / 'piloto.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend, relative_remap=False, compress=True)
    bpy.ops.wm.open_mainfile(filepath=blend)
    scenes = {s.camera.name: s for s in bpy.data.scenes}
    assert set(scenes) == set('ABC')
    bpy.context.view_layer.update()
    objects = {o: o.matrix_world.copy() for o in scenes['A'].objects}
    report['objetosCompartilhados'] = len(objects)
    for key, scene in sorted(scenes.items()):
        assert set(scene.objects) == objects.keys()
        assert all(o.matrix_world == original for o, original in objects.items())
        position = Vector(spec['cameras'][key]['posicao'])
        assert (scene.camera.matrix_world.translation - position).length < 1e-5
        assert scene.cycles.device == ('GPU' if args.dispositivo == 'METAL' else 'CPU')
        assert abs(scene.camera.data.lens - report['cameras'][key]['lenteMm']) < 0.001
        if key not in args.vistas:
            continue
        start = time.perf_counter()
        bpy.ops.render.render(scene=scene.name, write_still=True)
        elapsed = time.perf_counter() - start
        path = out / (key + '.png')
        with path.open('rb') as png:
            png.seek(16)
            width, height = struct.unpack('>II', png.read(8))
        if args.percentual == 100:
            assert (width, height) == ((1080, 1920) if key == 'A' else (1920, 1080))
        result = {
            'largura': width,
            'altura': height,
            'segundos': round(elapsed, 3),
            'picoRssAcumuladoMiB': peak_mib(),
            'sha256': sha(path),
        }
        report['renders'][key] = result
        print(key, result, flush=True)
        save()


if __name__ == '__main__':
    main()
