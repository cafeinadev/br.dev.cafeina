"""CS05 · Conferência de geometria e comparativo nas câmeras da CS04."""

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_architecture as structure
import studio_blockout
import studio_volume


def _digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _blockout(s):
    # Mesma pose, bancadas e peças de controle neutras da CS04. Apenas a estrutura muda.
    def matte(key, gray):
        return lab3d.material('CS04.' + key, f'{gray:02x}' * 3, 0.68)

    pale, mid, dark, black = (
        matte('claro', 198),
        matte('medio', 113),
        matte('grafite', 52),
        matte('telas', 30),
    )
    studio_volume._tables(s, mid, dark, black)
    studio_volume._coffee(s, pale, mid, dark, black)
    studio_volume._arm(s, pale, mid, dark)
    studio_volume._host(s, mid, dark, pale)


def _inventory():
    return {
        name: sorted(getattr(bpy.data, name).keys())
        for name in ('objects', 'meshes', 'materials', 'curves', 'lights', 'collections')
    }


def _geometry():
    graph = bpy.context.evaluated_depsgraph_get()
    checks = 0
    for original in bpy.data.collections['CS05.Arquitetura'].all_objects:
        if original.type != 'MESH':
            continue
        obj = original.evaluated_get(graph)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        try:
            if (
                not all(e.is_manifold and e.is_contiguous for e in bm.edges)
                or bm.calc_volume(signed=True) <= 0
            ):
                raise ValueError('Malha aberta ou normais inconsistentes em ' + original.name)
            if min(obj.dimensions) <= 0:
                raise ValueError('Espessura nula em ' + original.name)
            if not original.modifiers and not original.name.startswith(
                ('CS05.Luzes.Ponte', 'CS05.Janelas.Distantes')
            ):
                raise ValueError('Falta acabamento de aresta em ' + original.name)
            checks += 1
        finally:
            bm.free()
    return checks


def _contacts(s, anchors):
    def limits(name, axis):
        obj = bpy.data.objects['CS05.' + name]
        v = [(obj.matrix_world @ Vector(c))[axis] for c in obj.bound_box]
        return min(v), max(v)

    def same(a, b):
        if abs(a - b) > 1e-5:
            raise ValueError(f'Cotas divergentes {a:.6f}, {b:.6f}')

    floor = limits('Piso', 2)[1]
    same(floor, 0)
    same(limits('Juntas', 2)[1], -0.002)
    same(limits('Juntas', 2)[0], limits('Contrapiso', 2)[1])
    same(limits('Pilar.1', 2)[0], floor)
    same(limits('Pilar.2', 2)[0], floor)
    same(limits('Pilar.2', 2)[1], limits('Laje', 2)[0])
    same(limits('Guarda.Perfil', 2)[0], limits('Laje', 2)[1])
    same(limits('Guarda.Vidro', 2)[0], limits('Guarda.Perfil', 2)[1])
    same(limits('Guarda.Vidro', 2)[1], limits('Guarda.Trilho', 2)[0])
    same(limits('Simbolo', 1)[1], limits('Pilar.2', 1)[0])
    same(limits('Janela.Vidro', 0)[1] - limits('Janela.Vidro', 0)[0], 0.014)
    same(limits('Guarda.Vidro', 1)[1] - limits('Guarda.Vidro', 1)[0], 0.016)
    same(limits('Cobogo.00.00', 1)[1] - limits('Cobogo.00.00', 1)[0], 0.12)
    same(limits('Costela.Vaso', 2)[0], floor)
    same(limits('Tapete', 2)[0], floor)
    same(limits('Poltrona.Almofada', 2)[0], limits('Poltrona.Base', 2)[1])
    same(limits('Laje', 2)[1], s['mezanino']['nivel'])
    same(limits('Degraus', 2)[1], s['mezanino']['nivel'] * (1 - 1 / s['escada']['espelhos']))
    same(anchors['Painel'].location.z, s['painel']['z'])
    same(anchors['Bancada'].location.z, floor)


def _rays():
    # Prova binária de luz direta no plano médio do bloco, com a malha chanfrada.
    graph = bpy.context.evaluated_depsgraph_get()
    obj = bpy.data.objects['CS05.Cobogo.00.00']
    tree = BVHTree.FromObject(obj, graph)
    size_x, _, size_z = obj.dimensions
    open_by_angle = {}
    for angle in (0, 33):
        alpha = math.radians(angle)
        direction = Vector((math.sin(alpha), math.cos(alpha), 0))
        free = 0
        for i in range(50):
            for j in range(50):
                p = Vector((size_x * ((i + 0.5) / 50 - 0.5), 0, size_z * ((j + 0.5) / 50 - 0.5)))
                hit = tree.ray_cast(p - direction * 0.12, direction, 0.24)[0]
                if hit is None:
                    free += 1
        if not 0 < free < 2500:
            raise ValueError('O cobogó não filtra a luz como esperado.')
        open_by_angle[angle] = free
    if open_by_angle[33] >= open_by_angle[0]:
        raise ValueError('A espessura da peça precisa restringir a luz rasante.')
    return open_by_angle


def main():
    if not bpy.app.background:
        raise RuntimeError('Usar apenas em uma sessão em segundo plano (-b).')
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--percentual', type=int, choices=(25, 50, 100), default=50)
    parser.add_argument('--amostras', type=int, default=16)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if args.amostras < 1:
        parser.error('Use ao menos uma amostra por pixel.')
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if list(out.iterdir()):
        raise FileExistsError('Reserve uma pasta vazia para as provas.')
    original = Path(lab3d.ROOT) / 'apps/lab/media/estudio.glb'
    previous = _digest(original)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    spec = lab3d.blueprint('cafeinaStudio')
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1
    lab3d.use_cycles(args.amostras)
    scene.cycles.max_bounces = 5
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.resolution_percentage = args.percentual
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    _blockout(spec)
    structure.build(spec)
    structure.lights(spec)
    baseline = _inventory()
    anchors = structure.build(spec)
    structure.lights(spec)
    bpy.context.view_layer.update()
    if baseline != _inventory():
        raise ValueError('A segunda montagem alterou o inventário.')
    _contacts(spec, anchors)
    report = {
        'blender': bpy.app.version_string,
        'amostras': args.amostras,
        'percentual': args.percentual,
        'malhasVerificadas': _geometry(),
        'raiosLivresDe2500': _rays(),
        'duasMontagens': {name: len(values) for name, values in baseline.items()},
        'encaixes': {name: [round(v, 5) for v in obj.location] for name, obj in anchors.items()},
        'sha256Vitrine': previous,
    }
    views = spec['cameras'].copy()
    views['D'] = {
        'nome': 'Cobogó',
        'posicao': [7.60, 12.85, 1.82],
        'alvo': [10.02, 17.32, 1.64],
        'formato': '16:9',
        'abertura': 62,
    }
    cameras = {
        key: studio_blockout.camera(key, props, spec['sensorHorizontalMm'])
        for key, props in views.items()
    }
    bpy.context.view_layer.update()
    names = []
    for key, props in views.items():
        shot = scene if key == 'A' else scene.copy()
        shot.name = key + ' · ' + props['nome']
        shot.use_fake_user = True
        shot.camera = cameras[key]
        w, h = map(int, props['formato'].split(':'))
        shot.render.resolution_x, shot.render.resolution_y = w * 120, h * 120
        shot.render.filepath = '//' + key + '.png'
        names.append(shot.name)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.region_3d.view_perspective = 'CAMERA'
                space.shading.color_type = 'MATERIAL'
                space.overlay.show_overlays = False
    path = str(out / 'arquitetura.blend')
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, relative_remap=False)
    bpy.ops.wm.open_mainfile(filepath=path)
    for key, name in zip(views, names):
        shot = bpy.data.scenes[name]
        if shot.camera.name != key or set(shot.objects) != set(bpy.data.scenes[names[0]].objects):
            raise ValueError('Câmera não preservada em ' + name)
        bpy.ops.render.render(scene=name, write_still=True)
    if _digest(original) != previous:
        raise ValueError('A vitrine foi modificada.')
    (out / 'verificacao.json').write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8'
    )
    print(report)


if __name__ == '__main__':
    main()
