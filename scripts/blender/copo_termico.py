"""
Copo térmico Cafeína Dev: terceira opção de modelo do Produto 3D (/lab/spatial/).

Uso (Blender 4.2+ ou o módulo bpy do PyPI):
  blender -b -P scripts/blender/copo_termico.py -- <saida.glb>
  python scripts/blender/copo_termico.py <saida.glb>

O formato dos copos térmicos de aço de 1,2 L com alça: corpo largo em cima que afina num pé
para caber no porta-copos do carro, alça grande presa por uma cinta, tampa com disco giratório
e canudo com anel de parada. Tudo com pintura eletrostática fosca na cor do acabamento e a
assinatura vertical (public/brand/logos/vertical-principal.png) gravada a laser: a tinta sai e
aparece o aço. Materiais com nome fixo para o visualizador trocar acabamentos: pintura, tampa
e gravacao.
"""
import math
import os
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import bmesh
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d  # noqa: E402
import web_prep  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
OUT_GLB = os.path.abspath(argv[0]) if argv else os.path.join(ROOT, 'inputs', 'copo-termico.glb')

# Proporções de um copo de 1,2 L (31 cm com a tampa, boca de 10 cm, pé de 7,4 cm) na escala
# em que a boca tem raio 0,3.
HB = 1.62  # altura do corpo
R_FOOT, R_FOOT_TOP = 0.222, 0.232  # pé que entra no porta-copos
Z_FOOT, Z_SHOULDER = 0.5, 0.7  # onde o pé termina e onde o corpo largo começa
R_SHOULDER, R_TOP = 0.284, 0.3
SEG = 96
STRAW_X, STRAW_R = -0.07, 0.034
LOGO_W = 0.46  # largura da assinatura ao longo da parede
LOGO_Z = 1.0  # centro da assinatura, entre o ombro e a cinta
TEXTURE_W = 1024


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_color(value):
    value = value.lstrip('#')
    return tuple(srgb_to_linear(int(value[i : i + 2], 16) / 255) for i in (0, 2, 4)) + (1.0,)


def material(name, color, roughness, metallic=0.0, clearcoat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = hex_color(color)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if clearcoat:
        bsdf.inputs['Coat Weight'].default_value = clearcoat
    return mat


def smoothstep(t):
    return t * t * (3 - 2 * t)


def body_radius(z):
    """Pé quase reto, curva em S até o ombro e o corpo largo abrindo de leve até a boca."""
    if z <= Z_FOOT:
        return R_FOOT + (R_FOOT_TOP - R_FOOT) * z / Z_FOOT
    if z <= Z_SHOULDER:
        return R_FOOT_TOP + (R_SHOULDER - R_FOOT_TOP) * smoothstep((z - Z_FOOT) / (Z_SHOULDER - Z_FOOT))
    return R_SHOULDER + (R_TOP - R_SHOULDER) * (z - Z_SHOULDER) / (HB - Z_SHOULDER)


def arc(cx, cz, radius, a0, a1, steps):
    return [(cx + math.cos(a0 + (a1 - a0) * k / steps) * radius,
             cz + math.sin(a0 + (a1 - a0) * k / steps) * radius) for k in range(1, steps + 1)]


def revolve(name, profile, materials, closed=False, smooth_angle=40):
    """Gira o perfil (raio, altura, material) em torno de Z. Raio 0 vira um polo."""
    bm = bmesh.new()
    rings = []
    for r, z, _ in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))] * SEG)
        else:
            rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z))
                          for a in (k / SEG * math.tau for k in range(SEG))])
    count = len(profile) if closed else len(profile) - 1
    for i in range(count):
        j = (i + 1) % len(profile)
        a, b = rings[i], rings[j]
        for k in range(SEG):
            k1 = (k + 1) % SEG
            unique = list(dict.fromkeys([a[k], a[k1], b[k1], b[k]]))
            if len(unique) < 3:
                continue
            face = bm.faces.new(unique)
            face.material_index = profile[j][2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    for mat in materials:
        obj.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(smooth_angle))
    return obj


bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

mat_paint = material('pintura', '#2b2c29', 0.56)
mat_lid = material('tampa', '#232421', 0.38, clearcoat=0.3)

# Corpo: fundo com borda arredondada, pé, ombro em S e boca. Fechado no topo, sob a tampa.
EDGE = 0.035
profile = [(0.0, 0.004, 0), (R_FOOT - EDGE - 0.02, 0.004, 0)]
profile += [(x, z, 0) for x, z in arc(R_FOOT - EDGE, EDGE, EDGE, -math.pi / 2, -0.03, 6)]
steps = 40
for k in range(1, steps + 1):
    z = EDGE + (HB - EDGE) * k / steps
    profile.append((body_radius(z), z, 0))
profile.append((0.0, HB, 0))
body = revolve('Corpo', profile, [mat_paint])

# Tampa: anel na cor do corpo que abraça a boca, ombro que sobe para o disco giratório e o
# disco em plástico mais brilhante, um degrau acima.
LID_R = R_TOP + 0.008
LT = HB - 0.035  # base do anel da tampa, por fora da boca
lid = [(R_TOP - 0.004, LT, 0), (LID_R - 0.012, LT, 0)]
lid += [(x, z, 0) for x, z in arc(LID_R - 0.012, LT + 0.012, 0.012, -math.pi / 2, 0, 3)]
lid += [(LID_R, HB + 0.07, 0)]
lid += [(x, z, 0) for x, z in arc(LID_R - 0.022, HB + 0.07, 0.022, 0, math.pi / 2, 4)]
lid += [(0.262, HB + 0.098, 0), (0.25, HB + 0.104, 1)]
lid += [(0.244, HB + 0.104, 1), (0.244, HB + 0.124, 1)]
lid += [(x, z, 1) for x, z in arc(0.236, HB + 0.124, 0.008, 0, math.pi / 2, 3)]
lid += [(0.0, HB + 0.132, 1)]
tampa = revolve('Tampa', lid, [mat_paint, mat_lid])

# Cinta da alça: um anel de seção arredondada em volta do corpo largo, perto da boca.
BAND_Z0, BAND_Z1 = HB - 0.36, HB - 0.24
BAND_T = 0.022
band = []
r_in = body_radius(BAND_Z1) - 0.004
corner = 0.018
for x, z in [(r_in, BAND_Z0)] + arc(r_in + BAND_T - corner, BAND_Z0 + corner, corner,
                                     -math.pi / 2, 0, 4) + arc(r_in + BAND_T - corner,
                                                               BAND_Z1 - corner, corner, 0,
                                                               math.pi / 2, 4) + [(r_in, BAND_Z1)]:
    band.append((x, z, 0))
cinta = revolve('Cinta', band, [mat_paint], closed=True)


def sweep(name, path, half_w, half_t, corner_r, mat, steps_corner=4):
    """Passa uma seção retangular arredondada (largura em Y, espessura no plano XZ) pelo caminho."""
    section = []
    cx, cy = half_t - corner_r, half_w - corner_r
    for sx, sy, a0 in ((cx, cy, 0), (-cx, cy, math.pi / 2), (-cx, -cy, math.pi),
                       (cx, -cy, 1.5 * math.pi)):
        for k in range(steps_corner + 1):
            a = a0 + math.pi / 2 * k / steps_corner
            section.append((sx + math.cos(a) * corner_r, sy + math.sin(a) * corner_r))
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(path):
        prev_p = path[max(i - 1, 0)]
        next_p = path[min(i + 1, len(path) - 1)]
        tangent = (next_p - prev_p).normalized()
        normal = Vector((tangent.z, 0, -tangent.x))  # perpendicular no plano XZ
        rings.append([bm.verts.new(p + normal * u + Vector((0, v, 0))) for u, v in section])
    n = len(section)
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
    return obj


def bezier_path(points, resolution=14):
    """Amostra uma Bézier com alças automáticas pelos pontos (x, z), no plano XZ."""
    curve = bpy.data.curves.new('caminho', 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u = resolution
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points) - 1)
    for bp, (x, z) in zip(spline.bezier_points, points):
        bp.co = (x, 0.0, z)
        bp.handle_left_type = bp.handle_right_type = 'AUTO'
    obj = bpy.data.objects.new('caminho', curve)
    scene.collection.objects.link(obj)
    mesh = obj.to_mesh()
    verts = [v.co.copy() for v in mesh.vertices]
    obj.to_mesh_clear()
    bpy.data.objects.remove(obj)
    return verts


# Alça: sai da cinta quase reta, desce larga e volta ao corpo logo acima do ombro.
top_z = (BAND_Z0 + BAND_Z1) / 2
r_band = r_in + BAND_T
handle_pts = [
    (r_band - 0.01, top_z),
    (r_band + 0.1, top_z + 0.005),
    (r_band + 0.2, top_z - 0.04),
    (r_band + 0.235, top_z - 0.2),
    (r_band + 0.225, 0.98),
    (body_radius(0.86) + 0.12, 0.84),
    (body_radius(0.8) - 0.01, 0.8),
]
alca = sweep('Alca', bezier_path(handle_pts), 0.05, 0.036, 0.02, mat_paint)

# Canudo com ponta arredondada e anel de parada logo acima da tampa.
STRAW_TOP = HB + 0.56
straw = [(0.0, HB - 0.3, 0), (STRAW_R, HB - 0.3, 0), (STRAW_R, STRAW_TOP - 0.03, 0)]
straw += [(x, z, 0) for x, z in arc(STRAW_R - 0.012, STRAW_TOP - 0.03, 0.012, 0, math.pi / 2, 3)]
straw += [(STRAW_R - 0.018, STRAW_TOP - 0.018, 0), (0.0, STRAW_TOP - 0.024, 0)]
canudo = revolve('Canudo', straw, [mat_paint], smooth_angle=60)
ring = [(STRAW_R - 0.004, HB + 0.16, 0)]
ring += [(x, z, 0) for x, z in arc(STRAW_R + 0.006, HB + 0.172, 0.012, -math.pi / 2,
                                    math.pi / 2, 6)]
ring += [(STRAW_R - 0.004, HB + 0.184, 0)]
anel = revolve('AnelCanudo', ring, [mat_lid], closed=True, smooth_angle=60)
for obj in (canudo, anel):
    obj.location.x = STRAW_X

# Gravação a laser: a assinatura vertical vira só o alfa de uma textura branca; o material
# multiplica pelo aço escovado. A faixa fica 1 mm fora da parede, desenrolada em comprimento
# de arco, então as letras ficam retas e com a mesma largura em toda a altura.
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
crop[:, :, :3] = 1.0
stamp = bpy.data.images.new('gravacao', x1 - x0, y1 - y0, alpha=True)
stamp.pixels.foreach_set(crop.ravel())
aspect = (x1 - x0) / (y1 - y0)
stamp.scale(TEXTURE_W, round(TEXTURE_W / aspect / 4) * 4)
stamp.file_format = 'PNG'
stamp.alpha_mode = 'STRAIGHT'
LOGO_H = LOGO_W / aspect

mat_stamp = material('gravacao', '#c9cac6', 0.5, metallic=1.0)
nodes = mat_stamp.node_tree.nodes
bsdf = nodes['Principled BSDF']
tex = nodes.new('ShaderNodeTexImage')
tex.image = stamp
tex.interpolation = 'Linear'
mix = nodes.new('ShaderNodeMix')
mix.data_type = 'RGBA'
mix.blend_type = 'MULTIPLY'
mix.inputs['Factor'].default_value = 1.0
mix.inputs['A'].default_value = hex_color('#c9cac6')
mat_stamp.node_tree.links.new(tex.outputs['Color'], mix.inputs['B'])
mat_stamp.node_tree.links.new(mix.outputs['Result'], bsdf.inputs['Base Color'])
mat_stamp.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
if hasattr(mat_stamp, 'surface_render_method'):
    mat_stamp.surface_render_method = 'BLENDED'
else:
    mat_stamp.blend_method = 'BLEND'

NS, NZ = 32, 12
bm = bmesh.new()
uv_layer = bm.loops.layers.uv.new('UVMap')
grid = []
for j in range(NZ + 1):
    row = []
    for i in range(NS + 1):
        s = (i / NS - 0.5) * LOGO_W
        z = LOGO_Z + (j / NZ - 0.5) * LOGO_H
        r = body_radius(z) + 0.001
        theta = s / r
        row.append((bm.verts.new((r * math.sin(theta), -r * math.cos(theta), z)), (i / NS, j / NZ)))
    grid.append(row)
for j in range(NZ):
    for i in range(NS):
        corners = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
        face = bm.faces.new([v for v, _ in corners])
        for loop, (_, uv) in zip(face.loops, corners):
            loop[uv_layer].uv = uv
for face in bm.faces:  # para fora, longe do eixo
    if face.normal.dot(face.calc_center_median().to_2d().to_3d()) < 0:
        face.normal_flip()
mesh = bpy.data.meshes.new('gravacao')
bm.to_mesh(mesh)
bm.free()
decal = bpy.data.objects.new('Gravacao', mesh)
scene.collection.objects.link(decal)
for poly in decal.data.polygons:
    poly.use_smooth = True
decal.data.materials.append(mat_stamp)

parts = [body, tampa, cinta, alca, canudo, anel]
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.update()
for obj in parts:  # o canudo deslocado entra no teste já na posição final
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
CULLED = web_prep.cull_hidden(parts)
print(f'Web: {CULLED} faces escondidas removidas')

# Todas as partes com o mesmo mapa UV antes do join, senão a textura perde a coordenada.
for obj in parts:
    obj.data.uv_layers.new(name='UVMap')
bpy.ops.object.select_all(action='DESELECT')
for obj in parts + [decal]:
    obj.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
copo = bpy.context.active_object
copo.name = 'CopoTermico'
bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
shift = copo.location.copy()
copo.location = (0, 0, 0)
bpy.context.view_layer.update()
# Sombra de contato assada: pousa o objeto no palco.
shadow = lab3d.contact_shadow([copo], -copo.dimensions.z / 2 - 0.001, 1.0, center=(-shift.x, -shift.y))

lab3d.export(OUT_GLB, [copo, shadow])
print(f'GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} B, {len(copo.data.vertices)} vértices, '
      f'{len(copo.data.polygons)} faces, gravação {stamp.size[0]}×{stamp.size[1]})')
