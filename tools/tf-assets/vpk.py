"""Reading TF2's VPK archives directly, like GCFScape, so nothing has to be
extracted by hand. Shared by pipeline.py (items, icons) and anims.py (clips).

  game = Vpk([misc_dir_vpk, textures_dir_vpk])
  game.extract("models/player/soldier.mdl", work_tf_dir)  # bytes, or None
"""

import os
import re
import struct


def _read_cstr(handle):
    out = bytearray()
    while True:
        c = handle.read(1)
        if c in (b"\0", b""):
            return out.decode("utf-8", "replace")
        out += c


def _index_vpk(dir_path, index):
    base = dir_path[: -len("_dir.vpk")]
    with open(dir_path, "rb") as handle:
        signature, version, tree = struct.unpack("<III", handle.read(12))
        if signature != 0x55AA1234:
            raise ValueError(f"not a vpk: {dir_path}")
        if version == 2:
            handle.read(16)
        data_start = handle.tell() + tree
        while True:
            ext = _read_cstr(handle)
            if not ext:
                break
            while True:
                path = _read_cstr(handle)
                if not path:
                    break
                while True:
                    name = _read_cstr(handle)
                    if not name:
                        break
                    _crc, pre, arch, off, length, _term = struct.unpack("<IHHIIH", handle.read(18))
                    preload = handle.read(pre)
                    folder = path.strip()
                    full = (folder + "/" if folder else "") + name + "." + ext
                    index[full.lower()] = (dir_path, base, arch, off, length, preload, data_start)


def textures_vpk(game, fallback):
    """tf2_textures_dir.vpk of the game, or of `fallback` when the game's
    has no archives (a dedicated server ships the directory only)."""
    if os.path.exists(os.path.join(game, "tf2_textures_000.vpk")):
        return os.path.join(game, "tf2_textures_dir.vpk")
    return os.path.join(fallback, "tf2_textures_dir.vpk")


class Vpk:
    """Every file of some VPK directories, by lower-case path."""

    def __init__(self, dir_paths):
        self.index = {}
        for dir_path in dir_paths:
            _index_vpk(dir_path, self.index)

    def __len__(self):
        return len(self.index)

    def paths(self):
        return self.index.keys()

    def read(self, path):
        """The file's bytes, or None if no archive has it."""
        entry = self.index.get(path.lower())
        if entry is None:
            return None
        dir_path, base, arch, off, length, preload, data_start = entry
        if length == 0:
            return preload
        if arch == 0x7FFF:
            with open(dir_path, "rb") as handle:
                handle.seek(data_start + off)
                return preload + handle.read(length)
        with open(f"{base}_{arch:03d}.vpk", "rb") as handle:
            handle.seek(off)
            return preload + handle.read(length)

    def extract(self, path, root):
        """Writes one game file under `root`, kept from an earlier run if
        there; answers its bytes, or None."""
        path = path.lower()
        dest = os.path.join(root, *path.split("/"))
        if os.path.exists(dest):
            with open(dest, "rb") as handle:
                return handle.read()
        data = self.read(path)
        if data is None:
            return None
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "wb") as handle:
            handle.write(data)
        return data

    def extract_model(self, key, root):
        """Writes a model's own files (.mdl, .vvd, a .vtx) under `root`, by
        its path under models/ without .mdl. Answers the .mdl's bytes and
        None, or None and what is missing."""
        data = self.extract(f"models/{key}.mdl", root)
        if data is None:
            return None, "not in the game files"
        if self.extract(f"models/{key}.vvd", root) is None:
            return None, "no .vvd"
        if not any(self.extract(f"models/{key}{ext}", root) for ext in VTX_EXTENSIONS):
            return None, "no .vtx"
        return data, None


VTX_EXTENSIONS = (".dx90.vtx", ".dx80.vtx", ".sw.vtx", ".vtx")


def clean_path(path):
    """A game path as the VPK index keys it: forward slashes, lower case."""
    return re.sub(r"/+", "/", path.replace("\\", "/").lower().strip().strip("/"))
