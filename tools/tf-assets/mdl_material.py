"""The materials and textures of a TF2 model, as the ones of a GLB: the game's
.vmt files say how a material is drawn, its .vtf files are the pictures.

Used by mdl_glb.py, which writes the GLB.
"""

import io
from itertools import product

import mdl
import vmt
from mdl_eyes import with_iris

_SIDE = {"bump": "$bumpmap", "warp": "$lightwarptexture", "exponent": "$phongexponenttexture"}
# The longest side of those in a web file that keeps them: how shiny a
# spot is, is seen less than what colour it has.
_SIDE_SIZE = {"exponent": 256}
# One face of a reflection, in a web file: `cube_strip`.
_CUBE_SIZE = 8


def _shader(text):
    for token in vmt.strip_comments(text).replace('"', " ").split():
        return token.lower()
    return ""


def as_light(image):
    """A picture the game adds to what is behind it, for a viewer that lays it
    over: the darker a spot, the more it is seen through."""
    out = bytearray()
    for red, green, blue in zip(*[iter(image.convert("RGB").tobytes())] * 3):
        most = max(red, green, blue)
        full = 255 / most if most else 0
        out += bytes((round(red * full), round(green * full), round(blue * full), most))
    from PIL import Image

    return Image.frombytes("RGBA", image.size, bytes(out))


def over_base(kv):
    """How far the paint of a material takes the place of the colour under it
    (0 to 1), where the game would otherwise multiply the two."""
    if kv.get("$blendtintbybasealpha") != "1":
        return 0.0
    return min(1.0, max(0.0, float(kv.get("$blendtintcoloroverbase") or 0)))


def _to_light(value):
    """An sRGB value (0 to 1) as the light it stands for."""
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def _from_light(light):
    return light * 12.92 if light <= 0.0031308 else 1.055 * light ** (1 / 2.4) - 0.055


_LIGHT = [_to_light(byte / 255) for byte in range(256)]
_STEPS = 8191
_BYTES = bytes(round(255 * _from_light(step / _STEPS)) for step in range(_STEPS + 1))


def as_multiplied(image, much):
    """A picture whose paint takes the place of its colour, for a viewer that
    multiplies: whiter where the paint goes, and its mask to match. Mixed as
    light, as the game and the viewer both do: mixed as bytes, a half painted
    spot came out less than half as bright. Exact on a grey, and on a colour as
    near as its brightest part."""
    out = bytearray()
    for red, green, blue, mask in zip(*[iter(image.convert("RGBA").tobytes())] * 4):
        added = mask * much / 255
        red, green, blue = _LIGHT[red], _LIGHT[green], _LIGHT[blue]
        brightest = max(red, green, blue)
        most = brightest + (1 - brightest) * added
        for light in (red, green, blue):
            out.append(_BYTES[round((light + (1 - light) * added) * _STEPS)])
        out.append(round(255 * (1 - brightest * (255 - mask) / 255 / most)) if most else mask)
    from PIL import Image

    return Image.frombytes("RGBA", image.size, bytes(out))


def as_tinted(image, colour, masked):
    """A picture with a tint in it, mixed as light. `masked`: its alpha says where
    the tint goes. Otherwise all of it is tinted."""
    tint = [_LIGHT[int(colour[at : at + 2], 16)] for at in (1, 3, 5)]
    out = bytearray()
    for *base, alpha in zip(*[iter(image.convert("RGBA").tobytes())] * 4):
        much = alpha / 255 if masked else 1
        for value, part in zip(base, tint):
            out.append(_BYTES[round(_LIGHT[value] * (1 + (part - 1) * much) * _STEPS)])
        out.append(alpha)
    from PIL import Image

    return Image.frombytes("RGBA", image.size, bytes(out))


def at_most(image, size):
    """The picture no larger than `size` a side. Its alpha gets smaller apart:
    the game keeps masks in it, and Pillow loses the colour under a mask of 0."""
    scale = size / max(image.size)
    if scale >= 1:
        return image
    small = [max(1, round(side * scale)) for side in image.size]
    colours = image.convert("RGB").resize(small, 1)
    if "A" in image.getbands():
        colours.putalpha(image.getchannel("A").resize(small, 1))
    return colours


def _face_point(number, across, down):
    """Where a spot of a cube texture's face lies, -1 to 1 each way."""
    return (
        (1, -down, -across),
        (-1, -down, across),
        (across, 1, down),
        (across, -1, -down),
        (across, -down, 1),
        (-across, -down, -1),
    )[number]


def _face_directions(size):
    """Every spot of the six faces as (direction, its share of the view)."""
    middles = [(2 * i + 1) / size - 1 for i in range(size)]
    for number, down, across in product(range(6), middles, middles):
        point = _face_point(number, across, down)
        far = sum(part * part for part in point) ** 0.5
        yield tuple(part / far for part in point), far**-3


def cube_strip(data):
    """The six faces of a cube texture next to each other, as one soft picture:
    each spot has the light from all around its direction. A sharp one, or one
    that is only made smaller, leaves a flat side of a model black where the
    ground of the reflection is."""
    from PIL import Image

    import vtf

    light = [(value / 255) ** 2.2 for value in range(256)]
    lamps = []
    colors = [
        color
        for face in vtf.load_cube(data)
        for color in zip(*[iter(face.convert("RGB").resize((16, 16), Image.Resampling.BOX).tobytes())] * 3)
    ]
    for color, (direction, share) in zip(colors, _face_directions(16)):
        lamps.append((direction, share, [light[value] for value in color]))
    strip = Image.new("RGB", (6 * _CUBE_SIZE, _CUBE_SIZE))
    for spot, (at, _) in enumerate(_face_directions(_CUBE_SIZE)):
        total, mixed = 0.0, [0.0, 0.0, 0.0]
        for direction, share, color in lamps:
            near = sum(a * b for a, b in zip(at, direction))
            if near > 0:
                weight = near**3 * share
                total += weight
                mixed = [sofar + weight * value for sofar, value in zip(mixed, color)]
        number, inside = divmod(spot, _CUBE_SIZE * _CUBE_SIZE)
        down, across = divmod(inside, _CUBE_SIZE)
        pixel = tuple(round((value / total) ** (1 / 2.2) * 255) for value in mixed)
        strip.putpixel((number * _CUBE_SIZE + across, down), pixel)
    return strip


class Textures:
    """Each game texture once, as a PNG in the GLB (a WebP for the web)."""

    def __init__(self, glb, read, size, warnings, web=False):
        self.glb, self.read, self.size, self.warnings = glb, read, size, warnings
        self.web = web
        self.done = {}

    def _source(self, image, see_through):
        """The picture's type, its bytes, and how a glTF texture names it."""
        out = io.BytesIO()
        if not self.web:
            image.save(out, "PNG", optimize=True)
            return "image/png", out.getvalue(), lambda number: {"source": number}
        if see_through:
            # exact: the colour under a mask of 0 is seen, so it has to stay.
            # Method 6 with a perfect alpha takes seconds a picture, for 3%.
            image.save(out, "WEBP", quality=82, method=4, alpha_quality=80, exact=True)
        else:
            image.convert("RGB").save(out, "WEBP", quality=82, method=6)
        return (
            "image/webp",
            out.getvalue(),
            lambda number: {"extensions": {"EXT_texture_webp": {"source": number}}},
        )

    def get(self, name, see_through=True, glow=False, over=0.0, size=None, cube=False, eye=None, tint=None):
        """The number of a texture; `glow`: as the light that it adds; `over`:
        how far its paint takes the place of its colour; `size`: its longest
        side, when less than the others'; `cube`: it is a reflection; `eye`: the
        texture of the iris that goes on it, and the parts of the model it is on;
        `tint`: a colour that goes into it, and whether its alpha is the mask of it."""
        key = vmt.texture_key(name)
        kept = (key, glow, over, cube, eye and eye[0], tint)
        if kept in self.done:
            return self.done[kept]
        self.done[kept] = None
        data = self.read(f"materials/{key}.vtf")
        if data is None:
            self.warnings.append(f"missing texture {key}")
            return None
        try:
            import vtf

            image = cube_strip(data) if cube else vtf.load(data)
            iris = self.read(f"materials/{vmt.texture_key(eye[0])}.vtf") if eye else None
            if iris:
                image = with_iris(image, vtf.load(iris), eye[1])
        except Exception as error:  # an odd format: left off, noted
            self.warnings.append(f"texture {key}: {error}")
            return None
        image = at_most(image, max(image.size) if cube else min(size or self.size, self.size))
        if glow:
            image = as_light(image)
        elif over:
            image = as_multiplied(image, over)
        if tint:
            image = as_tinted(image, *tint)
        self.done[kept] = self.add(key.split("/")[-1], image, see_through)
        return self.done[kept]

    def add(self, name, image, see_through=False):
        """Puts a picture in the file; the number of its texture."""
        mime, data, named = self._source(image, see_through)
        g = self.glb.gltf
        g["images"].append({"bufferView": self.glb.view(data), "mimeType": mime, "name": name})
        g["textures"].append({**named(len(g["images"]) - 1), "sampler": 0})
        if self.web:
            g["extensionsUsed"] = g["extensionsRequired"] = ["EXT_texture_webp"]
        return len(g["textures"]) - 1


# How much of a pane of glass ($additive) is seen: its texture is opaque.
GLASS_OPACITY = 0.35
# What glows is laid over, not added: whole, its brightest spots hide what is behind.
GLOW_OPACITY = 0.6


def _alpha_mode(kv):
    if kv.get("$translucent") == "1" or kv.get("$additive") == "1":
        return "BLEND"
    return "MASK" if kv.get("$alphatest") == "1" else None


# What the worn look viewer reads the alpha of a colour texture for.
_MASKS = ("$blendtintbybasealpha", "$basemapalphaphongmask", "$selfillum")


def _side_textures(kv, shader, textures, light):
    """{slot: number of the texture} of what shapes the light on a material.
    A web file has none of it, unless its viewer draws it (`light`): the game
    says in the alpha of the bump map where a material shines."""
    if textures.web and not light:
        return {}
    wanted = {slot: kv.get(param) for slot, param in _SIDE.items()}
    if textures.web and kv.get("$phong") != "1":
        wanted["exponent"] = None
    if light and kv.get("$selfillum") == "1":
        wanted["illum"] = kv.get("$selfillummask")
    side = {
        slot: textures.get(name, size=_SIDE_SIZE.get(slot) if textures.web else None)
        for slot, name in wanted.items()
        if name
    }
    if light and _reflection(kv, shader):
        side["env"] = textures.get(kv["$envmap"], see_through=False, cube=True)
    return {slot: number for slot, number in side.items() if number is not None}


def _reflection(kv, shader):
    """Whether a reflection of its own is all that lights the material: one with
    highlights ($phong) shows its shape without, and so does an eye. "env_cubemap"
    is what is around it on a map."""
    name = kv.get("$envmap", "").lower()
    lit = kv.get("$phong") == "1" or shader == "eyerefract" or kv.get("$additive") == "1"
    return bool(name and name != "env_cubemap" and not lit)


# What the worn look viewer tints a material with.
_TINT = ("$colortint_base", "$color2", "$blendtintbybasealpha", "$blendtintcoloroverbase")


def material_of(
    name, folders, read, textures, warnings, drawn=True, masks=False, light=False, parts=(), tinted=False
):
    """`drawn`: False for a material no shown triangle uses, which gets no
    textures. `masks`: its alpha stays when the game reads it as a mask.
    `light`: a web file keeps what shapes the light on it too. `parts`: the
    triangles it is on, for the iris of an eye. `tinted`: its texture gets the
    colour the game tints it with, and nothing is left for a viewer to tint."""

    def text(path):
        data = read(path)
        return None if data is None else data.decode("latin-1")

    path = mdl.material_path(name, folders, lambda p: read(p) is not None)
    if path is None:
        warnings.append(f"missing material {name}")
        return {"name": name, "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.75}}
    vmt_path = f"materials/{path}.vmt"
    kv = vmt.params(text, vmt_path) or {}
    shader = _shader(text(vmt_path) or "")
    base_name = kv.get("$iris" if shader == "eyerefract" else "$basetexture")
    eye = (kv["$iris"], parts) if shader == "eyes" and kv.get("$iris") else None
    pbr = {"metallicFactor": 0, "roughnessFactor": 0.75}
    alpha = _alpha_mode(kv)
    keeps = any(kv.get(key) == "1" for key in _MASKS) or (light and _reflection(kv, shader))
    see_through = alpha is not None or (masks and keeps)
    # With a paint mask in its alpha, a texture has to stay as it is.
    painted = kv.get("$blendtintbybasealpha") == "1"
    glow = masks and kv.get("$additive") == "1" and kv.get("$translucent") != "1" and not painted
    dyed = "itemtintcolor" in (text(vmt_path) or "").lower()
    tint = vmt.tint(kv) if tinted and (dyed or kv.get("$color2")) else None
    base = None
    if base_name and drawn:
        base = textures.get(base_name, see_through, glow, over_base(kv) if masks or tint else 0.0, eye=eye, tint=tint and (tint, painted))
    if base is not None:
        pbr["baseColorTexture"] = {"index": base}
    side = _side_textures(kv, shader, textures, light) if drawn else {}
    out = {"name": path, "pbrMetallicRoughness": pbr}
    if alpha:
        out["alphaMode"] = alpha
    if alpha == "MASK":
        out["alphaCutoff"] = float(kv.get("$alphatestreference") or 0.5)
    elif kv.get("$additive") == "1" and not glow:  # glass: the game adds it to what is behind it
        pbr["baseColorFactor"] = [1, 1, 1, GLASS_OPACITY]
    elif glow:
        pbr["baseColorFactor"] = [1, 1, 1, GLOW_OPACITY]
    if kv.get("$nocull") == "1":
        out["doubleSided"] = True
    extras = {"vmt": vmt_path, "shader": shader}
    if eye or shader == "eyerefract":
        extras["eye"] = True
    if tinted:
        kv = {key: value for key, value in kv.items() if key not in _TINT}
    elif dyed:
        extras["dyed"] = True  # $colortint_base is only a colour where this proxy hands it on
    extras["kv"] = kv
    extras["tex"] = side
    out["extras"] = extras
    return out
