"""
Canecas de sublimação Cafeína Dev, opções de modelo do Produto 3D (/lab/spatial/).

Uso (Blender 4.2+ ou o módulo bpy do PyPI):
  blender -b -P scripts/blender/caneca_conica.py -- <saida.glb> [conica|xicara]
  python scripts/blender/caneca_conica.py <saida.glb> [conica|xicara]

- conica: a caneca latte das fotos de referência, alta e cônica, com alça em C.
- xicara: a xícara do mockup do Design System (Mockups > Caneca), baixa e larga, com alça
  quadrada de cantos arredondados.

As duas têm corpo esmaltado, interior e alça na cor do acabamento e a assinatura vertical
(public/brand/logos/vertical-principal.png) impressa como textura sobre a parede, sem relevo.
Materiais com nome fixo para o visualizador trocar acabamentos: exterior, cor e estampa.
As versões monocromática e para fundo escuro saem da mesma textura, pintadas no navegador.
"""
import math
import os
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_prep  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
OUT_GLB = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'inputs', 'caneca-conica.glb')
MODEL = argv[1] if len(argv) > 1 else 'conica'

# Medidas na escala da caneca clássica (0,95 de altura): o visualizador usa um só enquadramento.
MODELS = {
    # Cone das fotos: a boca é ~1,3× a base.
    'conica': dict(H=0.95, R_BOT=0.315, R_TOP=0.42, WALL=0.026, FLOOR=0.07, LOGO_W=0.56,
                   LOGO_Z=0.5, HANDLE=0.038),
    # Xícara do mockup: boca ~1,7× a altura, parede um pouco aberta.
    'xicara': dict(H=0.6, R_BOT=0.4, R_TOP=0.5, WALL=0.028, FLOOR=0.06, LOGO_W=0.66,
                   LOGO_Z=0.28, HANDLE=0.036),
}
globals().update(MODELS[MODEL])
SEG = 128
TEXTURE_W = 1024


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, clearcoat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    if clearcoat:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
    return mat


def wall_radius(z):
    return R_BOT + (R_TOP - R_BOT) * z / H


def arc(cx, cz, radius, a0, a1, steps):
    return [(cx + math.cos(a0 + (a1 - a0) * k / steps) * radius,
             cz + math.sin(a0 + (a1 - a0) * k / steps) * radius) for k in range(1, steps + 1)]


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

mat_exterior = material('exterior', '#f6f5f1', 0.16, clearcoat=0.5)
mat_color = material('cor', '#fdda0d', 0.18, clearcoat=0.5)

# Perfil (raio, altura, material): 0 = branco de fora, 1 = cor do acabamento.
# Fundo com rebaixo e anel de apoio, parede cônica reta, boca arredondada e interior colorido.
profile = [(0.0, 0.012, 0), (R_BOT - 0.05, 0.012, 0)]
profile += [(x, z, 0) for x, z in arc(R_BOT - 0.05, 0.0, 0.012, math.pi / 2, 0, 3)]
profile += [(x, z, 0) for x, z in arc(R_BOT - 0.02, 0.022, 0.022, -math.pi / 2, -0.18, 5)]
for k in range(1, 9):  # parede externa
    z = 0.022 + (H - WALL / 2 - 0.022) * k / 8
    profile.append((wall_radius(z), z, 0))
lip_c = (wall_radius(H - WALL / 2) - WALL / 2, H - WALL / 2)
# A boca é branca até o topo e colorida para dentro, como a esmaltação das fotos.
profile += [(x, z, 0) for x, z in arc(*lip_c, WALL / 2, -0.12, math.pi / 2, 6)]
profile += [(x, z, 1) for x, z in arc(*lip_c, WALL / 2, math.pi / 2, math.pi + 0.12, 6)]


def inner_radius(z):
    return wall_radius(z) - WALL


for k in range(1, 9):  # parede interna até o fundo
    z = (H - WALL / 2) - (H - WALL / 2 - FLOOR - 0.04) * k / 8
    profile.append((inner_radius(z), z, 1))
profile += [(x, z, 1) for x, z in arc(inner_radius(FLOOR + 0.04) - 0.04, FLOOR + 0.04, 0.04, 0,
                                      -math.pi / 2, 6)]
profile.append((0.0, FLOOR, 1))

bm = bmesh.new()
rings = []
for r, z, _ in profile:
    if r < 1e-6:
        rings.append([bm.verts.new((0, 0, z))] * SEG)
    else:
        rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z))
                      for a in (k / SEG * math.tau for k in range(SEG))])
for i in range(len(profile) - 1):
    a, b = rings[i], rings[i + 1]
    for k in range(SEG):
        k1 = (k + 1) % SEG
        quad = [a[k], a[k1], b[k1], b[k]]
        unique = list(dict.fromkeys(quad))
        if len(unique) < 3:
            continue
        face = bm.faces.new(unique)
        face.material_index = profile[i + 1][2] if profile[i][2] != profile[i + 1][2] else profile[i][2]
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
mesh = bpy.data.meshes.new(MODEL)
bm.to_mesh(mesh)
bm.free()
body = bpy.data.objects.new('Conica', mesh)
scene.collection.objects.link(body)
body.data.materials.append(mat_exterior)
body.data.materials.append(mat_color)
bpy.context.view_layer.objects.active = body
body.select_set(True)
bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))

handle_curve = bpy.data.curves.new('alca', 'CURVE')
handle_curve.dimensions = '3D'
handle_curve.resolution_u = 10
handle_curve.bevel_depth = HANDLE
handle_curve.bevel_resolution = 4
handle_curve.use_fill_caps = True
if MODEL == 'xicara':
    # Alça quadrada do mockup: barra de cima rente à boca, lado de fora reto e barra de baixo
    # até um terço da altura, com cantos arredondados; pontas dentro da parede.
    Z_TOP, Z_BOT, OUT, CORNER = 0.47, 0.17, 0.235, 0.07
    x_out = wall_radius(Z_TOP) + OUT
    path = [(wall_radius(Z_TOP) - 0.014, Z_TOP), (x_out - CORNER, Z_TOP)]
    path += arc(x_out - CORNER, Z_TOP - CORNER, CORNER, math.pi / 2, 0, 6)
    path.append((x_out, Z_BOT + CORNER))
    path += arc(x_out - CORNER, Z_BOT + CORNER, CORNER, 0, -math.pi / 2, 6)
    path.append((wall_radius(Z_BOT) - 0.014, Z_BOT))
    spline = handle_curve.splines.new('POLY')
    spline.points.add(len(path) - 1)
    for point, (x, z) in zip(spline.points, path):
        point.co = (x, 0.0, z, 1.0)
    spline.use_smooth = True
else:
    # Alça em C, mais aberta em cima, como a das fotos.
    pts = [
        (wall_radius(0.79) - 0.012, 0.79),
        (wall_radius(0.80) + 0.1, 0.835),
        (wall_radius(0.68) + 0.215, 0.69),
        (wall_radius(0.45) + 0.18, 0.42),
        (wall_radius(0.30) + 0.07, 0.275),
        (wall_radius(0.25) - 0.012, 0.25),
    ]
    spline = handle_curve.splines.new('BEZIER')
    spline.bezier_points.add(len(pts) - 1)
    for bp, (x, z) in zip(spline.bezier_points, pts):
        bp.co = (x, 0.0, z)
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
handle = bpy.data.objects.new('Alca', handle_curve)
scene.collection.objects.link(handle)
bpy.ops.object.select_all(action='DESELECT')
handle.select_set(True)
bpy.context.view_layer.objects.active = handle
bpy.ops.object.convert(target='MESH')
handle = bpy.context.active_object
bpy.ops.object.shade_smooth()
handle.data.materials.append(mat_color)

# Estampa: a assinatura vertical oficial recortada numa textura RGBA. A malha é uma faixa da
# parede 1,5 mm para fora, desenrolada em comprimento de arco, então as letras ficam retas e
# com a mesma largura em toda a altura, como numa sublimação.
logo = bpy.data.images.load(os.path.join(ROOT, 'public/brand/logos/vertical-principal.png'))
w, h = logo.size
px = np.empty(w * h * 4, np.float32)
logo.pixels.foreach_get(px)
px = px.reshape(h, w, 4)
rows = np.where(px[:, :, 3].max(axis=1) > 0.01)[0]
cols = np.where(px[:, :, 3].max(axis=0) > 0.01)[0]
pad = int(0.03 * (cols[-1] - cols[0]))
y0, y1 = max(rows[0] - pad, 0), min(rows[-1] + pad + 1, h)
x0, x1 = max(cols[0] - pad, 0), min(cols[-1] + pad + 1, w)
crop = np.ascontiguousarray(px[y0:y1, x0:x1])
# O RGB transparente vira branco: na filtragem, a borda das letras se mistura com o branco
# da cerâmica em vez de escurecer.
crop[crop[:, :, 3] < 0.01, :3] = 1.0
stamp = bpy.data.images.new('estampa', x1 - x0, y1 - y0, alpha=True)
stamp.pixels.foreach_set(crop.ravel())
aspect = (x1 - x0) / (y1 - y0)
stamp.scale(TEXTURE_W, round(TEXTURE_W / aspect / 4) * 4)
stamp.file_format = 'PNG'
stamp.alpha_mode = 'STRAIGHT'
LOGO_H = LOGO_W / aspect

mat_stamp = bpy.data.materials.new('estampa')
mat_stamp.use_nodes = True
nodes = mat_stamp.node_tree.nodes
bsdf = nodes['Principled BSDF']
tex = nodes.new('ShaderNodeTexImage')
tex.image = stamp
tex.interpolation = 'Linear'
mat_stamp.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
mat_stamp.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
bsdf.inputs['Roughness'].default_value = 0.16
bsdf.inputs['Coat Weight'].default_value = 0.5
if hasattr(mat_stamp, 'surface_render_method'):
    mat_stamp.surface_render_method = 'BLENDED'
else:
    mat_stamp.blend_method = 'BLEND'

NS, NZ = 40, 6
bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new('UVMap')
grid = []
for j in range(NZ + 1):
    row = []
    for i in range(NS + 1):
        s = (i / NS - 0.5) * LOGO_W
        z = LOGO_Z + (j / NZ - 0.5) * LOGO_H
        r = wall_radius(z) + 0.0015
        theta = s / r
        row.append((bm.verts.new((r * math.sin(theta), -r * math.cos(theta), z)), (i / NS, j / NZ)))
    grid.append(row)
for j in range(NZ):
    for i in range(NS):
        corners = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
        face = bm.faces.new([v for v, _ in corners])
        for loop, (_, uv) in zip(face.loops, corners):
            loop[uv_layer].uv = uv
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
for face in bm.faces:  # para fora, longe do eixo
    if face.normal.dot(face.calc_center_median().to_2d().to_3d()) < 0:
        face.normal_flip()
mesh = bpy.data.meshes.new('estampa')
bm.to_mesh(mesh)
bm.free()
decal = bpy.data.objects.new('Estampa', mesh)
scene.collection.objects.link(decal)
for poly in decal.data.polygons:
    poly.use_smooth = True
decal.data.materials.append(mat_stamp)

# Faces escondidas só do corpo e da alça: a estampa fica fora do teste, porque a parede
# embaixo dela aparece pelas partes transparentes.
bpy.context.view_layer.update()
CULLED = web_prep.cull_hidden([body, handle])
print(f'Web: {CULLED} faces escondidas removidas')

# Corpo e alça num nó; a estampa entra no mesmo nó como outro material. Todos com o mesmo
# mapa UV, senão o exportador não sabe qual coordenada a textura usa.
for obj in (body, handle):
    obj.data.uv_layers.new(name='UVMap')
bpy.ops.object.select_all(action='DESELECT')
for obj in (body, handle, decal):
    obj.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
caneca = bpy.context.active_object
caneca.name = f'Caneca-{MODEL}'
bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
caneca.location = (0, 0, 0)

os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_GLB, export_format='GLB', use_selection=True, export_apply=True,
    export_yup=True, export_texcoords=True, export_animations=False, export_image_format='WEBP',
)
print(f'GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} B, {len(caneca.data.vertices)} vértices, '
      f'{len(caneca.data.polygons)} faces, estampa {stamp.size[0]}×{stamp.size[1]})')
