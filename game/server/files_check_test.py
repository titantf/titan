#!/usr/bin/env python3
"""files-check.py (titantf/titan#3160) on a made up server, with GitHub's answers made up too.

    python3 game/server/files_check_test.py
"""
import contextlib, importlib.util, io, json, os, re, tempfile, unittest, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("files_check", os.path.join(HERE, "files-check.py"))
fc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fc)

DAY = fc.DAY
MAIN = {
    "population/mvm_a.pop": b"a",
    "population/mvm_both.pop": b"titan's older one",
    "population-community/mvm_both.pop": b"the one that goes over it",
    "population-community/mvm_space.pop": b"main's",
    "mission-vscripts/fog.nut": b"fog",
    "mission-vscripts/LICENSE": b"not for a server",
    "missions-pulled.txt": b"list",
    "scripts/ma_pu/mvm_pu.txt": b"pu",
    "scripts/titan_upgrades/extended.txt": b"up",
    "scripts/soundscapes_x.txt": b"sound",
    "potato-memes/scripts/items/stinky.txt": b"meme",
    "potato-memes/README.md": b"not for a server",
    "README.md": b"not for a server",
}


class FilesCheck(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tf, self.state = tmp.name + "/tf", tmp.name + "/state.json"
        self.told, self.asked = [], []
        self.answer = True
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w") as f:
            f.writestr("aot/addons/sourcemod/plugins/aot.smx", b"aot new")
            f.writestr("aot/scripts/population/mvm_space.pop", b"the release's")
        self.zip = z.getvalue()
        self.main = dict(MAIN)
        self.pins = "# a comment\n" + fc.sha(b"dyn new") + " dyn.smx\n"
        for path, data in {
            "scripts/population/mvm_a.pop": b"a",
            "scripts/population/mvm_both.pop": b"the one that goes over it",
            "scripts/population/mvm_space.pop": b"main's",
            "addons/sourcemod/configs/missions-pulled.txt": b"list",
            "scripts/vscripts/fog.nut": b"fog",
            "scripts/ma_pu/mvm_pu.txt": b"pu",
            "scripts/titan_upgrades/extended.txt": b"up",
            "scripts/soundscapes_x.txt": b"sound",
            "custom/potato-memes/scripts/items/stinky.txt": b"meme",
            "addons/sourcemod/plugins/dyn.smx": b"dyn new",
            "addons/sourcemod/plugins/other.smx": b"titan's own, plugin-pull's work",
        }.items():
            self.put(path, data)
        fc.get = self.get

    def put(self, path, data):
        full = os.path.join(self.tf, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(data)

    def get(self, url, limit):
        self.asked.append(url)
        if "/git/trees/" in url:
            tree = [{"path": p, "type": "blob", "sha": fc.blob(d)} for p, d in self.main.items()]
            return json.dumps({"tree": tree, "truncated": False}).encode()
        if url.endswith("plugin-pins.txt"):
            return self.pins.encode()
        if url.endswith("pin.env"):
            return (f"# notes = here\nAOT_URL=https://github.com/AttackonTeufort/AOT/releases/download/v2/aot-2.zip\n"
                    f"AOT_SHA256={fc.sha(self.zip)}\n").encode()
        return self.zip

    def tell(self, late, differs):
        self.told.append((late, dict(differs)))
        return self.answer

    def run_at(self, day, dry=False):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            fc.run(self.tf, self.state, 1_800_000_000 + int(day * DAY), dry, self.tell)
        return out.getvalue()

    def test_equal_files_are_quiet(self):
        for day in range(6):
            self.assertIn("0 files differ", self.run_at(day))
        self.assertEqual(self.told, [])
        self.assertFalse([u for u in self.asked if u.endswith(".zip")])    # no Attack on Teufort here

    def test_an_old_and_a_missing_file_are_told_after_three_days_then_weekly(self):
        self.put("scripts/population/mvm_a.pop", b"older")
        self.put("addons/sourcemod/plugins/disabled/hub/dyn.smx", b"dyn old")
        self.put("addons/sourcemod/plugins/disabled/archive/dyn.smx", b"retired")
        os.remove(self.tf + "/scripts/ma_pu/mvm_pu.txt")
        self.run_at(0)
        self.run_at(2.9)
        self.assertEqual(self.told, [])
        for day in (3, 4, 9.9):
            self.run_at(day)
        self.assertEqual(len(self.told), 1)
        self.assertEqual(self.told[0][1], {
            "scripts/population/mvm_a.pop": "old", "scripts/ma_pu/mvm_pu.txt": "missing",
            "addons/sourcemod/plugins/disabled/hub/dyn.smx": "old"})
        self.run_at(10)
        self.assertEqual(len(self.told), 2)

    def test_a_file_put_right_in_time_is_forgotten(self):
        self.main["population/mvm_a.pop"] = b"newer"
        self.run_at(0)
        self.put("scripts/population/mvm_a.pop", b"newer")
        self.run_at(2)
        self.main["population/mvm_a.pop"] = b"newest"
        self.run_at(4)
        self.assertEqual(self.told, [])

    def test_nobody_told_tries_again_the_next_day(self):
        self.put("scripts/population/mvm_a.pop", b"older")
        self.answer = False
        for day in (0, 3, 4):
            self.run_at(day)
        self.assertEqual(len(self.told), 2)

    def test_attack_on_teufort(self):
        self.put("addons/sourcemod/plugins/aot.smx", b"aot old")
        self.assertIn("old: addons/sourcemod/plugins/aot.smx", self.run_at(0, dry=True))
        self.put("addons/sourcemod/plugins/aot.smx", b"aot new")
        self.put("scripts/population/mvm_space.pop", b"the release's")
        for day in range(5):
            self.assertIn("0 files differ", self.run_at(day))
        self.assertEqual(len([u for u in self.asked if u.endswith(".zip")]), 2)    # the dry run saves nothing

    def test_a_release_that_is_not_the_pinned_file_stops_it(self):
        self.put("addons/sourcemod/plugins/aot.smx", b"aot new")
        right, self.zip = self.zip, b""
        pin = self.get("pin.env", 0).replace(fc.sha(b"").encode(), fc.sha(right).encode())
        with self.assertRaises(ValueError):
            fc.aot_release(pin.decode(), {})

    def test_half_an_answer_of_github_compares_nothing(self):
        for tree in ({"tree": [], "truncated": False}, {"tree": [{"path": "README.md", "type": "blob", "sha": "x"}]},
                     {"message": "API rate limit exceeded"}):
            with self.assertRaises(ValueError):
                fc.wanted_files(tree)

    def test_the_text_staff_read(self):
        text = fc.message(["a", "b", "c"], {"a": "old", "b": "missing", "c": "missing"})
        self.assertTrue(text.startswith("This server has 1 older file and 2 missing files, seen for 3 days or longer."))
        self.assertTrue(fc.message(["a"], {"a": "old"}).startswith("This server has 1 older file, seen"))
        self.assertLess(len(text), 500)

    def test_the_repo_has_what_it_reads(self):
        with open(os.path.join(HERE, "plugin-pins.txt"), encoding="utf-8") as f:
            lines = f.read().splitlines()
        self.assertEqual([x for x in lines if not x.startswith("#") and not fc.PIN.match(x)], [])
        self.assertTrue(fc.pins("\n".join(lines)))
        with open(os.path.join(HERE, "plugins/aot/pin.env"), encoding="utf-8") as f:
            env = f.read()
        self.assertTrue(fc.AOT_URL.match(re.search(r"^AOT_URL=(.*)$", env, re.M).group(1)))
        for folder in ("population", "population-community", "scripts/ma_pu", "scripts/titan_upgrades"):
            self.assertTrue(os.listdir(os.path.join(HERE, "../custom/mvm", folder)), folder)


if __name__ == "__main__":
    unittest.main()
