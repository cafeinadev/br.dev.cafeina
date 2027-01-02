"""CS12 · Inspeção geométrica: peças sem apoio, frestas na envoltória, emblema e passes."""

import math
import subprocess
from random import Random

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import studio_exr as exr
import studio_finish as finish
from studio_pilot import ROOT

# Fora do edifício: céu, água, cidade e copas não entram no teste de apoio.
OUTSIDE = (
    'CS05.Ceu',
    'CS05.Agua',
    'CS05.Silhuetas',
    'CS05.Janelas.Distantes',
    'CS05.Ponte',
    'CS05.Luzes.Ponte',
    'CS05.Copa.',
    'CS09.recife.',
    'CS11.',
)
MARGIN = 0.3
GLASS = ('CS05.Janela.Vidro', 'CS09.fachada.Porta.')


def _pieces(skip):
    """Peças soltas de cada malha avaliada, em coordenadas do mundo."""
    graph = bpy.context.evaluated_depsgraph_get()
    for instance in graph.object_instances:
        obj = instance.object
        name = obj.original.name
        if obj.type not in {'MESH', 'CURVE', 'FONT'} or obj.hide_render or name.startswith(skip):
            continue
        matrix = instance.matrix_world.copy()
        mesh = obj.to_mesh()
        try:
            count = len(mesh.vertices)
            points = np.empty(count * 3)
            mesh.vertices.foreach_get('co', points)
            points = points.reshape(-1, 3) @ np.array(matrix.to_3x3()).T + np.array(
                matrix.translation
            )
            edges = np.empty(len(mesh.edges) * 2, np.int64)
            mesh.edges.foreach_get('vertices', edges)
            edges = edges.reshape(-1, 2)
            root = np.arange(count)
            while True:
                # Propaga o menor índice pelas arestas até estabilizar.
                low = np.minimum(root[edges[:, 0]], root[edges[:, 1]])
                after = root.copy()
                np.minimum.at(after, edges[:, 0], low)
                np.minimum.at(after, edges[:, 1], low)
                after = after[after]
                if (after == root).all():
                    break
                root = after
            faces = [tuple(face.vertices) for face in mesh.polygons]
        finally:
            obj.to_mesh_clear()
        groups = {}
        for face in faces:
            groups.setdefault(root[face[0]], []).append(face)
        for group in groups.values():
            used = sorted({v for face in group for v in face})
            index = {v: i for i, v in enumerate(used)}
            yield name, points[used], [[index[v] for v in face] for face in group]


def floating(tolerance=0.002, skip=OUTSIDE):
    """Peças sem nenhuma cadeia de contato até o piso. Contato é distância até a tolerância."""
    pieces = list(_pieces(skip))
    low = np.array([points.min(axis=0) for _, points, _ in pieces]) - tolerance
    high = np.array([points.max(axis=0) for _, points, _ in pieces]) + tolerance
    trees = {}

    def tree(i):
        if i not in trees:
            _, points, faces = pieces[i]
            trees[i] = BVHTree.FromPolygons(points.tolist(), faces)
        return trees[i]

    def touch(i, j):
        if tree(i).overlap(tree(j)):
            return True
        small, big = sorted((i, j), key=lambda k: len(pieces[k][1]))
        for a, b in ((small, big), (big, small)):
            points = pieces[a][1]
            near = points[((points >= low[b]) & (points <= high[b])).all(axis=1)]
            if any(tree(b).find_nearest(p, tolerance)[0] is not None for p in near.tolist()):
                return True
        # Faces em cruz se tocam longe de qualquer vértice: desloca a peça e procura cruzamento.
        _, points, faces = pieces[small]
        for axis in range(3):
            for step in (-tolerance, tolerance):
                moved = points.copy()
                moved[:, axis] += step
                if tree(big).overlap(BVHTree.FromPolygons(moved.tolist(), faces)):
                    return True
        return False

    ground = [i for i, (name, *_) in enumerate(pieces) if name in ('CS05.Piso', 'CS05.Contrapiso')]
    reached, queue = set(ground), list(ground)
    while queue:
        i = queue.pop()
        near = np.nonzero(((low <= high[i]) & (high >= low[i])).all(axis=1))[0]
        for j in near.tolist():
            if j not in reached and touch(i, j):
                reached.add(j)
                queue.append(j)
    loose = {}
    for i, (name, points, _) in enumerate(pieces):
        if i not in reached:
            loose.setdefault(name, []).append([round(v, 3) for v in points.mean(axis=0).tolist()])
    return {'pecas': len(pieces), 'toleranciaM': tolerance, 'soltas': loose}


def _escape(scene, graph, origin, way, size):
    """Segue o raio através do vidro. Devolve o que há fora quando ele sai sem passar por vidro."""
    at, glass = Vector(origin), False
    while True:
        hit, spot, _, _, obj, _ = scene.ray_cast(graph, at, way)
        outside = not hit or not all(
            -MARGIN <= spot[axis] <= size[axis] + MARGIN for axis in range(3)
        )
        if outside:
            return None if glass else (obj.name if hit else 'céu')
        if not obj.name.startswith(GLASS):
            return None
        glass = True
        at = spot + way * 1e-4


def leaks(spec, free=30000, edge=3000):
    """Frestas na envoltória: raios em todas as direções e raios mirados nas doze arestas."""
    scene, rng = bpy.context.scene, Random(293)
    graph = bpy.context.evaluated_depsgraph_get()
    size = (spec['largura'], spec['profundidade'], spec['altura'])

    def inside():
        return Vector(tuple(rng.uniform(0.3, side - 0.3) for side in size))

    found = []
    for _ in range(free):
        z, turn = rng.uniform(-1, 1), rng.uniform(0, math.tau)
        flat = math.sqrt(1 - z * z)
        origin = inside()
        way = Vector((flat * math.cos(turn), flat * math.sin(turn), z))
        beyond = _escape(scene, graph, origin, way, size)
        if beyond:
            found.append([[round(v, 3) for v in origin], [round(v, 4) for v in way], beyond])
    corners = {}
    for name, _, start, end, _ in finish.edges(*size):
        count = 0
        for _ in range(edge):
            target = Vector(start).lerp(Vector(end), rng.random())
            target += Vector(tuple(rng.gauss(0, 0.004) for _ in range(3)))
            origin = inside()
            count += bool(_escape(scene, graph, origin, (target - origin).normalized(), size))
        corners[name] = count
    return {'raiosLivres': free, 'frestas': found, 'raiosPorAresta': edge, 'arestas': corners}


def emblem(path, size=1200):
    """Renderiza o emblema de frente, sozinho, e compara a silhueta com o SVG oficial."""
    source = bpy.data.objects['CS05.Simbolo']
    points = [source.matrix_world @ Vector(corner) for corner in source.bound_box]
    low = [min(p[i] for p in points) for i in range(3)]
    high = [max(p[i] for p in points) for i in range(3)]
    wide, tall = high[0] - low[0], high[2] - low[2]
    scene = bpy.data.scenes.new('Emblema')
    scene.collection.objects.link(source)
    data = bpy.data.cameras.new('Emblema')
    data.type, data.ortho_scale = 'ORTHO', wide
    camera = bpy.data.objects.new('Emblema', data)
    camera.location = ((low[0] + high[0]) / 2, low[1] - 1, (low[2] + high[2]) / 2)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.use_denoising = 32, False
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = size, round(size * tall / wide)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = str(path / 'emblema.png')
    bpy.ops.render.render(scene=scene.name, write_still=True)
    bpy.data.scenes.remove(scene)
    bpy.data.objects.remove(camera, do_unlink=True)
    art = path / 'emblema-oficial.png'
    width, height = size, round(size * tall / wide)
    # A arte é recortada pela própria caixa, para comparar forma e proporção sem margem.
    code = (
        "const s=require('sharp');const [f,o]=process.argv.slice(1);"
        's(f,{density:1600}).trim().png().toFile(o).then(i=>console.log(i.width,i.height))'
    )
    logo = ROOT / 'public/brand/logos/simbolo-amarelo.svg'
    shape = subprocess.run(
        ['node', '-e', code, str(logo), str(art)],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    official = int(shape[0]) / int(shape[1])

    def mask(file):
        image = bpy.data.images.load(str(file))
        image.scale(width, height)
        pixels = np.empty(width * height * 4, np.float32)
        image.pixels.foreach_get(pixels)
        bpy.data.images.remove(image)
        return pixels.reshape(height, width, 4)[:, :, 3] > 0.5

    a, b = mask(path / 'emblema.png'), mask(art)

    def border(m):
        inner = m.copy()
        inner[1:-1, 1:-1] &= m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
        inner[[0, -1]] = inner[:, [0, -1]] = False
        return np.argwhere(m & ~inner).astype(np.float32)

    ring_a, ring_b = border(a), border(b)
    far = [
        max(float(np.sqrt(((other - p) ** 2).sum(axis=1).min())) for p in ring)
        for ring, other in ((ring_a, ring_b), (ring_b, ring_a))
    ]
    return {
        'larguraM': round(wide, 4),
        'alturaM': round(tall, 4),
        'proporcao': [round(wide / tall, 4), round(official, 4)],
        'areaComum': round(float((a & b).sum() / (a | b).sum()), 5),
        'desvioMaximoPx': round(max(far), 2),
        'desvioMaximoMm': round(max(far) * wide / width * 1000, 3),
        'larguraPx': width,
    }


def passes(scene, file, count=4000):
    """Confere profundidade, normal e máscara com raios lançados pela mesma câmera."""
    channels, texts = exr.read(file)
    layer = scene.view_layers[0].name + '.'
    depth = channels[layer + 'Depth.Z']
    normal = np.stack([channels[layer + 'Normal.' + axis] for axis in 'XYZ'], axis=-1)
    ranks = [channels[layer + 'CryptoObject00.' + c] for c in 'rgba']
    names = exr.manifest(texts)
    exr.check_mask()
    assert names, 'Cryptomatte sem manifesto'
    height, width = depth.shape
    camera, graph = scene.camera, bpy.context.evaluated_depsgraph_get()
    frame = [camera.matrix_world @ v for v in camera.data.view_frame(scene=scene)]
    eye = camera.matrix_world.translation
    ahead = (camera.matrix_world.to_quaternion() @ Vector((0, 0, -1))).normalized()
    rng, good, seen, misses = Random(12), [0, 0, 0], 0, {}
    empty, absent = 0, set()
    while seen < count:
        x, y = rng.randrange(2, width - 2), rng.randrange(2, height - 2)
        u, v = (x + 0.5) / width, (y + 0.5) / height
        target = frame[3].lerp(frame[0], u).lerp(frame[2].lerp(frame[1], u), v)
        hit, spot, face, _, obj, _ = scene.ray_cast(graph, eye, (target - eye).normalized())
        if not hit:
            empty += 1
            seen += 1
            continue
        seen += 1
        far = (spot - eye).dot(ahead)
        ok = [
            abs(float(depth[y, x]) - far) <= max(0.02, far * 0.01),
            abs(float(normal[y, x] @ np.array(face))) > 0.9,
            exr.masked(names, [rank[y, x] for rank in ranks], obj.name),
        ]
        for i, right in enumerate(ok):
            good[i] += right
        if obj.name not in names:
            absent.add(obj.name)
        if not ok[2]:
            misses[obj.name] = misses.get(obj.name, 0) + 1
    hits = seen - empty
    return {
        'raios': hits,
        'profundidade': round(good[0] / hits, 4),
        'normal': round(good[1] / hits, 4),
        'objeto': round(good[2] / hits, 4),
        'objetosNoManifesto': len(names),
        'canais': len(channels),
        'atingidosSemManifesto': sorted(absent),
        'foraDaMascara': dict(sorted(misses.items(), key=lambda kv: -kv[1])[:5]),
        'bytes': file.stat().st_size,
    }
