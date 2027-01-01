#!/usr/bin/env python3
"""The files beside plugins/ that a titan release brings: MvM goals, boss files, lists (plugin_github.py).

    python3 game/server/plugin_github_files_test.py
"""
import os, sys, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import plugin_github as github  # noqa: E402
import plugin_github_test as base  # noqa: E402  the local https server in place of GitHub

TITAN = "updates on\ntitan stable\n"


class FilesTest(base.TitanZip, unittest.TestCase):
    setUpClass = classmethod(base.GithubTest.setUpClass.__func__)
    tearDownClass = classmethod(base.GithubTest.tearDownClass.__func__)
    setUp, write, read, release, run_pull = (getattr(base.GithubTest, n) for n in ("setUp", "write", "read", "release", "run_pull"))

    def test_titan_brings_the_mvm_goal_files_where_the_folder_is(self):
        one, two, other = "configs/mvm-challenges/mvm_ma_ep1.cfg", "configs/mvm-challenges/mvm_ma_ep2.cfg", "configs/other.cfg"
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, {one: b"new", two: b"added", other: b"x"})
        self.assertEqual((self.run_pull(TITAN)[0], self.sm(one)), (0, None), "not an MvM server")
        self.sm(one, b"old goals")
        self.assertEqual((self.run_pull(TITAN)[0], self.sm(one), self.sm(two), self.sm(other)),
                         (0, b"new", b"added", None))
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(one)), (0, b"old goals"))

    def test_titan_brings_the_lists_its_plugins_read(self):
        pets, sounds, mode = "configs/pets.cfg", "configs/titan/precache.default.txt", "configs/titan/modes/vsh.ini"
        smash, key, x1000 = "configs/sb_weapons.cfg", "configs/titan/api.cfg", "configs/x1000.default.txt"
        for name in (pets, sounds, smash, key, x1000):
            self.sm(name, b"old")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"},
                            {n: b"new" for n in (pets, sounds, smash, mode, key, x1000)})
        self.assertEqual(self.run_pull(TITAN)[0], 0)
        self.assertEqual([self.sm(n) for n in (pets, sounds, smash, mode, key, x1000)], [b"new", b"new", b"new", None, b"old", b"old"],
                         "a list is replaced, never added; the key and the staff's weapon list stay")
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(pets), self.sm(sounds)),
                         (0, b"old", b"old"))

    def test_titan_brings_the_weapon_lists_of_x10_and_x1000(self):
        x10, mvm, pvp, staff = (f"configs/x10{n}.txt" for n in (".default", "00.mvm", "00.pvp", "00.default"))
        for name in (x10, mvm, staff):
            self.sm(name, b"old")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, {n: b"new" for n in (x10, mvm, pvp, staff)})
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, [self.sm(n) for n in (x10, mvm, pvp, staff)]), (0, [b"new", b"new", None, b"old"]), out)
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(x10), self.sm(mvm)), (0, b"old", b"old"))

    def test_every_weapon_list_of_the_repo_is_taken(self):
        """All but x1000.default.txt: weapon-config-pull.py keeps that one on its own release (#60)."""
        names = [n for n in os.listdir(os.path.join(HERE, "..", "tf", "addons", "sourcemod", "configs")) if n.startswith("x10")]
        self.assertGreater(len(names), 3)
        for name in names:
            took = [bool(github.LISTS_RE.match(f"addons/sourcemod/configs/{name}")), bool(base.pull.EXTRA_RE.match(f"configs/{name}"))]
            self.assertEqual(took, [name != "x1000.default.txt"] * 2, name)

    def test_titan_brings_the_texts_of_its_builds_of_other_plugins(self):
        votes, other = "translations/customvotes.phrases.txt", "translations/common.phrases.txt"
        self.sm(votes, b"old texts")
        self.sm(other, b"server's own")
        names = ("tradechat", "gamevoting", "rockthevote", "ultimate-mapchooser")
        files = {f"translations/{n}.phrases.txt": n.encode() for n in names}
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, {votes: b"new texts", other: b"release copy", **files})
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.sm(votes), self.sm(other)), (0, b"new texts", b"server's own"), out)
        self.assertEqual([self.sm(n) for n in files], list(files.values()))
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(votes)), (0, b"old texts"))

    def test_titan_brings_the_values_over_sourcemods_own_gamedata(self):
        name, left = "gamedata/custom/sm-tf2.games.txt", "gamedata/custom/.plugin-pull.x.part"
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, {name: b"141"})
        self.assertEqual((self.run_pull(TITAN)[0], self.sm(name)), (0, b"141"), "also without the folder")
        self.sm(left, b"half")
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertIsNone(self.sm(left), "left by a killed run")
        for path in ("gamedata/other/x.txt", "gamedata/custom/../x.txt", "gamedata/custom/a/b.txt"):
            self.assertIsNone(github.EXTRA_RE.match(f"addons/sourcemod/{path}"), path)
            with self.assertRaises(ValueError):
                base.pull.dest_of(None, path)

    def test_a_pull_records_when_its_files_were_in_place(self):
        before = int(time.time())
        self.sm("configs/pets.cfg", b"old")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, {"configs/pets.cfg": b"new"})
        self.assertEqual(self.run_pull(TITAN)[0], 0)
        run = base.pull.last_run(os.path.join(self.root, "sourcemod", "plugin-pull-backup"))
        info = base.pull.read_json(os.path.join(run, "pull.json"))
        self.assertTrue(before <= info["swapped"] <= time.time(), info)
        self.assertNotIn("unfinished", info)

    def test_titan_brings_the_slender_bosses_where_the_folder_is(self):
        packs, old = "configs/sf2/profiles_packs.cfg", "configs/sf2/profiles/packs/classic/ben.cfg"
        new, note = "configs/sf2/profiles/packs/halloween/jack.cfg", "configs/sf2/notes.txt"
        self.write("sf2.smx", b"old sf2")
        files = {packs: b"packs 2", old: b"ben 2", new: b"jack", note: b"x"}
        self.titan_with_zip("plugins-v3.1.0.2", {"sf2.smx": b"old sf2"}, files)
        self.assertEqual((self.run_pull(TITAN)[0], self.sm(packs), self.sm(new)), (0, None, None), "no Slender server")
        self.sm(packs, b"packs 1")
        self.sm(old, b"ben 1")
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.sm(packs), self.sm(old), self.sm(new), self.sm(note)),
                         (0, b"packs 2", b"ben 2", b"jack", None), out)
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(packs), self.sm(old), self.sm(new)),
                         (0, b"packs 1", b"ben 1", None), "the plugin loads every boss file it finds: a new one goes away")

    def test_titan_brings_the_freak_fortress_bosses_where_the_folders_are(self):
        boss, new = "configs/freak_fortress_2/hhh_hale.cfg", "configs/freak_fortress_2/seeldier.cfg"
        levels, weapons = "data/freak_fortress_2/modifiers.cfg", "data/freak_fortress_2/weapons_tf2.cfg"
        files = {boss: b"hhh 2", new: b"seeldier", levels: b"levels 2", weapons: b"x"}
        names = (boss, new, levels, weapons)
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, files)
        self.assertEqual(self.run_pull(TITAN)[0], 0)
        self.assertEqual([self.sm(n) for n in names], [None] * 4, "no Freak Fortress server")
        self.sm(boss, b"hhh 1")
        self.sm(levels, b"levels 1")
        left = [f"{os.path.dirname(n)}/.plugin-pull.x.part" for n in (boss, levels)]
        for n in left:
            self.sm(n, b"half")
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, [self.sm(n) for n in names]), (0, [b"hhh 2", b"seeldier", b"levels 2", None]), out)
        self.assertEqual([self.sm(n) for n in left], [None, None], "left by a killed run")
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertEqual(self.run_pull(TITAN, "--rollback")[0], 0)
        self.assertEqual([self.sm(n) for n in names], [b"hhh 1", None, b"levels 1", None])

    def test_the_release_zip_has_the_freak_fortress_data(self):
        with open(os.path.join(HERE, "..", "..", ".github", "workflows", "plugin-release.yml"), encoding="utf-8") as f:
            self.assertIn("game/tf/addons/sourcemod/data/freak_fortress_2:addons/sourcemod/data/freak_fortress_2\n", f.read())

    def test_titan_brings_the_custom_weapons_to_a_server_with_the_plugin(self):
        old, new = "configs/titan/custom-weapons/scout/pit-stop.txt", "configs/titan/custom-weapons/spy/paper-trail.txt"
        note = "configs/titan/custom-weapons/notes.txt"
        files = {old: b"pit stop 2", new: b"paper trail", note: b"x"}
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-hop.smx": b"hop"}, files)
        self.assertEqual((self.run_pull(TITAN)[0], self.sm(old), self.sm(new)), (0, None, None), "no titan-tf2loadout")
        self.write("titan-tf2loadout.smx", b"plugin")
        self.sm(old, b"pit stop 1")
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.sm(old), self.sm(new), self.sm(note)), (0, b"pit stop 2", b"paper trail", None), out)
        self.assertIn("0 changed", self.run_pull(TITAN)[1])
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.sm(old), self.sm(new)), (0, b"pit stop 1", None),
                         "the plugin reads every file it finds: a new one goes away")
        for path in ("configs/titan/custom-weapons/../api.cfg", "configs/titan/custom-weapons/scout/../../x.txt",
                     "configs/titan/custom-weapons/scout/a/b.txt", "configs/titan/custom-weapons/scout/.x.txt"):
            self.assertIsNone(github.CUSTOM_RE.match(f"addons/sourcemod/{path}"), path)
            with self.assertRaises(ValueError):
                base.pull.dest_of(None, path)

    def test_a_boss_file_stays_in_its_folder(self):
        ok = "addons/sourcemod/configs/sf2/profiles/packs/classic/ben.cfg"
        self.assertEqual(github.BOSSES_RE.match(ok)[1], ok[len("addons/sourcemod/"):])
        for path in ("configs/sf2/../titan/api.cfg", "configs/sf2/profiles/../../titan/api.cfg", "configs/sf2//x.cfg",
                     "configs/sf2/.x.cfg", "configs/sf2/x.smx", "configs/sf2x/a.cfg",
                     "configs/freak_fortress_2/../titan/api.cfg", "configs/freak_fortress_2/a/b.cfg",
                     "data/freak_fortress_2/../x.cfg", "data/freak_fortress_2/weapons_tf2.cfg"):
            self.assertIsNone(github.BOSSES_RE.match(f"addons/sourcemod/{path}"), path)
            with self.assertRaises(ValueError):
                base.pull.dest_of(None, path)

    def test_every_boss_file_of_the_repo_is_taken(self):
        top = os.path.join(HERE, "..", "tf", "addons", "sourcemod")
        names = [os.path.relpath(os.path.join(d, f), top).replace(os.sep, "/")
                 for folder in ("configs/sf2", "configs/freak_fortress_2", "data/freak_fortress_2")
                 for d, _, files in os.walk(os.path.join(top, *folder.split("/"))) for f in files]
        self.assertGreater(len(names), 200)
        self.assertIn("data/freak_fortress_2/modifiers.cfg", names)
        self.assertEqual([n for n in names if not github.BOSSES_RE.match(f"addons/sourcemod/{n}")], [])


if __name__ == "__main__":
    unittest.main(warnings="ignore")
