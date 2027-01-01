#!/usr/bin/env python3
"""titan gamedata check: compares SourceMod gamedata with a TF2 server binary.

A wrong vtable offset makes a plugin call another function, and the server crashes (a plugin with
infinite ammo crashed the MvM server that way). Every TF2 update can move the offsets.

  gamedata-check.py SERVER_SRV_SO PATH... [--like DIR] [--quiet]

  PATH         gamedata files, or folders with *.txt; of SourceMod's own folders in it, the files it reads for TF2
               (with the values of custom/<the same name>, which win, as in SourceMod)
  --like DIR   of a folder PATH, only the files whose name is also in DIR (this repo's gamedata), those with a
               custom file, and SourceMod's own, with TF2_FILES
  --quiet      print only problems

Prints "WRONG file: key is OLD, must be NEW" for an offset and "STALE file: key ..." for a signature that
the binary does not have. Exit 0: no wrong offset, 1: a wrong offset, 2: the check could not run.
A stale signature alone does not fail the check: SourceMod refuses to load it, so nothing crashes.

How: the sections SourceMod reads for TF2 ("tf", and "#default" when it supports TF2), the "linux" or
"linux64" value that fits the binary. A key "Class::Method" is looked up in the first vtable of that
class, the one SDKCall and DHooks use on an entity; ALIAS names the function of other keys. Offsets of
struct members (SKIP) are not in a vtable: they are counted, not checked, except those in MEMBERS. A game function
that uses such a member has its offset in the code, so an offset that is not there is WRONG (issue 6363).
A patch writes bytes over the game's code at a fixed distance from the start of a function. When an update
moves that code, the write cuts an instruction in two and the server crashes on it (issue 2618). PATCHES
says which code belongs at each of those places, so a wrong place is WRONG too, with the right number.
SourceMod's own files use short names (SOURCEMOD), and its updater is off on our servers, so nothing else sees that an
update moved an offset that every plugin with a hook depends on.
SEARCHES are patches that the plugin looks for itself and counts. When an update changes that code, the
plugin runs without them: no crash, but nobody notices, so another number than expected is WRONG too.
Tested by scripts/game/gamedata-check.test.ts. Stdlib only.
"""
import argparse
import os
import re
import struct
import sys

GAMES = {"tf", "team fortress"}
ENGINES = {"tf2", "orangebox_valve"}
SKIP = re.compile(
    r"(?:^|::)m_|^sizeof\(|^(?:Patch|Payload|Offset)_"
    # cbasenpc, ff2: places in code or in an object
    r"|^(?:TheNavMesh|TheNavAreas|g_TouchTrace|GetCurrentCommand)$"
)
# Keys that do not name their function -> the function
ALIAS = {
    "AcceptInput": "CBaseEntity::AcceptInput",
    "CBaseObject::GetBaseHealth": "CObjectSentrygun::GetBaseHealth",  # no slot in CBaseObject itself
    "EquipWearable": "CTFPlayer::EquipWearable",
    "GiveNamedItem": "CTFPlayer::GiveNamedItem",
    "ISchemaAttributeTypeBase::BConvertStringToEconAttributeValue": "CSchemaAttributeType_String::BConvertStringToEconAttributeValue",
    "ISchemaAttributeTypeBase::BSupportsGame...": "CSchemaAttributeType_String::BSupportsGameplayModificationAndNetworking",
    "ISchemaAttributeTypeBase::InitializeNewEconAttributeValue": "CSchemaAttributeType_String::InitializeNewEconAttributeValue",
    "ISchemaAttributeTypeBase::UnloadEconAttributeValue": "CSchemaAttributeType_String::UnloadEconAttributeValue",
    "SetWinningTeam": "CTFGameRules::SetWinningTeam",
    "UpdateOnRemove": "CBaseEntity::UpdateOnRemove",
    "WeaponEquip": "CTFPlayer::Weapon_Equip",
}
# SourceMod's own folders: SDKHooks and SDKTools use these on players, entities and weapons. Their other
# offsets are not in a vtable of the server library: counted, not checked.
PLAYER_KEYS = """AcceptInput Activate Blocked CanBeAutobalanced CommitSuicide EndTouch Extinguish EyeAngles FireBullets
GetMaxHealth GetVelocity GiveAmmo Ignite OnTakeDamage OnTakeDamage_Alive PostThink PreThink RemovePlayerItem SetOwnerEntity
SetTransmit ShouldCollide Spawn StartTouch Teleport Think Touch TraceAttack Use VPhysicsUpdate Weapon_CanSwitchTo
Weapon_CanUse Weapon_Drop Weapon_Equip Weapon_GetSlot Weapon_Switch""".split()
SOURCEMOD_KEYS = {
    **{key: f"CTFPlayer::{key}" for key in PLAYER_KEYS},
    "GiveNamedItem": "CBasePlayer::GiveNamedItem",  # the short one, not TF2's own
    "GroundEntChanged": "CTFPlayer::NetworkStateChanged_m_hGroundEntity",
    "PlayerRunCmd": "CTFPlayer::PlayerRunCommand",
    "Reload": "CTFWeaponBase::Reload",
    "SetEntityModel": "CTFPlayer::SetModel",
    "WeaponEquip": "CTFPlayer::Weapon_Equip",
}
SOURCEMOD = ("sdkhooks.games", "sdktools.games")
# Files of the archives that plugins for TF2 depend on, not in this repo -> the names of their keys
SM_TF2_KEYS = {
    **{key: f"CTFPlayer::{key}" for key in ("ForceRespawn", "RemoveWearable")},
    **{key: f"CTFWeaponBase::{key}" for key in ("CalcIsAttackCriticalHelper", "CalcIsAttackCriticalHelperNoCrits")},
    "IsHolidayActive": "CTFGameRules::IsHolidayActive",
}
TF2_FILES = {"sm-tf2.games.txt": SM_TF2_KEYS, "tf2.utils.nosoop.txt": ALIAS}
# Functions with overloads -> the (mangled) arguments of the one the plugins call
ARGUMENTS = {
    "CBaseObject::CanBeUpgraded": "P9CTFPlayer",
    "CBasePlayer::GiveNamedItem": "PKci",
    "CTFPlayer::CommitSuicide": "bb",
    "CTFPlayer::GiveNamedItem": "PKciPK13CEconItemViewb",
    "CTFPlayer::NetworkStateChanged_m_hGroundEntity": "Pv",
    "CTFPlayer::RemoveAmmo": "ii",
    "CTFProjectile_SpellFireball::Explode": "PK10CGameTrace",
}
# Byte patterns known to be gone from the binary: the plugin runs without that patch (issue 613).
KNOWN_STALE = {
    "thriller.plugin.txt": {"ThrillerTaunt"},
}
# Patches without a check of their own: the code that must be at the place, and the function that is called
# just before it (None: the code alone is unique in the function).
IN_RESPAWN_ROOM = "_Z18PointInRespawnRoomPK11CBaseEntityRK6Vectorb"
PATCHES = {
    "randomizer.txt": {"PatchSig_IsPlayerClass": ("39 90", None)},  # cmp class
    "scp_sf.txt": {"Patch_ProcessMovement": ("c7 40 3c 00 00 02 44", None)},  # maximum speed = 520
    # test al, al; jnz
    "tfgo.txt": {
        "Patch_FlagTouch": ("84 c0 0f 85", IN_RESPAWN_ROOM),
        "Patch_PickupWeaponFromOther": ("84 c0 0f 85", IN_RESPAWN_ROOM),
        "Patch_RespawnRoomTouch": ("84 c0 0f 85", "_ZNK9CTFPlayer10HasTheFlagEP11ETFFlagTypei"),
    },
}
# Members of the item schema that tf_econ_data reads -> a game function that uses them, and how far from the
# member the place is that this function reads
PARTICLES = "39BInitAttributeControlledParticleSystemsEP9KeyValuesP10CUtlVectorI10CUtlString10CUtlMemoryIS3_iEE"
MEMBERS = {
    "CEconItemSchema::m_AttributeMap": ("_ZN15CEconItemSchema28GetAttributeDefinitionByNameEPKc", 0),
    "CEconItemSchema::m_EquipRegions": ("_ZNK15CEconItemSchema25GetEquipRegionIndexByNameEPKc", 0),
    "CEconItemSchema::m_mapAttributeControlledParticleSystems": (
        "_ZN15CEconItemSchema36GetAttributeControlledParticleSystemEi", 0),
    "CEconItemSchema::m_ParticleSystemTree": ("_ZN15CEconItemSchema36GetAttributeControlledParticleSystemEi", 4),
    "CEconItemSchema::m_CosmeticUnusualEffectList": (f"_ZN15CEconItemSchema{PARTICLES}", 0),
    "CEconItemSchema::m_WeaponUnusualEffectList": (f"_ZN15CEconItemSchema{PARTICLES}", 0),
    "CEconItemSchema::m_TauntUnusualEffectList": (f"_ZN15CEconItemSchema{PARTICLES}", 0),
    "CTFItemSchema::m_ItemSlotNames": (
        "_ZN13CTFItemSchema11BInitSchemaEP9KeyValuesP10CUtlVectorI10CUtlString10CUtlMemoryIS3_iEE", 0),
}
# Patches that the plugin finds by a pattern: the keys PatchSearch_NAME01.. (patterns), PatchCount_NAME (how
# many it must find), PatchBits_NAME (how far it looks) and PatchWildcard_NAME (the bytes \x2A may be) ->
# NAME and the signature of the function it looks in
SEARCHES = {"randomizer.txt": {"Speed": "CTFPlayer::TeamFortress_CalculateMaxSpeed"}}
TOKEN = re.compile(r'//[^\n]*|/\*.*?\*/|"((?:\\.|[^"\\])*)"|([{}])|([^\s{}"]+)', re.S)


class Elf:
    """The symbols and vtables of an x86 ELF library (the TF2 server keeps its symbol table)."""

    def __init__(self, path):
        with open(path, "rb") as f:
            self.data = f.read()
        d = self.data
        if d[:4] != b"\x7fELF" or d[4] not in (1, 2):
            raise ValueError(f"{path} is not an ELF file")
        self.wide = d[4] == 2
        self.size = 8 if self.wide else 4
        self.word_format = "<Q" if self.wide else "<I"
        table, = struct.unpack_from(self.word_format, d, 40 if self.wide else 32)
        entry, count = struct.unpack_from("<HH", d, 58 if self.wide else 46)
        layout = "<IIQQQQIIQQ" if self.wide else "<10I"
        self.sections = [struct.unpack_from(layout, d, table + i * entry) for i in range(count)]
        self.symbols, self.names, names_of = {}, {}, {}
        for i, s in enumerate(self.sections):
            if s[1] in (2, 11):  # SHT_SYMTAB, SHT_DYNSYM
                names_of[i] = self._symbols(s)
        self.relocations = {}
        for s in self.sections:
            if s[1] in (4, 9):  # SHT_RELA, SHT_REL
                self._relocations(s, names_of.get(s[6], []))
        if not self.symbols:
            raise ValueError(f"{path} has no symbols")

    def _symbols(self, section):
        d, out = self.data, []
        strings = self.sections[section[6]][4]
        for o in range(section[4], section[4] + section[5], section[9]):
            if self.wide:
                name, info, _, _, value, size = struct.unpack_from("<IBBHQQ", d, o)
            else:
                name, value, size, info, _, _ = struct.unpack_from("<IIIBBH", d, o)
            start = strings + name
            text = d[start:d.index(b"\0", start)].decode("latin1")
            out.append(text)
            if value and text:
                self.symbols.setdefault(text, (value, size))
                self.names.setdefault(value, set()).add(text)
        return out

    def _relocations(self, section, names):
        layout = struct.Struct(("<QQq" if self.wide else "<IIi") if section[1] == 4 else ("<QQ" if self.wide else "<II"))
        for o in range(section[4], section[4] + section[5], layout.size):
            row = layout.unpack_from(self.data, o)
            symbol = row[1] >> (32 if self.wide else 8)
            name = names[symbol] if 0 < symbol < len(names) else None
            if name or len(row) > 2:  # without a name and an addend, the word itself holds the address
                self.relocations[row[0]] = (name, row[2] if len(row) > 2 else 0)

    def entry(self, address):
        """The names of what the pointer at this address points to."""
        name, value = self.relocations.get(address, (None, None))
        if name:
            return {name}
        if value is None:
            word = self.read(address, self.size)
            value = struct.unpack(self.word_format, word)[0] if len(word) == self.size else None
        return self.names.get(value, set())

    def read(self, address, size):
        """The bytes at this address; empty when no section of the file has it."""
        for s in self.sections:
            if s[3] and s[1] != 8 and s[3] <= address < s[3] + s[5]:
                start = address - s[3] + s[4]
                return self.data[start:min(start + size, s[4] + s[5])]
        return b""

    def vtable(self, cls):
        """The functions of the class's first vtable, or None. Later ones belong to its other bases."""
        address, size = self.symbols.get("_ZTV" + cls, (0, 0))
        rows = [self.entry(address + i) for i in range(0, size, self.size)]
        if not rows:
            return None
        info = [i for i, names in enumerate(rows) if any(n.startswith("_ZTI") for n in names)]
        # a vtable is: offset to top, typeinfo, functions
        return rows[2:info[1] - 1] if len(info) > 1 else rows[2:]


def parse(text):
    """Valve KeyValues as [(key, value or list)], in file order."""
    root, stack, key = [], [], None
    level = root
    for m in TOKEN.finditer(text):
        if m.group(2) == "{":
            child = []
            level.append((key or "", child))
            stack.append(level)
            level, key = child, None
        elif m.group(2) == "}":
            level, key = (stack.pop() if stack else root), None
        elif m.group(1) is not None or m.group(3) is not None:
            word = m.group(1) if m.group(1) is not None else m.group(3)
            if key is None:
                key = word
            else:
                level.append((key, word))
                key = None
    return root


def children(level, name):
    return [v for k, v in level if k.lower() == name.lower() and isinstance(v, list)]


def supports_tf2(game):
    rules = [r for s in children(game, "#supported") for r in s]
    return not rules or any(
        isinstance(v, str) and v.lower() in {"game": GAMES, "engine": ENGINES}.get(k.lower(), ()) for k, v in rules
    )


def tf2_sections(path):
    """The game sections of a gamedata file that SourceMod reads for TF2."""
    with open(path, encoding="utf-8", errors="replace") as f:
        root = parse(f.read())
    for name, game in (g for top in children(root, "Games") for g in top):
        if isinstance(game, list) and name.lower() in GAMES | {"#default", "*"} and supports_tf2(game):
            yield game


def read_gamedata(path, platform):
    """({offset key: number}, {signature key: (library, text)}) as SourceMod reads them for TF2."""
    offsets, signatures = {}, {}
    for game in tf2_sections(path):
        for key, value in (o for s in children(game, "Offsets") for o in s):
            number = value if isinstance(value, str) else dict(value).get(platform)
            if isinstance(number, str):
                offsets[key] = int(number, 0)
        for key, value in (o for s in children(game, "Signatures") for o in s):
            if isinstance(value, list) and isinstance(dict(value).get(platform), str):
                signatures[key] = (dict(value).get("library", "server"), dict(value)[platform])
    return offsets, signatures


def read_places(path, platform):
    """{key: (symbol, offset, verify)}: the places inside a function that a plugin reads or writes.

    From "Addresses", and from "MemPatches", which name the bytes they expect (verify)."""
    _, signatures = read_gamedata(path, platform)
    places = {}
    for game in tf2_sections(path):
        for section in ("Addresses", "MemPatches"):
            for key, value in (o for s in children(game, section) for o in s):
                if not isinstance(value, list):
                    continue
                here = [row for part in children(value, platform) for row in part]
                fields = dict(row for row in value + here if isinstance(row[1], str))
                text = signatures.get(fields.get("signature"), ("", ""))[1]
                offset = fields.get("offset")
                if offset and text.startswith("@"):
                    number = int(offset[:-1], 16) if offset.endswith("h") else int(offset, 0)
                    places[key] = (text[1:], number, fields.get("verify"))
    return places


def read_keys(path, platform):
    """{key: text} of "Keys", as SourceMod reads them for TF2."""
    keys = {}
    for game in tf2_sections(path):
        for key, value in (o for s in children(game, "Keys") for o in s):
            text = value if isinstance(value, str) else dict(value).get(platform)
            if isinstance(text, str):
                keys[key] = text
    return keys


def count_search(elf, symbol, keys, name):
    """How many places in this function the patterns of a search find."""
    address, size = elf.symbols.get(symbol, (0, 0))
    allowed = re.escape(bytes.fromhex(keys[f"PatchWildcard_{name}"].replace("\\x", "")))
    limit, found = int(keys[f"PatchBits_{name}"], 0), 0
    body = elf.read(address, size)
    for key, text in keys.items():
        if re.fullmatch(rf"PatchSearch_{name}\d\d", key):
            code = b"".join(b"[" + allowed + b"]" if part == b"." else part for part in pattern_bytes(text))
            # the pattern must end before the limit
            found += len(re.findall(code, body[:limit], re.S))
    return found


def patch_offsets(elf, symbol, code, called):
    """Where in this function that code is; with a called function, only right after a call to it."""
    address, size = elf.symbols.get(symbol, (0, 0))
    body = elf.read(address, size)
    target = elf.symbols.get(called, (None, 0))[0]
    calls = [
        i + 5 for i in range(len(body) - 4)
        if body[i] == 0xE8 and (address + i + 5 + struct.unpack_from("<i", body, i + 1)[0]) & 0xFFFFFFFF == target
    ]
    found = [m.start() for m in re.finditer(b"(?=" + re.escape(bytes.fromhex(code)) + b")", body, re.S)]
    # a few bytes between: the caller takes the arguments off the stack first
    return [i for i in found if called is None or any(0 <= i - end <= 12 for end in calls)]


def method(symbol):
    """_ZN9CTFPlayer12ForceRespawnEv -> ("ForceRespawn", "v")"""
    start = re.match(r"_ZN[KV]*(?=\d)", symbol)
    at, depth, last = start.end() if start else len(symbol), 0, ""
    while at < len(symbol):
        number = re.match(r"\d+", symbol[at:])
        if number:
            at += number.end()
            name, at = symbol[at:at + int(number.group())], at + int(number.group())
            last = last if depth else name
        elif symbol[at] == "I":  # template arguments up to their E
            depth, at = depth + 1, at + 1
        elif symbol[at] == "E" and depth == 0:
            return last, symbol[at + 1:]
        elif depth:
            depth, at = depth - (symbol[at] == "E"), at + 1
        else:
            break
    return "", ""


def right_offsets(elf, key, names=ALIAS):
    """The slots this key can mean in this binary; empty when the class or the function is not there."""
    function = names.get(key, key.partition("(")[0])
    cls, _, name = function.rpartition("::")
    table = elf.vtable(f"{len(cls)}{cls}")
    if table is None:
        return []
    if name == "vtable_entries":
        return [len(table)]
    want = ARGUMENTS.get(function)
    return [
        i for i, symbols in enumerate(table)
        if any(n == name and want in (None, a) for n, a in map(method, symbols))
    ]


def pattern_bytes(text):
    """Each byte of a SourceMod pattern as a regular expression: \\x2A is any byte."""
    return [
        b"." if h.upper() == "2A" else re.escape(bytes([int(h, 16)]) if h else c.encode("latin1", "replace"))
        for h, c in re.findall(r"\\x([0-9A-Fa-f]{2})|(.)", text, re.S)
    ]


def pattern(text):
    return b"".join(pattern_bytes(text))


def has_signature(elf, text):
    if text.startswith("@"):
        return text[1:] in elf.symbols
    return re.search(pattern(text), elf.data, re.S) is not None


def read_for_tf2(folder):
    """The files of a SourceMod folder that its master file picks for TF2."""
    with open(os.path.join(folder, "master.games.txt"), encoding="utf-8", errors="replace") as f:
        root = parse(f.read())
    for name, rules in (row for _, top in root if isinstance(top, list) for row in top):
        if isinstance(rules, list) and (not rules or supports_tf2([("#supported", rules)])):
            yield os.path.join(folder, name)


def gamedata_files(paths, like):
    """(path, its name in the report, the names of its keys)"""
    for path in paths:
        if not os.path.isdir(path):
            yield path, os.path.basename(path), ALIAS
            continue
        for name in sorted(os.listdir(path)):
            places = like and (os.path.join(like, name), os.path.join(path, "custom", name))
            if name.endswith(".txt") and (not like or name in TF2_FILES or any(map(os.path.isfile, places))):
                yield os.path.join(path, name), name, TF2_FILES.get(name, ALIAS)
        for folder in SOURCEMOD:
            if os.path.isdir(os.path.join(path, folder)):
                for file in read_for_tf2(os.path.join(path, folder)):
                    yield file, f"{folder}/{os.path.basename(file)}", SOURCEMOD_KEYS


def main():
    cli = argparse.ArgumentParser(description="Compare SourceMod gamedata with a TF2 server binary.")
    cli.add_argument("binary")
    cli.add_argument("paths", nargs="+")
    cli.add_argument("--like")
    cli.add_argument("--quiet", action="store_true")
    args = cli.parse_args()
    files = list(gamedata_files(args.paths, args.like))
    if not files:
        raise ValueError("no gamedata files")
    elf = Elf(args.binary)
    # tf/bin has the server library, bin next to tf the engine
    here = os.path.dirname(os.path.abspath(args.binary))
    engines = [os.path.join(here, *up, "engine_srv.so") for up in ((), ("..", "..", "bin"))]
    engine = next(filter(os.path.isfile, engines), None)
    libraries = {"server": elf, "engine": Elf(engine) if engine else None}
    right = wrong = skipped = stale = 0
    for path, file, names in files:
        platform = "linux64" if elf.wide else "linux"
        offsets, signatures = read_gamedata(path, platform)
        custom = os.path.join(os.path.dirname(path), "custom", os.path.basename(path))
        if os.path.isfile(custom):  # SourceMod reads it second
            for values, more in zip((offsets, signatures), read_gamedata(custom, platform)):
                values.update(more)
        for key, value in offsets.items():
            if key in MEMBERS:
                symbol, further = MEMBERS[key]
                if struct.pack("<I", value + further) in elf.read(*elf.symbols.get(symbol, (0, 0))):
                    right += 1
                    continue
                wrong += 1
                print(f"WRONG {file}: {key} is {value}, but {symbol} does not use that place")
                continue
            if SKIP.search(key) or (names is not ALIAS and key not in names):
                skipped += 1
                continue
            slots = right_offsets(elf, key, names)
            if value in slots:
                right += 1
                continue
            wrong += 1
            must = "must be " + " or ".join(map(str, slots)) if slots else "but the binary has no such virtual function"
            print(f"WRONG {file}: {key} is {value}, {must}")
        for key, (symbol, value, verify) in read_places(path, platform).items():
            code, called = PATCHES.get(file, {}).get(key, (None, None))
            if code:
                spots = patch_offsets(elf, symbol, code, called)
                if value in spots:
                    right += 1
                    continue
                wrong += 1
                must = "must be " + " or ".join(map(str, spots)) if spots else "but that code is not in the function"
                print(f"WRONG {file}: patch {key} is at {value}, {must}")
            elif verify:
                address, size = elf.symbols.get(symbol, (0, 0))
                if not re.match(pattern(verify), elf.read(address, size)[value:], re.S):
                    stale += 1
                    print(f"STALE {file}: patch {key} does not find its code at {value}")
        for name, function in SEARCHES.get(file, {}).items():
            keys = read_keys(path, platform)
            want = int(keys[f"PatchCount_{name}"], 0)
            found = count_search(elf, signatures[function][1][1:], keys, name)
            if found == want:
                right += 1
                continue
            wrong += 1
            print(f"WRONG {file}: PatchSearch_{name} finds {found} places in {function}, must be {want}")
        for key, (library, text) in signatures.items():
            binary = libraries.get(library)
            if binary is None or key in KNOWN_STALE.get(file, ()) or has_signature(binary, text):
                continue
            stale += 1
            print(f"STALE {file}: signature {key} is not in {library}_srv.so")
    if not args.quiet:
        print(f"{len(files)} files: {right} offsets right, {wrong} wrong, {skipped} not in a vtable (not checked), "
              f"{stale} stale signatures")
    return 1 if wrong else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, struct.error, IndexError) as e:
        print(f"gamedata-check: {e}", file=sys.stderr)
        sys.exit(2)
