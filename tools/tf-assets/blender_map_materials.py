"""Inside Blender: the map's materials as plain web ones. Stands in for
SourceIO's step from a VMT to Blender nodes (ShaderRegistry), for the world
and for every prop alike, so each material is one Principled BSDF with its
$basetexture (the first layer of a blend), shrunk to the size limit:

  install(world_px=1024, prop_px=512)   # before the BSP import

Tool materials (nodraw, clips, triggers, hint, skip, areaportal, the
skybox brush) and anything a VMT marks %compile<tool> are flagged
`party_hidden`; scene code drops their faces. Water is its fog colour, see
through. Used by convert_map.py.
"""

import bpy

from SourceIO.blender_bindings.material_loader.material_loader import ShaderRegistry
from SourceIO.blender_bindings.source1.vtf import import_texture
from SourceIO.library.utils.tiny_path import TinyPath

# tools/ materials that are seen in game (unreachable corners painted black).
SHOWN_TOOLS = {"tools/toolsblack"}
COMPILE_TOOLS = (
    "%compilenodraw",
    "%compileclip",
    "%compileplayerclip",
    "%compilenpcclip",
    "%compiletrigger",
    "%compilesky",
    "%compile2dsky",
    "%compilehint",
    "%compileskip",
    "%compileareaportal",
    "%compileinvisible",
    "%compileorigin",
)
GREY = (0.5, 0.5, 0.5, 1.0)
WATER_ALPHA = 0.7
_limits = {"prop": 512, "world": 1024}
_images = {}


def material_path(material):
    """The material's game path: lower case, under materials/, no .vmt."""
    path = str(material.get("full_path", "")).replace("\\", "/").lower().strip("/")
    path = path[len("materials/") :] if path.startswith("materials/") else path
    return path[:-4] if path.endswith(".vmt") else path


def is_hidden(material):
    if material is None:
        return False
    path = material_path(material)
    return bool(material.get("party_hidden")) or (path.startswith("tools/") and path not in SHOWN_TOOLS)


def is_water(material):
    return material is not None and material.get("party_shader") == "water"


def texture_image(content_manager, name, limit):
    """A VTF from the game as a Blender image no larger than `limit`, or
    None. One image per texture, at the largest limit asked for."""
    path = name.replace("\\", "/").lower().strip().strip("/")
    path = path[:-4] if path.endswith(".vtf") else path
    if path in _images:
        return _images[path]
    found = content_manager.find_file(TinyPath("materials") / (path + ".vtf"))
    image = import_texture(TinyPath(path), found) if found is not None else None
    if image is not None:
        width, height = image.size
        biggest = max(width, height)
        if biggest > limit:
            image.scale(max(1, width * limit // biggest), max(1, height * limit // biggest))
    _images[path] = image
    return image


def _colour(vmt, key):
    value, kind = vmt.get_vector(key, None)
    if value is None or len(value) < 3:
        return None
    divide = 255.0 if kind is int else 1.0
    return tuple(min(1.0, max(0.0, v / divide)) for v in value[:3]) + (1.0,)


def _alpha_mode(vmt, shader):
    if shader == "water" or vmt.get_int("$translucent", 0) or vmt.get_int("$additive", 0):
        return "blend"
    if vmt.get_int("$alphatest", 0):
        return "clip"
    return None


def _nodes(material, image, colour, alpha, mode):
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    output = tree.nodes.new("ShaderNodeOutputMaterial")
    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.9
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Base Color"].default_value = colour
    bsdf.inputs["Alpha"].default_value = alpha
    tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])
    if image is not None:
        texture = tree.nodes.new("ShaderNodeTexImage")
        texture.image = image
        tree.links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
        image.alpha_mode = "CHANNEL_PACKED" if mode else "NONE"
        if mode == "clip":
            # glTF's alpha mask: the exporter reads a Round as cutoff 0.5.
            cut = tree.nodes.new("ShaderNodeMath")
            cut.operation = "ROUND"
            tree.links.new(texture.outputs["Alpha"], cut.inputs[0])
            tree.links.new(cut.outputs["Value"], bsdf.inputs["Alpha"])
        elif mode == "blend":
            tree.links.new(texture.outputs["Alpha"], bsdf.inputs["Alpha"])
    material.surface_render_method = "BLENDED" if mode == "blend" else "DITHERED"


def build_material(content_manager, material, vmt, _extra):
    """ShaderRegistry.source1_create_nodes' stand-in."""
    if "party_shader" in material:
        return material
    shader = (vmt.shader or "").lower()
    material["party_shader"] = shader
    path = material_path(material)
    hidden = path.startswith("tools/") and path not in SHOWN_TOOLS
    hidden = hidden or any(vmt.get_int(flag, 0) for flag in COMPILE_TOOLS)
    material["party_hidden"] = hidden
    if hidden:
        return material
    mode = _alpha_mode(vmt, shader)
    material.use_backface_culling = not (vmt.get_int("$nocull", 0) or mode == "blend")
    if shader == "water":
        _nodes(material, None, _colour(vmt, "$fogcolor") or GREY, WATER_ALPHA, mode)
        return material
    limit = _limits["prop"] if path.startswith("models/") else _limits["world"]
    base = vmt.get_string("$basetexture", None)
    image = texture_image(content_manager, base, limit) if base else None
    _nodes(material, image, _colour(vmt, "$color") or GREY, 1.0, mode)
    return material


def install(world_px, prop_px):
    """Makes every Source 1 material SourceIO creates from now on a plain
    web material, textures capped at these sizes."""
    _limits.update(prop=prop_px, world=world_px)
    ShaderRegistry.source1_create_nodes = staticmethod(build_material)


def settle_unbuilt():
    """Materials SourceIO found no VMT for: plain grey, not the random
    viewport colour it gives them."""
    for material in bpy.data.materials:
        if "party_shader" not in material and not material.use_nodes:
            material.diffuse_color = GREY
