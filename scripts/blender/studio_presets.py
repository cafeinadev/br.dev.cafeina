"""CS11 · Câmeras, horários e chuva sobre a geometria fixa do estúdio.

apply() troca só luz, cor e materiais. Nada do cenário muda de lugar. O sol e a chuva são
objetos próprios, com o prefixo CS11, recriados a cada chamada.
"""

import json
import math
from pathlib import Path
from random import Random

import bpy
import lab3d
from mathutils import Vector
from studio_blockout import camera as new_camera

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / 'creative/3d/cafeina-studio/presets.json'
PREFIX = 'CS11.'
GLASS = 'CS05.Vidro extra claro'
WINDOW = 'CS05.Janela.Vidro'
QUAY = 'CS09.recife.Cais'


def catalog():
    return json.loads(CATALOG.read_text(encoding='utf8'))


def resolve(key, spec, data=None):
    """Devolve posição, alvo, lente e formato. As câmeras do piloto vêm do blueprint."""
    data = data or catalog()
    preset = data['cameras'][key]
    sensor = data['sensorMm']
    assert sensor == spec['sensorHorizontalMm']
    if 'blueprint' in preset:
        base = spec['cameras'][preset['blueprint']]
        angle = base['abertura']
    else:
        base = preset
        angle = math.degrees(2 * math.atan(sensor / (2 * preset['lenteMm'])))
    return {
        'posicao': base['posicao'],
        'alvo': base['alvo'],
        'formato': base['formato'],
        'abertura': angle,
        'foco': preset['foco'],
        'fStop': preset['fStop'],
    }


def camera(key, spec, data=None):
    props = resolve(key, spec, data)
    cam = new_camera(key, props, spec['sensorHorizontalMm'])
    axis = (Vector(props['alvo']) - Vector(props['posicao'])).normalized()
    # O plano de foco é perpendicular ao eixo da lente, não uma esfera em volta dela.
    distance = (Vector(props['foco']) - Vector(props['posicao'])).dot(axis)
    assert distance > 0, key
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = distance
    cam.data.dof.aperture_fstop = props['fStop']
    return cam


def _shader(name):
    return bpy.data.materials[name].node_tree.nodes['Principled BSDF'].inputs


def clear():
    """Remove sol, chuva e vidro molhado. Devolve o vidro e o cais originais."""
    for name, original in ((WINDOW, GLASS), (QUAY, 'CS05.Concreto aparente')):
        if name in bpy.data.objects:
            bpy.data.objects[name].data.materials[0] = bpy.data.materials[original]
    tree = bpy.data.materials[GLASS].node_tree
    for node in [n for n in tree.nodes if n.name.startswith(PREFIX)]:
        tree.nodes.remove(node)
    tree.links.new(
        tree.nodes['Principled BSDF'].outputs[0], tree.nodes['Material Output'].inputs['Surface']
    )
    for pool in (
        bpy.data.objects,
        bpy.data.lights,
        bpy.data.meshes,
        bpy.data.materials,
        # As animações sobrevivem aos donos e se acumulariam a cada troca.
        bpy.data.actions,
    ):
        for item in [i for i in pool if i.name.startswith(PREFIX)]:
            pool.remove(item, do_unlink=True)
    for world in [w for w in bpy.data.worlds if w.name.startswith(PREFIX)]:
        bpy.data.worlds.remove(world, do_unlink=True)
    if 'CS05.Ceu' in bpy.data.objects:
        bpy.data.objects['CS05.Ceu'].visible_shadow = True


def _sun_through_glass():
    """Sem isto, o vidro refrativo projeta sombra opaca e o sol não entra no estúdio."""
    tree = bpy.data.materials[GLASS].node_tree
    path, clear_, mix = (
        tree.nodes.new(kind)
        for kind in ('ShaderNodeLightPath', 'ShaderNodeBsdfTransparent', 'ShaderNodeMixShader')
    )
    for node, name in ((path, 'Raio'), (clear_, 'Passa'), (mix, 'Sombra')):
        node.name = PREFIX + name
    tree.links.new(path.outputs['Is Shadow Ray'], mix.inputs[0])
    tree.links.new(tree.nodes['Principled BSDF'].outputs[0], mix.inputs[1])
    tree.links.new(clear_.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], tree.nodes['Material Output'].inputs['Surface'])


def apply(scenes, profile, hour, rain=None, data=None):
    """Aplica um horário a todas as cenas. Sempre parte de valores absolutos."""
    data = data or catalog()
    light = data['horarios'][hour]
    wet = data['chuva'] if rain else None
    if rain and rain not in wet['modos']:
        raise ValueError(rain)
    clear()
    fixed = light.get('perfil') is not None
    if fixed:
        values = {
            'exposicao': profile['exposure'],
            'ceu': profile['sky'],
            'emissao': profile['emission'],
            'interior': 1,
            'areas': {},
            'sol': None,
            'mundo': None,
        }
    else:
        values = light
    for panel in profile['areas']:
        lamp = bpy.data.objects['CS08.' + panel['name']].data
        own = values['areas'].get(panel['name'])
        lamp.energy = own['potencia'] if own else panel['power'] * values['interior']
        lamp.color = lab3d.hex_color(own['cor'] if own else panel['color'])[:3]
        if wet and panel['name'] in ('Janela', 'Copa'):
            lamp.energy *= wet['janela']
    for name, key in (
        ('CS05.Horizonte', 'sky'),
        ('CS05.Difusor', 'strip'),
        ('CS07.panorama', 'screens'),
        ('CS08.Ponte', 'bridge'),
    ):
        _shader(name)['Emission Strength'].default_value = values['emissao'][key]
    for name, tone in light['materiais'].items():
        inputs = _shader(name)
        if 'cor' in tone:
            inputs['Base Color'].default_value = lab3d.hex_color(tone['cor'])
        inputs['Emission Color'].default_value = lab3d.hex_color(tone['emissao'])
        inputs['Emission Strength'].default_value = tone['forca']
    for mat in bpy.data.materials:
        if mat.name.startswith('CS05.Copa.'):
            _shader(mat.name)['Emission Strength'].default_value = light['copas']
    nodes = bpy.data.materials['CS05.Horizonte'].node_tree.nodes
    ramp = next(n for n in nodes if n.type == 'VALTORGB').color_ramp
    gray = wet['ceuCinza'] if wet else None
    for stop, tone in zip(ramp.elements, values['ceu'], strict=True):
        if gray:
            # O cinza acompanha a claridade do horário: a noite não recebe céu de dia.
            level = max(lab3d.hex_color(tone)[:3]) / max(lab3d.hex_color(gray['cor'])[:3])
            base = lab3d.hex_color(tone)
            over = [min(1, c * level) for c in lab3d.hex_color(gray['cor'])[:3]] + [1]
            stop.color = [a + (b - a) * gray['mistura'] for a, b in zip(base, over)]
        else:
            stop.color = lab3d.hex_color(tone)
    if gray:
        _shader('CS05.Horizonte')['Emission Strength'].default_value *= gray['forca']
    _shader('CS05.Água')['Roughness'].default_value = wet['aguaRugosidade'] if wet else 0.045
    world = None
    if values['mundo']:
        world = bpy.data.worlds.new(PREFIX + 'Mundo')
        background = world.node_tree.nodes['Background'].inputs
        background['Color'].default_value = lab3d.hex_color(values['mundo']['cor'])
        background['Strength'].default_value = values['mundo']['forca']
    for scene in scenes:
        scene.world = world
        scene.view_settings.view_transform = data['cor']['view']
        scene.view_settings.look = data['cor']['look']
        scene.view_settings.exposure = values['exposicao']
    sun = values['sol']
    if sun and not (wet and not wet['sol']):
        lamp = bpy.data.lights.new(PREFIX + 'Sol', 'SUN')
        lamp.energy = sun['forca'] * (wet['sol'] if wet else 1)
        lamp.color = lab3d.hex_color(sun['cor'])[:3]
        lamp.angle = math.radians(sun['anguloGraus'])
        obj = bpy.data.objects.new(PREFIX + 'Sol', lamp)
        obj.location = (-6, 8, 12)
        obj.rotation_euler = Vector(sun['para']).to_track_quat('Z', 'Y').to_euler()
        scenes[0].collection.objects.link(obj)
        for scene in scenes[1:]:
            scene.collection.objects.link(obj)
        # O céu é uma parede a 48 m. Ela não pode fazer sombra no sol baixo.
        bpy.data.objects['CS05.Ceu'].visible_shadow = False
        _sun_through_glass()
    if wet:
        _rain(scenes, wet, hour, rain == 'animada')
    bpy.context.view_layer.update()


def _curves(block):
    action = block.animation_data.action
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                yield from bag.fcurves


def _rain(scenes, wet, hour, moving):
    rng = Random(292)
    fall = wet['velocidadeMs']
    areas = [(b - a) * (d - c) for a, b, c, d in wet['regioes']]
    vertices, faces = [], []
    for _ in range(wet['riscos']):
        x0, x1, y0, y1 = rng.choices(wet['regioes'], areas)[0]
        x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
        z, size = rng.uniform(-2, fall - 2), rng.uniform(*wet['comprimentoM'])
        # O campo se repete a cada `fall` metros, então um segundo de queda fecha o ciclo.
        for level in (z, z + fall):
            start = len(vertices)
            for end in (0, size):
                for i in range(3):
                    a = math.tau * i / 3
                    r = wet['raioM']
                    vertices.append(
                        (x + r * math.cos(a) + 0.05 * end, y + r * math.sin(a), level + end)
                    )
            faces += [
                (start + i, start + (i + 1) % 3, start + 3 + (i + 1) % 3, start + 3 + i)
                for i in range(3)
            ]
    mesh = bpy.data.meshes.new(PREFIX + 'Chuva')
    mesh.from_pydata(vertices, [], faces)
    mat = bpy.data.materials.new(PREFIX + 'Chuva')
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    mix = tree.nodes.new('ShaderNodeMixShader')
    mix.inputs[0].default_value = 0.42
    glow = tree.nodes.new('ShaderNodeEmission')
    glow.inputs['Color'].default_value = lab3d.hex_color('#d5e2f0')
    glow.inputs['Strength'].default_value = wet['brilho'][hour]
    tree.links.new(tree.nodes.new('ShaderNodeBsdfTransparent').outputs[0], mix.inputs[1])
    tree.links.new(glow.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], out.inputs['Surface'])
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(PREFIX + 'Chuva', mesh)
    # O brilho só desenha os riscos. Ele não ilumina o estúdio.
    obj.visible_diffuse = obj.visible_shadow = False
    for scene in scenes:
        scene.collection.objects.link(obj)
    glass = _wet_glass()
    bpy.data.objects[WINDOW].data.materials[0] = glass
    if QUAY in bpy.data.objects:
        quay = bpy.data.materials['CS05.Concreto aparente'].copy()
        quay.name = PREFIX + 'Cais molhado'
        quay.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = wet[
            'caisRugosidade'
        ]
        bpy.data.objects[QUAY].data.materials[0] = quay
    if not moving:
        return
    # A timeline pertence à produção. O ciclo de um segundo se ajusta à taxa de quadros dela.
    main = scenes[0]
    fps = main.render.fps / main.render.fps_base
    runs = glass.node_tree.nodes[PREFIX + 'Escorre'].inputs['Location']
    for frame, drop, slide in ((1, 0, 0), (1 + fps, -fall, 0.06)):
        obj.location.z = drop
        obj.keyframe_insert('location', index=2, frame=frame)
        runs.default_value[1] = slide
        runs.keyframe_insert('default_value', index=1, frame=frame)
    for block, kind in ((obj, 'CYCLES'), (glass.node_tree, None)):
        for curve in _curves(block):
            for point in curve.keyframe_points:
                point.interpolation = 'LINEAR'
            if kind:
                curve.modifiers.new(kind)
            else:
                curve.extrapolation = 'LINEAR'
    main.frame_set(main.frame_current, subframe=main.frame_subframe)


def _wet_glass():
    """Gotas e filetes em relevo na face externa. A refração e o reflexo saem do próprio vidro."""
    mat = bpy.data.materials[GLASS].copy()
    mat.name = PREFIX + 'Vidro molhado'
    tree = mat.node_tree
    new, link = tree.nodes.new, tree.links.new

    def math_node(op, a, b):
        node = new('ShaderNodeMath')
        node.operation = op
        node.use_clamp = op == 'MULTIPLY'
        for socket, value in zip(node.inputs, (a, b)):
            if isinstance(value, (int, float)):
                socket.default_value = value
            else:
                link(value, socket)
        return node.outputs[0]

    xyz = new('ShaderNodeSeparateXYZ')
    link(new('ShaderNodeNewGeometry').outputs['Position'], xyz.inputs[0])
    plane = new('ShaderNodeCombineXYZ')
    link(xyz.outputs['Y'], plane.inputs[0])
    link(xyz.outputs['Z'], plane.inputs[1])

    def blobs(vector, scale, smallest, spread, edge):
        cells = new('ShaderNodeTexVoronoi')
        cells.voronoi_dimensions = '2D'
        cells.inputs['Scale'].default_value = scale
        link(vector, cells.inputs['Vector'])
        rnd = new('ShaderNodeSeparateColor')
        link(cells.outputs['Color'], rnd.inputs[0])
        radius = math_node('MULTIPLY', math_node('SUBTRACT', rnd.outputs[0], smallest), spread)
        inside = math_node('SUBTRACT', radius, cells.outputs['Distance'])
        return math_node('MULTIPLY', inside, 1 / edge)

    # Filetes: células esticadas na vertical, tortas por um ruído de baixa frequência.
    bend = new('ShaderNodeTexNoise')
    bend.inputs['Scale'].default_value = 2.3
    link(plane.outputs[0], bend.inputs['Vector'])
    shift = new('ShaderNodeVectorMath')
    shift.operation = 'MULTIPLY_ADD'
    shift.inputs[1].default_value = (0.16, 0, 0)
    link(bend.outputs['Color'], shift.inputs[0])
    link(plane.outputs[0], shift.inputs[2])
    runs = new('ShaderNodeMapping')
    runs.name = PREFIX + 'Escorre'
    runs.inputs['Scale'].default_value = (11, 0.75, 1)
    link(shift.outputs[0], runs.inputs['Vector'])
    height = math_node(
        'MAXIMUM',
        blobs(plane.outputs[0], 42, 0.35, 0.8, 0.3),
        math_node(
            'MAXIMUM',
            blobs(plane.outputs[0], 17, 0.55, 0.7, 0.25),
            blobs(runs.outputs[0], 1, 0.45, 0.35, 0.12),
        ),
    )
    # Só a face de fora (X negativo) recebe água.
    outside = math_node('LESS_THAN', xyz.outputs['X'], 0)
    bump = new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 1
    bump.inputs['Distance'].default_value = 0.006
    link(math_node('MULTIPLY', height, outside), bump.inputs['Height'])
    link(bump.outputs[0], tree.nodes['Principled BSDF'].inputs['Normal'])
    return mat
