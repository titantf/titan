#!/usr/bin/env python3
"""Plugins admins upload in the staff portal (titantf/titan#1749): makes this server's files equal to its list on the site.

Runs every minute as the game user, before plugin-pull.py (plugin-pull@<instance>.service). It reads the server's own API
key from configs/titan/api.cfg, asks GET /plugins/uploads for the files this server should have, and swaps them in one by
one. SourceMod loads them at the next map change (plugin_load.py: at once on an empty server). Then it tells the site what
is installed (POST /plugins/uploads/state); a version that did not load comes back from the site as the older one.

- Every path is checked again here: only plugins, gamedata, translations, configs and data, no way out of the sourcemod
  folder, no symlink, and never a plugin of Titan's own releases (plugin_github.py REPOS, titan*, the core ones).
- Everything of an upload is downloaded and checked by sha256 first. If one file is wrong, the old ones stay.
- A file that was there before goes to plugin-uploads/originals/ and comes back when the upload leaves the server.
- A plugin file always follows the list. Other files are written once per version, so an edit by hand stays.
- The key goes to the https address in api.cfg only: a redirect is an error.

    python3 plugin_uploads.py --plugins-dir <sm>/plugins
State: <sm>/plugin-uploads/ (installed.json, originals/, <UTC time>/pull.json for plugin_load.py). Exit 0 fine, 1 failed.
"""
import argparse, fcntl, hashlib, json, os, re, shutil, sys, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import plugin_github as github  # noqa: E402
import plugin_load as load  # noqa: E402
import plugin_pause as pause  # noqa: E402

ROOTS = {"plugins": (".smx",), "gamedata": (".txt",), "translations": (".txt",),
         "configs": (".cfg", ".ini", ".txt", ".json", ".kv"), "data": (".cfg", ".ini", ".txt", ".json", ".kv")}
SEGMENT_RE = re.compile(r"[A-Za-z0-9_+-][A-Za-z0-9_.+-]{0,95}")
SHA_RE = re.compile(r"[a-f0-9]{64}")
ID_RE = re.compile(r"[a-f0-9]{24}")
SETTING_RE = re.compile(r'^\s*"(base_url|token)"\s+"([^"]*)"', re.M)
# The site refuses more (packages/contracts/src/plugin-upload-locks.ts); these must hold even if it is wrong.
CORE = {"admin-flatfile", "adminhelp", "adminmenu", "basebans", "basechat", "basecomm", "basecommands", "basetriggers",
        "basevotes", "stac"}
OWN_CONFIGS = {"core.cfg", "databases.cfg", "admins.cfg", "admins_simple.ini", "admin_groups.cfg", "admin_levels.cfg",
               "admin_overrides.cfg", "sql-init-scripts", "metamod", "geoip"}
MAX_FILE = 8 << 20
MAX_LIST = 8 << 20
SETTLE = 10  # seconds: a swap this close to a map start may have missed it
KEEP_RUNS = 20
ERROR_MAX = 200


class Refused(Exception):
    """This upload cannot be installed; the text is for staff."""


def log(*a):
    print(*a, flush=True)


# --- the site ---------------------------------------------------------------------------------------------------------

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):  # None: urllib raises the 3xx as an HTTPError, the key is not sent on
        return None


class Api:
    def __init__(self, base, token):
        if not base.startswith("https://"):
            raise Refused("api.cfg: base_url is not https")
        if not token.startswith("gs_"):
            raise Refused("api.cfg: no server key")
        self.base, self.token = base.rstrip("/"), token
        self.opener = urllib.request.build_opener(NoRedirect)

    def call(self, path, limit, body=None):
        headers = {"Authorization": "Bearer " + self.token, "User-Agent": "titan-plugin-uploads"}
        if body is not None:
            headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base + path, headers=headers, data=body and json.dumps(body).encode())
        with self.opener.open(req, timeout=20) as res:
            raw = res.read(limit + 1)
        if len(raw) > limit:
            raise Refused(f"{path}: the answer is too big")
        return raw

    def wanted(self):
        return json.loads(self.call("/plugins/uploads", MAX_LIST))

    def file(self, sha, size):
        data = self.call("/plugins/uploads/files/" + sha, size)
        if len(data) != size or hashlib.sha256(data).hexdigest() != sha:
            raise Refused("a file arrived damaged")
        return data

    def report(self, body):
        self.call("/plugins/uploads/state", 1 << 16, body)


def api_of(sm):
    """The API of configs/titan/api.cfg; None when this server has no key."""
    try:
        with open(os.path.join(sm, "configs", "titan", "api.cfg"), encoding="utf-8", errors="replace") as f:
            found = dict(SETTING_RE.findall(f.read(1 << 16)))
    except FileNotFoundError:
        return None
    return Api(found.get("base_url", ""), found.get("token", ""))


# --- paths ------------------------------------------------------------------------------------------------------------

def releases_own(name):
    """A plugin Titan's releases manage: never written by an upload."""
    name = name.lower()
    names = {str(n).lower() for own in github.REPOS.values() for n in own}
    return name.startswith(("titan", "umc-")) or name in CORE or name in names


def check_path(sm, path):
    """The full path of a file of the list, or Refused."""
    parts = path.split("/") if isinstance(path, str) else []
    if len(path) > 200 or not 2 <= len(parts) <= 7 or not all(SEGMENT_RE.fullmatch(p) for p in parts):
        raise Refused("a path that is not allowed")
    root, name = parts[0], parts[-1]
    if root not in ROOTS or not name.lower().endswith(ROOTS[root]):
        raise Refused(f"{path}: a wrong folder or file type")
    if root == "plugins" and (len(parts) > 3 or parts[1:-1] not in ([], ["disabled"]) or releases_own(name[:-4])):
        raise Refused(f"{path}: this plugin may not be replaced")
    if root != "plugins" and (parts[1].lower().startswith("titan") or name.lower().startswith("titan")
                              or root == "configs" and parts[1].lower() in OWN_CONFIGS):
        raise Refused(f"{path}: this file may not be replaced")
    full = os.path.join(sm, *parts)
    real = os.path.realpath(os.path.dirname(full))
    if real != os.path.realpath(sm) and not real.startswith(os.path.realpath(sm) + os.sep):
        raise Refused(f"{path}: its folder is outside the sourcemod folder")
    if os.path.islink(full):
        raise Refused(f"{path}: a link is in its place")
    return full


def twin(path):
    """plugins/x.smx <-> plugins/disabled/x.smx; None for other files."""
    parts = path.split("/")
    if parts[0] != "plugins":
        return None
    return "plugins/disabled/" + parts[-1] if len(parts) == 2 else "plugins/" + parts[-1]


def sha_of(full):
    """sha256 of a plain file, None when there is none."""
    if os.path.islink(full) or not os.path.isfile(full):
        return None
    with open(full, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


# --- swapping ---------------------------------------------------------------------------------------------------------

class Server:
    """The files of one server and what this script did to them (installed.json).

    files: path -> {sha, id, swap: true while it is being replaced}; uploads: id -> {version, staged (epoch)};
    originals: paths of files that were there before; unsent: uploads that left and the site does not know yet.
    """

    def __init__(self, sm):
        self.sm = sm
        self.dir = os.path.join(sm, "plugin-uploads")
        os.makedirs(self.dir, exist_ok=True)
        self.store = os.path.join(self.dir, "installed.json")
        st = {}
        if os.path.exists(self.store):  # a damaged file must stop the run: without it nothing can be put back
            with open(self.store) as f:
                st = json.load(f)
        self.files, self.uploads = st.get("files", {}), st.get("uploads", {})
        self.originals, self.unsent = st.get("originals", []), st.get("unsent", [])
        self.changed = []

    def save(self):
        load.write_json(self.store, {"files": self.files, "uploads": self.uploads, "originals": self.originals,
                                     "unsent": self.unsent})

    def at(self, path):
        return os.path.join(self.sm, *path.split("/"))

    def sha(self, path):
        return sha_of(self.at(path))

    def write(self, path, data):
        """Writes a part file next to its place; returns it. The swap is one rename, never half a file."""
        full = self.at(path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        part = os.path.join(os.path.dirname(full), ".plugin-uploads." + os.path.basename(full) + ".part")
        try:
            with open(part, "wb") as f:
                f.write(data)
                f.flush()
                os.fsync(f.fileno())
            os.chmod(part, 0o644)
        except OSError:  # a full disk: no half file stays
            if os.path.exists(part):
                os.unlink(part)
            raise
        return part

    def ours(self, path):
        """The file on disk came from an upload, also when the server moved it to or from plugins/disabled."""
        sha, known = self.sha(path), [self.files.get(path), self.files.get(twin(path) or "")]
        return sha is not None and any(k and k["sha"] == sha for k in known)

    def keep_original(self, path):
        if path in self.originals or path in self.files or self.sha(path) is None or self.ours(path):
            return
        copy = os.path.join(self.dir, "originals", *path.split("/"))
        os.makedirs(os.path.dirname(copy), exist_ok=True)
        shutil.copyfile(self.at(path), copy)
        self.originals.append(path)

    def clash(self, path, upload_id):
        """Linux keeps Rocket.smx and rocket.smx apart, SourceMod and staff do not."""
        for place in filter(None, (path, twin(path))):
            folder, name = os.path.split(self.at(place))
            for other in os.listdir(folder) if os.path.isdir(folder) else []:
                known = self.files.get(place.rsplit("/", 1)[0] + "/" + other)
                if other != name and other.lower() == name.lower() and not (known and known["id"] == upload_id):
                    raise Refused(f"{path}: the server has {other}, the same name in other letters. Rename the file")

    def needs(self, path, sha):
        known = self.files.get(path)
        if path.startswith("plugins/"):
            return self.sha(path) != sha
        return not known or known["sha"] != sha or known.get("swap", False) or self.sha(path) is None

    def install(self, upload, fetch, clock):
        """Downloads and checks everything, then swaps. Refused/OSError before the swap leaves the old files."""
        uid, files, parts = upload["id"], {}, {}
        for f in upload["files"]:
            path, sha, size = f.get("path"), f.get("sha256"), f.get("size")
            check_path(self.sm, path)
            if not (isinstance(sha, str) and SHA_RE.fullmatch(sha) and isinstance(size, int) and 0 <= size <= MAX_FILE):
                raise Refused(f"{path}: a wrong size or checksum in the list")
            if path in files or (twin(path) or "") in files:
                raise Refused(f"{path}: twice in the list")
            self.clash(path, uid)
            files[path] = (sha, size)
        try:
            for path, (sha, size) in files.items():
                if self.needs(path, sha):
                    other = twin(path)
                    if other and self.sha(other) == sha:
                        with open(self.at(other), "rb") as f:
                            data = f.read()
                    else:
                        data = fetch(sha, size)
                    parts[path] = self.write(path, data)
            for path in files:
                self.keep_original(path)
                if path.startswith("plugins/disabled/"):  # the old one must not run beside it
                    self.keep_original(twin(path))
            aside = [twin(p) for p in files if p.startswith("plugins/disabled/") and twin(p) in self.originals
                     and twin(p) not in self.files and self.sha(twin(p)) is not None]
            before = {p: self.files.get(p) for p in files}
            for path, (sha, _) in files.items():
                self.files[path] = {"sha": sha, "id": uid, **({"swap": True} if path in parts else {})}
            self.save()
            done = set()
            try:
                for path, part in parts.items():
                    os.replace(part, self.at(path))
                    self.files[path].pop("swap")
                    done.add(path)
            finally:
                for path in set(parts) - done:  # what is on disk is still the old one
                    if before[path]:
                        self.files[path] = {**before[path], "swap": True}
            for path in aside:
                os.unlink(self.at(path))
            self.changed += [*parts, *aside]
        finally:
            for part in parts.values():
                if os.path.exists(part):
                    os.unlink(part)
        if parts or aside or self.uploads.get(uid, {}).get("version") != upload["version"]:
            self.uploads[uid] = {"version": upload["version"], "staged": int(clock())}
        self.save()

    def drop(self, wanted, keep_ids):
        """Takes files off that no upload wants any more, then puts the files from before back."""
        for path, known in list(self.files.items()):
            if path in wanted or known["id"] in keep_ids:
                continue
            for place in filter(None, (path, twin(path))):
                if place not in wanted and self.sha(place) == known["sha"]:
                    os.unlink(self.at(place))
                    self.changed.append(place)
            del self.files[path]
            self.save()
        covered = {p for path in self.files for p in (path, twin(path)) if p}
        for path in [p for p in self.originals if p not in covered]:
            copy = os.path.join(self.dir, "originals", *path.split("/"))
            if self.sha(path) is not None:
                log(f"{path}: somebody put another file there, the one from before stays in {copy}")
            elif os.path.isfile(copy):
                with open(copy, "rb") as f:
                    os.replace(self.write(path, f.read()), self.at(path))
                os.unlink(copy)
                self.changed.append(path)
            self.originals.remove(path)
            self.save()

    def sync(self, wanted, fetch, clock):
        """Makes the disk equal to the list. Returns id -> why an upload could not be installed."""
        errors, paths, names = {}, set(), []
        for upload in wanted:
            before = len(self.changed)
            try:
                self.install(upload, fetch, clock)
            except (Refused, OSError, ValueError) as e:
                errors[upload["id"]] = reason(e)
                log(f"{upload['id']}: {errors[upload['id']]}")
            else:
                paths.update(f["path"] for f in upload["files"])
            if len(self.changed) > before:
                names.append(str(upload.get("name", "")))
        self.drop(paths, set(errors))
        for uid in set(self.uploads) - {u["id"] for u in wanted}:
            del self.uploads[uid]
            self.unsent.append(uid)
        self.save()
        self.note(names, int(clock()))
        return errors

    def note(self, names, now):
        """<UTC time>/pull.json, as plugin-pull.py leaves it: plugin_load.py reloads an empty server or warns players."""
        if not self.changed:
            return
        run = os.path.join(self.dir, time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now)))
        os.makedirs(run, exist_ok=True)
        label = re.sub(r"[^A-Za-z0-9 ._+-]+", "", names[0]).strip()[:40] if names else ""
        load.write_json(os.path.join(run, "pull.json"), {"staged": sorted(set(self.changed)), "version": label})
        log(f"changed {len(set(self.changed))} files: {', '.join(sorted(set(self.changed)))}")
        for old in sorted((d for d in os.listdir(self.dir) if load.STAMP_RE.match(d)), reverse=True)[KEEP_RUNS:]:
            shutil.rmtree(os.path.join(self.dir, old), ignore_errors=True)

    def state(self, errors, now):
        """The body of POST /plugins/uploads/state."""
        cur = load.map_start(self.sm)
        rows = []
        for uid in sorted(set(self.uploads) | set(errors) | set(self.unsent)):
            mine = self.uploads.get(uid)
            rows.append({"id": uid, "version": mine["version"] if mine else None, "error": errors.get(uid, ""),
                         "live": bool(mine and cur and mine["staged"] + SETTLE <= cur[0])})
        return {"map": (cur and cur[1]) or "", "mapAge": max(0, int(now - cur[0])) if cur else None, "uploads": rows}


def reason(e):
    """Why it failed, for staff: never an address or a full path."""
    if isinstance(e, urllib.error.HTTPError):
        return f"the site answered {e.code}"
    if isinstance(e, urllib.error.URLError):
        return "the site did not answer"
    if isinstance(e, OSError):
        return f"the server could not write its files: {e.strerror or type(e).__name__}"[:ERROR_MAX]
    return str(e)[:ERROR_MAX] if isinstance(e, Refused) else "the answer of the site was not readable"


def checked(answer):
    """The uploads of the list; Refused when it is not one (then nothing on the server changes)."""
    uploads = answer.get("uploads") if isinstance(answer, dict) else None
    if not isinstance(uploads, list) or not all(
            isinstance(u, dict) and isinstance(u.get("id"), str) and ID_RE.fullmatch(u["id"])
            and isinstance(u.get("version"), int) and isinstance(u.get("files"), list)
            and all(isinstance(f, dict) and isinstance(f.get("path"), str) for f in u["files"]) for u in uploads):
        raise Refused("the list of the site was not readable")
    return uploads


def run(sm, api, clock=time.time):
    server = Server(sm)
    errors = server.sync(checked(api.wanted()), api.file, clock)
    if server.uploads or errors or server.unsent:
        api.report(server.state(errors, clock()))
        if server.unsent:
            server.unsent = []
            server.save()
    return 1 if errors else 0


def main():
    p = argparse.ArgumentParser(description="Install the plugins uploaded in the staff portal.")
    p.add_argument("--plugins-dir", required=True)
    sm = os.path.dirname(os.path.abspath(p.parse_args().plugins_dir))
    wait = pause.held()
    if wait:
        log(wait)
        return 0
    folder = os.path.join(sm, "plugin-uploads")
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, ".lock"), "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            log("another run is busy")
            return 0
        try:
            api = api_of(sm)
            if api is None:
                return 0
            return run(sm, api)
        except urllib.error.HTTPError as e:
            if e.code == 404:  # a site without plugin uploads yet
                return 0
            log("plugin uploads: " + reason(e))
        except (Refused, OSError, ValueError) as e:
            log("plugin uploads: " + reason(e))
    return 1


if __name__ == "__main__":
    sys.exit(main())
