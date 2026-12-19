"""
Preparação dos modelos para a web, depois da modelagem e antes do export glTF.

cull_hidden adapta uma ideia do blender-to-web (github.com/cth9191/blender-to-web, licença
MIT): apaga as faces que ninguém vê (o fundo do emblema dentro da parede, as pontas da alça,
a base dos plintos). Do centro e dos cantos de cada face, dos dois lados, saem os raios, de 48
espalhados pela esfera, que apontam para aquele lado; a face só sai se todos batem em alguma
coisa. Os dois lados entram porque os materiais exportam dupla face e nem toda normal aponta
para fora; os cantos, porque uma face que só entra em parte na parede ainda aparece. Teste
com o modelo inteiro, porque nada aqui se desmonta.

Testado e deixado de fora (19/12/2026): a oclusão ambiente assada nos vértices custava 17 KB
na caneca e 44 KB no Estúdio, sujava o amarelo do emblema e quase não aparecia sob a sombra em
tempo real; o bake de materiais em textura serve a materiais procedurais, e os nossos são
cores lisas que o visualizador troca em tempo real.
"""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def _fibonacci(n):
    golden = math.pi * (3 - math.sqrt(5))
    out = []
    for i in range(n):
        y = 1 - (i + 0.5) / n * 2
        r = math.sqrt(1 - y * y)
        out.append(Vector((math.cos(golden * i) * r, y, math.sin(golden * i) * r)))
    return out


def _bvh(objs):
    bm = bmesh.new()
    for obj in objs:
        mesh = obj.data.copy()
        mesh.transform(obj.matrix_world)
        bm.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    tree = BVHTree.FromBMesh(bm, epsilon=0.0)
    bm.free()
    return tree


def _enclosed(tree, center, normal, directions, eps, reach):
    start = center + normal * eps
    return all(tree.ray_cast(start, d, reach)[0] is not None for d in directions if d.dot(normal) > 0.05)


def cull_hidden(objs, rays=48, keep=()):
    """Apaga as faces que nenhum dos `rays` raios alcança. Devolve quantas saíram."""
    directions = _fibonacci(rays)
    tree = _bvh(objs)
    size = max(max(o.dimensions) for o in objs)
    eps, reach = size * 1e-3, size * 3
    removed = 0
    for obj in objs:
        if obj.name in keep:
            continue
        world = obj.matrix_world
        rot = world.to_3x3()
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        hidden = []
        for face in bm.faces:
            center = world @ face.calc_center_median()
            normal = (rot @ face.normal).normalized()
            if normal.length < 0.5:
                continue  # face degenerada: fica
            # Os materiais exportam dupla face e nem toda normal aponta para fora (a alça de
            # curva e o torno saem invertidos), então a face só sai se os dois lados estão
            # fechados, cada um testado no hemisfério para onde olha.
            # Centro e cantos (puxados 10% para dentro): uma face que só entra em parte na
            # parede, como a lateral do emblema, continua aparecendo pela parte de fora.
            points = [center] + [center.lerp(world @ v.co, 0.9) for v in face.verts]
            if all(
                _enclosed(tree, point, side, directions, eps, reach)
                for point in points
                for side in (normal, -normal)
            ):
                hidden.append(face)
        if hidden:
            bmesh.ops.delete(bm, geom=hidden, context='FACES')
            bm.to_mesh(obj.data)
            removed += len(hidden)
        bm.free()
    return removed
