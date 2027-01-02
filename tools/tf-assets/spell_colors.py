"""The colours of TF2's Halloween paint spells, for their previews in the loadout picker (titan#7074).

  python tools/tf-assets/spell_colors.py <econ_item_view.cpp> apps/web/src/components/tf2/spell-colors.json

The game keeps them in its code, not in a data file: RemapOverridePaintIndexToRGB in Valve's public source,
https://github.com/ValveSoftware/source-sdk-2013/blob/master/src/game/shared/econ/econ_item_view.cpp. It has 256
colours for each spell, shows 22 of them a second, blends from one to the next and starts again after the last. The
number of a spell is the value of its attribute 1004. The file has each spell's colours as one string, rrggbb after
rrggbb, and under "blu" only the spells that look different on that team.
"""

import json
import re
import sys

SAMPLES = 256
# The spells an item can hold (packages/contracts, tf2-creations/spells.ts); the game has one more that none has.
SPELLS = 5
_TABLE = re.compile(r"static uint32 (k_un\w+)\[\]\s*=\s*\{([\d,\s]+)\}")
_TEAM = re.compile(r"k_pPointSampleContent_Team([01])\[\]\s*=\s*\{([^}]+)\}")


def spell_colors(source):
    """{"red": {spell number: colours}, "blu": {...}} from the text of the game's source file."""
    tables = {name: [int(n) for n in re.findall(r"\d+", body)] for name, body in _TABLE.findall(source)}
    teams = {team: re.findall(r"&(\w+)\[0\]", body) for team, body in _TEAM.findall(source)}
    if set(teams) != {"0", "1"}:
        raise ValueError("the source has no colours for the two teams")

    def packed(name):
        colors = tables[name]
        if len(colors) != SAMPLES or max(colors) > 0xFFFFFF:
            raise ValueError(f"{name} is not {SAMPLES} colours")
        return "".join(f"{color:06x}" for color in colors)

    red, blu = teams["0"][:SPELLS], teams["1"][:SPELLS]
    return {
        "blu": {str(i): packed(name) for i, name in enumerate(blu) if name != red[i]},
        "red": {str(i): packed(name) for i, name in enumerate(red)},
    }


def main(argv=None):
    source, out = argv or sys.argv[1:]
    with open(source, encoding="utf-8", errors="replace") as handle:
        colors = spell_colors(handle.read())
    with open(out, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(colors, indent=2) + "\n")
    print(f"{len(colors['red'])} spells, {len(colors['blu'])} of them different on BLU")


if __name__ == "__main__":
    main()
