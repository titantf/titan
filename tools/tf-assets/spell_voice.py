"""The line each class says under the play button of the voice spell in the loadout picker (titan#7074): TF2's own
"Medic!" calls, as the TF2 Wiki keeps them, as <out>/<class>.mp3 for apps/web/public/art/spells/voice. They stay at
their own speed and pitch: the page plays them lower, as Voices from Below does. item-art.yml runs this with `spells`.

  python tools/tf-assets/spell_voice.py --out <dir>
"""

import argparse
import os
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import site_client
from wiki_pictures import PAUSE_SECONDS, file_url

CLASSES = ("scout", "soldier", "pyro", "demoman", "heavy", "engineer", "medic", "sniper", "spy")


def wiki_file(tf_class):
    """The Wiki's name for sound/vo/<class>_medic01."""
    return f"{tf_class.capitalize()} medic01.wav"


def read_line(tf_class, fetch):
    """The sound file of a class. One that is not there, or is no sound, stops it: no class goes without."""
    name = wiki_file(tf_class)
    data = fetch(file_url(name))
    if data is None or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise ValueError(f"the Wiki has no sound {name}")
    return data


def write_mp3(data, path):
    """One channel at 64 kbit/s, which is about 8 KB a second, with nothing of the source's tags."""
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-i", "pipe:0", "-map_metadata", "-1", "-ac", "1", "-b:a", "64k", path],
        check=True,
        input=data,
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    for tf_class in CLASSES:
        path = os.path.join(args.out, f"{tf_class}.mp3")
        write_mp3(read_line(tf_class, site_client.fetch_or_none), path)
        print(f"{tf_class}.mp3 {os.path.getsize(path)} bytes")
        time.sleep(PAUSE_SECONDS)


if __name__ == "__main__":
    main()
