"""CS10 · Provas na bancada CS08 e validação da troca de elenco."""

import argparse
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lab3d
import studio_pilot as pilot
from studio_characters import IDS, POSES, PREFIX, install


def audit(spec, roots, pose, natal):
    objects = bpy.data.objects
    top = spec["pecas"]["cafe"]["dimensoes"][2]
    report = {"elenco": list(roots), "pose": pose, "natal": natal}
    owners = {o.name: "cenario" for o in objects}
    for key, root in roots.items():
        for o in root.children_recursive:
            owners[o.name] = key
        feet = (
            [objects[PREFIX + f"barista.pe{i}"] for i in range(4)]
            if key == "barista"
            else [objects[PREFIX + "xicrinha.louca.malha"]]
        )
        for name in IDS[key]["controles"]:
            assert objects[f"{PREFIX}{key}.{name}"] in root.children_recursive
        for foot in feet:
            assert (
                abs(min((foot.matrix_world @ v.co).z for v in foot.data.vertices) - top)
                < 0.00001
            )
    if "barista" in roots:
        # O braço passa perto da cabeça nas poses recolhidas.
        for child in objects[PREFIX + "barista.cabeca"].children_recursive:
            owners[child.name] = "cabeca"
        nozzle = objects[PREFIX + "barista.bico.saida"]
        xyz = nozzle.matrix_world.translation
        target = Vector(
            (*spec["apoiosCafe"]["caneca"], top + IDS["xicrinha"]["altura"])
        )
        height = (
            min((nozzle.matrix_world @ v.co).z for v in nozzle.data.vertices) - target.z
        )
        offset = (xyz - target).xy.length
        report.update(folgaMm=round(height * 1000, 2), desvioMm=round(offset * 1000, 2))
        assert height > 0.02
        if pose == "servir":
            assert offset < 0.001
    pilot.intersections(owners, report)
    print(report, flush=True)
    assert not report["intersecoesParaInspecao"]
    return report


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--dispositivo", choices=["METAL", "CPU"], default="CPU")
    parser.add_argument("--amostras", type=int, default=12)
    parser.add_argument("--largura", type=int, default=960)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    out = args.out.resolve()
    if (
        not bpy.app.background
        or out.is_relative_to(pilot.ROOT)
        or args.largura < 320
        or args.amostras < 1
    ):
        parser.error(
            "Use Blender em segundo plano, diretório externo, largura ≥320 e amostras positivas."
        )
    out.mkdir(parents=True, exist_ok=True)
    if any(out.iterdir()):
        parser.error("Pasta de saída ocupada.")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    spec = lab3d.blueprint("cafeinaStudio")
    profile = json.loads((pilot.ROOT / pilot.LIGHTS).read_text())["cafeinaStudio"]
    report = {
        "blender": bpy.app.version_string,
        "amostras": args.amostras,
        "resolucao": [args.largura, args.largura * 2 // 3],
        "modulos": {},
        "testes": [],
        "dispositivos": pilot.configure(scene, args, profile),
    }
    pilot.assemble(spec, profile, report)
    camera = lab3d.new_object("Close", bpy.data.cameras.new("Close"))
    scene.camera = camera
    target = Vector(
        (*spec["apoiosCafe"]["barista"], spec["pecas"]["cafe"]["dimensoes"][2])
    ) + Vector((0.079, 0, 0.143))
    camera.location = target + Vector((0.148, -0.85, 0.215))
    camera.rotation_euler = (
        (target - camera.location).to_track_quat("-Z", "Y").to_euler()
    )
    camera.data.lens = 54
    camera.data.dof.use_dof = True
    camera.data.dof.focus_distance = 0.903
    camera.data.dof.aperture_fstop = 19
    scene.render.resolution_x = args.largura
    scene.render.resolution_y = args.largura * 2 // 3
    scene.render.resolution_percentage = 100
    bpy.context.view_layer.update()
    fixed = {o: o.matrix_world.copy() for o in bpy.data.objects}
    count = None
    tests = [(list(IDS), pose, natal) for natal in (False, True) for pose in POSES]
    tests.extend([([key], "servir", False) for key in IDS])
    for ids, pose, natal in tests:
        roots = install(spec, ids, pose, natal)
        if count is None:
            count = len(bpy.data.objects)
        assert count == len(bpy.data.objects)
        assert all(o.matrix_world == m for o, m in fixed.items())
        record = audit(spec, roots, pose, natal)
        report["testes"].append(record)
        name = (pose + ("-natal" if natal else "")) if len(ids) == 2 else ids[0]
        scene.render.filepath = "//" + name + ".png"
        if pose == "servir" and len(ids) == 2:
            bpy.ops.wm.save_as_mainfile(
                filepath=str(out / (name + ".blend")),
                compress=True,
                relative_remap=False,
            )
        scene.render.filepath = str(out / (name + ".png"))
        bpy.ops.render.render(write_still=True)
        record["png"] = name + ".png"
        record["sha256"] = pilot.sha(out / record["png"])
        (out / "provas.json").write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n"
        )


if __name__ == "__main__":
    main()
