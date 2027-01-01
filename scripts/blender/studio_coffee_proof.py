"""CS06 · Prova local das três resoluções e dos encaixes do café em Cycles."""

import argparse
import json
import math
import sys
from itertools import combinations
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_blockout
import studio_coffee
import studio_volume


def lighting(scene, samples):
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1
    lab3d.use_cycles(samples)
    scene.cycles.max_bounces = 14
    scene.cycles.transmission_bounces = 12
    scene.cycles.use_denoising = True
    scene.cycles.sample_clamp_indirect = 4
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.view_settings.exposure = -0.58
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.world = bpy.data.worlds.new('Fundo de prova')
    bg = scene.world.node_tree.nodes.get('Background')
    bg.inputs['Color'].default_value = lab3d.hex_color('#3e4753')
    bg.inputs['Strength'].default_value = 0.65
    floor = lab3d.material('Piso de prova', '#303135', 0.5)
    lab3d.slab(-6, 9, -6, 7, -0.1, 0, floor, 0.005)
    lab3d.slab(-6, 9, 3, 3.1, 0, 6, floor, 0.005)
    lab3d.area_light('Janela', 145, (0.35, -0.65, 2.5), 1.5, '#c6defe', (1.8, 0.7, 1), 2.3)
    lab3d.area_light('Rasante', 98, (2.5, 1.65, 1.9), 0.6, '#ffc286', (1.9, 0.6, 1), 1.25)
    lab3d.area_light('Faixa', 42, (3.94, -0.5, 1.62), 0.32, '#fff1df', (2.9, 0.4, 1), 1.4)
    lab3d.area_light('Vidro', 24, (1.22, 1.32, 1.19), 0.16, '#fff9ee', (1.8, 0.7, 1), 0.75)
    lab3d.area_light('Reflexo', 7, (3.38, 1.12, 1.46), 0.11, '#ffe3bb', (3.24, 0.42, 1.04), 0.56)


def reference(scene, spec, samples):
    studio_blockout.setup(scene, spec, samples)
    studio_volume.build(spec)
    for obj in list(scene.objects):
        if (obj.name == 'cafe' or obj.name.startswith('cafe.')) and not obj.name.startswith(
            'cafe.barista'
        ):
            bpy.data.objects.remove(obj, do_unlink=True)
    scene.cycles.max_bounces = 14
    scene.cycles.transmission_bounces = 12


def camera(name, origin, target, lens):
    data = bpy.data.cameras.new(name)
    data.sensor_fit = 'HORIZONTAL'
    data.sensor_width = 36
    data.lens = lens
    data.clip_start = 0.005
    obj = lab3d.new_object(name, data)
    obj.location = origin
    delta = Vector(target) - Vector(origin)
    obj.rotation_euler = delta.to_track_quat('-Z', 'Y').to_euler()
    data.dof.focus_distance = delta.length
    return obj


def render(scene, name, cam, args, size=(1440, 900)):
    scene.camera = cam
    scene.render.filepath = str(args.out / (name + '.png'))
    scene.render.resolution_percentage = args.percentual
    scene.render.resolution_x, scene.render.resolution_y = size
    if not args.verificar:
        bpy.ops.render.render(write_still=True)
    scene.render.filepath = '//' + name + '.png'


def save(args, name):
    if args.verificar:
        return
    bpy.ops.wm.save_as_mainfile(
        filepath=str(args.out / (name + '.blend')), compress=True, relative_remap=False
    )


def _close(actual, expected, tol=0.00001):
    if abs(actual - expected) > tol:
        raise ValueError(f'{actual:.6f} m fora de {expected:.6f} ± {tol} m')


def _inspect(lib, parts):
    """Mede a geometria criada, inclusive seções internas, encaixes e interseções."""
    catalog = {}
    trees = {}
    local = {}
    for key, source in lib.sources.items():
        points = []
        triangles = 0
        for obj in source.objects:
            bm = bmesh.new()
            bm.from_mesh(obj.data)
            if (
                any(not e.is_manifold or not e.is_contiguous for e in bm.edges)
                or bm.calc_volume(signed=True) <= 0
                or any(f.calc_area() < 1e-12 for f in bm.faces)
            ):
                raise ValueError(f'Malha aberta, invertida ou degenerada em {obj.name}')
            bm.free()
            triangles += len(obj.data.loop_triangles)
            verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
            points.extend(verts)
            faces = [tuple(p.vertices) for p in obj.data.polygons]
            name = (key, obj.name.removeprefix(source.name + '.'))
            local[name] = BVHTree.FromPolygons(verts, faces)
            trees[name] = BVHTree.FromPolygons([parts[key].matrix_world @ v for v in verts], faces)
        size = [round(max(axis) - min(axis), 5) for axis in zip(*points)]
        if key in ['caneca', 'chaleira', 'moedor', 'jarra', 'bancada']:
            _close(min(p.z for p in points), 0)
        instance = parts[key]
        catalog[instance['id']] = {
            'dimensoesM': size,
            'origemXYZ': [round(v, 5) for v in instance.matrix_world.translation],
            'pivo': 'canto frontal esquerdo'
            if key == 'bancada'
            else 'centro do encaixe da jarra'
            if key == 'koar'
            else 'eixo e base do recipiente'
            if key.startswith('cafe.')
            else 'centro da base',
            'pai': instance.parent['id'] if instance.parent else None,
            'rotacaoZGraus': round(math.degrees(instance.rotation_euler.z), 3),
            'materiais': sorted({m.name for obj in source.objects for m in obj.data.materials}),
            'triangulos': triangles,
        }

    # Interseções de superfícies entre utensílios. O pé do coador toca a borda da jarra.
    for a, b in combinations(trees, 2):
        if a[0] == b[0] or 'bancada' in (a[0], b[0]):
            continue
        if {a, b} == {('koar', 'coador'), ('jarra', 'vidro')}:
            continue
        if trees[a].overlap(trees[b]):
            raise ValueError(f'Colisão entre {a} e {b}')

    def hit(tree, x, z=0.21, y=0):
        point = tree.ray_cast((x, y, z), (0, 0, -1))[0]
        if point is None:
            raise ValueError(f'Raio sem contato, X={x}')
        return point.z

    height = lib.cafe['dimensoes'][2]
    for key in ('jarra', 'caneca', 'chaleira', 'moedor'):
        x, y, z = parts[key].location
        _close(z, height)
        _close(hit(local['bancada', 'tampo'], x, z + 0.1, y), z)

    jar = local['jarra', 'vidro']
    dripper = local['koar', 'coador']
    _close(hit(jar, 0.04275), studio_coffee.JAR_HEIGHT * 0.001)
    seat = dripper.ray_cast((0.04275, 0, -0.015), (0, 0, 1))[0]
    _close(seat.z, 0)
    _close(
        parts['jarra'].matrix_world.translation.z + hit(jar, 0.04275),
        parts['koar'].matrix_world.translation.z + seat.z,
    )
    if dripper.ray_cast((0, 0, 0.2), (0, 0, -1))[0]:
        raise ValueError('Canal de saída do Koar obstruído')
    for key, wall, z, thickness, level, rise in [
        ('jarra', 'vidro', 0.132, 0.0025, 0.064, 0.00165),
        ('caneca', 'louca', 0.126, 0.004, 0.117, 0.002),
    ]:
        shell = local[key, wall]
        outside = shell.ray_cast((-0.15, 0, z), (1, 0, 0))[0]
        inside = shell.ray_cast((0, 0, z), (-1, 0, 0))[0]
        _close(inside.x - outside.x, thickness, 0.00003)
        drink = local['cafe.' + key, 'infusao']
        _close(hit(drink, 0), level)
        liquid = next(iter(lib.sources['cafe.' + key].objects))
        _close(max(v.co.z for v in liquid.data.vertices) - level, rise)
        # A alça toca a parede em dois extremos, com vão contínuo entre eles.
        handle = local[key, 'alca']
        mesh = lib.sources[key].objects[lib.sources[key].name + '.alca'].data
        joints = [mesh.polygons[index].center.z for _, index in shell.overlap(handle)]
        if not joints or min(joints) > 0.055 or max(joints) < 0.095:
            raise ValueError(f'Alça solta em {key}')
        opening = handle.ray_cast((0.075, 0, 0.07), (0, 0, 1))[0]
        base = handle.ray_cast((0.075, 0, 0.07), (0, 0, -1))[0]
        if not opening or not base or opening.z - base.z < 0.040:
            raise ValueError(f'Vão da alça inválido em {key}')
    glass = lib.mat['glass'].node_tree.nodes['Principled BSDF']
    _close(glass.inputs['IOR'].default_value, 1.47)
    _close(glass.inputs['Transmission Weight'].default_value, 1)
    return catalog


def inspect_levels(spec, args):
    report = {
        'versao': studio_coffee.VERSION,
        'unidade': 'm',
        'procedencia': 'Cafeína Dev · scripts/blender/studio_coffee.py · geração procedural',
        'encaixe': 'CS05.Encaixe.Bancada',
        'objetos': {},
    }
    for level in studio_coffee.DETAIL:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        library = studio_coffee.Library(spec, level)
        parts = library.mount()
        inventory = _inspect(library, parts)
        for key, item in inventory.items():
            triangles = item.pop('triangulos')
            entry = report['objetos'].setdefault(key, {**item, 'triangulos': {}})
            entry['triangulos'][level] = triangles
            if entry['origemXYZ'] != item['origemXYZ']:
                raise ValueError(f'Encaixe alterado em {key} · {level}')
            for n, m in zip(entry['dimensoesM'], item['dimensoesM']):
                _close(n, m, 0.0005)
        save(args, 'cafe-' + level)
    output = args.out / 'inventario.json'
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    if args.verificar:
        expected = Path(lab3d.ROOT) / 'creative/3d/cafeina-studio/cs06/inventario.json'
        if json.loads(expected.read_text()) != report:
            raise ValueError('Inventário de CS06 desatualizado')
    print('CS06 · 3 níveis, 8 instâncias · perfis, contatos, malhas e distribuição aprovados')


def check_mount(parts, delta):
    for key, part in parts.items():
        if (part.matrix_world.to_scale() - Vector((1, 1, 1))).length > 1e-5:
            raise ValueError(f'Escala alterada em {key}')
        if (part.matrix_world.translation - delta[key]).length > 1e-5:
            raise ValueError(f'Posição alterada em {key}')


def framing(parts, camera, width, height):
    """Projeta os vértices reais das instâncias, inclusive alças e manivelas."""
    bpy.context.view_layer.update()
    proj = camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=width, y=height)
    bounds = {}
    for key, instance in parts.items():
        if key == 'bancada':
            continue
        points = []
        for obj in instance.instance_collection.objects:
            mat = proj @ camera.matrix_world.inverted() @ instance.matrix_world @ obj.matrix_world
            for v in obj.data.vertices:
                p = mat @ v.co.to_4d()
                points.append((p.x / p.w, p.y / p.w))
        left, bottom = (min(axis) for axis in zip(*points))
        right, top = (max(axis) for axis in zip(*points))
        bounds[key] = [round((1 + t) * 50, 3) for t in (left, -top, -right, bottom)]
    print(camera.name, bounds)
    if camera.name == 'A':
        for key in ('koar', 'jarra', 'chaleira', 'moedor'):
            if bounds[key][2] <= 100:
                raise ValueError(f'{key} invade a esquerda da câmera A')
        if min(bounds['caneca']) < 3:
            raise ValueError('Caneca com pouca folga no quadro A')
    elif camera.name == 'B':
        for key in ('koar', 'jarra', 'chaleira', 'caneca', 'moedor'):
            if min(bounds[key]) < 0:
                raise ValueError(f'Corte de {key} no quadro B')
    return bounds


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--amostras', type=int, default=32)
    p.add_argument('--percentual', type=int, choices=(25, 50, 75, 100), default=100)
    p.add_argument('--verificar', action='store_true')
    args = p.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if not bpy.app.background:
        raise RuntimeError('Use Blender em segundo plano com -b.')
    if args.amostras < 1:
        p.error('A quantidade de amostras deve ser positiva.')
    args.out = args.out.resolve()
    args.out.mkdir(parents=True, exist_ok=False)
    spec = lab3d.blueprint('cafeinaStudio')
    inspect_levels(spec, args)
    for name in ['isolado', 'cenario']:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        scene = bpy.context.scene
        if name == 'isolado':
            library = studio_coffee.Library(spec)
            parts = library.mount(True)
            shift = Vector(spec['pecas']['cafe']['posicao'])
            world = {k: v.matrix_world.translation + shift for k, v in parts.items()}
            lighting(scene, args.amostras)
            shots = {
                'lateral': ((1.85, -0.83, 1.29), (1.85, 0.68, 1.035), 60),
                'koar': ((1.992, 0.065, 1.11), (1.79, 0.7, 0.996), 76),
                'caneca': ((3.24, 0.066, 1.248), (3.256, 0.42, 0.985), 49),
                'bancada': ((4.25, -4.65, 2.32), (1.8, 0.50, 0.53), 44),
            }
            cameras = {key: camera(key, *params) for key, params in shots.items()}
            scene.camera = cameras['lateral']
            scene.render.resolution_x, scene.render.resolution_y = 1440, 900
            scene.render.filepath = '//lateral.png'
            scene.render.resolution_percentage = args.percentual
            save(args, name)
            for key, cam in cameras.items():
                render(scene, key, cam, args)
        else:
            reference(scene, spec, args.amostras)
            parts = studio_coffee.build(spec)
            check_mount(parts, world)
            margins = {}
            for key, size in [('A', (900, 1600)), ('B', (1440, 810))]:
                cam = studio_blockout.camera(key, spec['cameras'][key], spec['sensorHorizontalMm'])
                margins[key] = framing(parts, cam, *size)
                render(scene, key, cam, args, size)
            (args.out / 'margens.json').write_text(json.dumps(margins, indent=2) + '\n')
            save(args, name)


if __name__ == '__main__':
    main()
