"""Every pet of pets.cfg as a GLB for the item viewer of the site (Inspect),
in plain Python: under a minute for all of them, no Blender.

  python tools/tf-assets/pet_models.py [--tf2 "<Team Fortress 2>"]
      [--out E:\\party-tf\\assets] [--only 1,42,93]

Writes <out>/pets/<number of the species>.glb: the pet as it stands in the
game, in the first frame of its idle animation, at its `modelscale`, facing
the viewer, with the body, the skins and the parts (a tank's tracks) that
pets.cfg gives it. So the site needs nothing but the number. Run it again for
a species whose "model", "modelscale", "turn", "skins", "skin_1_number",
"skin_1_groups", "body", "anim_idle" or "part_1" to "part_6" changes (of any
skin), and for a new one (PETS_WITH_A_MODEL in
apps/web/src/components/pets/pet-model.ts counts them).

Reads the game's own VPKs, and the maps that bring a pet's model along.
Game files are Valve's: the output is served to players, never committed.
"""

import argparse
import io
import math
import os
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import mdl_glb  # noqa: E402
from bsp import read_bsp  # noqa: E402
from stances import ROOT_TURN, quat_mul  # noqa: E402
from toolkit import DEFAULT_ASSETS, DEFAULT_GAME  # noqa: E402
from vdf import parse_vdf  # noqa: E402

PETS_CFG = os.path.join(HERE, "..", "..", "game", "tf", "addons", "sourcemod", "configs", "pets.cfg")
VPKS = ("tf/tf2_misc", "tf/tf2_textures", "hl2/hl2_misc", "hl2/hl2_textures")
# The seals are not in the VPKs, only in the map they live in.
MAPS = ("pd_selbyen",)
PAKFILE = 40
# The longest side of a texture: a pet is small, and some have many skins.
TEXTURE_SIZE = 512
MAX_PARTS = 6
# The Bumper Car's beams of light are far longer than the car: framed with
# them, the car itself is tiny.
BEAMS = ("bumpercar_headlights",)


def map_files(path):
    """{game path: read()} of the files packed into a map."""
    pack = zipfile.ZipFile(io.BytesIO(read_bsp(path).lump(PAKFILE)))
    return {info.filename.lower(): (lambda info=info: pack.read(info)) for info in pack.infolist()}


def game_reader(tf2):
    """read(game path) -> bytes or None, over the VPKs and then the maps."""
    from_vpk = mdl_glb._reader(None, [os.path.join(tf2, f"{name}_dir.vpk") for name in VPKS])
    packed = {}
    for name in MAPS:
        packed.update(map_files(os.path.join(tf2, "tf", "maps", f"{name}.bsp")))

    def read(path):
        data = from_vpk(path)
        if data is None and path.lower() in packed:
            return packed[path.lower()]()
        return data

    return read


def read_pets(path):
    """{number of the species: its block} of pets.cfg."""
    with open(path, encoding="utf-8") as handle:
        blocks = parse_vdf(handle.read())["Pets"]
    return {number: pet for number, pet in blocks.items() if number.isdigit()}


def facing(turn):
    """What turns the game's axes (x ahead, z up) to the viewer's (z to it, y
    up), for a model whose front points `turn` degrees off x."""
    half = math.radians(-turn) / 2
    return quat_mul(ROOT_TURN, (0, 0, math.sin(half), math.cos(half)))


def look_of(pet):
    """The Look of one block of pets.cfg."""
    parts = []
    for number in range(1, MAX_PARTS + 1):
        words = pet.get(f"part_{number}", "").split()
        if words:
            parts.append((words[0].lower(), words[1]))
    skins, skin_groups = [], []
    for place in range(int(pet.get("skins", 1))):
        skins.append(int(pet.get(f"skin_{place + 1}_number", place)))
        names = pet.get(f"skin_{place + 1}_groups", "").lower().split()
        if names:
            skin_groups.append((skins[-1], tuple(names)))
    return mdl_glb.Look(
        # The viewer needs every choice when the skin says which one it shows.
        body=None if skin_groups else int(pet.get("body", 0)),
        light=True,
        masks=True,
        parts=tuple(parts),
        rotation=facing(float(pet.get("turn", 0))),
        scale=float(pet.get("modelscale", 1)),
        sequence=pet["anim_idle"],
        skin_groups=tuple(skin_groups),
        skins=tuple(skins),
        without=BEAMS,
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--tf2", default=os.path.dirname(DEFAULT_GAME), help="the Team Fortress 2 folder")
    parser.add_argument("--out", default=DEFAULT_ASSETS)
    parser.add_argument("--config", default=PETS_CFG)
    parser.add_argument("--only", help="numbers of species, with commas")
    args = parser.parse_args(argv)
    pets = read_pets(args.config)
    numbers = args.only.split(",") if args.only else list(pets)
    read = game_reader(args.tf2)
    folder = os.path.join(args.out, "pets")
    os.makedirs(folder, exist_ok=True)
    failed = 0
    for number in numbers:
        pet = pets[number]
        try:
            glb, warnings = mdl_glb.convert(
                read, pet["model"].lower(), TEXTURE_SIZE, web=True, look=look_of(pet)
            )
        except (ValueError, FileNotFoundError) as error:
            failed += 1
            print(f"{number} {pet['name']}: FAILED, {error}")
            continue
        with open(os.path.join(folder, f"{number}.glb"), "wb") as handle:
            handle.write(glb)
        print(f"{number} {pet['name']}: {len(glb) // 1024} KB" + "".join(f"\n  {w}" for w in warnings))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
