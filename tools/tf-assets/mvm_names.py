"""The names the Mission Maker's pickers offer (titantf/titan#1618): wave bar
icons, sounds, particles, models, map objects with the orders they take, and
what each MvM map calls its spawn points, paths and relays. Names only, read
from an installed TF2 and from the missions in this repo; nothing is made up.

  python -I tools/tf-assets/mvm_names.py --game <tf> --repo .

Writes apps/web/src/lib/mvm/names/*.json, which the site loads when a picker
opens, and packages/contracts/src/mvm/map-spawns.json, which the server checks
missions with too. Each list is one line of names per folder or group, so a TF2 update
shows as a short diff. A leading + marks a name the repo's missions use. Rerun
it after a TF2 update or when missions are added.
"""

import argparse
import collections
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# python -I leaves the script's own folder off sys.path; the readers live next to it.
sys.path.insert(0, HERE)

from bsp import read_bsp  # noqa: E402
from fgd import read_fgd  # noqa: E402
from pcf import read_pcf  # noqa: E402
from pop_names import names_in, read_blocks, walk  # noqa: E402
from toolkit import DEFAULT_GAME  # noqa: E402
from trade_goods import write_json  # noqa: E402
from vdf import decode_text  # noqa: E402
from vpk import Vpk  # noqa: E402

GAME_ARCHIVES = ("tf2_misc_dir.vpk", "tf2_textures_dir.vpk", "tf2_sound_misc_dir.vpk", "tf2_sound_vo_english_dir.vpk")
MISSIONS = ("population", "population-community", os.path.join("potato-memes", "scripts", "population"))
SOUND_MANIFEST = "scripts/game_sounds_manifest.txt"
PARTICLE_MANIFEST = "particles/particles_manifest.txt"
ICON = "materials/hud/leaderboard_class_"
RAFMOD_INPUTS = os.path.join(HERE, "lists", "mvm-rafmod-inputs.txt")
# The packs every titan.tf player and server has; a map's own files are not in them.
PACKS = ("core", "mode-mvm", "potato-memes", "fastdl")
# Robot, announcer and Mann vs Machine voice lines. Other voice lines come in
# when a mission plays them: there are over ten thousand.
VOICE = re.compile(r"^vo/(announcer_|mvm|compmode/|halloween_|items/)")
VOICE_SCRIPTS = "scripts/game_sounds_vo.txt"
# Hats, medals and broken bits: thousands of models no mission shows.
WORN = re.compile(
    r"^models/(workshop(_partner)?/player|player/(items|gibs|hwm)|humans|.*gibs?/|workshop/cases|bots/gameplay_cosmetic|passtime/duffel)"
)
MIN_TAG_USES = 2


def joined(names, used=()):
    """A sorted line of names, the used ones marked with a +."""
    return " ".join(("+" if name.lower() in used else "") + name for name in sorted(set(names), key=str.lower))


def by_folder(paths, used, depth=None):
    """Full paths as folder to a line of file names, or as the first `depth`
    folders to a line of what is below them. A name with a space in it cannot
    stand in the line and TF2's few are leftovers of Half-Life 2."""
    folders = collections.defaultdict(list)
    for path in paths:
        if " " not in path:
            parts = path.split("/")
            cut = min(len(parts) - 1, depth or len(parts))
            folders["/".join(parts[:cut])].append("/".join(parts[cut:]))
    return {
        folder: joined(names, {name for name in names if f"{folder}/{name}".lstrip("/") in used})
        for folder, names in sorted(folders.items())
    }


class Game:
    """TF2's archives with Half-Life 2's behind them, the way the game looks."""

    def __init__(self, tf):
        base = os.path.join(os.path.dirname(tf.rstrip("/\\")), "hl2")
        self.tf = Vpk([os.path.join(tf, name) for name in GAME_ARCHIVES])
        self.hl2 = Vpk(sorted(glob.glob(os.path.join(base, "*_dir.vpk"))))

    def read(self, path):
        return self.tf.read(path) or self.hl2.read(path)

    def paths(self):
        return {*self.tf.paths(), *self.hl2.paths()}

    def listed(self, manifest):
        """The files a manifest of the game names that are there."""
        for _, _, value in walk(read_blocks(decode_text(self.read(manifest)))):
            data = self.read(value.lstrip("!")) if isinstance(value, str) else None
            if data:
                yield value.lstrip("!"), data


def sound_names(game, used):
    files = {p[len("sound/") :] for p in game.paths() if p.startswith("sound/") and p.endswith((".wav", ".mp3"))}
    kept = [name for name in files if not name.startswith("vo/") or VOICE.match(name) or name in used]
    seen, scripts = set(), {}
    for file, data in game.listed(SOUND_MANIFEST):
        group = os.path.basename(file)[: -len(".txt")].removeprefix("game_sounds").strip("_") or "game"
        names = [key for key, value in read_blocks(decode_text(data)) if isinstance(value, list) and " " not in key]
        if file == VOICE_SCRIPTS:
            names = [name for name in names if name.lower() in used or name.startswith(("Announcer.", "MVM"))]
        # A later script can only change the sounds of an earlier one.
        names = [name for name in names if name.lower() not in seen]
        seen.update(name.lower() for name in names)
        if names:
            scripts[group] = joined(names, used)
    return {"files": by_folder(kept, used), "scripts": scripts}


def particle_names(game, used):
    """Every effect the game loads, by the file it comes from."""
    seen, files = set(), {}
    for file, data in game.listed(PARTICLE_MANIFEST):
        names = [name for name in read_pcf(data) if name.lower() not in seen and " " not in name]
        seen.update(name.lower() for name in names)
        if names:
            files[os.path.basename(file)[: -len(".pcf")]] = joined(names, used)
    return files


def model_names(game, used):
    models = [p for p in game.paths() if p.startswith("models/") and p.endswith(".mdl")]
    return by_folder([p for p in models if p in used or not WORN.match(p)], used, 2)


def icon_names(game, assets, used):
    """TF2's own icons, those of titan.tf's packs, and those some maps bring."""
    stock = {p[len(ICON) : -len(".vmt")] for p in game.tf.paths() if p.startswith(ICON) and p.endswith(".vmt")}
    found = {"map": set(), "packs": set()}
    with open(assets, encoding="utf-8") as handle:
        for line in handle:
            path, _, where = line.strip().partition("\t")
            if path.startswith(ICON) and where in (*PACKS, "map"):
                found["map" if where == "map" else "packs"].add(path[len(ICON) : -len(".vmt")])
    groups = {"map": found["map"] - stock, "packs": found["packs"] - stock, "tf2": stock}
    return {group: joined(names, used) for group, names in groups.items()}


def weapon_classes(tf):
    """The entity classes of TF2's items: tf_weapon_bat, tf_wearable."""
    with open(os.path.join(tf, "scripts", "items", "items_game.txt"), encoding="utf-8", errors="replace") as handle:
        return set(re.findall(r'"item_class"\s+"(tf_wea\w+|saxxy)"', handle.read()))


def rafmod_inputs():
    with open(RAFMOD_INPUTS, encoding="utf-8") as handle:
        lines = [line.strip().partition(":") for line in handle if line.strip() and not line.startswith("#")]
    return {name: names.split() for name, _, names in lines}


def entity_names(tf, used):
    """Every map object class with its own orders and events; "*" is what all take."""
    classes = read_fgd(os.path.join(os.path.dirname(tf.rstrip("/\\")), "bin", "tf.fgd"))
    shared = {kind: set(classes["targetname"][kind]) for kind in ("inputs", "outputs")}
    extra = rafmod_inputs()
    listed = {name: entry for name, entry in classes.items() if entry["kind"] != "BaseClass"}
    out = {"inputs": {"*": joined([*shared["inputs"], *extra.pop("*")])}, "outputs": {"*": joined(shared["outputs"])}}
    for name in sorted({*listed, *extra}):
        entry = listed.get(name, {"inputs": [], "outputs": []})
        mark = "+" if name in used else ""
        for kind, more in (("inputs", extra.get(name, [])), ("outputs", [])):
            out[kind][mark + name] = joined([*(n for n in entry[kind] if n not in shared[kind]), *more])
    out["outputs"] = {name: names for name, names in out["outputs"].items() if names}
    return out


def map_names(tf, missions, spawns):
    """Per map: its spawn points, where tanks start and what waves set off."""
    paths, relays = collections.defaultdict(set), collections.defaultdict(set)
    known = sorted(spawns, key=len, reverse=True)
    for file, used in missions:
        name = next((known_map for known_map in known if file.startswith(known_map)), None)
        if name:
            paths[name] |= used["path"]
            relays[name] |= {n for n in used["target"] if not n.startswith("!")}
    for file in glob.glob(os.path.join(tf, "maps", "mvm_*.bsp")):
        name = os.path.basename(file)[: -len(".bsp")]
        entities = read_bsp(file).entities() if name in spawns else []
        # A path is its first point: the one no other point leads to.
        led_to = {e.get("target", "").lower() for e in entities if e.get("classname") == "path_track"}
        for entity in entities:
            kind = {"logic_relay": relays, "path_track": paths}.get(entity.get("classname"))
            point = entity.get("targetname", "").lower()
            if kind is not None and point and not (kind is paths and point in led_to):
                kind[name].add(point)
    return {
        kind: {name: joined(n for n in names if " " not in n) for name, names in sorted(table.items()) if names}
        for kind, table in (("paths", paths), ("relays", relays), ("spawns", spawns))
    }


def read_missions(repo, game):
    """(file name, the names it uses) of every mission here and of Valve's."""
    root = os.path.join(repo, "game", "custom", "mvm")
    files = [f for folder in MISSIONS for f in sorted(glob.glob(os.path.join(root, folder, "*.pop")))]
    for file in files:
        with open(file, encoding="utf-8", errors="replace") as handle:
            yield os.path.basename(file).lower(), names_in(handle.read())
    for path in sorted(p for p in game.tf.paths() if re.match(r"scripts/population/[^/]+\.pop$", p)):
        yield os.path.basename(path), names_in(decode_text(game.tf.read(path)))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--repo", default=os.path.join(HERE, "..", ".."))
    parser.add_argument("--out", help="one folder for all lists; default: their places in the repo")
    args = parser.parse_args(argv)
    game = Game(args.game)
    missions = list(read_missions(args.repo, game))
    uses = collections.defaultdict(collections.Counter)
    for _, found in missions:
        for kind, names in found.items():
            uses[kind].update(names)
    data = os.path.join(args.repo, "game", "custom", "mvm")
    with open(os.path.join(data, "map-spawns.json"), encoding="utf-8") as handle:
        spawns = json.load(handle)
    tags = [name for name, count in uses["tag"].items() if count >= MIN_TAG_USES and " " not in name]
    entities = entity_names(args.game, uses["entity"])
    maps = map_names(args.game, missions, spawns)
    lists = {
        "entity-inputs": entities["inputs"],
        "entity-outputs": entities["outputs"],
        "icons": icon_names(game, os.path.join(data, "mission-assets.txt"), uses["icon"]),
        "map-objects": {"paths": maps["paths"], "relays": maps["relays"]},
        "map-spawns": maps["spawns"],
        "models": model_names(game, uses["model"]),
        "particles": particle_names(game, uses["particle"]),
        "sounds": sound_names(game, uses["sound"]),
        "words": {"tags": joined(tags), "weapons": joined(weapon_classes(args.game), uses["weapon"])},
    }
    site = os.path.join(args.repo, "apps", "web", "src", "lib", "mvm", "names")
    shared = os.path.join(args.repo, "packages", "contracts", "src", "mvm")
    for name, value in lists.items():
        out = args.out or (shared if name == "map-spawns" else site)
        os.makedirs(out, exist_ok=True)
        write_json(os.path.join(out, f"{name}.json"), value)
    print(f"{len(missions)} missions read, {len(lists)} lists -> {args.out or args.repo}")


if __name__ == "__main__":
    main()
