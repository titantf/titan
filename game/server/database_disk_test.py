#!/usr/bin/env python3
"""database-disk.sh (titantf/titan#2834) with real images and mounts in a temporary folder. Runs itself with sudo.

    python3 game/server/database_disk_test.py
"""
import os, re, sqlite3, stat, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(HERE, "database-disk.sh")
STUBS = {"systemctl": 'cat "$T/pid"', "logger": 'shift 3; echo "$*" >> "$T/log"'}


class DatabaseDisk(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.t = tmp.name
        self.sql, self.root = self.path("tf/addons/sourcemod/data/sqlite"), self.path("root")
        self.img, self.disk = self.path("root/database/image"), self.path("root/database/on-disk")
        for d in (self.path("path"), self.sql, self.root):
            os.makedirs(d)
        for name, body in STUBS.items():
            with open(self.path("path/" + name), "w") as f:
                f.write("#!/bin/bash\n" + body + "\n")
            os.chmod(self.path("path/" + name), stat.S_IRWXU)
        self.put("pid", "0\n")
        self.put("log", "")
        os.chown(self.sql, 1001, 1001)
        self.addCleanup(self.unmount)
        self.add("before the move")

    def path(self, name):
        return os.path.join(self.t, name)

    def put(self, name, text):
        with open(self.path(name), "w") as f:
            f.write(text)

    def log(self):
        with open(self.path("log")) as f:
            return f.read()

    def unmount(self):
        for d in (self.sql, self.disk):
            while os.path.ismount(d) or self.mounted(d):
                subprocess.run(["umount", d], check=True)

    def mounted(self, d):
        return subprocess.run(["mountpoint", "-q", d]).returncode == 0

    def taken(self):
        return os.stat(self.img).st_blocks * 512

    def run_it(self, what, mb=32):
        env = dict(os.environ, T=self.t, PATH=self.path("path") + os.pathsep + os.environ["PATH"],
                   TITAN_ROOT=self.root, TITAN_TF=self.path("tf"), TITAN_DATABASE_MB=str(mb))
        r = subprocess.run(["bash", SCRIPT, what], env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def open(self, folder=None):
        db = sqlite3.connect(os.path.join(folder or self.sql, "titan_local.sq3"), isolation_level=None)
        db.execute("PRAGMA journal_mode=WAL").fetchall()
        db.execute("PRAGMA wal_autocheckpoint=0").fetchall()
        return db

    def add(self, text):
        """Like a killed game: the row is only in the write-ahead log when the connection ends."""
        code = ("import os, sqlite3, sys; db = sqlite3.connect(sys.argv[1], isolation_level=None)\n"
                "db.execute('PRAGMA journal_mode=WAL').fetchall(); db.execute('PRAGMA wal_autocheckpoint=0').fetchall()\n"
                "db.execute('CREATE TABLE IF NOT EXISTS t (v TEXT)'); db.execute('INSERT INTO t VALUES (?)', (sys.argv[2],))\n"
                "os._exit(0)")
        subprocess.run(["python3", "-c", code, os.path.join(self.sql, "titan_local.sq3"), text], check=True)

    def rows(self, folder=None):
        db = self.open(folder)
        try:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            return [v for v, in db.execute("SELECT v FROM t ORDER BY rowid")]
        finally:
            db.close()

    def test_the_move_keeps_every_row_and_the_owner(self):
        self.run_it("start")
        self.assertTrue(self.mounted(self.sql) and self.mounted(self.disk), self.log())
        self.assertNotEqual(os.stat(self.sql).st_dev, os.stat(self.disk).st_dev)
        self.assertEqual((os.stat(self.sql).st_uid, os.stat(self.sql).st_gid), (1001, 1001))
        self.assertEqual(stat.S_IMODE(os.stat(os.path.dirname(self.img)).st_mode), 0o700, "only root reads the copy")
        self.assertGreaterEqual(self.taken(), 32 << 20, "all of its space is taken")
        self.assertEqual(self.rows(), ["before the move"])
        self.add("after the move")
        self.run_it("start")  # a second start changes nothing
        self.assertEqual(self.rows(), ["before the move", "after the move"])
        self.assertEqual(self.log().count("own file system"), 1)

    def test_the_kernel_has_no_tables_to_clear_later(self):
        """It does that some seconds after the mount, and gives their space back: a check of the space comes too early."""
        self.run_it("start")
        self.unmount()
        out = subprocess.run(["dumpe2fs", self.img], capture_output=True, text=True, check=True).stdout
        groups = [line for line in out.splitlines() if re.match(r"Group \d+:", line)]
        self.assertTrue(groups, out)
        self.assertEqual([g for g in groups if "ITABLE_ZEROED" not in g], [])

    def test_an_image_with_holes_takes_its_space_again(self):
        self.run_it("start")
        self.add("second")
        self.unmount()
        subprocess.run(["fallocate", "--dig-holes", self.img], check=True)
        self.assertLess(self.taken(), 32 << 20)
        self.run_it("start")
        self.assertGreaterEqual(self.taken(), 32 << 20)
        self.assertEqual(self.rows(), ["before the move", "second"])

    def test_a_reboot_brings_the_image_back(self):
        self.run_it("start")
        self.add("not in the copy")
        self.unmount()
        self.run_it("start")
        self.assertEqual(self.rows(), ["before the move", "not in the copy"])

    def test_a_stop_copies_to_the_big_disk(self):
        self.run_it("start")
        self.add("second")
        self.run_it("save")
        self.assertTrue(self.mounted(self.sql))
        self.assertEqual(self.rows(self.disk), ["before the move", "second"])

    def test_a_broken_image_gives_the_files_of_the_last_stop(self):
        self.run_it("start")
        self.add("second")
        self.run_it("save")
        self.unmount()
        with open(self.img, "r+b") as f:
            f.write(bytes(32 << 20))
        self.run_it("start")
        self.assertFalse(self.mounted(self.sql))
        self.assertIn("FAILED", self.log())
        self.assertEqual(self.rows(), ["before the move", "second"])
        self.add("third")  # on the big disk; the next start makes a new image with it
        self.unmount()
        self.run_it("start")
        self.assertTrue(self.mounted(self.sql), self.log())
        self.assertEqual(self.rows(), ["before the move", "second", "third"])

    def test_a_running_game_keeps_its_folder(self):
        self.put("pid", "4242\n")
        self.run_it("start")
        self.assertFalse(self.mounted(self.sql) or os.path.exists(self.img))

    def test_no_space_leaves_the_folder_alone(self):
        self.run_it("start", mb=50_000_000)
        self.assertFalse(self.mounted(self.sql))
        self.assertEqual(os.listdir(os.path.dirname(self.img)), [])
        self.assertIn("MB free", self.log())
        self.assertEqual(self.rows(), ["before the move"])

    def test_an_image_that_is_half_full_is_made_again_and_larger(self):
        self.run_it("start")
        with open(os.path.join(self.sql, "clientprefs-sqlite.sq3"), "wb") as f:
            f.write(os.urandom(18 << 20))
        self.run_it("save")
        self.assertFalse(self.mounted(self.sql) or os.path.exists(self.img), self.log())
        self.assertEqual(self.rows(), ["before the move"])
        self.run_it("start")
        self.assertTrue(self.mounted(self.sql))
        self.assertGreaterEqual(os.path.getsize(self.img), 72 << 20)
        self.assertEqual(os.path.getsize(os.path.join(self.sql, "clientprefs-sqlite.sq3")), 18 << 20)


if __name__ == "__main__":
    if os.geteuid() != 0:  # mounts need root
        os.execvp("sudo", ["sudo", "-n", sys.executable, os.path.abspath(__file__)])
    unittest.main()
