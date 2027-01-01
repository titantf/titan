#!/usr/bin/env python3
"""plugin_load.py (plugin-pull.py --say, titantf/titan#1170): staged plugin updates load at once on an empty server,
and a server with players gets one chat warning per map. Linux (a FIFO stands in for the srcds console pipe).

    python3 game/server/plugin_load_test.py
"""
import contextlib, io, json, os, re, shutil, sys, tempfile, time, types, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import plugin_load as load  # noqa: E402

WARN = b"sm_say Plugin update %s is ready: it installs at the next map change.\n"


class LoadTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        sm = os.path.join(self.root, "sourcemod")
        self.a = types.SimpleNamespace(plugins_dir=os.path.join(sm, "plugins"), backup_dir=os.path.join(sm, "plugin-pull-backup"),
                                       state_dir=os.path.join(self.root, "state"), say=os.path.join(self.root, "console"))
        for d in (self.a.plugins_dir, self.a.backup_dir, os.path.join(sm, "logs")):
            os.makedirs(d)
        os.mkfifo(self.a.say)
        self.reader = os.open(self.a.say, os.O_RDONLY | os.O_NONBLOCK)
        self.now = int(time.time())
        self.waited = []
        load.wait = self.waited.append
        self.mapchange(self.now - 600, "cp_test")

    def tearDown(self):
        os.close(self.reader)
        shutil.rmtree(self.root)

    def mapchange(self, t, name):
        """The line SourceMod writes to logs/L<date>.log at every map start (local time)."""
        path = os.path.join(self.root, "sourcemod", "logs", time.strftime("L%Y%m%d.log", time.localtime(t)))
        with open(path, "a") as f:
            f.write(time.strftime("L %m/%d/%Y - %H:%M:%S: ", time.localtime(t)) + "[SM] something else\n")
            f.write(time.strftime("L %m/%d/%Y - %H:%M:%S: ", time.localtime(t)) + f"-------- Mapchange to {name} --------\n")

    def stage(self, t, files, **more):
        """A pull as plugin-pull.py swap() leaves it: <backup-dir>/<UTC time>/pull.json."""
        run = os.path.join(self.a.backup_dir, time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(t)))
        os.makedirs(run)
        with open(os.path.join(run, "pull.json"), "w") as f:
            json.dump({"staged": files, "replaced": files, **more}, f)

    def say(self, fresh, humans):
        """One --say run: (log, what reached the console)."""
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(load.after_pull(self.a, fresh, lambda: humans), 0)
        return out.getvalue(), os.read(self.reader, 4096)

    def test_empty_server_loads_at_once(self):
        self.stage(self.now - 30, ["titan-chat.smx", "titan-api.smx"])
        self.stage(self.now, ["titan-chat.smx"])
        out, wrote = self.say("plugins-v3.1.0.3", 0)
        self.assertEqual(wrote, b"changelevel cp_test\n", out)
        self.assertIn("no human players, changelevel cp_test to load 2 staged plugin updates (plugins-v3.1.0.3)", out)
        out, wrote = self.say(None, 0)  # waits for that map start: no second reload, no warning
        self.assertEqual(wrote, b"", out)
        self.mapchange(int(time.time()) + 2, "cp_test")
        out, wrote = self.say(None, 0)
        self.assertEqual(wrote, b"", out)
        self.assertIn("titan-plugin-pull: loaded 2 staged plugin updates on an empty server (plugins-v3.1.0.3, map cp_test)", out)
        self.assertNotIn("titan-plugin-pull: loaded", self.say(None, 0)[0])  # once

    def upload(self, t, files, name):
        """A run of plugin_uploads.py that changed files: <sm>/plugin-uploads/<UTC time>/pull.json."""
        run = os.path.join(self.root, "sourcemod", "plugin-uploads", time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(t)))
        os.makedirs(run)
        with open(os.path.join(run, "pull.json"), "w") as f:
            json.dump({"staged": files, "version": name}, f)

    def test_uploaded_plugins_load_like_an_update(self):
        self.upload(self.now, ["plugins/rocket.smx"], "Rocket")
        out, wrote = self.say(None, 5)
        self.assertEqual(wrote, WARN % b"Rocket", out)
        self.assertEqual(self.say(None, 5)[1], b"")  # once per map
        self.assertIn("staged, not loaded yet: 1 plugin files", load.status(self.a))
        out, wrote = self.say(None, 0)
        self.assertEqual(wrote, b"changelevel cp_test\n", out)

    def test_a_reload_starts_long_enough_after_an_upload(self):
        """The site counts a version as running when the map started 10 seconds after its swap (plugin_uploads.py)."""
        self.upload(int(time.time()), ["plugins/rocket.smx"], "Rocket")
        counts = iter([0, 2])  # somebody joins during the wait: no reload
        with contextlib.redirect_stdout(io.StringIO()):
            load.after_pull(self.a, None, lambda: next(counts))
        self.assertEqual(os.read(self.reader, 4096), WARN % b"Rocket")
        self.assertEqual(len(self.waited), 1)
        self.assertTrue(8 < self.waited[0] <= 10, self.waited)
        self.assertEqual(self.say(None, 0)[1], b"changelevel cp_test\n")

    def test_an_old_upload_or_players_need_no_wait(self):
        self.upload(self.now, ["plugins/rocket.smx"], "Rocket")
        self.say(None, 3)
        self.assertEqual(self.waited, [])
        self.upload(self.now - 60, ["plugins/older.smx"], "Older")
        shutil.rmtree(os.path.join(self.root, "sourcemod", "plugin-uploads", time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(self.now))))
        self.assertEqual(self.say(None, 0)[1], b"changelevel cp_test\n")
        self.assertEqual(self.waited, [])

    def test_a_map_that_starts_in_the_second_of_the_reload(self):
        self.stage(self.now, ["a.smx"])
        self.say("v2", 0)
        [state] = os.listdir(self.a.state_dir)
        asked = load.read_small(os.path.join(self.a.state_dir, state))["reload"]["time"]
        self.mapchange(int(asked), "cp_test")
        self.assertIn("titan-plugin-pull: loaded 1 staged plugin updates", self.say(None, 0)[0])

    def test_a_map_that_starts_during_a_swap_does_not_count_as_loaded(self):
        """The folder has the time the swap began; the map can have read some plugins before they were replaced."""
        self.mapchange(self.now - 100, "cp_next")
        for began, swapped, pulls in ((120, 111, 0), (120, 110, 0), (120, 109, 1), (105, 95, 1), (90, 80, 1), (120, None, 0)):
            self.stage(self.now - began, ["a.smx"], swapped=swapped and self.now - swapped)
            self.assertEqual(load.staged_since(self.a.backup_dir, self.now - 100)[1], pulls, (began, swapped))
            shutil.rmtree(self.a.backup_dir)
            os.makedirs(self.a.backup_dir)
        self.stage(self.now - 120, ["a.smx"], swapped=self.now - 95)
        self.assertEqual(self.say(None, 0)[1], b"changelevel cp_next\n")
        self.assertEqual(self.waited, [])
        self.mapchange(int(time.time()) + 2, "cp_next")
        self.assertIn("titan-plugin-pull: loaded 1 staged plugin updates", self.say(None, 0)[0])
        self.assertIn("loaded: no pull since the map", load.status(self.a))

    def test_a_reload_starts_long_enough_after_a_pull(self):
        self.stage(self.now, ["a.smx"], swapped=int(time.time()))
        self.assertEqual(self.say("v2", 0)[1], b"changelevel cp_test\n")
        self.assertEqual(len(self.waited), 1, "a map that starts within 10 seconds would not count as loaded")
        self.assertTrue(8 < self.waited[0] <= 10, self.waited)

    def test_an_uploaded_name_cannot_reach_the_console(self):
        self.upload(self.now, ["plugins/rocket.smx"], "x\nquit")
        self.assertEqual(self.say(None, 5)[1], WARN % b"new")

    def test_workshop_map_reloads_by_its_full_name(self):
        self.mapchange(self.now - 300, "workshop/gg_deadlock_v18.ugc3238254048")
        self.stage(self.now, ["a.smx"])
        self.assertEqual(self.say("v2", 0)[1], b"changelevel workshop/gg_deadlock_v18.ugc3238254048\n")

    def test_no_reload_while_the_map_loads_or_with_a_strange_name(self):
        self.mapchange(self.now - 10, "cp_test")
        self.stage(self.now, ["a.smx"])
        out, wrote = self.say("v2", 0)
        self.assertEqual(wrote, b"", out)
        self.assertIn("reload at a later run", out)
        for name in ("cp_x; quit", "cp_../x"):  # never into the console
            self.mapchange(self.now - 100, name)
            out, wrote = self.say(None, 0)
            self.assertEqual(wrote, b"", out)
            self.assertIn("looks wrong", out)

    def test_players_on_one_warning_per_map(self):
        self.stage(self.now - 300, ["a.smx"])
        out, wrote = self.say("plugins-v3.1.0.2", 5)
        self.assertEqual(wrote, WARN % b"plugins-v3.1.0.2", out)
        self.stage(self.now - 200, ["b.smx"])  # the next release on the same map
        out, wrote = self.say("plugins-v3.1.0.3", 5)
        self.assertEqual(wrote, b"", out)
        self.assertIn("already given on this map", out)
        self.assertEqual(self.say(None, None)[1], b"")  # the server does not answer: no reload, still once
        self.mapchange(self.now - 100, "cp_next")  # the map change loads both
        self.assertEqual(self.say(None, 5), ("", b""))
        self.stage(self.now, ["c.smx"])
        out, wrote = self.say("plugins-v3.1.0.4", 5)
        self.assertEqual(wrote, WARN % b"plugins-v3.1.0.4", out)

    def test_players_leave_then_it_loads(self):
        self.stage(self.now, ["a.smx"])
        self.assertEqual(self.say("v2", 3)[1], WARN % b"v2")
        self.assertEqual(self.say(None, 0)[1], b"changelevel cp_test\n")

    def test_without_a_server_nothing_is_kept_back(self):
        self.stage(self.now, ["a.smx"])
        os.close(self.reader)
        self.reader = os.open(self.root, os.O_RDONLY)  # tearDown closes it; nobody reads the console now
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            load.after_pull(self.a, "v2", lambda: 0)
            load.after_pull(self.a, None, lambda: 4)
        self.assertIn("no reload (server not running?)", out.getvalue())
        self.assertIn("no chat warning (server not running?)", out.getvalue())

    def test_status(self):
        self.assertIn("loaded: no pull since the map cp_test started", load.status(self.a))
        self.stage(self.now, ["a.smx", "b.smx"])
        self.assertIn("staged, not loaded yet: 2 plugin files from 1 pulls", load.status(self.a))
        shutil.rmtree(os.path.join(self.root, "sourcemod", "logs"))
        self.assertIn("unknown", load.status(self.a))


class MvmPluginsTest(unittest.TestCase):
    def test_a_missing_mvm_plugin_is_reported(self):
        """The MvM plugins of setup.sh are the ones titan-server looks for (#2633): a release never adds a plugin."""
        with open(os.path.join(HERE, "setup.sh"), encoding="utf-8") as f:
            lines = re.findall(r"^\[\[ \$TITAN_GAMEMODES == mvm \]\] && own\+=\(([^)]*)\)", f.read(), re.M)
        rules = os.path.join(HERE, "..", "tf", "addons", "sourcemod", "scripting", "titan-server", "plugin-rules.sp")
        with open(rules, encoding="utf-8") as f:
            known = re.search(r"s_RulesMvm\[\]\[\] = \{(.*?)\};", f.read(), re.S).group(1)
        self.assertEqual(sorted(re.findall(r'"([^"]+)\.smx"', known)), sorted(" ".join(lines).split()))


if __name__ == "__main__":
    unittest.main(warnings="ignore")
