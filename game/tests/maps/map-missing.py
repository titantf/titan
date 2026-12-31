#!/usr/bin/env python3
"""What a TF2 map asks for that no player has: wall materials, props, pictures and sounds that are neither packed in the
map nor part of the game (titantf/titan#3707). Players see purple and black squares, ERROR signs, or hear nothing.

  map-missing.py <map | file.bsp | file.bsp.bz2> [...]     a map name is read from our FastDL
  map-missing.py --vote "Freak Fortress"                   every map of that group of umc_mapcycle.txt
  map-missing.py --find "crane_hook,net.vmt" --out <folder> <maps>    which of these maps pack a file with such a name

The names of the game's own files come from the public lists of SteamTracking/GameTracking-TF2 (--lists <folder> keeps
them), so it needs no game. Only Python, nothing to install. .github/workflows/map-missing.yml runs it.

What it says of a map:
  bad     players see it: a wall or a prop without its material, a material without its main picture, a prop without its
          model, a sky without sides, a team without a spawn point
  small   hardly seen or only heard: bump maps, sprites, sounds that the map plays by file name, sounds of its
          soundscapes and sound lists, its own particle effects and their materials
A file that only our FastDL has is named as such: players get it only on a server that tells them to download it.
"""
import argparse
import bz2
import collections
import concurrent.futures
import hashlib
import http.client
import io
import lzma
import os
import re
import struct
import sys
import tempfile
import urllib.error
import urllib.request
import zipfile

FASTDL = "https://zeus.titan.tf/tf/"
LISTS = "https://raw.githubusercontent.com/SteamTracking/GameTracking-TF2/master/"
LIST_NAMES = ["tf/tf2_misc_dir", "tf/tf2_textures_dir", "tf/tf2_sound_misc_dir", "tf/tf2_sound_vo_english_dir", "hl2/hl2_misc_dir",
              "hl2/hl2_textures_dir", "hl2/hl2_sound_misc_dir", "hl2/hl2_sound_vo_english_dir", "platform/platform_misc_dir"]
CYCLE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../custom/hub/umc_mapcycle.txt")
LUMP_ENTITIES, LUMP_GAME, LUMP_PAK, LUMP_TEXSTRINGS, LUMP_TEXTABLE = 0, 35, 40, 43, 44
LUMP_TEXDATA, LUMP_TEXINFO = 2, 6
# Lumps whose rows name a texinfo: number, size of a row, where the texinfo is. Walls, walls in HDR, overlays, water overlays.
DRAWN = ((7, 56, 10), (58, 56, 10), (45, 352, 4), (50, 1120, 4))
MAIN = {"$basetexture", "$basetexture2"}
SMALL = {"$bumpmap", "$bumpmap2", "$normalmap", "$detail", "$envmapmask", "$phongexponenttexture", "$selfillummask", "$blendmodulatetexture", "$lightwarptexture"}
# Drawn by the game itself, or never.
NEVER = ("tools/", "_rt_", "env_cubemap", "engine/", "white", "black", "error")
# Entities that only the map editor draws: their models never show in the game.
UNSEEN = ("info_player_teamspawn", "info_teleport_destination", "path_track")


def get(url, missing=None):
    request = urllib.request.Request(url, headers={"User-Agent": "Half-Life 2"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(request, timeout=120) as answer:
                return answer.read()
        except urllib.error.HTTPError as error:
            if error.code in (403, 404):
                return missing
            if attempt == 2:
                raise
        except (OSError, http.client.HTTPException):  # the second one: a download that breaks off
            if attempt == 2:
                raise


def on_fastdl(path):
    request = urllib.request.Request(FASTDL + urllib.request.quote(path) + ".bz2", headers={"User-Agent": "Half-Life 2"}, method="HEAD")
    try:
        with urllib.request.urlopen(request, timeout=30):
            return True
    except OSError:
        return False


def game_files(folder):
    names = set()
    os.makedirs(folder, exist_ok=True)
    for name in LIST_NAMES:
        path = os.path.join(folder, os.path.basename(name) + ".txt")
        if not os.path.exists(path):
            data = get(LISTS + name + ".txt")
            if not data:
                sys.exit(f"no list {name}")
            with open(path, "wb") as handle:
                handle.write(data)
        with open(path, encoding="utf-8", errors="replace") as handle:
            names.update(line.split(" CRC:")[0].strip().lower() for line in handle)
    if len(names) < 50000:
        sys.exit(f"the lists of the game's files name only {len(names)} files")
    return names


def unlzma(data):
    if data[:4] != b"LZMA":
        return data
    size, packed = struct.unpack_from("<II", data, 4)
    props = data[12]
    settings = {"id": lzma.FILTER_LZMA1, "lc": props % 9, "lp": props // 9 % 5, "pb": props // 45,
                "dict_size": struct.unpack_from("<I", data, 13)[0]}
    return lzma.LZMADecompressor(lzma.FORMAT_RAW, filters=[settings]).decompress(data[17:17 + packed], size)


def clean(name):
    # Spaces stay: some maps have files with a space at the end of the name, and name them so.
    name = re.sub(r"/+", "/", name.lower().replace("\\", "/")).lstrip("/")
    while "/../" in name:
        name = re.sub(r"[^/]+/\.\./", "", name, count=1)
    return name


def text(data, at):
    return data[at:data.index(b"\0", at)].decode("latin-1")


class Map:
    def __init__(self, data):
        if data[:4] != b"VBSP":
            raise ValueError("not a map")
        self.data = data
        self.pak = {}
        with zipfile.ZipFile(io.BytesIO(self.raw(LUMP_PAK))) as pak:
            for info in pak.infolist():
                self.pak[clean(info.filename)] = pak.read(info)
        self.walls = self.drawn_walls()
        blob = unlzma(self.raw(LUMP_ENTITIES)).decode("latin-1")
        self.entities = [re.findall(r'"([^"]*)"\s+"([^"]*)"', block) for block in re.split(r"\n\}", blob)]
        self.entities = [entity for entity in self.entities if entity]
        self.props = self.static_props()

    def raw(self, lump):
        at, size = struct.unpack_from("<ii", self.data, 8 + lump * 16)
        return self.data[at:at + size]

    def drawn_walls(self):
        """The materials on a surface. The list of names has more: a map keeps the name of a material that it draws nowhere."""
        strings = unlzma(self.raw(LUMP_TEXSTRINGS))
        names = [clean(text(strings, at)) for (at,) in struct.iter_unpack("<i", unlzma(self.raw(LUMP_TEXTABLE)))]
        data = unlzma(self.raw(LUMP_TEXDATA))
        info = unlzma(self.raw(LUMP_TEXINFO))
        used = set()
        for lump, size, at in DRAWN:
            rows = unlzma(self.raw(lump))
            used.update(struct.unpack_from("<h", rows, row + at)[0] for row in range(0, len(rows) - size + 1, size))
        found = {struct.unpack_from("<i", info, number * 72 + 68)[0] for number in used if 0 <= number < len(info) // 72}
        return sorted({names[struct.unpack_from("<i", data, number * 32 + 12)[0]] for number in found if number >= 0})

    def static_props(self):
        lump = self.raw(LUMP_GAME)
        if len(lump) < 4:
            return []
        rows = [struct.unpack_from("<4sHHii", lump, 4 + i * 16) for i in range(struct.unpack_from("<i", lump)[0])]
        for i, (name, flags, _version, at, size) in enumerate(rows):
            if name != b"prps":
                continue
            if flags & 1:  # packed: the next part tells where it ends
                end = rows[i + 1][3] if i + 1 < len(rows) else at + size + 17
                props = unlzma(self.data[at:max(end, at + 17)])
            else:
                props = self.data[at:at + size]
            count = struct.unpack_from("<i", props)[0]
            names = [clean(props[4 + n * 128:132 + n * 128].split(b"\0")[0].decode("latin-1")) for n in range(count)]
            at = 4 + count * 128
            at += 4 + struct.unpack_from("<i", props, at)[0] * 2
            total = struct.unpack_from("<i", props, at)[0]
            size = (len(props) - at - 4) // total if total else 0
            # In every version of the list: 24 bytes of place, the model's number, 6 more bytes, the skin.
            rows = (struct.unpack_from("<H6xi", props, at + 28 + n * size) for n in range(total))
            return sorted({(names[model], skin) for model, skin in rows if model < count})
        return []


class Check:
    def __init__(self, game, found, name):
        self.game, self.map, self.name = game, found, name
        self.bad, self.small = collections.OrderedDict(), collections.OrderedDict()
        self.seen = {}

    def has(self, path):
        return path in self.map.pak or path in self.game

    def below(self, name, ending):
        """The name below materials/. Some maps have a folder materials/ in there, and mean that one (#5258)."""
        return name if self.has(f"materials/{name}{ending}") else name.removeprefix("materials/")

    def note(self, where, path, what):
        where.setdefault(path, what)

    def material(self, name, who, level):
        """A material by name, without materials/ and .vmt."""
        name = self.below(clean(name).removesuffix(".vmt"), ".vmt")
        if not name or name.startswith(NEVER):
            return
        path = f"materials/{name}.vmt"
        if not self.has(path):
            self.note(level, path, who)
            return
        if path in self.map.pak and path not in self.seen:
            self.seen[path] = True
            self.pictures(path, who, level)

    def pictures(self, path, who, level):
        """The pictures that a packed material names. Materials of the game are taken to be whole."""
        source = re.sub(r"//[^\n]*", "", self.map.pak[path].decode("latin-1"))
        source = re.split(r"(?i)\"?proxies\"?\s*\{", source)[0]
        source = re.sub(r'(?i)"?[<\w]*_?dx[678]\w*"?\s*\{[^{}]*\}', "", source)  # only for graphics cards of 2003
        for key, quoted, plain in re.findall(r'"?([$%\w]+)"?[ \t]+(?:"([^"\n]*)"|([^\s"{}]+))', source):
            key, value = key.lower(), quoted or plain
            if key == "include":
                self.material(value.strip(), f"{who}, through {path}", level)
            if key not in MAIN and key not in SMALL:
                continue
            picture = self.below(clean(value.strip()).removesuffix(".vtf"), ".vtf")
            if not picture or picture.startswith(NEVER) or picture.startswith("["):
                continue
            picture = f"materials/{picture}.vtf"
            if not self.has(picture):
                self.note(level if key in MAIN else self.small, picture, f"{key} of {path} ({who})")

    def model(self, name, who, skin=0):
        name = clean(name)
        if not name.endswith(".mdl"):
            return
        if not self.has(name):
            self.note(self.bad, name, who)
            return
        if name not in self.map.pak or (name, skin) in self.seen:
            return
        self.seen[name, skin] = True
        data = self.map.pak[name]
        for part in (".vvd", ".dx90.vtx"):
            if not self.has(name[:-4] + part):
                self.note(self.bad, name[:-4] + part, who)
        textures, first, folders, folder_at = struct.unpack_from("<4i", data, 204)
        refs, families, skins = struct.unpack_from("<3i", data, 220)
        paths = [clean(text(data, struct.unpack_from("<i", data, folder_at + 4 * i)[0])) for i in range(folders)]
        row = skin if 0 <= skin < families else 0
        for ref in sorted(self.drawn(data)):
            i = struct.unpack_from("<h", data, skins + 2 * (row * refs + ref))[0] if ref < refs else ref
            if not 0 <= i < textures:
                continue
            at = first + i * 64
            texture = clean(text(data, at + struct.unpack_from("<i", data, at)[0]))
            options = [clean(f"{path}/{texture}") for path in paths] or [texture]
            there = next((option for option in options if self.has(f"materials/{option}.vmt")), options[0])
            self.material(there, f"model {name}", self.bad)

    @staticmethod
    def drawn(data):
        """The pictures by number that the first choice of each body part draws: models name more than they use."""
        found = set()
        parts, part_at = struct.unpack_from("<2i", data, 232)
        for part in range(part_at, part_at + parts * 16, 16):
            choices, _base, model = struct.unpack_from("<3i", data, part + 4)
            if choices:
                meshes, mesh_at = struct.unpack_from("<2i", data, part + model + 72)
                found.update(struct.unpack_from("<i", data, part + model + mesh_at + mesh * 116)[0] for mesh in range(meshes))
        return found

    def sound(self, name, who):
        sound = "sound/" + re.sub(r"^[*#@<>^)}$!?]+", "", clean(name)).removeprefix("sound/")
        if not self.has(sound):
            self.note(self.small, sound, who)

    def scripts(self):
        """The map's own soundscapes and sound lists, and the particle effects that it brings."""
        for path, data in self.map.pak.items():
            if re.fullmatch(r"(scripts/soundscapes?_.*|scripts/game_sounds.*|maps/.*_level_sounds)\.txt", path):
                lines = re.sub(r"//[^\n]*", "", data.decode("latin-1"))
                for name in re.findall(r'(?i)"?\bwave"?[ \t]+"?([^"\n]+\.(?:wav|mp3))', lines):
                    self.sound(name, path)
            elif re.fullmatch(r"maps/.*_particles\.txt", path):
                for name in re.findall(r'(?i)"file"\s+"!?([^"]+\.pcf)"', data.decode("latin-1")):
                    if not self.has(clean(name)):
                        self.note(self.small, clean(name), path)
            elif path.endswith(".pcf"):
                for name in sorted(set(re.findall(rb"(?i)[\w /\\.()-]+\.vmt(?=\0)", data))):
                    self.material(name.decode("latin-1"), path, self.small)

    def run(self):
        for wall in self.map.walls:
            self.material(wall, "a wall", self.bad)
        for prop, skin in self.map.props:
            self.model(prop, "a prop", skin)
        teams = collections.Counter()
        for entity in self.map.entities:
            keys = {key.lower(): value for key, value in entity}
            kind = keys.get("classname", "").lower()
            if kind == "worldspawn" and keys.get("skyname"):
                for side in ("rt", "lf", "ft", "bk", "up", "dn"):
                    self.material(f"skybox/{keys['skyname']}{side}", "the sky", self.bad)
            if kind == "info_player_teamspawn":
                teams[keys.get("teamnum", "0")] += 1
            for key, value in entity:
                low = clean(value)
                who = f"{kind} {keys.get('targetname', '')}".strip()
                if low.endswith(".mdl") and "," not in low and "\x1b" not in low and kind not in UNSEEN:
                    self.model(low, who, int(keys["skin"]) if re.fullmatch(r"\d+", keys.get("skin", "")) else 0)
                elif low.endswith(".vmt") and "," not in low and "\x1b" not in low:
                    self.material(low, who, self.small)
                elif key.lower() == "texture" and kind in ("infodecal", "info_overlay", "move_rope", "keyframe_rope"):
                    self.material(low, who, self.small)
                for sound in re.split(r"[,\x1b]", low):
                    if not sound.endswith((".wav", ".mp3")):
                        continue
                    # "play": a map that has the console play it, "message": AddOutput gives a speaker another sound (#5403).
                    self.sound(re.sub(r"^(play(gamesound)?|message) ", "", sound), who)
        self.scripts()
        # Team 0 spawn points are for both.
        for team, colour in (("2", "RED"), ("3", "BLU")):
            if not teams[team] and not teams["0"]:
                self.note(self.bad, f"spawn point of {colour}", "no info_player_teamspawn")
        for where in (self.bad, self.small):
            for path in where:
                if path.startswith(("materials/", "models/", "sound/")) and on_fastdl(path):
                    where[path] += ", only our FastDL has it"
        return self


def group(title):
    with open(CYCLE, encoding="utf-8", errors="replace") as handle:
        lines = [line.split("//")[0].strip() for line in handle]
    if f'"{title}"' not in lines:
        sys.exit(f'no group "{title}" in umc_mapcycle.txt')
    maps = []
    for line in lines[lines.index(f'"{title}"') + 2:]:
        if line == "}":
            return maps
        entry = re.match(r'"([\w-]+)"\s*\{', line)
        if entry:
            maps.append(entry.group(1))
    return maps


def load(name):
    if os.path.exists(name):
        with open(name, "rb") as handle:
            data = handle.read()
    else:
        if not re.fullmatch(r"[\w-]+", name):
            raise ValueError("bad map name")
        data = get(f"{FASTDL}maps/{name}.bsp.bz2")
        if data is None:
            raise ValueError("not on our FastDL")
    return bz2.decompress(data) if data[:3] == b"BZh" else data


def find(job):
    """What this map packs with one of these parts in its path; the files go to a folder, each content once."""
    name, parts, out = job
    try:
        packed = Map(load(name)).pak
    except (ValueError, OSError, EOFError, IndexError, struct.error, zipfile.BadZipFile, lzma.LZMAError) as error:
        return f"- {name}: cannot be read: {error}"
    lines = []
    for path, data in packed.items():
        if not any(part in path for part in parts):
            continue
        digest = hashlib.sha1(data).hexdigest()
        lines.append(f"- {name}: `{path}` {len(data)} bytes, {digest}")
        if out:
            target = os.path.join(out, digest[:10], *[re.sub(r"[^\w. ()-]", "_", step) for step in path.split("/") if step not in ("", ".", "..")])
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as handle:
                handle.write(data)
    return "\n".join(lines)


GAME = set()


def ready(lists):
    GAME.update(game_files(lists))


def look(name):
    """The report of one map, and whether something bad is in it."""
    short = re.sub(r"\.bsp(\.bz2)?$", "", os.path.basename(name))
    try:
        check = Check(GAME, Map(load(name)), short).run()
    except (ValueError, OSError, EOFError, IndexError, struct.error, zipfile.BadZipFile, lzma.LZMAError) as error:
        return f"## {short}\n- bad: cannot be read: {error}\n", True
    lines = [f"## {short}", f"{len(check.map.walls)} wall materials, {len(check.map.props)} props, {len(check.map.pak)} packed files: "
             f"{len(check.bad)} bad, {len(check.small)} small"]
    for level, where in (("bad", check.bad), ("small", check.small)):
        lines += [f"- {level}: `{path}`: {who}" for path, who in where.items()]
    return "\n".join(lines) + "\n", bool(check.bad)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("maps", nargs="*")
    parser.add_argument("--vote", action="append", default=[])
    parser.add_argument("--find", default="", help="parts of file paths, split by commas")
    parser.add_argument("--out", help="folder for the files that --find finds")
    parser.add_argument("--lists", default=os.path.join(tempfile.gettempdir(), "tf2-file-lists"))
    args = parser.parse_args()
    maps = args.maps + [name for title in args.vote for name in group(title)]
    if not maps:
        parser.error("no map")
    parts = [part.strip().lower() for part in args.find.split(",") if part.strip()]
    if parts:
        with concurrent.futures.ProcessPoolExecutor(min(4, len(maps))) as pool:
            for lines in pool.map(find, [(name, parts, args.out) for name in maps]):
                if lines:
                    print(lines, flush=True)
        return
    game_files(args.lists)
    broken = 0
    # A few maps at a time: each worker reads the game's lists once.
    with concurrent.futures.ProcessPoolExecutor(min(4, len(maps)), initializer=ready, initargs=(args.lists,)) as pool:
        for report, bad in pool.map(look, maps):
            print(report, flush=True)
            broken += bad
    print(f"{len(maps)} maps, {broken} with something bad")


if __name__ == "__main__":
    main()
