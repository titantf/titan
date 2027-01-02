#!/usr/bin/env python3
"""mission-pull.sh (titantf/titan#5310) on a made up server, with a made up repository and site.

    python3 game/server/mission_pull_test.py
"""
import json, os, shutil, subprocess, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
PARTS = ("setup-missions.sh", "setup-mission-renames.sh", "setup-potato-memes.sh", "setup-mvm-additions.sh",
         "mission_archive.py", "plugin_load.py")
MVM = "game/custom/mvm/"
FILES = {
    "population/mvm_ma_ep1.pop": "ep1",
    "population-community/mvm_new_adv_one.pop": "one",
    "mission-vscripts/one.nut": "nut",
    "missions-pulled.txt": "// none\n",
    "mission-fixes.txt": "// none\n",
    "item-names.txt": "// none\n",
    "mission-renames.txt": "// old, new\nmvm_old_one\tmvm_new_adv_one\n",
    "mode-mvm-additions.txt": "# none\n",
    "scripts/ma_pu/a.txt": "a",
    "scripts/titan_upgrades/b.txt": "b",
    "scripts/soundscapes_mvm_ma_ep1.txt": "s",
    "potato-memes/LICENSE": "l",
    "potato-memes/README.md": "r",
    "potato-memes/content.txt": "# none\n",
    "potato-memes/scripts/population/mvm_meme.pop": "meme",
}
# players.py [map] local <port>: what the test wrote to the two files next to it
PLAYERS = """import os, sys
here = os.path.dirname(os.path.abspath(__file__))
print(open(os.path.join(here, "map" if sys.argv[1] == "map" else "humans")).read())
"""


class MissionPull(unittest.TestCase):
    def setUp(self):
        self.top = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.top)
        self.write("bin/players.py", PLAYERS)
        self.write("bin/humans", "0")
        self.write("bin/map", "mvm_ma_ep1")
        for part in PARTS:
            os.makedirs(self.path("bin/missions/server"), exist_ok=True)
            shutil.copy(os.path.join(HERE, part), self.path("bin/missions/server"))
        os.makedirs(self.path("missions"))
        os.makedirs(self.path("state"))
        os.symlink(self.path("missions/src/game/custom"), self.path("bin/missions/custom"))
        self.write("tf/scripts/population/mvm_old_one.pop", "old")
        os.makedirs(self.path("tf/addons/sourcemod/configs"))
        os.makedirs(self.path("repo"))
        self.git("init", "-q", "-b", "main")
        self.git("config", "uploadpack.allowFilter", "true")
        self.git("config", "uploadpack.allowAnySHA1InWant", "true")
        self.first = self.commit(FILES)
        self.live(self.first)

    def path(self, name):
        return os.path.join(self.top, name)

    def write(self, name, text):
        os.makedirs(os.path.dirname(self.path(name)), exist_ok=True)
        with open(self.path(name), "w", encoding="utf-8") as f:
            f.write(text)

    def read(self, name):
        with open(self.path(name), encoding="utf-8") as f:
            return f.read()

    def pop(self, name):
        return self.read(f"tf/scripts/population/{name}.pop")

    def there(self, name):
        return os.path.exists(self.path(name))

    def git(self, *args):
        user = ("-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false")
        return subprocess.run(["git", *user, *args], cwd=self.path("repo"), check=True, capture_output=True,
                              text=True).stdout.strip()

    def commit(self, files):
        for name, text in files.items():
            self.write("repo/" + MVM + name, text)
        self.git("add", "-A")
        self.git("commit", "-q", "--allow-empty", "-m", "change")
        return self.git("rev-parse", "HEAD")

    def live(self, commit):
        self.write("version.json", json.dumps({"build": commit[:7], "commit": commit}))

    def run_it(self, *args, code=0):
        env = {**os.environ, "TITAN_ROOT": self.top, "TITAN_TF": self.path("tf"), "TITAN_PAUSE": "0",
               "TITAN_REPO_URL": "file://" + self.path("repo"), "TITAN_VERSION_URL": "file://" + self.path("version.json"),
               "TITAN_ENV": self.path("server.env"), "TITAN_CONSOLE_FIFO": self.path("console")}
        done = subprocess.run(["bash", os.path.join(HERE, "mission-pull.sh"), *args], env=env, capture_output=True, text=True,
                              timeout=120)
        self.assertEqual(done.returncode, code, done.stdout + done.stderr)
        self.assertFalse(self.there("state/mission-files.lock") and not self.keep_lock)
        return done.stdout

    keep_lock = False

    def test_an_empty_server_takes_the_files_and_the_old_name_goes(self):
        self.assertIn("are installed", self.run_it())
        self.assertEqual(self.pop("mvm_new_adv_one"), "one")
        self.assertFalse(self.there("tf/scripts/population/mvm_old_one.pop"))
        self.assertEqual(self.pop("mvm_ma_ep1"), "ep1")
        for name in ("scripts/vscripts/one.nut", "scripts/ma_pu/a.txt", "scripts/titan_upgrades/b.txt",
                     "scripts/soundscapes_mvm_ma_ep1.txt", "addons/sourcemod/configs/missions-pulled.txt",
                     "custom/potato-memes/scripts/population/mvm_meme.pop"):
            self.assertTrue(self.there("tf/" + name), name)
        self.assertEqual(self.read("missions/commit").strip(), self.first)
        kept = subprocess.run(["tar", "-tzf", self.path("missions/before.tgz")], capture_output=True, text=True).stdout
        self.assertIn("scripts/population/mvm_old_one.pop", kept)
        self.assertEqual(self.run_it(), "")

    def test_players_keep_their_files_until_they_leave(self):
        self.run_it()
        self.live(self.commit({"population/mvm_ma_ep1.pop": "ep1, better"}))
        for humans in ("3", ""):  # nothing: the server does not answer
            self.write("bin/humans", humans)
            self.assertIn("waits for an empty server", self.run_it(code=75))
            self.assertEqual(self.pop("mvm_ma_ep1"), "ep1")
        self.write("bin/humans", "0")
        self.assertIn("are installed", self.run_it())
        self.assertEqual(self.pop("mvm_ma_ep1"), "ep1, better")

    def test_somebody_else_at_work_goes_first(self):
        self.keep_lock = True
        os.mkdir(self.path("state/mission-files.lock"))
        self.run_it(code=75)
        self.assertEqual(self.pop("mvm_old_one"), "old")
        self.write("missions/locked", "")  # left by a run of this script that was killed
        self.assertIn("are installed", self.run_it())
        self.assertFalse(self.there("state/mission-files.lock"))

    def test_a_killed_run_does_not_stop_the_next_ones(self):
        self.run_it()
        for name in ("index.lock", "HEAD.lock", "refs/remotes/origin/main.lock"):
            self.write("missions/src/.git/" + name, "")
        left = ["missions/src/.git/objects/" + name for name in ("pack/tmp_pack_aB3", "pack/.tmp-71-pack-1f.pack", "1f/tmp_obj_x")]
        for name in left:
            self.write(name, "half")
        self.live(self.commit({"population/mvm_ma_ep1.pop": "ep1, better"}))
        self.assertIn("are installed", self.run_it())
        self.assertEqual(self.pop("mvm_ma_ep1"), "ep1, better")
        self.assertEqual([name for name in left if self.there(name)], [])

    def test_many_releases_leave_few_packs(self):
        packs = []
        for release in range(16):
            self.live(self.commit({"population/mvm_ma_ep1.pop": f"release {release}"}))
            self.run_it()
            packs.append(sum(name.endswith(".pack") for name in os.listdir(self.path("missions/src/.git/objects/pack"))))
        self.assertEqual(self.pop("mvm_ma_ep1"), "release 15")
        self.assertLess(max(packs), 25, packs)
        self.assertTrue(any(b < a for a, b in zip(packs, packs[1:])), packs)  # git put them together, before the script ended

    def test_a_commit_that_is_not_on_main_is_refused(self):
        self.git("checkout", "-q", "-b", "other")
        self.live(self.commit({"population/mvm_ma_ep1.pop": "bad"}))
        self.git("checkout", "-q", "main")
        self.assertIn("refused", self.run_it(code=1))
        self.live("0; touch x")
        self.run_it(code=1)
        self.assertEqual(self.pop("mvm_old_one"), "old")

    def test_an_older_release_of_the_site_changes_nothing(self):
        self.live(self.commit({"population/mvm_ma_ep1.pop": "newer"}))
        self.run_it()
        self.live(self.first)
        self.assertEqual(self.run_it(), "")
        self.assertEqual(self.pop("mvm_ma_ep1"), "newer")

    def test_a_release_without_a_mission_change_installs_nothing(self):
        self.run_it()
        os.remove(self.path("missions/reload"))
        self.write("repo/README.md", "other work")
        newer = self.commit({})
        self.live(newer)
        self.assertEqual(self.run_it(), "")
        self.assertEqual(self.read("missions/commit").strip(), newer)
        self.assertFalse(self.there("missions/reload"))

    def test_the_site_is_down(self):
        os.remove(self.path("version.json"))
        self.run_it(code=75)

    def map_starts(self, name, ago):
        """A map start in SourceMod's log, `ago` seconds before now."""
        when = time.strftime("%m/%d/%Y - %H:%M:%S", time.localtime(time.time() - ago))
        os.makedirs(self.path("tf/addons/sourcemod/logs"), exist_ok=True)
        with open(self.path("tf/addons/sourcemod/logs/L20261230.log"), "a", encoding="utf-8") as f:
            f.write(f"L {when}: -------- Mapchange to {name} --------\n")

    def console(self):
        os.mkfifo(self.path("console"))
        console = os.open(self.path("console"), os.O_RDWR | os.O_NONBLOCK)
        self.addCleanup(os.close, console)

        def sent():
            try:
                return os.read(console, 4096).decode()
            except BlockingIOError:
                return ""
        return sent

    def test_the_map_loads_again_only_on_an_empty_server(self):
        sent = self.console()
        self.map_starts("mvm_ma_ep1", 600)
        self.run_it("load")
        self.assertEqual(sent(), "")
        self.run_it()
        for humans in ("1", ""):  # nothing: the server does not answer
            self.write("bin/humans", humans)
            self.run_it("load")
            self.assertEqual(sent(), "")
            self.assertTrue(self.there("missions/reload"))
        self.write("bin/humans", "0")
        self.run_it("load")
        self.assertEqual(sent(), "changelevel mvm_ma_ep1\n")

    def test_the_map_loads_again_by_its_own_name_until_it_started(self):
        sent = self.console()
        self.write("bin/map", "mvm_chase_a5_nor_beginner")  # what the public query says on an MvM server
        self.map_starts("mvm_chase_a5", 600)
        self.run_it()
        for _ in range(2):  # no map started after the first one: again
            self.assertIn("mvm_chase_a5 loads again", self.run_it("load"))
            self.assertEqual(sent(), "changelevel mvm_chase_a5\n")
            self.assertTrue(self.there("missions/reload"))
        files = time.time() - 300
        os.utime(self.path("missions/reload"), (files, files))
        self.map_starts("mvm_chase_a5", 200)
        self.assertIn("mvm_chase_a5 started with the new files", self.run_it("load"))
        self.assertFalse(self.there("missions/reload"))
        self.assertEqual(self.run_it("load"), "")
        self.assertEqual(sent(), "")

    def test_no_reload_of_a_new_map_a_bad_name_or_without_a_log(self):
        sent = self.console()
        self.run_it()
        self.run_it("load")
        self.map_starts("a; quit", 600)
        self.run_it("load")
        self.map_starts("mvm_chase_a5", 5)
        soon = time.time() + 60
        os.utime(self.path("missions/reload"), (soon, soon))
        self.run_it("load")
        self.assertEqual(sent(), "")
        self.assertTrue(self.there("missions/reload"))

    def test_a_server_with_the_list_of_the_missions_own_files_keeps_it_current(self):
        self.write("tf/addons/sourcemod/configs/map-downloads.txt", "old list\n")
        # the file is there already, with the id git gives it: nothing is downloaded
        self.write("tf/custom/potato-memes/models/x.mdl", "")
        self.write("tf/custom/titan-mvm-additions/materials/y.vtf", "")
        self.write("tf/custom/titan-mvm-additions/materials/left_the_list.vtf", "")
        empty = "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
        self.live(self.commit({
            "potato-memes/content.txt": "\t".join(("mvm_meme", empty, "0", "x-mvm-map-files", "models/x.mdl")) + "\n",
            "mode-mvm-additions.txt": "\t".join((empty, "0", "x", "x", "materials/y.vtf")) + "\n"}))
        self.assertIn("Memes vs Machines files: 1 of 1", self.run_it())
        self.assertEqual(self.read("tf/addons/sourcemod/configs/map-downloads.txt"), "mvm_meme\tmap\tmodels/x.mdl\n")
        self.assertTrue(self.there("tf/custom/titan-mvm-additions/materials/y.vtf"))
        self.assertFalse(self.there("tf/custom/titan-mvm-additions/materials/left_the_list.vtf"))

    def test_an_idle_server_gets_no_models_and_keeps_its_map(self):
        self.write("server.env", "TITAN_IDLE=1\n")
        self.write("tf/addons/sourcemod/configs/map-downloads.txt", "old list\n")
        self.live(self.commit({"potato-memes/content.txt": "\t".join(
            ("mvm_meme", "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391", "0", "x", "models/x.mdl")) + "\n"}))
        self.assertNotIn("Memes vs Machines files", self.run_it())
        self.assertEqual(self.pop("mvm_new_adv_one"), "one")
        self.assertEqual(self.read("tf/addons/sourcemod/configs/map-downloads.txt"), "old list\n")
        self.assertTrue(self.there("missions/reload"))
        self.assertEqual(self.run_it("load"), "")
        self.assertFalse(self.there("missions/reload"))


if __name__ == "__main__":
    unittest.main()
