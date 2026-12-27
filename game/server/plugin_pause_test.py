#!/usr/bin/env python3
"""plugin_pause.py (titantf/titan#2770): no plugin update from 10 minutes before to 10 minutes after a New Year show.

    python3 game/server/plugin_pause_test.py
"""
import contextlib, datetime, importlib.util, io, json, os, shutil, sys, tempfile, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import plugin_pause as pause  # noqa: E402
import plugin_uploads as uploads  # noqa: E402

spec = importlib.util.spec_from_file_location("plugin_pull", os.path.join(HERE, "plugin-pull.py"))
pull = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pull)


def utc(text):
    return datetime.datetime.strptime(text, "%Y-%m-%d %H:%M:%S").replace(tzinfo=datetime.timezone.utc).timestamp()


class PauseTest(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.plugins = os.path.join(self.root, "sourcemod", "plugins")
        os.makedirs(self.plugins)
        self.flag = os.path.join(self.root, "now")
        self.run_all = []
        for target, name, value in ((pause, "URGENT", self.flag), (pull, "pull", lambda a: self.run_all.append("pull") or 0),
                                    (pull, "say", lambda a: self.run_all.append("say") or 0),
                                    (pull, "rollback", lambda a: self.run_all.append("rollback") or 0),
                                    (uploads, "api_of", lambda sm: self.run_all.append("uploads"))):
            p = mock.patch.object(target, name, value)
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(shutil.rmtree, self.root)

    def main(self, module, now, *args):
        out = io.StringIO()
        argv = ["x", "--plugins-dir", self.plugins, *args]
        with mock.patch.object(sys, "argv", argv), mock.patch.object(pause.time, "time", lambda: now), \
                mock.patch.object(os, "geteuid", lambda: 1000), contextlib.redirect_stdout(out):
            self.assertEqual(module.main(), 0, out.getvalue())
        return out.getvalue()

    def every(self, now):
        self.run_all.clear()
        out = self.main(uploads, now) + self.main(pull, now, "--target", "titan") \
            + self.main(pull, now, "--target", "titan", "--say", "/run/none")
        return self.run_all[:], out

    def test_edges(self):
        for text, end in (("2026-12-31 09:49:59", None), ("2026-12-31 09:50:00", "2026-12-31 10:10:00"),
                          ("2026-12-31 10:09:59", "2026-12-31 10:10:00"), ("2026-12-31 10:10:00", None),
                          ("2026-12-31 10:49:59", None), ("2026-12-31 23:55:00", "2027-01-01 00:10:00"),
                          ("2027-01-01 00:05:00", "2027-01-01 00:10:00"), ("2027-01-01 12:09:59", "2027-01-01 12:10:00"),
                          ("2027-01-01 12:10:00", None), ("2027-01-01 12:55:00", None), ("2026-12-30 23:55:00", None),
                          ("2026-07-01 10:00:00", None), ("2027-12-31 10:00:00", "2027-12-31 10:10:00")):
            self.assertEqual(pause.until(utc(text)), end and utc(end), text)

    def test_27_shows(self):
        start = int(utc("2026-12-30 00:00:00"))
        minutes = sum(pause.until(start + 60 * m) is not None for m in range(4 * 1440))
        self.assertEqual(minutes, 27 * 20)

    def test_nothing_runs_in_the_pause(self):
        ran, out = self.every(utc("2026-12-31 16:00:00"))
        self.assertEqual(ran, [])
        self.assertEqual(out.count("updates wait until 16:10 UTC"), 3, out)

    def test_all_runs_after_it(self):
        ran, out = self.every(utc("2026-12-31 16:10:00"))
        self.assertEqual(ran, ["uploads", "pull", "say"])
        self.assertNotIn("New Year", out)

    def test_rollback_is_never_held(self):
        self.main(pull, utc("2026-12-31 16:00:00"), "--target", "titan", "--rollback")
        self.assertEqual(self.run_all, ["rollback"])

    def test_urgent_for_an_hour(self):
        now = utc("2026-12-31 16:00:00")
        open(self.flag, "w").close()
        os.utime(self.flag, (now - 60, now - 60))
        self.assertEqual(self.every(now)[0], ["uploads", "pull", "say"])
        os.utime(self.flag, (now - 3600, now - 3600))
        self.assertEqual(self.every(now)[0], [])

    def test_the_warning_of_a_pull_before_the_pause_stays(self):
        backup = os.path.join(self.root, "sourcemod", "plugin-pull-backup")
        os.makedirs(backup)
        path = os.path.join(backup, "announce.json")
        with open(path, "w") as f:
            json.dump({"run": "20261231T154900Z", "version": "x"}, f)
        self.every(utc("2026-12-31 15:50:00"))
        self.assertTrue(os.path.exists(path))


if __name__ == "__main__":
    unittest.main()
