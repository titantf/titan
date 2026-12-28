#!/usr/bin/env python3
"""Leaves only the three bosses of slender-multi.sh in the pack that slender-bosses.py wrote (titantf/titan#3269, #3270).

  slender-multi.py <configs/sf2 folder>

They are Slender Man with one difference each: multi-copy can have a copy and scares from afar, multi-static kills with its
static, multi-plain does nothing."""
import re
import sys
from pathlib import Path

PACK = Path(sys.argv[1]) / "profiles" / "packs" / "all"
text = (PACK / "core-slenderman.cfg").read_text(encoding="utf-8")
SAME = {"scare_static_amount": "0.0", "static_rate": "0.1", "scare_radius": "1.0", "copy_max": "1", "kill_radius": "0"}
BOSSES = {
    "multi-copy": {"copy": "1", "scare_radius": "3000.0"},
    "multi-static": {"static_on_look": "1"},
    "multi-plain": {},
}
for path in PACK.glob("*.cfg"):
    path.unlink()
for name, own in BOSSES.items():
    boss = re.sub(r'^"[^"]+"\s*\{', "", text, count=1)
    keys = SAME | own
    for key in keys:
        boss = re.sub(rf'(?mi)^\s*"{key}"\s+"[^"\n]*"[^\n]*\n', "", boss)
    lines = "".join(f'\t"{key}"\t"{value}"\n' for key, value in keys.items())
    (PACK / f"{name}.cfg").write_text(f'"{name}"\n{{\n{lines}{boss}\n', encoding="utf-8")
