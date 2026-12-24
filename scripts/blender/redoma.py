"""
Do grão ao raio (/lab/vfx/#ray-cafe): a redoma de vidro e as quatro formas do café líquido.

Duas saídas, da mesma cena:
- redoma.glb: base torneada com poça, filete, quatro pinos (um por forma) e o vidro;
- cafe-formas.sdf: grão, cafeteira, xícara e raio modelados aqui e medidos num campo de distância
  com sinal de 80 × 80 × 80 pontos por forma. O navegador não recebe a malha dessas peças: o
  shader marcha pelo campo, e é isso que deixa uma forma escorrer para dentro da outra.

As medidas ficam em creative/3d/blueprint.json, bloco "redoma". O raio nunca divide a cena com o
logo: ele é a última forma, sozinho.

Uso (chamado por npm run model:build):
  python scripts/blender/redoma.py <saida.glb> <saida.sdf> [<poster.png>]
"""
import gzip
import math
import os
import struct
import sys

import bpy  # noqa: I001 (o módulo bpy registra bmesh e mathutils)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab3d as L  # noqa: E402

argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else sys.argv[1:]
OUT_GLB, OUT_SDF = (os.path.abspath(p) for p in argv[:2])
OUT_POSTER = os.path.abspath(argv[2]) if len(argv) > 2 else None
DRAFT = bool(os.environ.get('RASCUNHO'))
B = L.blueprint('redoma')
FIELD = B['campo']

bpy.ops.wm.read_factory_settings(use_empty=True)
CLAY = L.material('cafe', '#240e06', 0.09, coat=0.6)


# ── Formas do líquido ───────────────────────────────────────────────────────────────────────
# Todas cabem em ±0,8 no campo de ±1: a sobra é das gotas e da ondulação do shader.


def bean():
    """Grão: elipsoide com a face plana virada para a câmera e o sulco em S."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=7, radius=1)
    obj = bpy.context.active_object
    for v in obj.data.vertices:
        x, y, z = v.co
        front = max(0.0, -y)
        y = y * (0.5 if y > 0 else 0.34)
        x, z = x * 0.54, z * 0.78
        curve = 0.085 * math.sin(z / 0.78 * math.pi)
        cut = math.exp(-(((x - curve) / 0.09) ** 2)) * min(1.0, front * 3)
        v.co = (x, y + 0.2 * cut, z)
    L.finish(obj, CLAY, angle=80)
    # Deitado de leve: a silhueta inclinada se lê melhor que a vertical.
    obj.rotation_euler = (0, math.radians(24), 0)
    return [obj]


def moka():
    """Cafeteira italiana: caldeira e jarra oitavadas, cintura, tampa, bico e alça."""
    turn = (0, 0, math.pi / 8)
    parts = [
        L.cyl(0.47, 0.58, (0, 0, -0.5), CLAY, rot=turn, verts=8, top=0.36, bevel=0.015),
        L.cyl(0.4, 0.12, (0, 0, -0.17), CLAY, verts=48, bevel=0.02),
        L.cyl(0.33, 0.6, (0, 0, 0.16), CLAY, rot=turn, verts=8, top=0.46, bevel=0.015),
        L.cyl(0.47, 0.16, (0, 0, 0.53), CLAY, rot=turn, verts=8, top=0.12, bevel=0.015),
        L.ball(0.09, (0, 0, 0.68), CLAY),
        # Bico: cunha que sai da jarra para a esquerda.
        L.cyl(0.05, 0.34, (-0.43, 0, 0.32), CLAY, rot=(0, math.radians(-24), 0), verts=24, top=0.17),
        L.tube([(0.36, 0, 0.42), (0.62, 0, 0.46), (0.74, 0, 0.34), (0.7, 0, -0.02), (0.66, 0, -0.2)],
               [0.075, 0.08, 0.085, 0.08, 0.07], CLAY),
    ]
    return parts


def cup():
    """Xícara de espresso cheia, com pires e alça."""
    bowl = L.lathe([(0, -0.44), (0.24, -0.44), (0.29, -0.38), (0.44, -0.14), (0.53, 0.2), (0.55, 0.42),
                    (0.5, 0.45), (0.46, 0.4), (0.44, 0.24), (0, 0.24)], CLAY, steps=96, angle=60)
    saucer = L.lathe([(0, -0.6), (0.34, -0.6), (0.72, -0.46), (0.78, -0.42), (0.75, -0.37), (0.4, -0.47),
                      (0, -0.48)], CLAY, steps=96, angle=60)
    handle = L.tube([(0.46, 0, 0.28), (0.68, 0, 0.32), (0.8, 0, 0.14), (0.68, 0, -0.08), (0.42, 0, -0.12)],
                    0.055, CLAY)
    return [bowl, saucer, handle]


def bolt():
    """Raio oficial (raio.svg), extrudado e chanfrado."""
    before = set(bpy.data.objects)
    bpy.ops.import_curve.svg(filepath=os.path.join(L.ROOT, 'public/brand/logos/raio.svg'))
    curve = next(o for o in bpy.data.objects if o not in before)
    points = []
    spline = curve.data.splines[0]
    for i, p in enumerate(spline.bezier_points):
        q = spline.bezier_points[(i + 1) % len(spline.bezier_points)]
        for k in range(6):
            t = k / 6
            co = ((1 - t) ** 3 * p.co + 3 * (1 - t) ** 2 * t * p.handle_right
                  + 3 * (1 - t) * t * t * q.handle_left + t**3 * q.co)
            points.append((co.x, co.y))
    bpy.data.objects.remove(curve)
    lo = [min(p[a] for p in points) for a in (0, 1)]
    hi = [max(p[a] for p in points) for a in (0, 1)]
    scale = 1.6 / (hi[1] - lo[1])
    outline = [((x - (lo[0] + hi[0]) / 2) * scale, (y - (lo[1] + hi[1]) / 2) * scale) for x, y in points]
    clean = [p for i, p in enumerate(outline) if math.dist(p, outline[i - 1]) > 0.004]
    obj = L.extrude(clean, 0.3, CLAY, bevel=0.03, segments=3)
    obj.data.transform(obj.matrix_world.Rotation(math.pi / 2, 4, 'X'))
    obj.data.transform(obj.matrix_world.Translation((0, 0.15, 0)))
    return [obj]


SHAPES = {'grao': bean, 'cafeteira': moka, 'xicara': cup, 'raio': bolt}


def solid(name):
    """Junta as peças e refaz a malha por voxels: uma só casca fechada, sem faces internas."""
    obj = L.join(SHAPES[name](), f'forma-{name}')
    mod = obj.modifiers.new('casca', 'REMESH')
    mod.mode, mod.voxel_size, mod.use_smooth_shade = 'VOXEL', 0.011, True
    L.select_only(obj)
    bpy.ops.object.modifier_apply(modifier=mod.name)
    lo, hi = L.bounds(obj)
    print(f'{name}: {len(obj.data.polygons)} faces, {tuple(round(v, 2) for v in (*lo, *hi))}')
    return obj


def distance_field(obj):
    """Distância com sinal nos pontos da grade, eixos do Three.js (x, y para cima, z para a câmera)."""
    n, half = FIELD['voxels'], FIELD['metade']
    mesh = obj.data
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [p.vertices for p in mesh.polygons])
    axis = [(-1 + 2 * i / (n - 1)) * half for i in range(n)]
    out = np.empty((n, n, n), np.float32)
    up = Vector((0, 0, 1))
    for iy, y in enumerate(axis):
        for iz, z in enumerate(axis):
            # Um raio por coluna: a ordem dos cruzamentos diz quem está dentro.
            crossings = []
            start = Vector((0, 0, 0))
            for ix, x in enumerate(axis):
                p = Vector((x, -z, y))
                near, normal, _, dist = tree.find_nearest(p)
                inside = (p - near).dot(normal) < 0
                if dist > 0.02 and inside:
                    # Longe da casca, a normal da face mais próxima pode enganar numa quina: confirma.
                    crossings.clear()
                    start = p.copy()
                    while True:
                        hit = tree.ray_cast(start, up)[0]
                        if hit is None:
                            break
                        crossings.append(hit)
                        start = hit + up * 1e-5
                    inside = len(crossings) % 2 == 1
                out[iz, iy, ix] = -dist if inside else dist
    return soften(out)


def soften(field, sigma=0.85):
    """
    Desfoque de menos de um voxel: arredonda os vincos que a grade não alcança, que no brilho do
    café apareceriam como uma costura.
    """
    x = np.arange(-3, 4)
    kernel = np.exp(-(x**2) / (2 * sigma**2))
    kernel /= kernel.sum()
    for axis in range(3):
        padded = np.pad(field, [(3, 3) if a == axis else (0, 0) for a in range(3)], mode='reflect',
                        reflect_type='odd')
        field = np.apply_along_axis(lambda line: np.convolve(line, kernel, 'valid'), axis, padded)
    return field


def pack(fields):
    """
    CSDF: cabeçalho (magia, lado, canais, passo) e, por forma, o resíduo de um preditor 3D de
    Lorenzo em zigue-zague, com os bytes baixos e altos separados. O gzip leva a quase nada o que
    é liso, e a distância guarda precisão bastante para a normal não sair em degraus.
    """
    n, step = FIELD['voxels'], FIELD['passo']
    chunks = [struct.pack('<4sHHf', b'CSDF', n, len(fields), step)]
    for field in fields:
        q = np.round(field / step).astype(np.int32)
        for a in range(3):
            q = np.diff(q, axis=a, prepend=0)
        z = np.where(q >= 0, q * 2, -q * 2 - 1).astype(np.uint32)
        assert z.max() < 65536, 'resíduo fora de 16 bits'
        chunks += [(z & 255).astype(np.uint8).tobytes(), (z >> 8).astype(np.uint8).tobytes()]
    data = b''.join(chunks)
    with open(OUT_SDF, 'wb') as file, gzip.GzipFile('', 'wb', 9, file, mtime=0) as packed:
        packed.write(data)
    print(f'SDF: {OUT_SDF} ({os.path.getsize(OUT_SDF)} B, {len(data)} B abertos)')


solids = {name: solid(name) for name in B['formas']}
pack([distance_field(solids[name]) for name in B['formas']])

# ── Redoma ──────────────────────────────────────────────────────────────────────────────────
R, H, POOL, GLASS = B['raioBase'], B['alturaBase'], B['raioPoca'], B['raioVidro']
BASE = L.material('base', '#1a1b18', 0.45)
RING = L.material('filete', '#fdda0d', 0.35)
COFFEE = L.material('poca', '#140803', 0.04, specular=0.3)
SHELL = L.material('vidro', '#ffffff', 0.03, alpha=0.1)

# Base torneada: pé, garganta, corpo com o canal do vidro e a cuba rasa da poça (z = 0).
base = L.lathe(
    [(0, -H), (R * 0.93, -H), (R * 0.95, -H + 0.02), (R * 0.95, -H + 0.07), (R * 0.9, -H + 0.1),
     (R * 0.9, -H + 0.13), (R - 0.01, -H + 0.17), (R, -H + 0.19), (R, 0.02), (R - 0.02, 0.05),
     (R - 0.04, 0.06), (GLASS + 0.05, 0.06), (GLASS + 0.04, 0.05), (GLASS + 0.04, 0.02),
     (GLASS - 0.04, 0.02), (GLASS - 0.04, 0.05), (GLASS - 0.05, 0.06), (POOL + 0.06, 0.06),
     (POOL + 0.02, 0.045), (POOL, 0.0), (POOL - 0.04, -0.05), (0, -0.06)],
    BASE, steps=160, angle=28)
base.name = base.data.name = 'base'
ring = L.ring(R * 0.905, 0.018, (0, 0, -H + 0.115), RING, segments=160, sides=10)
ring.name = ring.data.name = 'filete'
pool = L.cyl(POOL + 0.012, 0.004, (0, 0, 0.004), COFFEE, verts=128)
pool.name = pool.data.name = 'poca'

# Quatro pinos na borda, na frente: cada um acende quando a forma dele está na redoma.
pins = []
for i, name in enumerate(B['formas']):
    a = math.radians(-90 + B['camera']['giro'] + (i - 1.5) * 11)
    spot = (math.cos(a) * (R - 0.1), math.sin(a) * (R - 0.1), 0.066)
    pin = L.cyl(0.034, 0.024, spot, L.material(f'pino-{name}', '#5c5a4c', 0.35), verts=32, bevel=0.007)
    pin.name = pin.data.name = f'pino-{name}'
    pins.append(pin)

# Vidro: parede reta, ombro redondo e puxador.
top = B['alturaVidro']
shoulder = [(math.cos(t) * GLASS, top - GLASS * 0.86 + math.sin(t) * GLASS * 0.86)
            for t in np.linspace(0, math.pi / 2, 28)]
glass = L.lathe([(GLASS, 0.03), *shoulder[:-1], (0, top)], SHELL, steps=128, angle=80)
knob = L.lathe([(0, top - 0.01), (0.06, top), (0.05, top + 0.04), (0.1, top + 0.09), (0.125, top + 0.15),
                (0.1, top + 0.21), (0.05, top + 0.245), (0, top + 0.25)], SHELL, steps=48, angle=80)
dome = L.join([glass, knob], 'vidro')

for obj in solids.values():
    obj.hide_render = True
dome.hide_render = True
L.unwrap([base])
occlusion = L.bake([base], 'ao-base', 512, samples=64 if DRAFT else 256, distance=0.4)
L.add_occlusion([base], occlusion)
shadow = L.contact_shadow([base], -H, R * 1.7, distance=0.7)
L.export(OUT_GLB, [base, ring, pool, *pins, dome, shadow])

if OUT_POSTER:
    # Mesma câmera e mesma luz da cena ao vivo, com o grão e as três gotas soltas.
    C, light = B['camera'], B['luz']
    hero = solids[B['formas'][0]]
    hero.hide_render = dome.hide_render = False
    # No navegador a sombra de contato é preta, sem brilho.
    shadow.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
    center = Vector((0, 0, FIELD['centro']))
    hero.location = center
    for x, y, z, r in B['gotas']:
        L.ball(r, center + L.three(x, y, z), CLAY, subdivisions=5)
    amber = CLAY.node_tree.nodes['Principled BSDF']
    amber.inputs['Subsurface Weight'].default_value = 0.12
    amber.inputs['Subsurface Radius'].default_value = (0.3, 0.09, 0.02)
    glow = pins[0].data.materials[0].node_tree.nodes['Principled BSDF']
    glow.inputs['Emission Color'].default_value = L.hex_color('#fdda0d')
    glow.inputs['Emission Strength'].default_value = 1.6
    # Vidro fino de verdade no Cycles; no glTF ele é só um alfa baixo com reflexo.
    tree = SHELL.node_tree
    out = tree.nodes['Material Output']
    mix, clear, gloss, fresnel = (tree.nodes.new(f'ShaderNode{k}') for k in (
        'MixShader', 'BsdfTransparent', 'BsdfAnisotropic', 'Fresnel'))
    gloss.inputs['Roughness'].default_value = 0.03
    fresnel.inputs['IOR'].default_value = 1.35
    tree.links.new(fresnel.outputs[0], mix.inputs[0])
    tree.links.new(clear.outputs[0], mix.inputs[1])
    tree.links.new(gloss.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], out.inputs['Surface'])
    L.studio_light(0.95, [('principal', light['posicao'], (0, 1, 0), light['forca'], light['cor'])])
    az, el = math.radians(C['giro']), math.radians(C['inclinacao'])
    d = C['distancia']
    eye = L.three(math.sin(az) * math.cos(el) * d, C['alvo'] + math.sin(el) * d, math.cos(az) * math.cos(el) * d)
    L.camera(eye, (0, 0, C['alvo']), C['abertura'])
    bpy.context.scene.render.film_transparent = True
    L.render(OUT_POSTER, 24 if DRAFT else 128)
