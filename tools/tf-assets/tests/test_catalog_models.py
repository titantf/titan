"""Tests of the catalogs against the converted models (catalog_models.py):
models the converter could not write are left out, and a catalog that names a
model with no converted file fails the check."""

import contextlib
import io
import json
import os
import tempfile
import unittest

import catalog_models
import items
from catalog_models import drop_failed, drop_models, failed_models, unconverted
from toolkit import DEFAULT_ASSETS

GAME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fixtures", "game")
NOHAT = "player/items/engineer/engineer_nohat"
HAT = "player/items/engineer/engineer_hat"


def quietly(call, *args):
    """What call answers; what it printed is dropped."""
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return call(*args)


def write(path, value):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(value, handle)


def report(out, *models):
    """A converter report in `out` with these models failed, and one icon."""
    failed = {f"model {model}": "no mesh" for model in models}
    failed["icon backpack/broken"] = "no file"
    write(os.path.join(out, catalog_models.REPORT), {"failed": failed, "models": 1})


def engineer_items():
    return {
        # Texas Slim's Dome Shine: only a model with no mesh and a body group.
        "118": {"n": "Dome Shine", "s": "cosmetic", "m": NOHAT, "i": "backpack/nohat", "b": {"hat": 1}},
        # A cosmetic with nothing left once its model is gone.
        "200": {"n": "Ghost", "s": "cosmetic", "m": NOHAT},
        # A hat whose second style uses the failed model.
        "300": {"n": "Hat", "s": "cosmetic", "m": HAT, "st": {"1": {"m": NOHAT}, "2": {"m": NOHAT, "b": {"grenades": 1}}}},
        # A weapon with a failed second model.
        "400": {"n": "Wrench", "s": "melee", "m": "weapons/c_models/c_wrench", "x": NOHAT},
        "500": {"n": "Untouched", "s": "cosmetic", "m": HAT},
    }


class DropModelsTest(unittest.TestCase):
    def test_failed_models_are_left_out_and_body_groups_stay(self):
        found = engineer_items()
        changed, removed = drop_models(found, {NOHAT})
        self.assertEqual(changed, ["118", "300", "400"])
        self.assertEqual(removed, ["200"])
        self.assertEqual(found["118"], {"n": "Dome Shine", "s": "cosmetic", "i": "backpack/nohat", "b": {"hat": 1}})
        # Its styles keep their place with no model: without "m" the stage
        # would fall back to the item's own model (style.m ?? entry.m).
        self.assertEqual(
            found["300"],
            {"n": "Hat", "s": "cosmetic", "m": HAT, "st": {"1": {"m": ""}, "2": {"m": "", "b": {"grenades": 1}}}},
        )
        self.assertEqual(found["400"], {"n": "Wrench", "s": "melee", "m": "weapons/c_models/c_wrench"})
        self.assertEqual(found["500"], engineer_items()["500"])

    def test_nothing_missing_changes_nothing(self):
        found = engineer_items()
        self.assertEqual(drop_models(found, set()), ([], []))
        self.assertEqual(found, engineer_items())


class ReportTest(unittest.TestCase):
    def test_only_failed_models_are_read(self):
        with tempfile.TemporaryDirectory() as out:
            self.assertEqual(failed_models(out), set())
            report(out, NOHAT)
            self.assertEqual(failed_models(out), {NOHAT})


class CheckTest(unittest.TestCase):
    def test_a_catalog_naming_an_unconverted_model_fails_the_check(self):
        with tempfile.TemporaryDirectory() as out:
            write(os.path.join(out, "items-engineer.json"), {"class": "engineer", "items": engineer_items()})
            for model in (HAT, "weapons/c_models/c_wrench"):
                write(catalog_models.model_file(out, model), {})
            self.assertEqual(
                unconverted(out),
                [
                    ("items-engineer.json", "118", NOHAT),
                    ("items-engineer.json", "200", NOHAT),
                    ("items-engineer.json", "300", NOHAT),
                    ("items-engineer.json", "400", NOHAT),
                ],
            )
            self.assertEqual(quietly(catalog_models.main, ["--out", out]), 1)

            report(out, NOHAT)
            self.assertEqual(quietly(catalog_models.main, ["--out", out, "--drop-failed"]), 0)
            self.assertEqual(unconverted(out), [])
            with open(os.path.join(out, "items-engineer.json"), encoding="utf-8") as handle:
                text = handle.read()
            # Written as the stage fetches it, and as items.py writes it.
            self.assertTrue(text.startswith('{"class":"engineer","items":{"118":{"n":"Dome Shine","s":"cosmetic","i":'))
            self.assertFalse(text.endswith("\n"))
            self.assertEqual(quietly(drop_failed, out), {})

    @unittest.skipUnless(os.path.isdir(DEFAULT_ASSETS), "no converted asset folder on this machine")
    def test_the_real_catalogs_name_only_converted_models(self):
        self.assertEqual(unconverted(DEFAULT_ASSETS), [])


class ItemsMainTest(unittest.TestCase):
    def test_items_py_leaves_failed_models_out_of_the_catalog_but_not_the_lists(self):
        captain = "player/items/soldier/soldier_captain"
        with tempfile.TemporaryDirectory() as folder:
            out, lists = os.path.join(folder, "assets"), os.path.join(folder, "lists")
            starter = os.path.join(folder, "starter.txt")
            with open(starter, "w", encoding="utf-8") as handle:
                handle.write("soldier: Team Captain\n")
            report(out, captain)
            quietly(items.main, ["--game", GAME, "--out", out, "--lists", lists, "--starter", starter, "--common", "100"])
            with open(os.path.join(out, "items-soldier.json"), encoding="utf-8") as handle:
                soldier = json.load(handle)["items"]
            self.assertEqual(
                soldier["378"],
                {
                    "n": "Team Captain",
                    "s": "cosmetic",
                    "i": "backpack/player/items/soldier/soldier_captain",
                    "b": {"hat": 1},
                    "st": {"1": {"m": "player/items/soldier/soldier_captain_s2", "b": {"grenades": 1}}},
                },
            )
            with open(os.path.join(lists, "models-all.txt"), encoding="utf-8") as handle:
                self.assertIn(f"{captain}\n", handle.read())


if __name__ == "__main__":
    unittest.main()
