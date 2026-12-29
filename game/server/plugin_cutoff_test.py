#!/usr/bin/env python3
"""A pull or rollback that is cut off halfway: reboot, kill, full disk (plugin-pull.py, #5031).

    python3 game/server/plugin_cutoff_test.py
"""
import contextlib, os, sys, time, unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import plugin_github_test as base  # noqa: E402  the local https server in place of GitHub

pull = base.pull
TITAN = "updates on\ntitan stable\n"
NAMES = ("titan-api.smx", "titan-hop.smx", "titan-quests.smx")
DEATHRUN = "disabled/deathrun/titan-hop.smx"


class Killed(BaseException):
    """Not an Exception: like a kill, no code after it runs."""


@contextlib.contextmanager
def killed(owner, name, at, counts):
    """The call number `at` of owner.name for which counts(*args) is true does not happen, and the run ends there."""
    real, seen = getattr(owner, name), []

    def fake(*args, **kw):
        if counts(*args):
            seen.append(args)
            if len(seen) == at:
                raise Killed
        return real(*args, **kw)
    with mock.patch.object(owner, name, fake):
        yield


def plugin(_, dest):
    return dest.endswith(".smx")


class CutOffTest(base.TitanZip, unittest.TestCase):
    setUpClass = classmethod(base.GithubTest.setUpClass.__func__)
    tearDownClass = classmethod(base.GithubTest.tearDownClass.__func__)
    write, read, release, run_pull, installed = (
        getattr(base.GithubTest, n) for n in ("write", "read", "release", "run_pull", "installed"))

    def setUp(self):
        base.GithubTest.setUp(self)
        self.backup = os.path.join(self.root, "sourcemod", "plugin-pull-backup")
        for name in NAMES:
            self.write(name, b"1")
        self.offer(2)

    def offer(self, n):
        self.release("titan", f"plugins-v3.1.0.{n}", {name: str(n).encode() for name in NAMES})

    def files(self):
        return b"".join(self.read(name) for name in NAMES)

    def runs(self):
        return [os.path.basename(run) for run in pull.runs(self.backup)]

    def cut(self, owner, name, at, counts, *extra):
        with killed(owner, name, at, counts), self.assertRaises(Killed):
            self.run_pull(TITAN, *extra)

    def cut_in_the_swap(self):
        self.cut(pull.os, "replace", 2, plugin)
        self.assertEqual(self.files().count(b"2"), 1, "one new plugin, two old ones")

    def test_the_next_run_takes_the_release_as_a_whole(self):
        self.cut_in_the_swap()
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.files(), len(self.runs())), (0, b"222", 1), out)
        self.assertIn("was cut off, undone", out)
        self.assertEqual(self.installed(), {"github/titan": "plugins-v3.1.0.2"})
        self.assertNotIn("cut off", self.run_pull(TITAN)[1])
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.files()), (0, b"111"), "one rollback for all of it")

    def test_a_release_that_has_to_wait_leaves_no_mix(self):
        self.cut_in_the_swap()
        with mock.patch.object(pull.events, "unknown", lambda *_: ["mvm.new"]):
            code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.files(), self.runs(), self.installed()), (0, b"111", [], {}), out)
        self.assertIn("does not know mvm.new yet", out)

    def test_no_answer_from_github_leaves_no_mix(self):
        self.cut_in_the_swap()
        base.Stub.files.clear()
        self.assertEqual((self.run_pull(TITAN)[0], self.files()), (2, b"111"))

    def test_a_dry_run_changes_nothing(self):
        self.cut_in_the_swap()
        before = self.files(), self.runs()
        self.run_pull(TITAN, "--dry-run")
        self.assertEqual((self.files(), self.runs()), before)

    def test_rollback_right_after_the_cut(self):
        self.cut_in_the_swap()
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.files(), self.installed()), (0, b"111", {}))
        self.assertIn("rolled back here before", self.run_pull(TITAN)[1])

    def test_cut_after_the_last_file(self):
        self.cut(pull, "write_json", 2, lambda path, _: path.endswith("pull.json"))
        self.assertEqual(self.files(), b"222")
        self.assertEqual((self.run_pull(TITAN)[0], self.files(), len(self.runs())), (0, b"222", 1))
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.files()), (0, b"111"))

    def test_cut_while_the_old_files_are_kept(self):
        self.run_pull(TITAN)
        time.sleep(1.1)  # a pull is named by its second
        self.offer(3)
        self.cut(pull.shutil, "copy2", 2, lambda *_: True)
        self.assertEqual((self.files(), len(self.runs())), (b"222", 2))
        with mock.patch.object(pull.events, "unknown", lambda *_: ["mvm.new"]):
            out = self.run_pull(TITAN)[1]
        self.assertEqual((self.files(), len(self.runs())), (b"222", 1), out)
        self.assertIn("cut off before it swapped a file", out)

    def test_a_release_is_on_the_disk_before_its_record(self):
        seen, fsync, real, run_real = [], [], os.fsync, pull.subprocess.run

        def on_disk(command, **kw):
            if command[0] != "sync":  # gh, who built it
                return run_real(command, **kw)
            run = pull.runs(self.backup)[-1]
            seen.append((command[:2], sorted(os.listdir(run)), self.files(),
                         sum(n.endswith(".part") for n in os.listdir(self.plugins))))
            return run_real(command, **kw)
        with mock.patch.object(pull.subprocess, "run", on_disk), \
                mock.patch.object(pull.os, "fsync", lambda fd: (fsync.append(os.readlink(f"/proc/self/fd/{fd}")), real(fd))):
            code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.files()), (0, b"222"), out)
        # once: the old files are kept, the new ones are there, no record yet and nothing swapped
        self.assertEqual(seen, [(["sync", "-f"], sorted(NAMES), b"111", len(NAMES))])
        self.assertEqual([p for p in fsync if ".smx" in p], [], "no wait per file (#2834)")

    def test_a_sync_that_fails_swaps_nothing(self):
        with mock.patch.object(pull, "on_disk", side_effect=OSError("no sync")), self.assertRaises(OSError):
            self.run_pull(TITAN)
        self.assertEqual(self.files(), b"111")
        self.assertEqual((self.run_pull(TITAN)[0], self.files(), len(self.runs())), (0, b"222", 1))

    def test_rollback_passes_over_a_folder_without_a_record(self):
        self.run_pull(TITAN)
        os.makedirs(os.path.join(self.backup, "29990101T000000Z"))
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.files()), (0, b"111"))

    def test_a_rollback_that_was_cut_off_is_finished(self):
        self.run_pull(TITAN)
        self.cut(pull.os, "replace", 2, plugin, "--rollback")
        self.assertEqual(self.files().count(b"1"), 1)
        code, out = self.run_pull(TITAN)
        self.assertEqual((code, self.files(), self.runs()), (0, b"111", []), out)
        self.assertIn("rolled back here before", out)

    def test_cut_while_the_kept_files_are_deleted(self):
        self.run_pull(TITAN)
        self.cut(pull.shutil, "rmtree", 1, lambda *_: True, "--rollback")
        self.assertEqual(self.files(), b"111")
        self.run_pull(TITAN)
        self.assertEqual((self.files(), self.runs()), (b"111", []))
        self.assertFalse(os.path.exists(os.path.join(self.plugins, "disabled")), "no plugin is turned off")

    def in_two_pulls(self):
        """The updater of before #4282 takes the release without the Deathrun folder, the one of now the rest of it."""
        os.makedirs(os.path.join(self.plugins, "disabled", "deathrun"))
        self.write(DEATHRUN, b"1")
        with mock.patch.object(base.github, "MODES", ()):
            self.run_pull(TITAN)
        self.assertEqual((self.files(), self.read(DEATHRUN)), (b"222", b"1"))
        time.sleep(1.1)
        self.run_pull(TITAN)
        self.assertEqual((self.files(), self.read(DEATHRUN), len(self.runs())), (b"222", b"2", 2))

    def assert_all_old(self, out):
        self.assertEqual((self.files(), self.read(DEATHRUN), self.runs(), self.installed()), (b"111", b"1", [], {}), out)

    def test_one_rollback_for_a_release_that_came_in_two_pulls(self):
        self.in_two_pulls()
        code, out = self.run_pull(TITAN, "--rollback")
        self.assertEqual(code, 0, out)
        self.assert_all_old(out)
        self.assertIn("rolled back here before", self.run_pull(TITAN)[1])
        self.assert_all_old(out)

    def test_that_rollback_stops_at_the_release_before(self):
        self.run_pull(TITAN)
        self.offer(3)
        for data in (b"2", b"changed by hand"):  # release 3, then the repair of one file of it
            time.sleep(1.1)
            self.write(NAMES[0], data)
            self.run_pull(TITAN)
        self.assertEqual((self.files(), len(self.runs())), (b"333", 3))
        code, out = self.run_pull(TITAN, "--rollback")
        self.assertEqual((code, self.files(), len(self.runs())), (0, b"222", 1), out)
        self.assertEqual(self.installed(), {"github/titan": "plugins-v3.1.0.2"})

    def test_that_rollback_cut_between_the_two_pulls_is_finished(self):
        self.in_two_pulls()
        self.cut(pull.os, "replace", 2, plugin, "--rollback")
        self.assertEqual((self.files(), self.read(DEATHRUN), len(self.runs())), (b"222", b"1", 1))
        self.assert_all_old(self.run_pull(TITAN)[1])

    def test_that_rollback_cut_before_the_first_file_leaves_the_release_whole(self):
        self.in_two_pulls()
        self.cut(pull, "write_json", 2, lambda path, _: path.endswith("pull.json"), "--rollback")
        self.run_pull(TITAN)
        self.assertEqual((self.files(), self.read(DEATHRUN), len(self.runs())), (b"222", b"2", 2))
        self.assert_all_old(self.run_pull(TITAN, "--rollback")[1])

    def test_the_clean_up_deletes_the_record_first(self):
        self.run_pull(TITAN)
        time.sleep(1.1)
        self.offer(3)
        self.cut(pull.shutil, "rmtree", 1, lambda path, *_: path.startswith(self.backup), "--keep", "1")
        self.assertEqual((self.files(), len(self.runs()), len(pull.recorded(self.backup))), (b"333", 2, 1))
        self.run_pull(TITAN, "--keep", "1")
        self.assertEqual((self.run_pull(TITAN, "--rollback")[0], self.files(), self.runs()), (0, b"222", []))
        self.assertFalse(os.path.exists(os.path.join(self.plugins, "disabled")), "no plugin is turned off")


if __name__ == "__main__":
    unittest.main(warnings="ignore")
