"""Regressão CS15 · inventário após reabrir pai e filho ocultos pelo elenco."""

import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
from studio_recipe import inventory


def main():
    assert bpy.app.background
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    parent = bpy.data.objects.new('caneca', None)
    child = bpy.data.objects.new('cafe', None)
    for obj in (parent, child):
        scene.collection.objects.link(obj)
        obj.hide_viewport = True
    parent.hide_render = True
    parent.location = (5, 4, 1)
    child.parent = parent
    child.location = (0, 0, 0.125)
    expected = inventory(scene)
    assert expected['cafe']['matriz'][2][3] == 1.125
    assert expected['caneca']['hide_render'] and not expected['cafe']['hide_render']
    with TemporaryDirectory() as temp:
        file = str(Path(temp) / 'teste.blend')
        bpy.ops.wm.save_as_mainfile(filepath=file)
        bpy.ops.wm.open_mainfile(filepath=file, use_scripts=False)
        scene = bpy.context.scene
        assert inventory(scene) == expected
        assert all(obj.hide_viewport for obj in scene.objects)
        # Uma falha de inventário também deve restaurar o estado do arquivo.
        scene.collection.objects.link(bpy.data.objects.new('caneca', None))
        try:
            inventory(scene)
        except ValueError as exc:
            assert 'caneca.001' in str(exc)
        else:
            raise AssertionError('Cópia com ID duplicado aceita')
        assert scene.objects['caneca'].hide_viewport and scene.objects['cafe'].hide_viewport


if __name__ == '__main__':
    main()
