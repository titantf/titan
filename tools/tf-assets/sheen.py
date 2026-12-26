"""TF2's killstreak sheen as the site draws it (#2010): two pictures, from the
game's own textures.

  python tools/tf-assets/sheen.py --out E:\\titan-avatar-assets\\fx-all
      [--game "...\\Team Fortress 2\\tf"]

  <out>/fx/tex/effects__animatedsheen__animatedsheen0.png   the band of light
        that runs over the weapon: its 60 frames, 8 in a row
  <out>/fx/tex/cubemaps__cubemap_sheen001.png   what the band reflects: the six
        faces of the cube texture in a row, +x, -x, +y, -y, +z, -z
  and each of them as .webp too

Every weapon's material names these two ("$sheenmapmask", "$sheenmap"). How they
become the sheen is in packages/tf-stage/src/sheen.ts. A file that is there
already is left alone. Needs Pillow.
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import vtf  # noqa: E402
from PIL import Image  # noqa: E402
from toolkit import DEFAULT_GAME  # noqa: E402
from vpk import Vpk  # noqa: E402

MASK = "effects/animatedsheen/animatedsheen0"
SHINE = "cubemaps/cubemap_sheen001"
COLUMNS = 8


def grid(pictures, columns):
    """Pictures of one size as one, `columns` in a row, the rest black."""
    width, height = pictures[0].size
    rows = -(-len(pictures) // columns)
    out = Image.new("RGB", (columns * width, rows * height))
    for i, picture in enumerate(pictures):
        out.paste(picture.convert("RGB"), (i % columns * width, i // columns * height))
    return out


def pictures(read):
    """{path under the effects folder: picture}; `read` answers a game file."""
    def name(key):
        return f"fx/tex/{key.replace('/', '__')}.png"

    faces = vtf.load_cube(read(f"materials/{SHINE}.vtf"))
    return {
        name(MASK): grid(vtf.load_frames(read(f"materials/{MASK}.vtf")), COLUMNS),
        name(SHINE): grid(faces, len(faces)),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    parser.add_argument("--out", required=True)
    parser.add_argument("--game", default=DEFAULT_GAME)
    args = parser.parse_args(argv)
    game = Vpk([os.path.join(args.game, "tf2_textures_dir.vpk")])
    for path, picture in pictures(game.read).items():
        png = os.path.join(args.out, *path.split("/"))
        os.makedirs(os.path.dirname(png), exist_ok=True)
        for target in vtf.unsaved(png):
            vtf.save(picture, target)
            print(f"wrote {target}")


if __name__ == "__main__":
    main()
