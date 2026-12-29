"""What the players of x1000-cosmetics-scenes wear, as the Game API says it (plugin-cost/cosmetics.sh).

api.py takes it only with a third argument: the file with the outfit that everybody has on now, none, pets, skins, titles
or all. In that test the bots are players with made-up SteamIDs, STEAM and then their number in the game. The game holds
one call open to hear of a change and then asks for the profile again, so a new outfit gets to it the way it does live.
"""
import json
import time
import zlib
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

STEAM = "765611980000000"
HOLD = 20
CLASSES = ("scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer")
# Of pets.cfg: most walk with the path finding of the game's bosses, six fly, the tank has three parts more. All
# with a model of TF2 itself.
PETS = (1, 4, 5, 8, 41, 42, 47, 50, 72, 77, 78, 80, 84, 92, 100, 104, 105, 107, 109, 110, 118, 135, 143, 154)
SKINS = ("Golden", "Silver", "Ice", "Fox Tail")
HATS = ("dueler", "bmoc", "wiki_cap")
EFFECT = "hat superrare_burning1"
SWEEP = "sweep 4 FF4040 FFE040 40FF80"
BACKBLINGS = ("traffic_cone", "bucket", "milk_jug", "wall_clock", "oil_drum", "lantern", "jack_o_lantern", "gargoyle", "great_sword")


def hats(slot, count):
    """`count` Mini Hats on each other, the second one Unusual."""
    worn = {}
    for i, hat in enumerate(HATS[:count]):
        worn[f"{slot}{i + 1}"] = {"type": "Mini Hat", "name": f"Mini Hat: {hat}", "function": hat}
        if i == 1:
            worn[f"{slot}{i + 1}"]["unusual"] = EFFECT
    return worn


def pet_slots(player):
    """A pet with a title, an Unusual effect and one to three hats."""
    species = PETS[player % len(PETS)]
    pet = {
        "species": species, "copy": f"copy-{player}-{species}", "name": "Hopper", "size": 100, "level": 3, "mood": "calm",
        "hunger": "fed", "title": "Good Friend", "titleColour": "FF8040",
    }
    slot = {"type": "Pet", "name": "Test pet", "quality": "Rare", "unusual": EFFECT, "pet": pet}
    return {"pet": slot, **hats("pethat", player % 3 + 1)}


def title_slots(player):
    """A trail and a Backbling, and what an Engineer's buildings wear. The game's own sprite: everybody has it."""
    return {
        "trail": {
            "type": "Trail", "name": "Test trail", "function": "materials/sprites/laserbeam.vmt",
            "paint": SWEEP if player % 2 else "40A0FF",
        },
        "backbling": {"type": "Backbling", "name": "Test Backbling", "function": BACKBLINGS[player % len(BACKBLINGS)]},
        "buildingtitle": {
            "type": "Building Title", "name": "Building Title: Keep Off", "function": "40A0FF", "unusual": EFFECT,
        },
        **hats("buildinghat", 3),
    }


def sections(player, outfit):
    """The four sections of a profile that hold what a player wears."""
    slots, cosmetics = {}, {}
    profile = {"level": 10, "score": 1000, "plus": {"active": outfit in ("skins", "all")}}
    if outfit in ("pets", "all"):
        slots.update(pet_slots(player))
    if outfit in ("titles", "all"):
        slots.update(title_slots(player))
        profile["title"] = {"name": "Titan of Titans", "color": "FFC040", "unusual": EFFECT}
        if player % 2: # an entity for each letter, for half of them
            profile["title"]["gradient"] = SWEEP
    if outfit in ("skins", "all"):
        cosmetics["skins"] = dict.fromkeys(CLASSES, SKINS[player % len(SKINS)])
    return {"profile": profile, "loadout": {"slots": slots}, "cosmetics": cosmetics, "settings": {"sprayRulesSeen": 1}}


def flat(value, path, out):
    """As the website flattens a section: text values by their path."""
    if isinstance(value, dict):
        for key, inner in value.items():
            flat(inner, f"{path}.{key}", out)
    else:
        out[path] = str(int(value)) if isinstance(value, bool) else str(value)
    return out


def number(steam):
    """The player's number in the game, or None for somebody else."""
    rest = steam[len(STEAM):]
    return int(rest) if steam.startswith(STEAM) and len(rest) == 2 and rest.isdecimal() else None


class Players:
    def __init__(self, path):
        self.path = Path(path)

    def rev(self):
        """When the outfit was written, in digits of one length: the game asks again only for a higher one."""
        return f"{self.path.stat().st_mtime_ns:019d}"

    def snapshot(self, path):
        """The outfit, the profile and its rev for GET /players/<SteamID>/snapshot; None for another path."""
        parts = path.strip("/").split("/")
        player = number(parts[1]) if len(parts) == 3 and parts[0] == "players" and parts[2] == "snapshot" else None
        if player is None:
            return None
        rev = self.rev() # first: with an outfit that is newer than its rev the game only asks once more
        outfit = self.path.read_text(encoding="utf-8").strip()
        all_of_it = sections(player, outfit)
        return outfit, rev, {
            "flat": {name: flat(section, name, {}) for name, section in all_of_it.items()},
            "sections": all_of_it,
            "revs": dict.fromkeys(all_of_it, rev),
        }

    def revs(self, url, steam_ids):
        """Held until something changed since the game's last cursor, as the website does."""
        since = parse_qs(urlsplit(url).query).get("since", [""])[0]
        players = [steam for steam in steam_ids if number(steam) is not None]
        end = time.monotonic() + HOLD
        while True:
            revs = {steam: dict.fromkeys(("profile", "loadout", "cosmetics", "settings"), self.rev()) for steam in players}
            cursor = f"c{zlib.crc32(json.dumps(revs, sort_keys=True).encode()):08x}"
            if cursor != since or time.monotonic() > end:
                return {"revs": revs, "hot": {}, "notices": [], "cursor": cursor, "wait": HOLD}
            time.sleep(0.1)
