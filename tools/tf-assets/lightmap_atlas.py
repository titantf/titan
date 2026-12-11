"""TF2's baked light as one texture: every lit face's lightmap packed into
an atlas PNG, and where a point of a face lands on it. Plain Python (no
Blender, no numpy), so it is tested on its own; blender_lightmap.py gives
the map's meshes their second UV layer from it.

  atlas = build_atlas(light, faces)   # light: bsp_light.BspLight, faces: face indices
  atlas.uv(face, point)               # glTF (u, v) of a Source point on the face
  atlas.fullbright                    # (u, v) of the block unlit faces use
  atlas.write_png(path)

A texel is sRGB(light / SCALE), so the stage reads the texture as sRGB and
multiplies by SCALE (map-light.ts, ATLAS_SCALE); light over SCALE, which
only the luxels right at a lamp have, is cut off there. Each block has PAD texels
of its own edge round it, so filtering never mixes two faces' light. glTF's
v runs down the image, row 0 at the top.
"""

import math
import struct
import zlib

PAD = 1
SCALE = 4.0
# Unlit faces (UnlitGeneric, no lightmap) show as their own texture: light 1.
FULLBRIGHT = 1.0
SIZES = (1024, 2048, 4096)


def _srgb_byte(value):
    c = min(1.0, max(0.0, value / SCALE))
    c = 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055
    return int(round(c * 255))


def shelf_pack(blocks, width):
    """Shelf packing, tallest first: {key: (w, h)} into rows of `width`;
    answers ({key: (x, y)}, height used)."""
    order = sorted(blocks, key=lambda key: (-blocks[key][1], -blocks[key][0], str(key)))
    places = {}
    x = y = shelf = 0
    for key in order:
        w, h = blocks[key]
        if w > width:
            raise ValueError(f"block {key} is {w} wide, the atlas {width}")
        if x + w > width:
            x, y, shelf = 0, y + shelf, 0
        places[key] = (x, y)
        x += w
        shelf = max(shelf, h)
    return places, y + shelf


class Atlas:
    """Where every face's lightmap sits in the atlas, and its pixels."""

    def __init__(self, light, width, height, places, pixels):
        self.light = light
        self.width = width
        self.height = height
        self.places = places
        self.pixels = pixels
        x, y = places["fullbright"]
        self.fullbright = ((x + PAD + 0.5) / width, (y + PAD + 0.5) / height)

    def uv(self, index, point):
        """The glTF (u, v) of a Source point on face `index`, or the
        fullbright block when the face has no lightmap."""
        place = self.places.get(index)
        if place is None:
            return self.fullbright
        face = self.light.faces[index]
        s, t = self.light.luxel_at(face, point)
        # Points on the face fall in [0, size]; float error can leave it.
        s = min(max(s, -0.5), face.size[0] + 0.5)
        t = min(max(t, -0.5), face.size[1] + 0.5)
        return ((place[0] + PAD + s + 0.5) / self.width, (place[1] + PAD + t + 0.5) / self.height)

    def write_png(self, path):
        rows = bytearray()
        stride = self.width * 3
        for row in range(self.height):
            rows.append(0)
            rows += self.pixels[row * stride : (row + 1) * stride]

        def chunk(kind, data):
            body = kind + data
            return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

        header = struct.pack(">IIBBBBB", self.width, self.height, 8, 2, 0, 0, 0)
        with open(path, "wb") as handle:
            handle.write(b"\x89PNG\r\n\x1a\n")
            handle.write(chunk(b"IHDR", header))
            handle.write(chunk(b"IDAT", zlib.compress(bytes(rows), 6)))
            handle.write(chunk(b"IEND", b""))


def _blocks(light, faces):
    blocks = {"fullbright": (1 + 2 * PAD, 1 + 2 * PAD)}
    for index in faces:
        face = light.faces[index]
        if light.lit(face):
            blocks[index] = (face.size[0] + 1 + 2 * PAD, face.size[1] + 1 + 2 * PAD)
    return blocks


def _layout(blocks):
    area = sum(w * h for w, h in blocks.values())
    for width in SIZES:
        if width * width < area:
            continue
        places, used = shelf_pack(blocks, width)
        if used <= width:
            return width, 1 << max(0, math.ceil(math.log2(max(used, 1)))), places
    raise ValueError(f"{area} texels of lightmap do not fit a {SIZES[-1]} px atlas")


def _paint(pixels, width, x, y, w, h, texel):
    """Fills a padded block from texel(s, t) of its (w, h) luxels, the
    padding repeating the edge."""
    for row in range(h + 2 * PAD):
        t = min(max(row - PAD, 0), h - 1)
        start = ((y + row) * width + x) * 3
        line = bytearray()
        for column in range(w + 2 * PAD):
            line += texel(min(max(column - PAD, 0), w - 1), t)
        pixels[start : start + len(line)] = line


def build_atlas(light, faces):
    """Packs the lightmap of every lit face in `faces` (face indices) and a
    fullbright block into one atlas."""
    blocks = _blocks(light, faces)
    width, height, places = _layout(blocks)
    pixels = bytearray(width * height * 3)
    cache = {}
    data = light.lighting

    for key, (x, y) in places.items():
        if key == "fullbright":
            full = bytes([_srgb_byte(FULLBRIGHT)] * 3)
            _paint(pixels, width, x, y, 1, 1, lambda _s, _t, full=full: full)
            continue
        face = light.faces[key]
        w = face.size[0] + 1

        def texel(s, t, base=face.lightofs, w=w):
            offset = base + 4 * (t * w + s)
            raw = data[offset : offset + 4]
            found = cache.get(raw)
            if found is None:
                r, g, b, exponent = struct.unpack("<BBBb", raw)
                scale = 2.0**exponent / 255.0
                found = bytes((_srgb_byte(r * scale), _srgb_byte(g * scale), _srgb_byte(b * scale)))
                cache[raw] = found
            return found

        _paint(pixels, width, x, y, w, face.size[1] + 1, texel)
    return Atlas(light, width, height, places, pixels)
