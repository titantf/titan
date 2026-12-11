"""The item catalogs against the models the converter wrote.

pipeline.py lists the models it could not write in <out>/manifest.json
("failed": {"model <key>": "<problem>"}), such as a bodygroup-only item whose
model has no mesh. items.py leaves those models out of the catalogs it writes,
so the stage never asks for a file that is not there: an item keeps its body
groups (the stage applies them and fetches nothing, tf-stage catalog.ts), and
a cosmetic left with no model and no body group is left out, as build() leaves
out a cosmetic without a model. The model lists keep every model, so the next
conversion tries the failed ones again.

  python -I tools/tf-assets/catalog_models.py [--out E:\\party-tf\\assets]
      lists every model a catalog names that has no converted file, exit 1
  python -I tools/tf-assets/catalog_models.py --drop-failed [--out ...]
      rewrites the catalogs without the models the report lists (no game
      needed; for catalogs written before items.py read the report)
"""

import argparse
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# python -I leaves the script's own folder off sys.path; the readers live next to it.
sys.path.insert(0, HERE)

from item_catalog import COSMETIC  # noqa: E402
from toolkit import DEFAULT_ASSETS  # noqa: E402

REPORT = "manifest.json"
FAILED_MODEL = "model "
CATALOG_GLOB = "items-*.json"


def write_compact_json(path, value):
    """JSON as the stage fetches it: no spaces, no closing newline."""
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(json.dumps(value, ensure_ascii=False, separators=(",", ":")))


def failed_models(out):
    """The model keys the converter's report in `out` lists as failed (none without a report)."""
    path = os.path.join(out, REPORT)
    if not os.path.exists(path):
        return set()
    with open(path, encoding="utf-8") as handle:
        failed = json.load(handle).get("failed", {})
    return {name[len(FAILED_MODEL) :] for name in failed if name.startswith(FAILED_MODEL)}


def entry_models(entry):
    """Every model an entry can make the stage fetch, once each: its own, its second one, its styles'."""
    styles = entry.get("st", {}).values()
    named = (entry.get("m"), entry.get("x"), *(style.get("m") for style in styles))
    return list(dict.fromkeys(model for model in named if model))


def drop_models(items, missing):
    """Takes the `missing` models out of one class's {defindex: entry}, in place.
    Answers the definition indexes it changed, then those it left out.

    A style keeps its place with an empty model: the stage reads a style as
    `style.m ?? entry.m`, so a style without "m" would wear the item's own
    model, while "" wears none (tf-stage catalog.ts)."""
    changed, removed = [], []
    for defindex in list(items):
        entry = items[defindex]
        if not set(entry_models(entry)) & missing:
            continue
        for key in ("m", "x"):
            if entry.get(key) in missing:
                del entry[key]
        for style in entry.get("st", {}).values():
            if style.get("m") in missing:
                style["m"] = ""
        if entry["s"] == COSMETIC and not entry_models(entry) and not entry.get("b"):
            del items[defindex]
            removed.append(defindex)
        else:
            changed.append(defindex)
    return changed, removed


def model_file(out, model):
    """Where the stage finds an item model (tf-stage itemModelUrl): <out>/models/<key>.glb."""
    return os.path.join(out, "models", *f"{model}.glb".split("/"))


def catalogs(out):
    """(path, class file) of every catalog in `out`."""
    for path in sorted(glob.glob(os.path.join(out, CATALOG_GLOB))):
        with open(path, encoding="utf-8") as handle:
            yield path, json.load(handle)


def unconverted(out):
    """(catalog file name, defindex, model) for every model a catalog names with no converted file."""
    found = []
    for path, class_file in catalogs(out):
        for defindex, entry in class_file["items"].items():
            for model in entry_models(entry):
                if not os.path.exists(model_file(out, model)):
                    found.append((os.path.basename(path), defindex, model))
    return found


def drop_failed(out):
    """Rewrites each catalog in `out` without the models the report lists.
    Answers {file name: (changed, removed)}."""
    missing = failed_models(out)
    done = {}
    for path, class_file in catalogs(out):
        changed, removed = drop_models(class_file["items"], missing)
        if changed or removed:
            write_compact_json(path, class_file)
            done[os.path.basename(path)] = (changed, removed)
    return done


def report_dropped(done):
    """Prints what drop_models() did, one line per catalog."""
    for name, (changed, removed) in done.items():
        print(f"{name}: failed models left out of {', '.join(changed) or 'none'}; removed {', '.join(removed) or 'none'}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--out", default=DEFAULT_ASSETS, help="the stage's asset folder")
    parser.add_argument("--drop-failed", action="store_true", help="rewrite the catalogs without the failed models")
    args = parser.parse_args(argv)
    if args.drop_failed:
        report_dropped(drop_failed(args.out))
    found = unconverted(args.out)
    for name, defindex, model in found:
        print(f"{name} {defindex}: {model} has no {model}.glb", file=sys.stderr)
    print(f"{len(found)} catalog models without a converted file")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
