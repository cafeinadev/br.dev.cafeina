"""CS07 · cinemática analítica do braço, persistida em drivers nativos do Blender."""

from math import radians

import bpy

# Distâncias entre ombro, cotovelo, centro do punho e ponta dos mordentes.
SHOULDER, UPPER, FOREARM, TOOL = 0.37, 0.70, 1.17, 0.50
LIMITS = [
    ('Z', -120, 120),
    ('Y', -148, 5),
    ('Y', 12, 155),
    ('Y', -105, 105),
    ('X', -55, 55),
    ('Z', -175, 175),
]
AXES = 'XYZ'
CTRL = 'CS07.controle'
PREFIX = 'CS07.eixo.'


def drive(obj, path, expression, inputs, index=-1):
    """Usa só expressões simples, sem instalar handlers ou habilitar execução de scripts."""
    driver = obj.driver_add(path, index).driver
    driver.type = 'SCRIPTED'
    for name, (source, data) in inputs.items():
        var = driver.variables.new()
        var.name = name
        var.type = 'SINGLE_PROP'
        target = var.targets[0]
        target.id = source
        target.data_path = data
    driver.expression = expression


def controls(add, spec):
    x, y = spec['braco']['base']
    h = spec['pecas']['robotica']['dimensoes'][2]
    root = add('origem', None, (x, y, h))
    ctrl = add('controle', None, (0, 0, 0), root)
    ctrl.empty_display_type = 'CIRCLE'
    ctrl.empty_display_size = 0.14
    ctrl.show_in_front = True
    ctrl.rotation_mode = 'YXZ'
    ctrl['abertura_mm'] = 146.0
    ctrl.id_properties_ui('abertura_mm').update(min=0, max=160, description='Vão entre sapatas')
    ctrl.lock_scale = (True, True, True)

    # O deslocamento lateral do punho determina a correção do azimute. Com o
    # azimute resolvido, o ombro e o cotovelo formam um triângulo num plano.
    values = {
        name: (ctrl, f'{path}[{i}]')
        for path, names in [('location', 'xyz'), ('rotation_euler', 'bpt')]
        for i, name in enumerate(names)
    }
    ik = add('cinematica', None, (0, 0, 0), root)
    ik.hide_select = True

    def variable(key, expr, args):
        ik[key] = 0.0
        path = f'["{key}"]'
        drive(ik, path, expr, {a: values[a] for a in args})
        values[key] = (ik, path)

    variable('r', 'max(0.0001,sqrt(x*x+y*y))', 'xy')
    variable('d', f'{TOOL}*sin(b)', 'b')
    variable('a', 'atan2(y,x)-asin(max(-1,min(1,d/r)))', 'xydr')
    variable('u', f'sqrt(max(0,r*r-d*d))+{TOOL}*sin(p)*cos(b)', 'rdpb')
    variable('v', f'z-{SHOULDER}+{TOOL}*cos(p)*cos(b)', 'zpb')
    variable(
        'e', f'acos(max(-1,min(1,(u*u+v*v-{UPPER**2 + FOREARM**2})/{2 * UPPER * FOREARM})))', 'uv'
    )
    variable('s', f'-atan2(v,u)-atan2({FOREARM}*sin(e),{UPPER}+{FOREARM}*cos(e))', 'vue')

    # Y e X do punho compartilham o centro. O último pivô gira sobre o eixo da pinça.
    offsets = [
        (0, 0, 0.14),
        (0, 0, SHOULDER - 0.14),
        (UPPER, 0, 0),
        (FOREARM, 0, 0),
        (0, 0, 0),
        (0, 0, -0.165),
    ]
    angles = [('a', 'a'), ('s', 's'), ('e', 'e'), ('p-e-s', 'pes'), ('b', 'b'), ('t', 't')]
    parent, joints = root, []
    for i, ((axis, lo, hi), position, (expr, args)) in enumerate(zip(LIMITS, offsets, angles), 1):
        joint = add(f'eixo.{i}', None, position, parent)
        joint.hide_select = True
        joint['limites_graus'] = [lo, hi]
        joint['eixo'] = axis
        drive(joint, 'rotation_euler', expr, {a: values[a] for a in args}, AXES.index(axis))
        limit = joint.constraints.new('LIMIT_ROTATION')
        limit.owner_space = 'LOCAL'
        for c in 'xyz':
            setattr(limit, 'use_limit_' + c, True)
            setattr(limit, 'min_' + c, radians(lo) if c == axis.lower() else 0.0)
            setattr(limit, 'max_' + c, radians(hi) if c == axis.lower() else 0.0)
        joints.append(joint)
        parent = joint
    tcp = add('ponta', None, (0, 0, 0.165 - TOOL), parent)
    tcp.hide_select = True
    return root, joints, tcp, ctrl


def poses(spec):
    arm = spec['braco']
    x, y = [a - b for a, b in zip(arm['peca'], arm['base'])]
    # XYZ da ponta relativos à base, inclinações X e Y e giro da pinça em graus, vão em mm.
    return {
        'repouso': (0.80, 0.22, 0.545, 7, 5, -22, 136),
        'aproximacao': (x, y, 0.475, 0, 0, 0, 146),
        'inspecao': (x, y, 0.395, 0, 0, 0, 146),
        'descida': (x, y, 0.291, 0, 0, 0, 146),
        'contato': (x, y, 0.291, 0, 0, 0, 110),
    }


def position(settings):
    ctrl = bpy.data.objects[CTRL]
    ctrl.location = settings[:3]
    ctrl.rotation_euler = [radians(angle) for angle in settings[3:6]]
    ctrl['abertura_mm'] = settings[-1]
    ctrl.update_tag()
    bpy.context.view_layer.update()


def cable_point(point, anchor):
    for i, axis in enumerate(AXES):
        driver = point.driver_add('co', i).driver
        driver.type = 'AVERAGE'
        var = driver.variables.new()
        var.type = 'TRANSFORMS'
        target = var.targets[0]
        target.id = anchor
        target.transform_type = 'LOC_' + axis
        target.transform_space = 'WORLD_SPACE'
