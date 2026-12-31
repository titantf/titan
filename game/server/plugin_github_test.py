#!/usr/bin/env python3
"""plugin-pull.py --target github against a local https server in place of GitHub. Needs openssl.

    python3 game/server/plugin_github_test.py
"""
import contextlib, http.server, importlib.util, io, json, os, re, shutil, ssl, subprocess, sys, tempfile, threading
import time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True
import plugin_github as github  # noqa: E402
from plugin_github_fake import FAKE_GH, Stub, TitanZip, sha  # noqa: E402

spec = importlib.util.spec_from_file_location("plugin_pull", os.path.join(HERE, "plugin-pull.py"))
pull = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pull)
pull.pause.held = lambda: None  # these tests also run on New Year's Eve (plugin_pause_test.py has the pause)
REPO, NAME = "Teleport-on-Kill", "teleport-on-kill.smx"
BUNDLE = "manifest.sigstore.json"


class GithubTest(TitanZip, unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        key, cert = os.path.join(cls.tmp, "key.pem"), os.path.join(cls.tmp, "cert.pem")
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
                        "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert], check=True, capture_output=True)
        os.environ["SSL_CERT_FILE"] = cert
        cls.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Stub)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        cls.server.socket = context.wrap_socket(cls.server.socket, server_side=True)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = f"https://localhost:{cls.server.server_port}"
        github.HOSTS = github.HOSTS | {"localhost"}
        cls.gh = os.path.join(cls.tmp, "gh")
        with open(cls.gh, "w") as f:
            f.write(FAKE_GH)
        os.chmod(cls.gh, 0o755)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        shutil.rmtree(cls.tmp)

    def setUp(self):
        Stub.files, Stub.half, Stub.moved = {}, set(), {}
        github.GITHUB, github.GH = self.url, self.gh
        self.root = tempfile.mkdtemp(dir=self.tmp)
        self.plugins = os.path.join(self.root, "sourcemod", "plugins")
        os.makedirs(self.plugins)
        self.write(NAME, b"old teleport")

    def write(self, name, data):
        with open(os.path.join(self.plugins, name), "wb") as f:
            f.write(data)
        os.utime(os.path.join(self.plugins, name), (1_000_000_000, 1_000_000_000))

    def read(self, name=NAME):
        with open(os.path.join(self.plugins, name), "rb") as f:
            return f.read()

    def release(self, repo, tag, files, change=None, stable=True, signed=None):
        """signed: what is different in the attestation, False for a release without one."""
        base = f"titantf/{repo}/releases/download"
        manifest = {"schema": 1, "repo": f"titantf/{repo}", "tag": tag, "files": [
            {"path": f"addons/sourcemod/plugins/{n}", "asset": n, "size": len(d), "sha256": sha(d)} for n, d in files.items()]}
        if change:
            change(manifest)
        raw = json.dumps(manifest).encode()
        for name, data in files.items():
            Stub.files[f"{base}/{tag}/{name}"] = data
        Stub.files[f"{base}/{tag}/manifest.json"] = raw
        bundle = {"sha": sha(raw), "repo": f"titantf/{repo}", "signer": "titantf/.github/.github/workflows/sourcemod-plugin.yml",
                  "ref": "refs/heads/main" if repo in ("titan", "Weapon-Multipliers") else "refs/heads/master",
                  "runner": "github-hosted", "owner": "33184906", **(signed or {})}
        Stub.files[f"{base}/{tag}/{BUNDLE}"] = None if signed is False else json.dumps(bundle).encode()
        if stable:
            Stub.files[f"{base}/plugins-stable/manifest.json"] = raw
        return sha(raw)

    def run_pull(self, sources=f"updates on\n{REPO} stable\n", *extra):
        path = os.path.join(self.root, "sources")
        with open(path, "w") as f:
            f.write(sources)
        argv, sys.argv = sys.argv, ["plugin-pull.py", "--target", "github", "--sources", path, "--plugins-dir", self.plugins,
                                    "--timeout", "5", *extra]
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                code = pull.main()
        finally:
            sys.argv = argv
        left = [n for n in os.listdir(self.plugins) if n.endswith(".part")]
        self.assertEqual(left, [], "no half file stays behind")
        return code, out.getvalue()

    def test_update_only_what_the_server_has(self):
        self.write("titan-api.smx", b"old api")
        os.makedirs(os.path.join(self.plugins, "disabled"))
        self.write("disabled/titan-hop.smx", b"off")
        self.release("titan", "plugins-v3.1.0.2", {"titan-api.smx": b"new api", "titan-hop.smx": b"hop", "titan-new.smx": b"n"})
        code, out = self.run_pull("updates on\ntitan stable\n")
        # the copy in plugins/disabled/ (map configs load it by hand, #1144) is updated and stays disabled
        self.assertEqual((code, self.read("titan-api.smx"), self.read("disabled/titan-hop.smx")), (0, b"new api", b"hop"), out)
        self.assertIn("staged disabled/titan-hop.smx", out)
        self.assertEqual(sorted(os.listdir(self.plugins)), ["disabled", NAME, "titan-api.smx"])
        self.assertEqual(os.listdir(os.path.join(self.plugins, "disabled")), ["titan-hop.smx"])
        self.assertIn("0 changed, 2 unchanged", self.run_pull("updates on\ntitan stable\n")[1])

    def test_disabled_copy_rolls_back_in_place(self):
        for mode in github.MODES:
            os.makedirs(os.path.join(self.plugins, "disabled", mode))
        names = ("disabled/tf2x10.smx", "disabled/slender/sf2.smx", "disabled/randomizer/randomizer.smx", "disabled/mannvsmann/mannvsmann.smx", "disabled/jump/jse_tracker.smx",
                 "disabled/deathrun/freerun.smx", "disabled/deathrun/vshbots_move.smx", "disabled/freakfortress/vshbots_move.smx", "disabled/freakfortress/freak_fortress_2.smx", "disabled/rtd.smx", "rtd.smx")  # rtd: both folders (#1813)
        for name in names:
            self.write(name, b"old " + name.encode())
        self.release("titan", "plugins-v3.1.0.2", {n: b"new " + n.encode() for n in ("tf2x10.smx", "sf2.smx", "randomizer.smx", "mannvsmann.smx", "jse_tracker.smx", "freerun.smx", "vshbots_move.smx", "freak_fortress_2.smx", "rtd.smx")})
        self.assertEqual(self.run_pull("updates on\ntitan stable\n")[0], 0)
        self.assertEqual([self.read(n) for n in names], [b"new " + os.path.basename(n).encode() for n in names])
        self.assertFalse(os.path.exists(os.path.join(self.plugins, "tf2x10.smx")))
        self.assertEqual((self.run_pull("updates on\ntitan stable\n", "--rollback")[0], [self.read(n) for n in names]), (0, [b"old " + n.encode() for n in names]))
        self.assertEqual(sorted(os.listdir(os.path.join(self.plugins, "disabled"))), sorted([*github.MODES, "rtd.smx", "tf2x10.smx"]))

    def test_map_vote_plugins_follow_the_release(self):  # #3341
        with open(os.path.join(HERE, "..", "scripts", "compile-umc.sh")) as f:
            built = re.search(r"^ALL=\(([^)]*)\)", f.read(), re.M).group(1).split()
        self.assertEqual((len(built), [n for n in built if not github.may_replace("titan", f"{n}.smx")]), (10, []))
        self.write("umc-core.smx", b"old core")
        self.release("titan", "plugins-v3.1.0.2", {"umc-core.smx": b"new core", "umc-nominate.smx": b"nominate"})
        code, out = self.run_pull("updates on\ntitan stable\n")
        self.assertEqual((code, self.read("umc-core.smx")), (0, b"new core"), out)
        self.assertFalse(os.path.exists(os.path.join(self.plugins, "umc-nominate.smx")))  # not on this server

    def test_off_is_the_default(self):
        self.release(REPO, "v1.0.2", {NAME: b"new"})
        with open(os.path.join(HERE, "plugin-sources.example")) as f:
            example = f.read()
        for text in (example, f"{REPO} stable\n", f"updates off\n{REPO} stable\n"):
            code, out = self.run_pull(text)
            self.assertEqual((code, self.read()), (0, b"old teleport"), out)
            self.assertIn("updates are off", out)

    def test_bad_hash_and_half_download_are_refused(self):
        self.release(REPO, "v1.0.2", {NAME: b"new teleport"}, lambda m: m["files"][0].update(sha256="0" * 64))
        self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))
        self.release(REPO, "v1.0.3", {NAME: b"new teleport" * 1000})
        Stub.half = {f"titantf/{REPO}/releases/download/v1.0.3/{NAME}"}
        self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))
        Stub.half = set()
        self.assertEqual(self.run_pull()[0], 0)
        self.assertEqual(self.read(), b"new teleport" * 1000)

    def test_one_bad_file_keeps_its_source_out_and_the_others_go_on(self):
        self.write("titan-api.smx", b"old api")
        self.write("titan-hop.smx", b"old hop")
        self.release("titan", "plugins-v3.1.0.2", {"titan-api.smx": b"new api", "titan-hop.smx": b"new hop"},
                     lambda m: m["files"][1].update(sha256="0" * 64))
        self.release(REPO, "v1.0.2", {NAME: b"new"})
        code, out = self.run_pull(f"updates on\ntitan stable\n{REPO} stable\n")
        self.assertEqual((code, self.read("titan-api.smx"), self.read("titan-hop.smx"), self.read()),
                         (1, b"old api", b"old hop", b"new"), out)

    def test_a_repo_cannot_replace_the_plugins_of_another(self):
        self.write("titan-api.smx", b"old api")
        self.release(REPO, "v1.0.2", {NAME: b"new", "titan-api.smx": b"evil"})
        self.assertEqual((self.run_pull()[0], self.read(), self.read("titan-api.smx")), (1, b"old teleport", b"old api"))
        for path in ("addons/sourcemod/plugins/../plugins/x.smx", "addons/sourcemod/plugins/sub/x.smx"):
            self.release(REPO, "v1.0.3", {NAME: b"new"}, lambda m, p=path: m["files"][0].update(path=p))
            self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))

    def test_own_repo_wins_over_titan(self):
        self.write("tf2x10.smx", b"old")
        self.release("titan", "plugins-v3.1.0.2", {"tf2x10.smx": b"titan build"})
        self.release("Weapon-Multipliers", "v1.7.5.2", {"tf2x10.smx": b"own build"})
        self.assertEqual(self.run_pull("updates on\ntitan stable\nWeapon-Multipliers stable\n")[0], 0)
        self.assertEqual(self.read("tf2x10.smx"), b"own build")

    def test_redirect_to_another_host_or_http_is_refused(self):
        self.release(REPO, "v1.0.2", {NAME: b"new"})
        path = f"titantf/{REPO}/releases/download/v1.0.2/{NAME}"
        for target in (f"https://127.0.0.1:{self.server.server_port}/{path}", f"http://localhost:{self.server.server_port}/{path}"):
            Stub.moved = {path: target}
            code, out = self.run_pull()
            self.assertEqual((code, self.read()), (1, b"old teleport"))
            self.assertIn("refused", out)

    def test_delay_restarts_when_the_release_changes(self):
        text = f"updates on\ndelay 30\n{REPO} stable\n"
        seen_path = os.path.join(self.root, "sourcemod", "plugin-pull-backup", "seen.json")

        def age():
            seen = pull.read_json(seen_path)
            seen[f"github/{REPO}"]["first"] = int(time.time()) - 1801
            pull.write_json(seen_path, seen)
        self.release(REPO, "v1.0.2", {NAME: b"new"})
        self.assertIn("waits another", self.run_pull(text)[1])
        age()
        self.release(REPO, "v1.0.3", {NAME: b"newer"})
        self.assertIn("waits another", self.run_pull(text)[1])
        self.assertEqual(self.read(), b"old teleport")
        age()
        self.run_pull(text)
        self.assertEqual(self.read(), b"newer")

    def test_pinned_tag_and_manifest(self):
        good = self.release(REPO, "v1.0.2", {NAME: b"two"})
        self.release(REPO, "v1.0.3", {NAME: b"three"})
        text = f"updates on\ndelay 30\n{REPO} v1.0.2 sha256={good}\n"
        self.assertEqual((self.run_pull(text)[0], self.read()), (0, b"two"))
        self.release(REPO, "v1.0.2", {NAME: b"swapped on GitHub"})
        code, out = self.run_pull(text)
        self.assertEqual((code, self.read()), (1, b"two"))
        self.assertIn("pinned to", out)

    def test_rollback_is_newer_on_disk_and_stays(self):
        self.release(REPO, "v1.0.2", {NAME: b"broken"})
        self.run_pull()
        updated = os.path.getmtime(os.path.join(self.plugins, NAME))
        self.assertEqual(self.run_pull(f"updates on\n{REPO} stable\n", "--rollback")[0], 0)
        self.assertEqual(self.read(), b"old teleport")
        self.assertGreaterEqual(os.path.getmtime(os.path.join(self.plugins, NAME)), updated)
        self.assertIn("rolled back here before", self.run_pull()[1])
        self.assertEqual(self.read(), b"old teleport")
        self.release(REPO, "v1.0.3", {NAME: b"fixed"})
        self.run_pull()
        self.assertEqual(self.read(), b"fixed")

    def installed(self):
        return pull.read_json(os.path.join(self.root, "sourcemod", "plugin-pull-backup", "installed.json"))

    def test_older_compares_numbers(self):
        for new, old, want in (("v1.0.99", "v1.0.100", True), ("v1.0.100", "v1.0.99", False), ("v1.0.2", "v1.0.2", False),
                               ("plugins-v3.1.0.399", "plugins-v3.1.0.400", True), ("1.2", "v1.3.4", True),
                               ("v1.2", "v1.2.0", False), ("v1.2", "v1.2.1", True), ("v2", "v1.9.9", False),
                               ("plugins-v3.2.0.410", "plugins-v3.1.0.409", False), ("plugins-v3.1.0.409", "plugins-v3.2.0.410", True),
                               ("plugins-v3.10.0.500", "plugins-v3.9.0.499", False), ("plugins-v3.9.0.499", "plugins-v3.10.0.500", True),
                               ("nightly", "nightly", False)):
            self.assertEqual(github.older(new, old), want, (new, old))
        for new, old in (("nightly", "v1.0.2"), ("v1.0.2", "nightly"), ("plugins-v3.1.0.4", "v1.0.2"), ("v1.0.2-rc1", "v1.0.1")):
            with self.assertRaises(ValueError, msg=(new, old)):
                github.older(new, old)

    def test_stable_never_goes_back_by_itself(self):
        self.release(REPO, "v1.0.99", {NAME: b"99"})
        self.assertEqual((self.run_pull()[0], self.read()), (0, b"99"))  # no record yet: taken as it is
        self.release(REPO, "v1.0.100", {NAME: b"100"})
        self.assertEqual((self.run_pull()[0], self.read()), (0, b"100"))  # newer
        self.assertEqual(self.installed(), {f"github/{REPO}": "v1.0.100"})
        runs = sorted(os.listdir(os.path.join(self.root, "sourcemod", "plugin-pull-backup")))
        self.assertIn("0 changed", self.run_pull()[1])  # the same one
        self.release(REPO, "v1.0.99", {NAME: b"99"})
        code, out = self.run_pull()  # GitHub serves the old copy
        self.assertEqual((code, self.read()), (0, b"100"), out)
        self.assertIn("v1.0.99: older than v1.0.100 installed here, not taken", out)
        self.assertEqual(sorted(os.listdir(os.path.join(self.root, "sourcemod", "plugin-pull-backup"))), runs, "no new pull")
        self.release(REPO, "v1.0.101", {NAME: b"101"})
        self.assertEqual((self.run_pull()[0], self.read()), (0, b"101"))

    def test_an_older_release_of_one_source_does_not_stop_the_others(self):
        self.write("titan-api.smx", b"old api")
        both = f"updates on\ntitan stable\n{REPO} stable\n"
        self.release("titan", "plugins-v3.1.0.400", {"titan-api.smx": b"400"})
        self.release(REPO, "v1.0.2", {NAME: b"two"})
        self.run_pull(both)
        self.release("titan", "plugins-v3.1.0.399", {"titan-api.smx": b"399"})
        self.release(REPO, "v1.0.3", {NAME: b"three"})
        self.assertEqual((self.run_pull(both)[0], self.read("titan-api.smx"), self.read()), (0, b"400", b"three"))

    def test_a_server_without_a_record_gets_one_from_the_files_it_has(self):
        self.release(REPO, "v1.0.3", {NAME: b"old teleport"})
        self.assertIn("0 changed", self.run_pull(f"updates on\n{REPO} stable\n", "--dry-run")[1])
        self.assertEqual(self.installed(), {})
        self.assertIn("0 changed", self.run_pull()[1])
        self.assertEqual(self.installed(), {f"github/{REPO}": "v1.0.3"})
        self.release(REPO, "v1.0.2", {NAME: b"two"})
        self.assertEqual((self.run_pull()[0], self.read()), (0, b"old teleport"))
        path = os.path.join(self.root, "sourcemod", "plugin-pull-backup", "installed.json")
        for broken in ("", "[1]", '{"github/%s": 5}' % REPO):  # a broken record is no record
            with open(path, "w") as f:
                f.write(broken)
            self.write(NAME, b"by hand")
            self.assertEqual((self.run_pull()[0], self.read()), (0, b"two"), broken)

    def test_a_release_without_a_good_attestation_is_not_recorded(self):
        self.release(REPO, "v9.0.0", {NAME: b"old teleport"}, signed=False)
        self.assertEqual((self.run_pull()[0], self.installed()), (1, {}))

    def test_a_version_that_cannot_be_compared_is_not_taken(self):
        self.release(REPO, "v1.0.2", {NAME: b"two"})
        self.run_pull()
        self.release(REPO, "nightly", {NAME: b"nightly"})
        code, out = self.run_pull()
        self.assertEqual((code, self.read()), (1, b"two"), out)
        self.assertIn("cannot tell if nightly is older than v1.0.2", out)
        self.assertEqual((self.run_pull(f"updates on\n{REPO} nightly\n")[0], self.read()), (0, b"nightly"))

    def test_a_pinned_older_release_is_taken(self):
        for pinned in (False, True):
            with self.subTest(sha256=pinned):
                self.release(REPO, "v1.0.3", {NAME: b"three"})
                self.run_pull()
                self.assertEqual(self.read(), b"three")
                good = self.release(REPO, "v1.0.2", {NAME: b"two"}, stable=False)
                line = f"{REPO} v1.0.2" + (f" sha256={good}" if pinned else "")
                self.assertEqual((self.run_pull(f"updates on\n{line}\n")[0], self.read()), (0, b"two"))
                self.assertEqual(self.installed(), {f"github/{REPO}": "v1.0.2"})
                self.assertIn("0 changed", self.run_pull(f"updates on\n{line}\n")[1])
        self.run_pull()  # back to stable: forward again
        self.assertEqual(self.read(), b"three")

    def test_rollback_goes_back_and_so_does_the_record(self):
        for tag, data in (("v1.0.2", b"two"), ("v1.0.3", b"three")):
            self.release(REPO, tag, {NAME: data})
            self.run_pull()
            time.sleep(1.1)  # a pull is named by its second
        self.assertEqual(self.run_pull(f"updates on\n{REPO} stable\n", "--rollback")[0], 0)
        self.assertEqual((self.read(), self.installed()), (b"two", {f"github/{REPO}": "v1.0.2"}))
        self.assertIn("rolled back here before", self.run_pull()[1])
        self.release(REPO, "v1.0.1", {NAME: b"one"})
        self.assertIn("older than v1.0.2", self.run_pull()[1])
        self.release(REPO, "v1.0.4", {NAME: b"four"})
        self.assertEqual((self.run_pull()[0], self.read()), (0, b"four"))

    def test_rollback_of_a_pull_from_before_the_record(self):
        self.release(REPO, "v1.0.3", {NAME: b"three"})
        self.run_pull()
        backup = os.path.join(self.root, "sourcemod", "plugin-pull-backup")
        path = os.path.join(pull.last_run(backup), "pull.json")
        info = pull.read_json(path)
        del info["previous"]
        pull.write_json(path, info)
        self.assertEqual(self.run_pull(f"updates on\n{REPO} stable\n", "--rollback")[0], 0)
        self.assertEqual((self.read(), self.installed()), (b"old teleport", {}))

    def test_attestation(self):
        files = {NAME: b"new"}
        other = "titantf/.github/.github/workflows/other.yml"
        for what, signed in {
            "missing": False, "other bytes": {"sha": "0" * 64}, "wrong repo": {"repo": "titantf/Bowling"},
            "wrong owner": {"repo": f"someone/{REPO}"}, "wrong workflow": {"signer": other},
            "own workflow": {"signer": f"titantf/{REPO}/.github/workflows/build.yml"},
            "wrong branch": {"ref": "refs/heads/test"}, "pull request": {"ref": "refs/pull/7/merge"},
            "self-hosted": {"runner": "self-hosted"},
            # gh says yes and the certificate says something else: an exit 0 alone is not enough
            "exit 0, repo": {"repo": "titantf/Bowling", "exit0": 1}, "exit 0, workflow": {"signer": other, "exit0": 1},
            "exit 0, branch": {"ref": "refs/heads/test", "exit0": 1}, "exit 0, owner": {"owner": "1"},
            "exit 0, nothing verified": {"empty": 1},
        }.items():
            for channel in ("stable", "v1.0.2"):
                with self.subTest(what, channel=channel):
                    self.release(REPO, "v1.0.2", files, signed=signed)
                    code, out = self.run_pull(f"updates on\n{REPO} {channel}\n")
                    self.assertEqual((code, self.read()), (1, b"old teleport"), out)
                    self.assertIn("nothing swapped", out)
        Stub.files[f"titantf/{REPO}/releases/download/v1.0.2/{BUNDLE}"] = b"<html>busy</html>"
        self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))
        self.release(REPO, "v1.0.2", files)
        code, out = self.run_pull()
        self.assertEqual((code, self.read()), (0, b"new"), out)
        self.assertIn("attestation ok", out)

    def test_a_bad_attestation_does_not_start_the_delay(self):
        self.release(REPO, "v1.0.2", {NAME: b"new"}, signed={"ref": "refs/heads/test"})
        self.assertEqual(self.run_pull(f"updates on\ndelay 30\n{REPO} stable\n")[0], 1)
        self.assertEqual(pull.read_json(os.path.join(self.root, "sourcemod", "plugin-pull-backup", "seen.json")), {})

    def test_without_the_tool_only_pinned_lines_work(self):
        self.write("titan-api.smx", b"old api")
        self.release("titan", "plugins-v3.1.0.2", {"titan-api.smx": b"new api"})
        pin = self.release(REPO, "v1.0.2", {NAME: b"new"}, signed=False)
        github.GH = os.path.join(self.root, "no-gh")
        for line in ("stable", "v1.0.2"):
            code, out = self.run_pull(f"updates on\n{REPO} {line}\n")
            self.assertEqual((code, self.read()), (1, b"old teleport"), out)
            self.assertIn("pin this line", out)
        code, out = self.run_pull(f"updates on\ntitan stable\n{REPO} v1.0.2 sha256={pin}\n")
        self.assertEqual((code, self.read("titan-api.smx"), self.read()), (1, b"old api", b"new"), out)

    def test_github_down_or_broken_changes_nothing(self):
        self.assertEqual((self.run_pull()[0], self.read()), (2, b"old teleport"))
        Stub.files[f"titantf/{REPO}/releases/download/plugins-stable/manifest.json"] = b"<html>busy</html>"
        self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))
        github.GITHUB = "https://localhost:9"
        self.assertEqual((self.run_pull()[0], self.read()), (1, b"old teleport"))

    def test_bad_sources_file(self):
        for line in ("someone/else stable", "Nope stable", f"{REPO} ../x", f"{REPO} v1 sha256=12", "updates maybe",
                     f"{REPO} stable\n{REPO} v1"):
            self.assertEqual(self.run_pull(f"updates on\n{line}\n")[0], 2, line)

    def test_titan_brings_its_gamedata_and_new_translations(self):
        self.write("titan-server.smx", b"old server")
        self.sm("gamedata/tf2.titan.txt", b"old offsets")
        self.sm("translations/core.phrases.txt", b"server's own")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-server.smx": b"new server"}, {
            "gamedata/tf2.titan.txt": b"new offsets", "translations/core.phrases.txt": b"release copy",
            "translations/titan.phrases.txt": b"new phrases", "translations/de/titan.phrases.txt": b"de"})
        code, out = self.run_pull("updates on\ntitan stable\n")
        self.assertEqual(code, 0, out)
        self.assertEqual((self.read("titan-server.smx"), self.sm("gamedata/tf2.titan.txt"),
                          self.sm("translations/core.phrases.txt"), self.sm("translations/titan.phrases.txt"),
                          self.sm("translations/de/titan.phrases.txt")),
                         (b"new server", b"new offsets", b"server's own", b"new phrases", None), out)
        self.assertIn("translations/core.phrases.txt", out)  # named as left to setup.sh
        self.assertIn("0 changed", self.run_pull("updates on\ntitan stable\n")[1])
        self.assertEqual(self.run_pull("updates on\ntitan stable\n", "--rollback")[0], 0)
        self.assertEqual((self.read("titan-server.smx"), self.sm("gamedata/tf2.titan.txt")), (b"old server", b"old offsets"))

    def test_titan_replaces_the_phrase_files_of_its_own_plugins(self):
        en, de, core = "translations/titan-store.phrases.txt", "translations/de/titan-store.phrases.txt", "translations/core.phrases.txt"
        self.write("titan-store.smx", b"old store")
        self.sm(core, b"server's own")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-store.smx": b"store 2"}, {en: b"en 2", core: b"release copy"})
        self.assertEqual(self.run_pull("updates on\ntitan stable\n")[0], 0)
        self.assertEqual((self.read("titan-store.smx"), self.sm(en), self.sm(core)), (b"store 2", b"en 2", b"server's own"))
        german = "translations/de/core.phrases.txt"
        self.titan_with_zip("plugins-v3.1.0.3", {"titan-store.smx": b"store 3"},
                            {en: b"en 3", de: b"de 3", core: b"release copy", german: b"release copy"})
        order, replace = [], os.replace
        os.replace = lambda a, b: (order.append(os.path.basename(b)), replace(a, b))
        try:
            code, out = self.run_pull("updates on\ntitan stable\n")
        finally:
            os.replace = replace
        self.assertEqual((code, self.sm(en), self.sm(de), self.sm(core), self.sm(german)),
                         (0, b"en 3", b"de 3", b"server's own", None), out)
        order = [n for n in order if n.startswith("titan-store.")]
        self.assertEqual(order[-1:] + sorted(set(order[:-1])), ["titan-store.smx", "titan-store.phrases.txt"], "texts first")
        self.assertIn("0 changed", self.run_pull("updates on\ntitan stable\n")[1])
        self.assertEqual(self.run_pull("updates on\ntitan stable\n", "--rollback")[0], 0)
        self.assertEqual((self.read("titan-store.smx"), self.sm(en)), (b"store 2", b"en 2"), "both go back together")

    def test_titan_replaces_the_texts_of_slender_fortress(self):
        sf2, deep = "translations/sf2.phrases.txt", "translations/de/sf2.phrases.txt"
        self.write("titan-store.smx", b"old store")
        self.sm(sf2, b"old texts")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-store.smx": b"store 2"}, {sf2: b"new texts", deep: b"not ours"})
        code, out = self.run_pull("updates on\ntitan stable\n")
        self.assertEqual((code, self.sm(sf2), self.sm(deep)), (0, b"new texts", None), out)
        self.assertEqual(self.run_pull("updates on\ntitan stable\n", "--rollback")[0], 0)
        self.assertEqual((self.read("titan-store.smx"), self.sm(sf2)), (b"old store", b"old texts"), "both go back together")

    def test_a_titan_release_without_its_phrase_files_is_not_taken(self):
        self.write("titan-store.smx", b"old store")
        self.release("titan", "plugins-v3.1.0.2", {"titan-store.smx": b"new store"}, change=lambda m: m["files"].append(
            {"path": "addons/sourcemod/translations/titan-store.phrases.txt", "size": 2, "sha256": sha(b"en")}))
        code, out = self.run_pull("updates on\ntitan stable\n")
        self.assertEqual((code, self.read("titan-store.smx")), (1, b"old store"), out)
        self.assertIn("no zip to take the phrase files", out)

    def test_a_changed_zip_stages_nothing(self):
        self.write("titan-server.smx", b"old server")
        self.sm("gamedata/tf2.titan.txt", b"old offsets")
        self.titan_with_zip("plugins-v3.1.0.2", {"titan-server.smx": b"new server"}, {"gamedata/tf2.titan.txt": b"new"},
                            zip_change=lambda raw: raw[:-1] + b"x")
        code, out = self.run_pull("updates on\ntitan stable\n")
        self.assertEqual((code, self.read("titan-server.smx"), self.sm("gamedata/tf2.titan.txt")),
                         (1, b"old server", b"old offsets"), out)
        self.assertEqual([n for n in os.listdir(os.path.join(self.root, "sourcemod", "gamedata")) if n.endswith(".part")], [])

    def test_chat_warning_once_after_a_pull(self):
        fifo = os.path.join(self.root, "console")
        os.mkfifo(fifo)
        say = ("--say", fifo, "--state-dir", os.path.join(self.root, "state"))  # no SourceMod log: one warning per pull
        reader = os.open(fifo, os.O_RDONLY | os.O_NONBLOCK)
        try:
            self.assertEqual(self.run_pull(f"updates on\n{REPO} stable\n", *say)[0], 0)  # no pull yet: silent
            self.release(REPO, "v1.0.2", {NAME: b"new"})
            self.run_pull()
            self.assertEqual(self.run_pull(f"updates on\n{REPO} stable\n", *say)[0], 0)
            self.assertEqual(os.read(reader, 4096),
                             b"sm_say Plugin update v1.0.2 is ready: it installs at the next map change.\n")
            self.run_pull(f"updates on\n{REPO} stable\n", *say)
            self.assertEqual(os.read(reader, 4096), b"")  # once only: nothing more was written
        finally:
            os.close(reader)
        self.release(REPO, "v1.0.3", {NAME: b"newer"})
        self.run_pull()
        code, out = self.run_pull(f"updates on\n{REPO} stable\n", *say)  # nobody reads: no warning, no error
        self.assertEqual(code, 0, out)
        self.assertIn("no chat warning", out)

    def test_plugin_names_have_one_owner(self):
        names = [n for repo, plugins in github.REPOS.items() if repo != "titan" for n in plugins]
        self.assertEqual(len(names), len(set(names)))

    def test_every_server_plugin_is_in_the_list_of_titan(self):
        sources = [n[:-len(".sp")] for n in os.listdir(os.path.join(HERE, "plugins")) if n.endswith(".sp")]
        self.assertEqual([n for n in sources if not github.may_replace("titan", f"{n}.smx")], [])


if __name__ == "__main__":
    unittest.main(warnings="ignore")
