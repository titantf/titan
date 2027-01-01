#!/usr/bin/env python3
"""crash-upload.py (titantf/titan#1093) against a local server in place of crash.limetech.org.

    python3 game/server/crash_upload_test.py
"""
import contextlib, http.server, importlib.util, io, json, os, struct, subprocess, sys, tempfile, threading, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("crash_upload", os.path.join(HERE, "crash-upload.py"))
cu = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cu)

# The shape of rust-minidump `minidump-stackwalk --json` (0.28) for a 32-bit srcds crash, trimmed.
WALK = {
    "system_info": {"os": "Linux", "cpu_arch": "x86"},
    "crash_info": {"type": "SIGSEGV / SEGV_MAPERR", "address": "0x395f5a36", "crashing_thread": 0},
    "modules": [
        {"base_addr": "0x56dba000", "end_addr": "0x56dbc000", "debug_file": "srcds_linux", "debug_id": "09BC9C1A73F586AAA7524F8496F81F570"},
        {"base_addr": "0xef337000", "end_addr": "0xf0c00000", "debug_file": "server_srv.so", "debug_id": "AAAA0000BBBB1111CCCC2222DDDD33330"},
        {"base_addr": "0xf5438000", "end_addr": "0xf5800000", "debug_file": "engine_srv.so", "debug_id": "EEEE4444FFFF5555AAAA6666BBBB77770"},
    ],
    "crashing_thread": {"frames": [
        {"frame": 0, "offset": "0xef9e885b", "module": "server_srv.so", "module_offset": "0x006b185b", "trust": "context"},
        {"frame": 1, "offset": "0xf5517ae3", "module": "engine_srv.so", "module_offset": "0x000dfae3", "trust": "frame_pointer"},
        {"frame": 2, "offset": "0x12345678", "trust": "scan"},
    ]},
}
SIG = ("2|1766215175|linux|x86|1|SIGSEGV /SEGV_MAPERR|395f5a36|0"
       "|M|srcds_linux|09BC9C1A73F586AAA7524F8496F81F570|M|server_srv.so|AAAA0000BBBB1111CCCC2222DDDD33330"
       "|M|engine_srv.so|EEEE4444FFFF5555AAAA6666BBBB77770"
       "|F|1|6b185b|F|2|dfae4|F|-1|12345679")


class Site(http.server.BaseHTTPRequestHandler):
    calls = []
    presubmit = "Y|NNN|tok-123"

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"])).decode("latin-1")
        Site.calls.append(body)
        reply = Site.presubmit if "CrashSignature" in body else "Crash ID: TEST-ABCD-1234"
        self.send_response(200)
        self.end_headers()
        self.wfile.write(reply.encode())

    def log_message(self, *a):
        pass


class Test(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.dump = os.path.join(self.d, "x.dmp")
        with open(self.dump, "wb") as f:
            f.write(b"MDMP" + struct.pack("<IIIII", 0xA793, 10, 32, 0, 1766215175) + b"\0" * 64)
        with open(self.dump + ".txt", "w") as f:
            f.write("-------- CONFIG BEGIN --------\n")
        self.walker = os.path.join(self.d, "walk")
        with open(self.walker, "w") as f:
            f.write("#!%s\nimport json\nprint(json.dumps(%r))\n" % (sys.executable, WALK))
        os.chmod(self.walker, 0o755)
        self.cfg = os.path.join(self.d, "core.cfg")
        self.srv = http.server.HTTPServer(("127.0.0.1", 0), Site)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        with open(self.cfg, "w") as f:
            f.write('\t"MinidumpAccount"\t\t"76561198000000000"\n\t"MinidumpUrl"\t"http://127.0.0.1:%d/submit"\n' % self.srv.server_port)
        with open(os.path.join(self.d, "server-id.txt"), "w") as f:
            f.write("12345678-1234-4123-8123-123456789abc")
        Site.calls = []

    def tearDown(self):
        self.srv.shutdown()

    def run_upload(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            rc = cu.main([self.dump, "--stackwalk", self.walker, "--core-cfg", self.cfg,
                          "--server-id-file", os.path.join(self.d, "server-id.txt"), "--version", "2.6.0-manual"])
        return rc, out.getvalue().strip()

    def test_signature_matches_accelerator(self):
        sig, n = cu.signature(WALK, 1766215175)
        self.assertEqual(sig, SIG)
        self.assertEqual(n, 3)

    def test_presubmit_reply(self):
        self.assertEqual(cu.parse_presubmit("Y|NNN|tok-1", 3), ("Y", "tok-1"))
        self.assertEqual(cu.parse_presubmit("N|NNN", 3), ("N", ""))
        self.assertEqual(cu.parse_presubmit("M|NYN|t|x", 3), ("M", "t"))
        self.assertEqual(cu.parse_presubmit("E|rate limited", 3), ("E", ""))
        self.assertEqual(cu.parse_presubmit("Sorry", 3), ("?", ""))

    def test_upload_sends_both_requests(self):
        rc, out = self.run_upload()
        self.assertEqual((rc, out), (0, "uploaded: Crash ID: TEST-ABCD-1234"))
        pre, up = Site.calls
        self.assertIn(SIG, pre)
        self.assertIn("76561198000000000", pre)
        self.assertIn("12345678-1234-4123-8123-123456789abc", pre)
        for part in ('name="PresubmitToken"\r\n\r\ntok-123', 'name="GameDirectory"\r\n\r\ntf',
                     'name="ExtensionVersion"\r\n\r\n2.6.0-manual', 'name="upload_file_minidump"; filename="x.dmp"',
                     'name="upload_file_metadata"; filename="x.dmp.txt"', "CONFIG BEGIN"):
            self.assertIn(part, up)

    def test_site_already_has_it(self):
        Site.presubmit = "N|NNN"
        try:
            self.assertEqual(self.run_upload(), (0, "skipped: the crash site already has this crash"))
            self.assertEqual(len(Site.calls), 1)
        finally:
            Site.presubmit = "Y|NNN|tok-123"

    def test_metadata_only(self):
        Site.presubmit = "M|NNN|t2"
        try:
            rc, _ = self.run_upload()
            self.assertEqual(rc, 0)
            self.assertNotIn("upload_file_minidump", Site.calls[1])
            self.assertIn("upload_file_metadata", Site.calls[1])
        finally:
            Site.presubmit = "Y|NNN|tok-123"

    def test_bad_reply_fails(self):
        Site.presubmit = "Sorry, presubmit is required"
        try:
            rc, out = self.run_upload()
            self.assertEqual(rc, 1)
            self.assertTrue(out.startswith("failed:"))
        finally:
            Site.presubmit = "Y|NNN|tok-123"

    def test_not_a_dump(self):
        with open(self.dump, "wb") as f:
            f.write(b"garbage")
        rc, out = self.run_upload()
        self.assertEqual(rc, 1)
        self.assertIn("not a minidump", out)

    def capture(self, result, console="map loaded", before=""):
        """Runs crash-capture.sh as the unit's ExecStopPost; returns what it wrote to last-exit.

        `console` is what this run wrote, `before` what the run before it wrote."""
        root, bins = os.path.join(self.d, "root"), os.path.join(self.d, "bin")
        os.makedirs(root, exist_ok=True)
        os.makedirs(bins, exist_ok=True)
        journal = f"""case "$*" in *_SYSTEMD_INVOCATION_ID=run2*) ;; *) echo '{before}' ;; esac; echo '{console}'"""
        programs = {"journalctl": journal, "systemctl": "echo run2", "logger": ":", "sleep": ":"}
        for name, body in programs.items():
            with open(os.path.join(bins, name), "w") as f:
                f.write(f"#!/bin/sh\n{body}\n")
            os.chmod(os.path.join(bins, name), 0o755)
        env = {**os.environ, "PATH": bins + os.pathsep + os.environ["PATH"], "TITAN_ROOT": root}
        env.pop("SERVICE_RESULT", None)
        if result:
            env["SERVICE_RESULT"] = result
        subprocess.run(["bash", os.path.join(HERE, "crash-capture.sh")], env=env, check=True, capture_output=True)
        with open(os.path.join(root, "last-exit")) as f:
            at, how = f.read().split()
        self.assertLess(abs(time.time() - int(at)), 60)
        return how

    def test_last_exit(self):
        """The heartbeat reports this file (#412): only a crash may page staff."""
        self.assertEqual(self.capture("success"), "clean")
        self.assertEqual(self.capture("core-dump"), "crash")
        self.assertEqual(self.capture("core-dump", 'server_message: "quit"'), "clean")

    def test_last_exit_crash_while_starting_after_a_quit(self):
        """The quit of the run before does not make the crash of this one a clean stop."""
        self.assertEqual(self.capture("core-dump", "map loading", before='server_message: "quit"'), "crash")

    def test_last_exit_after_a_hang(self):
        """health-check.sh captures a hang, then restarts the unit: that clean stop does not hide it."""
        self.assertEqual(self.capture("hang"), "crash")
        self.assertEqual(self.capture("success"), "crash")
        self.assertEqual(self.capture("success"), "clean")
        # A hang whose restart never came says nothing about a stop long after it.
        self.capture("hang")
        os.utime(os.path.join(self.d, "root", "last-exit.hang"), (0, 0))
        self.assertEqual(self.capture("success"), "clean")


if __name__ == "__main__":
    unittest.main(verbosity=2)
