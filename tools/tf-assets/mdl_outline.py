"""The outline of a model that is all black: a thin shell around it, seen only past
its edges, as the game's own outline of a Slender Fortress boss is. It is in the
file itself, so every viewer draws it.

Used by mdl_glb.py, which writes the GLB.
"""

from mdl_mesh import Part


def _light(byte):
    """An sRGB byte as the light it stands for."""
    value = byte / 255
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def _out(parts):
    """{spot: the way out of the model there}: one way for all the vertices of a
    spot, or the shell would tear open along every hard edge."""
    ways = {}
    for part in parts:
        for spot, normal in zip(part.positions, part.normals):
            key = tuple(round(value, 3) for value in spot)
            ways[key] = [a + b for a, b in zip(ways.get(key, (0, 0, 0)), normal)]
    for key, way in ways.items():
        long = sum(value * value for value in way) ** 0.5
        ways[key] = [value / long for value in way] if long else way
    return ways


def _shell(part, ways, material, width):
    """The part again, `width` inches bigger and inside out."""
    positions = [
        tuple(value + way * width for value, way in zip(spot, ways[tuple(round(v, 3) for v in spot)]))
        for spot in part.positions
    ]
    turned = [part.indices[at + corner] for at in range(0, len(part.indices), 3) for corner in (0, 2, 1)]
    return Part(material, positions, part.normals, part.uvs, part.joints, part.weights, turned)


def add(gltf, textures, bodygroups, colour, width, material):
    """Puts the shell around every choice of the model and its material in the file.
    `material`: the number that material has among the model's own."""
    from PIL import Image

    red, green, blue = (int(colour[at : at + 2], 16) for at in (1, 3, 5))
    picture = textures.add("outline", Image.new("RGB", (4, 4), (red, green, blue)))
    gltf["materials"].append(
        {
            "name": "outline",
            # It glows by itself, in the pictures and in the site's 3D stage.
            "emissiveFactor": [_light(red), _light(green), _light(blue)],
            "pbrMetallicRoughness": {
                "baseColorFactor": [0, 0, 0, 1],
                "baseColorTexture": {"index": picture},
                "metallicFactor": 0,
                "roughnessFactor": 1,
            },
            "extras": {"kv": {"$selfillum": "1"}},
        }
    )
    for _, choices in bodygroups:
        for choice in choices:
            ways = _out(choice.parts)
            choice.parts = choice.parts + [_shell(part, ways, material, width) for part in choice.parts]
