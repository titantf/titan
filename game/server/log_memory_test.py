#!/usr/bin/env python3
"""log-memory.sh (titantf/titan#2834) with stand-ins for mount, rsync, systemctl and the like.

    python3 game/server/log_memory_test.py
"""
import os, stat, subprocess, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "log-memory.sh")

# $T/mounts holds one line per mount: the folder and the kind. Nothing is really mounted.
STUBS = {
    "mount": """echo "mount $*" >> "$T/calls"
[ -e "$T/fail_mount" ] && exit 1
[ "$1" = --make-private ] && exit 0
kind=disk
for a in "$@"; do last=$a; done
case "$*" in "-t tmpfs"*|*".new "*) kind=tmpfs ;; esac
echo "$last $kind" >> "$T/mounts" """,
    "umount": """echo "umount $*" >> "$T/calls"
grep -v "^$1 " "$T/mounts" > "$T/mounts.new"; mv "$T/mounts.new" "$T/mounts" """,
    "mountpoint": 'grep -q "^$2 " "$T/mounts"',
    "findmnt": 'grep "^$4 " "$T/mounts" | cut -d" " -f2',
    "chown": "exit 0",
    "rsync": 'echo "rsync $*" >> "$T/calls"; [ ! -e "$T/fail_rsync" ]',
    "systemctl": 'cat "$T/pid"',
    "logger": 'shift 3; echo "$*" >> "$T/log"',
}


class LogMemory(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.t = self.dir.name
        os.mkdir(self.path("path"))
        for name, body in STUBS.items():
            with open(self.path("path/" + name), "w", newline="\n") as f:
                f.write("#!/bin/bash\n" + body + "\n")
            os.chmod(self.path("path/" + name), stat.S_IRWXU)
        self.game = self.path("tf/logs")
        self.sm = self.path("tf/addons/sourcemod/logs")
        os.makedirs(self.game)
        os.makedirs(self.sm)
        for name, text in (("pid", "0\n"), ("mounts", ""), ("calls", ""), ("log", "")):
            self.put(name, text)

    def path(self, name):
        return os.path.join(self.t, name)

    def put(self, name, text=""):
        with open(self.path(name), "w", newline="\n") as f:
            f.write(text)

    def lines(self, name):
        with open(self.path(name)) as f:
            return f.read().splitlines()

    def run_it(self, what, free=6000):
        env = dict(os.environ, T=self.t, PATH=self.path("path") + os.pathsep + os.environ["PATH"],
                   TITAN_ROOT=self.path("root"), TITAN_TF=self.path("tf"), TITAN_FREE_MB=str(free))
        return subprocess.run(["bash", SCRIPT, what], env=env, capture_output=True, text=True).returncode

    def disk(self, name):
        return self.path("root/logs-on-disk/" + name)

    def test_start_puts_both_folders_in_memory(self):
        self.assertEqual(self.run_it("start"), 0)
        self.assertEqual(sorted(self.lines("mounts")), sorted([
            self.disk("game") + " disk", self.game + " tmpfs",
            self.disk("sourcemod") + " disk", self.sm + " tmpfs"]))
        calls = self.lines("calls")
        # The files are in the new folder before the game sees it, and the disk folder is private before that.
        order = [calls.index(c) for c in (
            f"mount --bind {self.game} {self.disk('game')}",
            f"mount --make-private {self.disk('game')}",
            f"rsync -a {self.disk('game')}/ {self.disk('game')}.new/",
            f"mount --bind {self.disk('game')}.new {self.game}")]
        self.assertEqual(order, sorted(order))
        self.assertEqual(self.lines("log"), [self.game + " is in memory", self.sm + " is in memory"])

    def test_a_second_start_changes_nothing(self):
        self.run_it("start")
        self.put("calls")
        self.assertEqual(self.run_it("start"), 0)
        self.assertEqual(self.lines("calls"), [])

    def test_a_running_game_keeps_its_folders(self):
        self.put("pid", "4242\n")
        self.assertEqual(self.run_it("start"), 0)
        self.assertEqual(self.lines("calls"), [])

    def test_little_free_memory_keeps_the_logs_on_the_disk(self):
        self.assertEqual(self.run_it("start", free=3071), 0)
        self.assertEqual(self.lines("calls"), [])
        self.assertIn("only 3071 MB", self.lines("log")[0])

    def test_a_failed_copy_leaves_the_folder_on_the_disk(self):
        self.put("fail_rsync")
        self.assertEqual(self.run_it("start"), 0)
        self.assertFalse([m for m in self.lines("mounts") if m.endswith("tmpfs")])
        self.assertIn("FAILED: " + self.game + " stays on the disk", self.lines("log"))

    def test_a_failed_mount_leaves_the_folder_on_the_disk(self):
        self.put("fail_mount")
        self.assertEqual(self.run_it("start"), 0)
        self.assertEqual(self.lines("mounts"), [])

    def test_save_copies_and_deletes_old_files(self):
        self.run_it("start")
        self.put("calls")
        for folder in (self.game, self.disk("game")):
            for name, days in (("old.log", 9), ("new.log", 6)):
                p = os.path.join(folder, name)
                open(p, "w").close()
                os.utime(p, (time.time() - days * 86400,) * 2)
        self.assertEqual(self.run_it("save"), 0)
        self.assertEqual(os.listdir(self.game), ["new.log"])
        self.assertEqual(os.listdir(self.disk("game")), ["new.log"])
        self.assertEqual(self.lines("calls"), [
            f"rsync -a --inplace --no-whole-file {self.game}/ {self.disk('game')}/",
            f"rsync -a --inplace --no-whole-file {self.sm}/ {self.disk('sourcemod')}/"])

    def test_save_does_nothing_while_the_logs_are_on_the_disk(self):
        self.assertEqual(self.run_it("save"), 0)
        self.assertEqual(self.lines("calls"), [])

    def test_a_failed_save_is_told(self):
        self.run_it("start")
        self.put("fail_rsync")
        self.assertEqual(self.run_it("save"), 1)
        self.assertIn(f"FAILED: no copy of {self.game} on the disk", self.lines("log"))


if __name__ == "__main__":
    unittest.main()
