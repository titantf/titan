"""Fetches the recordings of one group from their pinned commits and keeps what the song needs, as FLAC.

    python3 fetch.py <group> <folder>

git checks every file against the commit's own hashes. Long tails are cut (samples.py says where), so that the cache of
all four groups stays small.
"""
import subprocess
import sys
import tempfile
from pathlib import Path, PurePosixPath

import soundfile

from samples import GROUPS, INSTRUMENTS, SETS, read_name


def git(where, *words, **more):
    return subprocess.run(["git", "-C", str(where), *words], check=True, text=True, **more)


def main(group, target):
    target = Path(target)
    wanted = {}
    for instrument in GROUPS[group]:
        for style, folder in INSTRUMENTS[instrument].items():
            wanted.setdefault(folder.source, []).append((instrument, style, folder))
    total = 0
    for source, folders in wanted.items():
        name, commit = SETS[source]
        with tempfile.TemporaryDirectory() as clone:
            git(clone, "init", "-q")
            git(clone, "remote", "add", "origin", f"https://github.com/{name}.git")
            git(clone, "config", "remote.origin.promisor", "true")
            git(clone, "config", "remote.origin.partialclonefilter", "blob:none")
            git(clone, "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", commit)
            listing = git(clone, "ls-tree", "-r", "-z", "--name-only", commit, capture_output=True).stdout.split("\0")
            picked = {}
            for instrument, style, folder in folders:
                files = [f for f in listing if str(PurePosixPath(f).parent) == folder.path and read_name(folder, PurePosixPath(f).name)]
                if not files:
                    sys.exit(f"::error::{name}: no recordings in {folder.path}")
                for f in files:
                    picked.setdefault(f, []).append((instrument, style, folder))
            patterns = "".join("/" + f.replace("[", "\\[") + "\n" for f in picked)
            git(clone, "sparse-checkout", "set", "--no-cone", "--stdin", input=patterns)
            git(clone, "checkout", "-q", commit)
            for f, uses in picked.items():
                for instrument, style, folder in uses:
                    with soundfile.SoundFile(str(Path(clone) / f)) as sound:
                        rate = sound.samplerate
                        data = sound.read(int((folder.seconds + 0.5) * rate), always_2d=True)
                    out = target / instrument / style / (PurePosixPath(f).stem + ".flac")
                    out.parent.mkdir(parents=True, exist_ok=True)
                    soundfile.write(str(out), data[:, :2], rate, subtype="PCM_24")
                    total += 1
    print(f"{group}: {total} recordings, {sum(p.stat().st_size for p in target.rglob('*.flac')) / 1e6:.0f} MB")


if __name__ == "__main__":
    main(*sys.argv[1:])
