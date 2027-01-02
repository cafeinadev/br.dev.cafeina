"""Provas CS07 no Blender em segundo plano. Saídas geradas fora da árvore de fontes."""

import argparse
import json
import sys
from math import degrees
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_blockout as blockout
import studio_volume as volume
import studio_workshop as shop
import studio_workshop_rig as rig


def stage(spec, scene, samples):
    """Luz de prova e arquitetura provisória da CS04, sem a oficina de estudo."""
    blockout.setup(scene, spec, samples)
    wall = lab3d.material('fundo', '645e59', 0.72)
    floor = lab3d.material('piso', '656768', 0.54)
    frame = lab3d.material('montantes', '323135', 0.52)
    glass = lab3d.material('vidro', '867a69', 0.15, alpha=0.12)
    volume._room(spec, wall, floor, frame, glass)
    volume._garden(spec, floor, frame)
    cafe = spec['pecas']['cafe']
    x, y, _ = cafe['posicao']
    w, d, h = cafe['dimensoes']
    volume._box('cafe', (x + w / 2, y + d / 2, h / 2), (w, d, h), frame)
    volume._coffee(spec, wall, floor, frame, frame)
    for key, color in enumerate(('9ecaff', 'ffdaa5', 'fff1d3', 'ffaa69'), 1):
        bpy.data.objects[f'L{key}'].data.color = lab3d.hex_color(color)[:3]
    lab3d.area_light('Contraluz', 380, (6, 10.4, 3.1), 3.2, 'ffc37c', (6, 8.75, 1.5), 0.48)
    lab3d.area_light('Estação', 120, (5.5, 15.4, 2.8), 2.6, 'ffcc97', (5.5, 16, 1), 0.4)
    lab3d.area_light('Rebatimento', 115, (5.4, 6.8, 2.2), 2, 'bddeff', (6, 8.75, 1.4), 1.8)
    scene.view_settings.exposure = -0.75
    return {
        key: blockout.camera(key, props, spec['sensorHorizontalMm'])
        for key, props in {
            'B': spec['cameras']['B'],
            'C': spec['cameras']['C'],
            'painel': {
                'posicao': [5.5, 11.83, 1.82],
                'alvo': [5.5, 17.7, 1.9],
                'abertura': 50,
                'formato': '16:9',
            },
            'monitores': {
                'posicao': [5.53, 14.96, 1.26],
                'alvo': [5.5, 16.2, 1.01],
                'abertura': 64,
                'formato': '16:9',
            },
            'contato': {
                'posicao': [6.71, 8.04, 1.31],
                'alvo': [6.45, 8.75, 1.215],
                'abertura': 34,
                'formato': '16:9',
            },
        }.items()
    }


def render(scene, camera, out, key, width):
    scene.camera = camera
    scene.render.resolution_x = width
    scene.render.resolution_y = width * 9 // 16
    scene.render.filepath = str(out / (key + '.png'))
    bpy.ops.render.render(write_still=True)


def geometry(objects, depsgraph):
    verts, faces, ids = [], [], []
    for obj in objects:
        instance = obj.evaluated_get(depsgraph)
        mesh = instance.to_mesh()
        mesh.transform(instance.matrix_world)
        base = len(verts)
        verts.extend(v.co.copy() for v in mesh.vertices)
        faces.extend(tuple(i + base for i in p.vertices) for p in mesh.polygons)
        ids.extend([obj.name] * len(mesh.polygons))
        instance.to_mesh_clear()
    return BVHTree.FromPolygons(verts, faces), ids


def groups():
    static, moving = {}, {}
    for col in ['bancada', 'braco']:
        for obj in bpy.data.collections['CS07.' + col].objects:
            if obj.type == 'EMPTY':
                continue
            label = obj.name.split('.')[1]
            if col == 'bancada' or label == 'base':
                static.setdefault(label, []).append(obj)
                continue
            group = obj
            if label != 'cabo':
                while not group.name.startswith((rig.PREFIX, 'CS07.mordente.')):
                    group = group.parent
                if label == 'mordente':
                    group = obj.parent
            moving.setdefault(group.name[5:], []).append(obj)
    return static, moving


def intersections(static, moving):
    # Os elos vizinhos compartilham ferragens nos pivôs. As sapatas só podem
    # encostar na coroa no instante do fechamento.
    bodies = {**static, **moving}
    for i, key in enumerate(bodies):
        obj, ids = bodies[key]
        for other in list(bodies)[i + 1 :]:
            if key in static and other in static:
                continue
            tree, names = bodies[other]
            for a, b in obj.overlap(tree):
                yield ids[a], names[b]


# Apenas pares que se unem por projeto. Também verificamos os elos vizinhos.
FITTINGS = {
    ('base.rotor', 'torre.cintura'),
    ('torre.carenagem', 'ombro.motor'),
    ('torre.carenagem', 'ombro.flange.0.0'),
    ('torre.carenagem', 'ombro.flange.1.0'),
    ('superior.casco', 'cotovelo.motor'),
    ('antebraco.casco', 'punho.motor'),
    ('punho.motor', 'cardan.mancal'),
    ('cardan.acoplamento', 'ferramenta.rotor'),
    ('pinca.trilho', 'mordente.0.carro'),
    ('pinca.trilho', 'mordente.1.carro'),
    ('torre.tomada', 'cabo.0'),
    ('torre.tomada', 'cabo.1'),
    ('cardan.tomada', 'cabo.0'),
    ('cardan.tomada', 'cabo.1'),
}
FRAMES = {
    1: 'repouso',
    19: 'aproximacao',
    31: 'inspecao',
    43: 'descida',
    55: 'contato',
    67: 'descida',
    79: 'inspecao',
    91: 'aproximacao',
    109: 'repouso',
}


def timeline(scene, spec):
    scene.frame_start = 1
    scene.frame_end = max(FRAMES)
    poses = rig.poses(spec)
    ctrl = bpy.data.objects[rig.CTRL]
    for frame, key in FRAMES.items():
        rig.position(poses[key])
        scene.timeline_markers.new(key, frame=frame)
        for channel in ['location', 'rotation_euler', '["abertura_mm"]']:
            ctrl.keyframe_insert(data_path=channel, frame=frame)
    # Interpolação linear garante o alinhamento até a abertura completa da garra.
    for layer in ctrl.animation_data.action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in bag.fcurves:
                    for point in curve.keyframe_points:
                        point.interpolation = 'LINEAR'
    scene.frame_set(31)


def interval(obj, index):
    values = [(obj.matrix_world @ Vector(p))[index] for p in obj.bound_box]
    return min(values), max(values)


def sample(scene, spec):
    static, moving = groups()
    graph = bpy.context.evaluated_depsgraph_get()
    fixed = {k: geometry(v, graph) for k, v in static.items()}
    objects = bpy.data.objects
    tip, ctrl = objects['CS07.ponta'], objects[rig.CTRL]
    crown = objects['CS07.peca.coroa.1']
    pads = [objects[f'CS07.mordente.{i}.sapata'] for i in range(2)]
    report = []
    for frame in range(scene.frame_start, scene.frame_end + 1):
        scene.frame_set(frame)
        error = (tip.matrix_world.translation - ctrl.matrix_world.translation).length
        assert error < 1e-5, (frame, error)
        assert ctrl.location.xy.length <= spec['braco']['raio']
        angles = []
        for i, (axis, lo, hi) in enumerate(rig.LIMITS, 1):
            joint = objects[rig.PREFIX + str(i)]
            angle = degrees(joint.rotation_euler[rig.AXES.index(axis)])
            assert lo <= angle <= hi
            angles.append(round(angle, 4))
        for cable in [objects['CS07.cabo.0'], objects['CS07.cabo.1']]:
            obj = cable.evaluated_get(graph)
            mesh = obj.to_mesh()
            base = objects['CS07.origem'].matrix_world.translation
            assert all(
                (v.co - base).xy.length < spec['braco']['raio'] and v.co.z > base.z
                for v in mesh.vertices
            )
            obj.to_mesh_clear()
        mobile = {k: geometry(v, graph) for k, v in moving.items()}
        allowed = FITTINGS.copy()
        if frame == 55:
            for i, pad in enumerate(pads):
                allowed.add(('peca.coroa.1', f'mordente.{i}.sapata'))
                assert abs(interval(pad, 0)[1 - i] - interval(crown, 0)[i]) < 1e-5
                # O ponto de tangência precisa pertencer às duas superfícies chanfradas.
                point = crown.matrix_world.translation.copy()
                point.x = interval(crown, 0)[i]
                for tree, ids in [fixed['peca'], mobile[f'mordente.{i}']]:
                    _, _, face, distance = tree.find_nearest(point)
                    assert distance < 1e-5 and ids[face] in (crown.name, pad.name)
        if frame == 31:
            assert abs(interval(pads[0], 2)[0] - interval(crown, 2)[1] - 0.055) < 1e-5
        hits = {(a[5:], b[5:]) for a, b in intersections(fixed, mobile)} - allowed
        assert not hits, (frame, hits)
        report.append(
            {
                'quadro': frame,
                'pose': FRAMES.get(frame),
                'angulosGraus': angles,
                'vaoMm': round(ctrl['abertura_mm'], 3),
                'erroPontaM': error,
            }
        )
    scene.frame_set(31)
    return report


def screen_geometry(spec):
    panel = spec['painel']
    geometry = []
    for index in range(6):
        obj = bpy.data.objects[f'CS07.painel.{index + 1}']
        assert abs(obj.dimensions.x / obj.dimensions.z - 16 / 9) < 1e-5
        assert obj.active_material.name == 'CS07.panorama'
        uvs = [tuple(uv.uv) for uv in obj.data.uv_layers.active.data]
        for uv, (a, b) in zip(uvs, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            assert abs(uv[0] - (index % 3 + a) / panel['colunas']) < 1e-6
            assert abs(uv[1] - (index // 3 + b) / panel['linhas']) < 1e-6
        geometry.append(
            (
                obj.data.as_pointer(),
                uvs,
                [tuple(obj.matrix_world @ v.co) for v in obj.data.vertices],
            )
        )
    for name in ['codigo', 'modelo']:
        screen = bpy.data.objects[f'CS07.{name}.tela']
        assert abs(screen.dimensions.x / screen.dimensions.z - 16 / 9) < 1e-5
    return geometry


def inventory():
    return {
        col.name: sorted(obj.name for obj in col.objects)
        for col in bpy.data.collections
        if col.name.startswith('CS07.')
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--largura', type=int, default=1280)
    parser.add_argument('--amostras', type=int, default=12)
    parser.add_argument('--teste', action='store_true', help='Validar a montagem sem renderizar.')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if not bpy.app.background or args.largura < 320 or args.amostras < 1:
        parser.error('Use -b, largura de pelo menos 320 px e ao menos uma amostra.')
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        raise FileExistsError('Use um diretório vazio.')
    spec = lab3d.blueprint('cafeinaStudio')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    shop.build(spec)
    cameras = stage(spec, scene, args.amostras)
    timeline(scene, spec)
    scene.camera = cameras['C']
    scene.render.resolution_x = args.largura
    scene.render.resolution_y = args.largura * 9 // 16
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                area.spaces.active.region_3d.view_perspective = 'CAMERA'
                area.spaces.active.overlay.show_overlays = False
    blend = str(out / 'oficina.blend')
    bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
    bpy.ops.wm.open_mainfile(filepath=blend, use_scripts=False)
    scene = bpy.context.scene

    def draw(key, cam=None):
        if not args.teste:
            render(scene, bpy.data.objects[cam or key], out, key, args.largura)

    report = {
        'blender': bpy.app.version_string,
        'inventario': inventory(),
        'poses': rig.poses(spec),
        'trajetoria': sample(scene, spec),
    }
    if args.teste:
        snapshot = Path(lab3d.ROOT) / 'creative/3d/cafeina-studio/cs07/inventario.json'
        assert report['inventario'] == json.loads(snapshot.read_text(encoding='utf-8'))
    before = screen_geometry(spec)
    texture = bpy.data.materials['CS07.panorama'].node_tree.nodes['Conteudo']
    assert texture.image.name == 'CS07.ambar' and texture.image.packed_file
    draw('painel')
    shop.set_content('ondas')
    assert texture.image.name == 'CS07.ondas' and texture.image.packed_file
    assert screen_geometry(spec) == before
    draw('ondas', 'painel')
    shop.set_content('ambar')
    assert texture.image.name == 'CS07.ambar'
    assert screen_geometry(spec) == before
    (out / 'prova.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8'
    )
    print('CS07 OK · 109 quadros, 6 eixos, 2 contatos, 8 telas e troca de conteúdo', flush=True)
    for key in ['C', 'B', 'monitores']:
        draw(key)
    for frame in [1, 19, 55]:
        scene.frame_set(frame)
        draw(FRAMES[frame], 'contato' if frame == 55 else 'C')


if __name__ == '__main__':
    main()
