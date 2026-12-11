"""Inside Blender: an empty scene with the SourceIO add-on on, the way every
Blender-side script here (convert_items.py, convert_anims.py) starts.
"""

import os
import sys

import addon_utils
import bpy


def script_args(least):
    """The arguments after Blender's "--", at least `least` of them."""
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) < least:
        sys.exit(f"want at least {least} arguments after --, got {argv}")
    return argv


def start_sourceio():
    """Turns SourceIO on in an empty factory scene; answers its module name."""
    module = next(m.__name__ for m in addon_utils.modules() if "sourceio" in m.__name__.lower())
    addon_utils.enable(module, default_set=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable(module, default_set=True)
    return module


def import_mdl(path, animations):
    """Imports one MDL with SourceIO in Source units, no textures, physics or
    flex drivers; with every sequence of it and its included models if
    `animations`."""
    folder, name = os.path.split(path)
    bpy.ops.sourceio.mdl(
        filepath=path,
        directory=folder + os.sep,
        files=[{"name": name}],
        scale=1.0,
        import_animations=animations,
        import_include_animations=animations,
        compact_animations=False,
        create_flex_drivers=False,
        import_physics=False,
        import_textures=False,
        use_bvlg=False,
        bodygroup_vis_switches=False,
        discover_resources=True,
    )
