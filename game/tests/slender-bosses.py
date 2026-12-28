#!/usr/bin/env python3
"""Puts all Slender Fortress bosses in one pack for slender-bosses.sh (titantf/titan#2604).

  slender-bosses.py <configs/sf2 folder>

Only the copy on the test server is changed. Every boss gets the name of its pack and file, as some are in several packs.
The runner has no custom files, so every model becomes one of TF2 itself and no file is put on the download list. A kill
radius and the static are switched off, so a boss can only hurt with its attacks. The bosses that have to do so are listed in
must.txt next to the folder: they have attacks, do not kill by touch and can see. slow.txt has those whose electric hit
slows the player on the normal difficulty, without a stun hit of their own (titantf/titan#4106)."""
import re
import sys
from pathlib import Path

ROOT = Path(sys.argv[1])
PACKS = ROOT / "profiles" / "packs"
MODEL = "models/bots/skeleton_sniper/skeleton_sniper.mdl"

listed = (ROOT / "profiles_packs.cfg").read_text(encoding="utf-8-sig")
listed = re.sub(r"//[^\n]*", "", listed)
files = []
for name in dict.fromkeys(re.findall(r'"file"\s+"([^"]+)"', listed)):
    path = PACKS / name
    files += sorted(path.glob("*.cfg")) if path.is_dir() else [path]

def number(key, text, default):
    found = re.search(rf'(?i)"{key}"\s+"([\d.]+)"', text)
    return float(found[1]) if found else default


bosses = {}
must = []
slow = []
for path in files:
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    text = re.sub(r"(?m)^\s*//[^\n]*", "", text).strip()
    if not text:
        continue
    name = f"{path.parent.name}-{path.stem}".lower().replace(" ", "_")
    text, found = re.subn(r'^"[^"]+"', f'"{name}"', text, count=1)
    if not found:
        sys.exit(f"{path}: no boss in it")
    fights = re.search(r'(?i)"attacks"\s*\{', text)
    if fights and number("kill_radius", text, 0) <= 0 and number("search_view_distance", text, 1) > 0:
        must.append(name)
    electric = number("player_electric_slow_on_hit", text, 0) and number("player_electric_slow_duration", text, 0)
    if electric and number("player_stun_type", text, 0) and not number("player_stun_on_hit", text, 0):
        slow.append(name)
    text = re.sub(r'"(?:mod_precache|mod_download|mat_download|download)"\s*\{[^{}]*\}', "", text)
    text = re.sub(r'"[^"\n]+\.mdl"', f'"{MODEL}"', text)
    text = re.sub(r'(?i)("(?:kill_radius|static_on_look|static_on_radius)"\s+)"[^"]*"', r'\1"0"', text)
    bosses[name] = text

for path in sorted(PACKS.rglob("*.cfg")):
    path.unlink()
folder = PACKS / "all"
folder.mkdir()
for name, text in bosses.items():
    (folder / f"{name}.cfg").write_text(text + "\n", encoding="utf-8")
(ROOT / "profiles_packs.cfg").write_text(
    '"Profile Packs"\n{\n\t"packs"\n\t{\n\t\t"all"\n\t\t{\n\t\t\t"name" "All"\n\t\t\t"file" "all"\n\t\t\t"autoload" "0"\n\t\t}\n\t}\n}\n'
)
(ROOT.parent / "must.txt").write_text("".join(f"{name}\n" for name in sorted(must)))
(ROOT.parent / "slow.txt").write_text("".join(f"{name}\n" for name in sorted(slow)))
print(f"{len(bosses)} bosses, {len(must)} have to hit with their attacks")
