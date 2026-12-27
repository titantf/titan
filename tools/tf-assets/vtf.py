"""Reading a Source texture (VTF) as a Pillow image: the largest mip of its
first frame, every channel as the game stores it, or of all its frames or cube
faces. Outside Blender, for retexture.py; the converters inside Blender read
VTFs through SourceIO. And writing one as the two files of an effect's texture.

Needs Pillow (its DDS decoder reads the DXT blocks).
"""

import io
import math
import os
import struct

from PIL import Image, ImageChops, ImageStat

_HIGH_RES = b"\x30\x00\x00"
_ENVMAP = 0x4000

# Image format number -> (bits per pixel or None for a DXT block format, how to read it).
_FORMATS = {
    0: ("RGBA", 32),  # RGBA8888
    1: ("ABGR", 32),  # ABGR8888
    2: ("RGB", 24),  # RGB888
    3: ("BGR", 24),  # BGR888
    11: ("ARGB", 32),  # ARGB8888
    12: ("BGRA", 32),  # BGRA8888
    13: ("DXT1", None),
    14: ("DXT3", None),
    15: ("DXT5", None),
    16: ("BGRX", 32),  # BGRX8888
}
# A lossy WebP that far from the texture (PSNR in dB) looks the same on screen.
_LOOKS_THE_SAME = 40
# A picture that packs under this without loss is left without loss.
_SMALL = 30_000
_BLOCK_BYTES = {"DXT1": 8, "DXT3": 16, "DXT5": 16}


class VtfError(ValueError):
    pass


def _mip_bytes(fmt, width, height):
    name, bits = _FORMATS[fmt]
    if bits is None:
        return max(1, (width + 3) // 4) * max(1, (height + 3) // 4) * _BLOCK_BYTES[name]
    return width * height * bits // 8


def _dds(name, width, height, data):
    header = struct.pack(
        "<4sIIIIIII44xII4sIIIIIIIIII",
        b"DDS ",
        124,
        0x1007,
        height,
        width,
        len(data),
        0,
        1,
        32,
        4,
        name.encode("ascii"),
        0,
        0,
        0,
        0,
        0,
        0x1000,
        0,
        0,
        0,
        0,
    )
    return Image.open(io.BytesIO(header + data))


def _image(fmt, width, height, pixels):
    """One picture's stored bytes as an RGBA image."""
    name, bits = _FORMATS[fmt]
    if len(pixels) != _mip_bytes(fmt, width, height):
        raise VtfError("image data cut short")
    if bits is None:
        return _dds(name, width, height, pixels).convert("RGBA")
    if name in ("RGB", "BGR", "BGRX"):
        return Image.frombytes("RGB", (width, height), pixels, "raw", name).convert("RGBA")
    return Image.frombytes("RGBA", (width, height), pixels, "raw", name)


def load_sphere(data):
    """The sphere map of a cube texture (what `$envmap` names): the picture of
    all its reflections at once, which TF2's older cube textures (before 7.5)
    keep as a seventh face. The largest mip is the last thing in the file, its
    faces one after the other. Raises VtfError when there is none."""
    if data[:4] != b"VTF\0":
        raise VtfError("not a VTF")
    major, minor = struct.unpack_from("<2I", data, 4)
    width, height, flags, frames = struct.unpack_from("<HHIH", data, 16)
    fmt = struct.unpack_from("<i", data, 52)[0]
    if fmt not in _FORMATS:
        raise VtfError(f"image format {fmt}")
    if not flags & _ENVMAP or (major, minor) >= (7, 5) or frames > 1:
        raise VtfError("no sphere map")
    return _image(fmt, width, height, data[-_mip_bytes(fmt, width, height) :])


def load_cube(data):
    """The six faces of a cube texture as RGBA images, in the order and the way
    up a cube map takes them (+x, -x, +y, -y, +z, -z of the game's axes), without
    the sphere map older ones keep as a seventh. Raises VtfError for any other."""
    fmt, width, height, flags, frames, _ = _header(data)
    if not flags & _ENVMAP or frames > 1:
        raise VtfError("not a plain cube texture")
    size = _mip_bytes(fmt, width, height)
    faces = 6 if struct.unpack_from("<2I", data, 4) >= (7, 5) else 7
    start = len(data) - faces * size
    return [_image(fmt, width, height, data[start + i * size : start + (i + 1) * size]) for i in range(6)]


def _header(data):
    """(format, width, height, flags, frames, depth) of a VTF this can read."""
    if data[:4] != b"VTF\0":
        raise VtfError("not a VTF")
    major, minor = struct.unpack_from("<2I", data, 4)
    width, height, flags, frames = struct.unpack_from("<HHIH", data, 16)
    fmt = struct.unpack_from("<i", data, 52)[0]
    if fmt not in _FORMATS:
        raise VtfError(f"image format {fmt}")
    depth = struct.unpack_from("<H", data, 63)[0] if (major, minor) >= (7, 2) else 1
    return fmt, width, height, flags, max(frames, 1), depth


def load_frames(data):
    """The largest mip of every frame, as RGBA images. Raises VtfError for a
    format or layout this does not read."""
    fmt, width, height, flags, frames, depth = _header(data)
    if flags & _ENVMAP or depth > 1:
        raise VtfError("a cube or volume texture")
    major, minor, header_size = struct.unpack_from("<3I", data, 4)
    mips = data[56]
    low_fmt = struct.unpack_from("<i", data, 57)[0]
    low_w, low_h = data[61], data[62]
    if (major, minor) >= (7, 3):
        count = struct.unpack_from("<I", data, 68)[0]
        start = None
        for i in range(count):
            tag, offset = struct.unpack_from("<3sxI", data, 80 + i * 8)
            if tag == _HIGH_RES:
                start = offset
        if start is None:
            raise VtfError("no image data")
    else:
        low = _mip_bytes(low_fmt, low_w, low_h) if low_fmt in _FORMATS and low_w else 0
        start = header_size + low
    # Mips run smallest to largest; each holds every frame.
    for mip in range(mips - 1, 0, -1):
        start += frames * _mip_bytes(fmt, max(1, width >> mip), max(1, height >> mip))
    size = _mip_bytes(fmt, width, height)
    return [_image(fmt, width, height, data[start + i * size : start + (i + 1) * size]) for i in range(frames)]


def load(data):
    """The texture's largest mip of frame 0 as an RGBA image. Raises VtfError
    for a format or layout this does not read."""
    return load_frames(data)[0]


def unsaved(png):
    """Of an effect texture's two files, <name>.png and the <name>.webp the site
    loads first (#1459), the paths that are not there yet."""
    return [path for path in (png, os.path.splitext(png)[0] + ".webp") if not os.path.exists(path)]


def _distance(image, other):
    """How near two pictures' colours are, in dB (PSNR); more is nearer."""
    apart = ImageStat.Stat(ImageChops.difference(image.convert("RGB"), other.convert("RGB")))
    error = sum(apart.sum2) / sum(apart.count)
    return 10 * math.log10(255**2 / error) if error else math.inf


def webp(image):
    """The image as WebP. Exact: the shaders read the colours under alpha 0
    too, and alpha is always kept as it is. A large picture loses what nobody
    can see when that saves a fifth of it; the flames of one hat were 695 KB
    without loss (#2490)."""

    def packed(**options):
        out = io.BytesIO()
        image.save(out, "WEBP", exact=True, **options)
        return out.getvalue()

    whole = packed(lossless=True)
    if len(whole) < _SMALL:
        return whole
    for quality in (88, 93, 97):
        small = packed(quality=quality, alpha_quality=100, method=6)
        if len(small) >= 0.8 * len(whole):
            break
        with Image.open(io.BytesIO(small)) as seen:
            if _distance(image, seen) >= _LOOKS_THE_SAME:
                return small
    return whole


def save(image, path):
    """Writes the image as PNG, without loss, or as WebP (see webp), by the
    path's ending."""
    if path.endswith(".webp"):
        with open(path, "wb") as handle:
            handle.write(webp(image))
    else:
        image.save(path, "PNG", optimize=True)
