"""CS10. Personagens de bancada para o piloto. Medidas locais em milímetros."""

import json
from math import radians
from pathlib import Path

import bpy
import lab3d as L
from studio_volume import _ball, _box, _rod

CATALOG = json.loads(
    (Path(L.ROOT) / "creative/3d/cafeina-studio/cs10/catalogo.json").read_text()
)
IDS = CATALOG["personagens"]
POSES = CATALOG["poses"]
PREFIX = "CS10."


def material(name, color, rough, **kwargs):
    key = PREFIX + name
    return bpy.data.materials.get(key) or L.material(key, color, rough, **kwargs)


def attach(parent, name, obj):
    obj.name = parent.name + "." + name
    obj.parent = parent
    return obj


def control(parent, name, xyz=(0, 0, 0)):
    obj = L.new_object(PREFIX + name, None)
    obj.location = xyz
    obj.empty_display_size = 8
    obj.parent = parent
    return obj


def build_robot(root):
    clay = material("Barro", "c9643f", 0.4, coat=0.25)
    black = material("Grafite", "201e1d", 0.48)
    steel = material("Aço", "e3dacf", 0.22, metallic=0.93)
    visor = material("Tela", "0c0b0b", 0.17, coat=0.5)
    pixels = material("Pixel", "ffb27a", 0.4, emission="ff9950", strength=3)
    glass = material("Vidro", "ffffff", 0.06)
    shader = glass.node_tree.nodes["Principled BSDF"]
    shader.inputs["Transmission Weight"].default_value = 1
    shader.inputs["IOR"].default_value = 1.47

    for i, x in enumerate((-60, -23, 23, 60)):
        attach(root, f"pe{i}", _box("pe", (x, 0, 18), (24, 62, 36), clay, 4))
    for z in (48, 167):
        attach(root, f"base{z}", _box("base", (0, 0, z), (162, 96, 24), clay, 5))
    for side in (-1, 1):
        attach(
            root,
            f"coluna{side}",
            _box("coluna", (64 * side, 0, 107.5), (34, 96, 95), clay, 4),
        )
    attach(
        root,
        "fundo",
        _box(
            "fundo",
            (0, 41, 107.5),
            (94, 14, 95),
            material("Creme", "edd8af", 0.55, emission="ffdfb8", strength=0.55),
            3,
        ),
    )
    tank = control(root, "barista.reservatorio", (0, -9, 60))
    attach(
        tank,
        "vidro",
        L.lathe([(39, 0), (42, 0), (42, 95), (39, 95), (39, 0)], glass, 96),
    )
    for z in (4, 91):
        attach(tank, f"aro{z}", L.ring(41, 3.5, (0, 0, z), steel))
    level = attach(
        tank,
        "nivel",
        L.lathe(
            [(0, 0), (38, 0), (38, 85), (37, 84), (0, 84)],
            material("Café", "552615", 0.15),
            96,
        ),
    )
    level.location.z = 5
    level.scale.z = 0.7

    attach(root, "pescoco", _rod("pescoco", (0, 0, 179), (0, 0, 190), 28, black))
    head = control(root, "barista.cabeca", (0, 0, 190))
    attach(head, "casco", _box("casco", (0, 0, 55), (204, 112, 110), clay, 11))
    for sign in (-1, 1):
        attach(
            head,
            f"orelha{sign}",
            _box("orelha", (109 * sign, 0, 55), (17, 50, 40), clay, 5),
        )
    attach(head, "visor", _box("visor", (0, -56, 55), (174, 7, 84), visor, 3))
    eyes = control(head, "barista.olhos", (0, -60, 61))
    for side in (-1, 1):
        for i in range(-2, 3):
            attach(
                eyes,
                f"pixel{side}.{i}",
                _box(
                    "pixel",
                    (side * 37 + i * 6, 0, -2.6 * abs(i)),
                    (5, 1, 6),
                    pixels,
                    0.4,
                ),
            )
    mouth = control(head, "barista.boca", (0, -60, 37))
    for i in range(-3, 4):
        attach(
            mouth,
            str(i),
            _box("pixel", (5 * i, 0, abs(i) * 1.6), (4, 1, 4), pixels, 0.3),
        )

    wrist = control(root, "barista.pulso", (-93, 0, 146))
    attach(wrist, "junta", _ball("junta", (0, 0, 0), (15,) * 3, steel))
    attach(wrist, "haste", _rod("haste", (0, 0, 0), (-33, -25, -50), 7, steel))
    attach(wrist, "mao", _box("mao", (-36, -27, -57), (28, 32, 28), clay, 6))
    shoulder = control(root, "barista.ombro", (95, 0, 152))
    attach(shoulder, "junta", _ball("junta", (0, 0, 0), (16,) * 3, steel))
    attach(shoulder, "haste", _rod("haste", (0, 0, 0), (56, 48, 59), 8, steel))
    elbow = control(shoulder, "barista.cotovelo", (56, 48, 59))
    attach(elbow, "junta", _ball("junta", (0, 0, 0), (12,) * 3, clay))
    nozzle = control(elbow, "barista.bico", (59, 52, -42))
    attach(
        nozzle,
        "arco",
        L.tube(
            [(-59, -52, 42), (-40, -32, 54), (-16, -14, 50), (-2, -1, 26), (0, 0, 8)],
            5,
            steel,
            resolution=12,
        ),
    )
    attach(nozzle, "ponteira", _rod("ponteira", (0, 0, 0), (0, 0, 13), 8, clay))
    attach(nozzle, "saida", _rod("saida", (0, 0, -1), (0, 0, 0), 4, black))
    bow = control(root, "barista.laco", (0, -51, 167))
    red = material("Fita", "ad171b", 0.68)
    for side in (-1, 1):
        lobe = attach(
            bow, f"aba{side}", _ball("aba", (side * 13, 0, 0), (12, 5, 8), red)
        )
        lobe.rotation_euler.y = side * 0.2
    attach(bow, "no", _ball("no", (0, -3, 0), (6, 6, 6), red))


def build_cup(root):
    # Cópias vinculadas mantêm o perfil e a infusão da CS06 sem editar a biblioteca.
    for key in ("CS06.caneca", "CS06.cafe.caneca"):
        for part in bpy.data.objects[key].instance_collection.objects:
            name = part.name.split(".")[-1]
            pivot = (55, 0, 70) if name == "alca" else (0, 0, 0)
            parent = control(root, "xicrinha." + name, pivot)
            obj = part.copy()
            bpy.context.scene.collection.objects.link(obj)
            attach(parent, "malha", obj)
            obj.scale = (1000,) * 3
            obj.location = [-v for v in pivot]

    black = material("Esmalte", "171310", 0.11, coat=0.7)
    white = material("Reflexo", "ffffff", 0.25, emission="ffffff", strength=0.7)
    blush = material("Bochecha", "eb804e", 0.62)
    eyes = control(root, "xicrinha.olhos", (0, -53, 75))
    for s in (-1, 1):
        x = 19 * s
        eye = control(eyes, f"xicrinha.olho{s}", (x, -1, 0))
        eye.rotation_euler.z = s * 0.34
        attach(eye, "iris", _ball("iris", (0, 0, 0), (7.5, 3, 9), black))
        for i, (u, v, r) in enumerate([(-2, 3, 2.35), (2, -2, 1.2)]):
            attach(eye, str(i), _ball("brilho", (u, -2.6, v), (r,) * 3, white))
        attach(
            eye,
            "sobrancelha",
            L.tube([(-7, 0, 15), (0, -1, 18), (7, 0, 15)], 1.45, black),
        )
        cheek = attach(
            eyes, "cor" + str(s), _ball("cor", (s * 30, 5, -12), (6, 1.4, 3.5), blush)
        )
        cheek.rotation_euler.z = 0.56 * s
    mouth = control(root, "xicrinha.boca", (0, -57, 55))
    attach(mouth, "sorriso", L.tube([(-9, 0, 2), (0, -1, -2), (9, 0, 2)], 1.6, black))
    attach(mouth, "aberta", _ball("aberta", (0, 0, 0), (12, 2, 5), black))
    attach(
        mouth,
        "lingua",
        _ball("lingua", (0, -1.6, -2), (6, 1, 2.5), material("Lingua", "eb6660", 0.52)),
    )

    hat = control(root, "xicrinha.gorro", (-31, -37, 137))
    hat.rotation_euler.y = radians(-22)
    felt = material("Feltro", "b3201c", 0.92)
    plush = material("Pelucia", "fff4ea", 1)
    attach(
        hat,
        "feltro",
        L.tube(
            [
                (0, 0, 0),
                (0, 0, 14),
                (-4, 0, 26),
                (-16, 0, 34),
                (-26, 0, 30),
                (-31, 0, 17),
            ],
            [23, 21, 15, 9, 6, 3],
            felt,
            sides=10,
        ),
    )
    attach(hat, "bainha", L.ring(22, 6, (0, 0, 2), plush, sides=16))
    attach(hat, "pom", _ball("pom", (-31, 0, 15), (8,) * 3, plush))


def visible(obj, enabled):
    obj.hide_render = obj.hide_viewport = not enabled


def install(spec, characters, pose="repouso", natal=False):
    """Ativa apenas os IDs pedidos e conserva a caneca neutra quando Xicrinha sai."""
    if (
        pose not in POSES
        or set(characters) - IDS.keys()
        or len(set(characters)) != len(characters)
    ):
        raise ValueError("Pose ou seleção de personagens inválida")
    objects = bpy.data.objects
    for obj in objects:
        if obj.name.startswith("cafe.barista"):
            visible(obj, False)
    for name in ("CS06.caneca", "CS06.cafe.caneca"):
        visible(objects[name], "xicrinha" not in characters)
    roots = {}
    for key, build in [("barista", build_robot), ("xicrinha", build_cup)]:
        root = objects.get(PREFIX + key)
        if key in characters and not root:
            root = control(
                None,
                key,
                (
                    *spec["apoiosCafe"][IDS[key]["apoio"]],
                    spec["pecas"]["cafe"]["dimensoes"][2],
                ),
            )
            root.scale = (0.001,) * 3
            root["id"] = key
            root["versao"] = CATALOG["versao"]
            build(root)
        if not root:
            continue
        for obj in [root, *root.children_recursive]:
            visible(obj, key in characters)
        if key not in characters:
            continue
        roots[key] = root
        seasonal = objects[PREFIX + key + "." + CATALOG["sazonais"][key]]
        for obj in [seasonal, *seasonal.children_recursive]:
            visible(obj, natal)

    config = POSES[pose]
    if "barista" in roots:
        for key in ("ombro", "cabeca"):
            objects[PREFIX + "barista." + key].rotation_euler.z = radians(config[key])
        for key in ("olhos", "boca"):
            objects[PREFIX + "barista." + key].scale.z = {
                "repouso": -0.45,
                "aproximacao": 0.48,
                "servir": 1,
            }[pose]
    if "xicrinha" in roots:
        for s in (-1, 1):
            eye = objects[PREFIX + f"xicrinha.olho{s}"]
            eye.scale.z = {"repouso": 0.76, "aproximacao": 1.13, "servir": 1}[pose]
            objects[eye.name + ".sobrancelha"].rotation_euler.y = (
                0.35 * s if pose == "aproximacao" else 0
            )
        for name in ("sorriso", "aberta", "lingua"):
            visible(
                objects[PREFIX + "xicrinha.boca." + name],
                (name == "sorriso") != (pose == "servir"),
            )
    bpy.context.view_layer.update()
    return roots
