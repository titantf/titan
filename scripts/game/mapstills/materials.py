# Finds a map's materials in the map's own packed files, then in the game's,
# and reads each one's picture and the few settings the still needs: how it
# is lit, what is see-through, what glows and what blends into what.

import os
import zipfile
from dataclasses import dataclass

import numpy as np
from PIL import Image
from srctools.filesys import FileSystemChain, VPKFileSystem, ZipFileSystem
from srctools.vmt import Material
from srctools.vtf import VTF

# Shaders whose surfaces are not drawn, and materials nobody sees in game.
SKIP_SHADERS = {"refract", "sprite", "spritecard", "subrect", "eyerefract", "teeth", "occlusion", "shadow",
                "decalmodulate", "modulate", "cable", "splinerope"}
# no_entry: the game shows it only from close by.
SKIP_PREFIXES = ("tools/", "dev/dev_blendmeasure", "overlays/no_entry")
WATER_COLOR = (52, 70, 64)
UNLIT = {"unlitgeneric", "unlittwotexture"}
# The colour of a surface whose material is nowhere to be found: plain grey,
# and counted, so a still full of them is turned down (pick.py).
MISSING_GREY = 110


@dataclass
class WebMaterial:
    name: str
    image: np.ndarray  # (h, w, 4) uint8, colour as stored (sRGB)
    alpha: str = "OPAQUE"  # "OPAQUE", "MASK" or "BLEND"
    blend: np.ndarray | None = None  # second picture of blended ground
    tint: tuple = (1.0, 1.0, 1.0)
    unlit: bool = False
    additive: bool = False  # light shafts and glows: added on top
    glow: bool = False  # the picture's alpha says where it lights itself
    water: bool = False
    missing: bool = False


def measuring(name: str) -> np.ndarray | None:
    """Our own copy of the look of Valve's measuring textures (dev/...), which
    unfinished maps are built from and the pack does not have: a plain grey, or
    orange or grey with a grid."""
    short = name.rsplit("dev/", 1)[-1]
    if short.startswith("reflectivity_"):
        part = "".join(c for c in short[13:15] if c.isdigit())
        return flat((round(255 * (int(part or 50) / 100) ** (1 / 2.2)),) * 3)
    if not short.startswith(("dev_measure", "graygrid", "dev_hazzardstripe")):
        return None
    y, x = np.mgrid[0:512, 0:512]
    if "hazzard" in short:
        stripe = ((x + y) // 64 % 2 == 0)[..., None]
        color = np.where(stripe, (214, 170, 40), (45, 42, 38))
    else:
        orange = short in ("dev_measuregeneric01", "dev_measurewall01a", "dev_measurewall01b", "dev_measurecrate01")
        base = np.array((203, 116, 42) if orange else (92, 92, 92))
        thin = (x % 64 < 2) | (y % 64 < 2)
        thick = (x % 256 < 5) | (y % 256 < 5)
        color = np.where(thick[..., None], base * 0.35 + 165, np.where(thin[..., None], base * 0.75 + 48, base))
    return np.dstack([color.astype(np.uint8), np.full((512, 512), 255, np.uint8)])


def flat(color, alpha=255) -> np.ndarray:
    return np.full((4, 4, 4), (*color, alpha), dtype=np.uint8)


def game_files(game_dir: str, textures_zip: str) -> list:
    """The game's own files: the dedicated server's archives, then the stock
    textures, which the server does not ship, from a zip (pack_textures.py)."""
    systems = []
    for part in ("tf/tf2_misc_dir.vpk", "hl2/hl2_misc_dir.vpk"):
        path = os.path.join(game_dir, part)
        if os.path.exists(path):
            systems.append(VPKFileSystem(path))
    if textures_zip:
        systems.append(ZipFileSystem(textures_zip))
    return systems


def open_filesystem(systems: list, pak: zipfile.ZipFile | None) -> FileSystemChain:
    chain = FileSystemChain()
    if pak is not None:
        chain.add_sys(ZipFileSystem("pakfile", pak))
    for system in systems:
        chain.add_sys(system)
    return chain


def _numbers(text: str) -> list:
    out = []
    for part in text.strip("[]{} \"").split()[:3]:
        try:
            out.append(float(part))
        except ValueError:
            return []
    return out


class Library:
    def __init__(self, fsys: FileSystemChain, max_size: int = 1024):
        self.fsys = fsys
        self.max_size = max_size
        self.materials: dict[str, WebMaterial | None] = {}
        self.textures: dict[str, np.ndarray | None] = {}

    def material_exists(self, name: str) -> bool:
        return f"materials/{name}.vmt" in self.fsys

    def _read_material(self, name: str) -> Material | None:
        path = f"materials/{name}.vmt"
        try:
            with self.fsys[path].open_str() as handle:
                material = Material.parse(handle, path)
        except Exception:  # not there, or not readable
            return None
        try:
            return material.apply_patches(self.fsys)
        except Exception:  # A broken include: use the material as it is.
            return material

    def _texture(self, name: str) -> np.ndarray | None:
        name = name.lower().replace("\\", "/").strip().lstrip("/").removesuffix(".vtf")
        if name in self.textures:
            return self.textures[name]
        result = None
        try:
            with self.fsys[f"materials/{name}.vtf"].open_bin() as handle:
                image = VTF.read(handle).get().to_PIL().convert("RGBA")
            scale = self.max_size / max(image.size)
            if scale < 1:
                size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
                # Colour and alpha apart: together, colour goes black
                # wherever the alpha is 0.
                rgb = image.convert("RGB").resize(size, Image.BILINEAR, reducing_gap=2)
                rgb.putalpha(image.getchannel("A").resize(size, Image.BILINEAR))
                image = rgb
            result = np.asarray(image, dtype=np.uint8)
        except Exception:
            result = None
        self.textures[name] = result
        return result

    def get(self, name: str) -> WebMaterial | None:
        """The material, None when the game does not draw it, or a grey
        stand-in marked `missing`."""
        name = name.lower().replace("\\", "/").removesuffix(".vmt")
        if name not in self.materials:
            self.materials[name] = self._load(name)
        return self.materials[name]

    def missing(self) -> WebMaterial:
        return WebMaterial("missing", flat((MISSING_GREY,) * 3), missing=True)

    def _load(self, name: str) -> WebMaterial | None:
        if name.startswith(SKIP_PREFIXES):
            return None
        material = self._read_material(name)
        if material is None:
            return self.missing()
        shader = material.shader.lower()
        if shader == "water":
            return self._water(name, material)
        if shader in SKIP_SHADERS or material.get("$nodraw", "0") == "1" or material.get("%compilenodraw", "0") == "1":
            return None
        return self._web(name, material, shader)

    def _water(self, name: str, material: Material) -> WebMaterial:
        color = WATER_COLOR
        text = material.get("$fogcolor", "")
        values = _numbers(text)
        if len(values) == 3:
            scale = 1.0 if "{" in text or max(values) > 1.0 else 255.0
            color = tuple(int(min(255, max(0, v * scale))) for v in values)
        return WebMaterial(name, flat(color, 235), "BLEND", unlit=True, water=True)

    def _web(self, name: str, material: Material, shader: str) -> WebMaterial | None:
        on = lambda flag: material.get(flag, "0").strip() == "1"  # noqa: E731
        base = material.get("$basetexture")
        image = self._texture(base) if base else None
        if image is None and base and "dev/" in base.lower().replace("\\", "/"):
            image = measuring(base.lower().replace("\\", "/"))
        if image is None:
            if shader in UNLIT or on("$additive") or on("$translucent"):
                return None  # a glow or glass without a picture: nothing to see
            return self.missing()
        additive = on("$additive")
        alpha = "OPAQUE"
        if additive or on("$translucent"):
            alpha = "BLEND"
        elif on("$alphatest"):
            alpha = "MASK"
        if alpha != "OPAQUE" and not additive and image[..., 3].min() > 250:
            alpha = "OPAQUE"
        tint = (1.0, 1.0, 1.0)
        color = material.get("$color2") or material.get("$color")
        if color:
            values = _numbers(color)
            if len(values) == 3:
                tint = tuple(v / 255.0 if "{" in color else v for v in values)
        blend = None
        second = material.get("$basetexture2")
        if second and "transition" in shader or second and "blend" in shader:
            blend = self._texture(second)
        glow = on("$selfillum") and alpha == "OPAQUE" and not material.get("$selfillummask", "")
        return WebMaterial(name, image, alpha, blend, tint, shader in UNLIT, additive, glow)
