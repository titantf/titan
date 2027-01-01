"""GitHub Releases as a source for plugin-pull.py (--target github): which repos, which files, which checks.

Every repo below builds itself with titantf/.github sourcemod-plugin.yml. A release has the .smx files and
manifest.json (path, size, sha256 per file); the release `plugins-stable` holds the manifest of the stable one.
manifest.sigstore.json in each release is GitHub's signed build provenance (attestation) of that manifest.json.

What stops a bad release, strongest first:
  - the sources file (root's, /etc/plugin-pull/<instance>.sources) says `updates off` unless an operator turns it on;
  - only the repos in REPOS, only over https, redirects only to GitHub's download hosts;
  - a repo can replace only the plugin names written here for it, and only files the server already has;
  - `delay <minutes>`: a release must be up that long, unchanged, before it is taken;
  - a source line with the sha256 of its manifest takes exactly that release: nothing on GitHub can change it;
  - any other line needs the attestation: the manifest was made by SIGNER, for that repo, from its default branch, on a
    GitHub-hosted runner. No checked gh (plugin-pull-install.sh puts it in GH), no or a wrong attestation: refused.
The attestation stops a release that was made or changed by hand or from another branch. It does not stop somebody who
can push to the default branch of a repo. An older attested release is refused by older() below, but only on a server
that already recorded a newer one (installed.json). Pin the sha256 where that matters.
"""
import hashlib, io, json, os, re, subprocess, tempfile, time, urllib.error, urllib.parse, urllib.request, zipfile

GITHUB = "https://github.com"
HOSTS = {"github.com", "release-assets.githubusercontent.com", "objects.githubusercontent.com"}
OWNER = "titantf"
STABLE_TAG = "plugins-stable"
PLUGINS = "addons/sourcemod/plugins/"
TAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.smx$")
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
# plugins-v3.1.0.400, v1.0.3, 1.2: words before a dash, an optional v, numbers
VERSION_RE = re.compile(r"((?:[A-Za-z]+-)*)[vV]?(\d{1,9}(?:\.\d{1,9}){0,7})")
MAX_MANIFEST = 1024 * 1024
MAX_FILE = 32 * 1024 * 1024
MAX_ZIP = 64 * 1024 * 1024
# titan's gamedata and translations go in with its plugins (#828: a plugin newer than the server's gamedata fails).
# Gamedata is replaced, as setup.sh does, also in custom/ (values that win over SourceMod's own files);
# a translation only added when the server has none (setup.sh: cp -n).
EXTRA_RE = re.compile(r"^addons/sourcemod/((gamedata(/custom)?|translations)/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.txt)$")
# The phrase files of titan's own plugins (#2055), also in the language folders: replaced and added, for a plugin stops at
# each text that its phrase file does not have. Slender Fortress is our build too, with its texts in one file (#2864), and
# so are the vote, name color and chat plugins after it. Every other phrase file on a server stays its own.
PHRASES_RE = re.compile(
    r"^addons/sourcemod/(translations/(sf2|tradechat|customvotes|gamevoting|rockthevote|ultimate-mapchooser"
    r"|([a-z]{2,3}(_[a-z])?/)?titan-[a-z0-9-]{1,60})\.phrases\.txt)$")
# The goal files of titan-mvm-challenges (#1551): replaced and added, only on a server that has the folder (setup.sh with
# TITAN_GAMEMODES=mvm makes it). A plugin newer than its goal files counts the wrong goals.
GOALS = "configs/mvm-challenges"
GOALS_RE = re.compile(rf"^addons/sourcemod/({GOALS}/[A-Za-z0-9][A-Za-z0-9._-]{{0,91}}\.cfg)$")
# The lists that titan's plugins read and setup.sh always replaces (#2590): the pets, the sounds and files each map loads,
# the game modes, the weapons of x10 and of x1000 on MvM and normal maps. Replaced only where the server has the file; what a
# server or the staff portal owns is not in here, nor x1000.default.txt: weapon-config-pull.py brings that one.
LISTS_RE = re.compile(r"^addons/sourcemod/(configs/((pets|sb_weapons)\.cfg|(x10\.(default|vshff2)|x1000\.(mvm|pvp))\.txt"
                      r"|titan/(precache\.default\.txt|content-defaults\.txt"
                      r"|bootstrap\.default\.json|modes/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.ini)))$")
# The boss files of Slender Fortress with their folders (#2726) and of Freak Fortress with its boss list, difficulties and
# loadouts (#5070): replaced and added, only on a server that has the folder (setup-addons.sh makes it). Every name
# starts with a letter or digit, so no path leaves the folder. BOSS_RE in plugin-pull.py allows the same ones.
BOSSES = ("configs/sf2", "configs/freak_fortress_2", "data/freak_fortress_2")
BOSSES_RE = re.compile(r"^addons/sourcemod/((configs/sf2)/([A-Za-z0-9][A-Za-z0-9._-]{0,63}/){0,5}[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.cfg"
                       r"|(configs/freak_fortress_2)/[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.cfg"
                       r"|(data/freak_fortress_2)/(characters|loadout|modifiers)\.cfg)$")
# The custom weapons of titan-tf2loadout (#886), one file each in a folder per class: replaced and added, only on a server
# that has the plugin. BOSS_RE in plugin-pull.py allows the same ones.
CUSTOM = "configs/titan/custom-weapons"
CUSTOM_RE = re.compile(rf"^addons/sourcemod/({CUSTOM}/[a-z]{{3,8}}/[a-z0-9][a-z0-9-]{{0,29}}\.txt)$")
ZIP_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,91}\.zip$")
# Folders in plugins/disabled/ whose plugins are kept current too: setup-addons.sh puts our builds there and the map
# configs load them by hand. DEST_RE in plugin-pull.py allows the same ones.
MODES = ("slender", "randomizer", "mannvsmann", "jump", "deathrun", "freakfortress")
GH = "/usr/local/lib/plugin-pull/gh"  # only this one (root's, sha256 checked at install), never a gh from PATH
SIGNER = f"{OWNER}/.github/.github/workflows/sourcemod-plugin.yml"
OWNER_ID = "33184906"  # the number of the titantf organisation: a name can be taken over, the number cannot
BUNDLE = "manifest.sigstore.json"
MAIN = {"titan", "Deathrun-Rebalance", "Freak-Fortress-x10", "Machine-Attacks", "Weapon-Multipliers", "Zombie-Mod"}  # default branch main, the other repos have master

# Repo -> the plugins it may replace. titan-*.smx and the server's own plugins (game/server/plugins) are titan's.
REPOS = {
    "titan": {"Amplifier", "TF2_DrivableVehicles", "achievement_strange", "addcond", "brofist", "buildinghats", "cash", "customvotes", "default-dance", "engipads",
              "extendmap", "freak_fortress_2", "freerun", "gamevoting", "jse_tracker", "mannvsmann", "map-downloads", "mvm_headshots", "mvm_jumptowave", "mvm_restart_wave", "mvm_speedmode", "pets_tf2", "pose", "preventnsfwsprays", "qswf", "randomizer", "rockthevote", "rtd", "sandbox-limits", "sandbox-noupdater", "sf2", "sm_dev_cmds", "smugdance",
              "steamtools-noop", "supersapper", "tf2attributes", "tf2x10", "tf2x1000", "tpa", "tradechat", "translationhook",
              "umc-adminmenu", "umc-core", "umc-echonextmap", "umc-endvote", "umc-endvote-warnings", "umc-mapcommands",
              "umc-nominate", "umc-rockthevote", "umc-timelimits", "umc-votecommand", "unrestricted_fov",
              "votemute", "vshbots_move", "workshopbrowserstrip"},
    "1-vs-All-Respawn": {"respawn"},
    "Any-Headshot": {"headshots"},
    "Bowling": {"bowling"},
    "Change-Class-on-Kill": {"change-class-on-kill"},
    "ClassWarfare-Arena": {"arena_classwars"},
    "ClassWarfare-MvM": {"mvm_classwars"},
    "Deathrun-Rebalance": {"deathrun-rebalance"},
    "Freak-Fortress-x10": {"tf2x10_redonly"},
    "Free-For-All": {"ffa"},
    "Infection": {"infection"},
    "Machine-Attacks": {"ma-weapon-bans"},
    "Resize-Mod": {"resize-mod"},
    "Resize-Projectiles": {"resize-projectiles"},
    "Server-Refresh": {"server-refresh"},
    "Sudden-Death": {"sudden-death"},
    "Teleport-on-Kill": {"teleport-on-kill"},
    "Total-Mayhem": {"totalmayhem"},
    "Weapon-Multipliers": {"tf2x10", "tf2x100", "tf2x1000"},
    "Zombie-Mod": {"zombiemod"},
}


class HostCheck(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urllib.parse.urlparse(newurl)
        if u.scheme != "https" or u.hostname not in HOSTS:
            raise ValueError(f"redirect to {u.scheme}://{u.hostname} refused")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def get(url, limit, timeout):
    opener = urllib.request.build_opener(HostCheck)
    with opener.open(urllib.request.Request(url, headers={"User-Agent": "titan-plugin-pull/2"}), timeout=timeout) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError(f"{url}: larger than {limit} bytes")
    return data


def boss_file(path, plugins_dir):
    """A boss file of the release (BOSSES_RE) whose game mode this server has: its folder is there."""
    m = BOSSES_RE.match(path)
    return bool(m) and os.path.isdir(os.path.join(plugins_dir, "..", m[2] or m[4] or m[5]))


def may_replace(repo, name):
    base = name[:-len(".smx")]
    return base in REPOS[repo] or (repo == "titan" and base.startswith("titan-"))


def read_sources(path):
    """(on, delay in seconds, [(repo, channel, manifest sha256 or None)]). Any line it does not know is an error."""
    on, delay, sources = False, 0, []
    with open(path) as f:
        for no, line in enumerate(f, 1):
            w = line.split("#", 1)[0].split()
            if not w:
                continue
            if w[0] == "updates" and len(w) == 2 and w[1] in ("on", "off"):
                on = w[1] == "on"
            elif w[0] == "delay" and len(w) == 2 and re.match(r"^\d{1,5}$", w[1]):
                delay = int(w[1]) * 60
            elif (w[0] in REPOS and w[0] not in [s[0] for s in sources] and len(w) in (2, 3) and TAG_RE.match(w[1])
                  and (len(w) == 2 or SHA_RE.match(w[2].removeprefix("sha256=")))):
                sources.append((w[0], w[1], w[2].removeprefix("sha256=") if len(w) == 3 else None))
            else:
                raise ValueError(f"{path} line {no}: not understood (unknown repo, repeated repo or bad value)")
    return on, delay, sources


def attested(repo, raw, bundle):
    """Raises unless `bundle` is GitHub's attestation of these manifest bytes, from SIGNER and the default branch."""
    ref = f"refs/heads/{'main' if repo in MAIN else 'master'}"
    with tempfile.TemporaryDirectory(prefix="plugin-pull-") as tmp:
        paths = [os.path.join(tmp, n) for n in ("manifest.json", BUNDLE)]
        for path, data in zip(paths, (raw, bundle)):
            with open(path, "wb") as f:
                f.write(data)
        # With --bundle gh needs no token. It fetches the Sigstore and GitHub trust roots (TUF) into HOME: a fresh one.
        r = subprocess.run([GH, "attestation", "verify", paths[0], "--bundle", paths[1], "--repo", f"{OWNER}/{repo}",
                            "--signer-workflow", SIGNER, "--source-ref", ref, "--deny-self-hosted-runners", "--format", "json"],
                           env={"HOME": tmp, "GH_CONFIG_DIR": tmp, "PATH": "/usr/bin:/bin", "GH_TELEMETRY": "false",
                                "GH_NO_UPDATE_NOTIFIER": "1", "GH_PROMPT_DISABLED": "1"},
                           stdin=subprocess.DEVNULL, capture_output=True, timeout=45)
    if r.returncode:
        raise ValueError(f"attestation refused: {' '.join(r.stderr.decode(errors='replace').split())[-300:]}")
    want = {"sourceRepositoryURI": f"https://github.com/{OWNER}/{repo}", "sourceRepositoryRef": ref,
            "sourceRepositoryOwnerIdentifier": OWNER_ID, "runnerEnvironment": "github-hosted"}
    for result in json.loads(r.stdout) or [{}]:  # once more here, so that an exit 0 alone is never enough
        cert = result["verificationResult"]["signature"]["certificate"]
        wrong = [k for k, v in want.items() if cert.get(k) != v]
        if wrong or not str(cert.get("buildSignerURI")).startswith(f"https://github.com/{SIGNER}@"):
            raise ValueError(f"attestation refused: wrong {', '.join(wrong) or 'buildSignerURI'}")


def load(source, sources, plugins_dir, timeout):
    """The manifest of one source as {key, version, sha, files, notes, pinned, follows, verify,
    base, extras}; a file has name, size, sha256, url. verify() must pass before anything in it is used. follows: the line says stable, not one release."""
    repo, channel, pin = source
    if not pin and not os.access(GH, os.X_OK):
        raise ValueError(f"no {GH}, so attestations cannot be checked: run plugin-pull-install.sh again, or pin this line "
                         "(<repo> <tag> sha256=<sha256 of its manifest.json>)")
    base = f"{GITHUB}/{OWNER}/{repo}/releases/download"
    raw = get(f"{base}/{STABLE_TAG if channel == 'stable' else channel}/manifest.json", MAX_MANIFEST, timeout)
    sha = hashlib.sha256(raw).hexdigest()
    if pin and sha != pin:
        raise ValueError(f"manifest sha256 is {sha}, pinned to {pin}")
    m = json.loads(raw)
    if not isinstance(m, dict) or m.get("schema") != 1 or str(m.get("repo")).lower() != f"{OWNER}/{repo}".lower():
        raise ValueError(f"manifest: not a schema 1 manifest of {OWNER}/{repo}")
    tag = m.get("tag")
    if not isinstance(tag, str) or not TAG_RE.match(tag) or (channel != "stable" and tag != channel):
        raise ValueError(f"manifest: bad tag {str(tag)[:80]!r}")
    if not isinstance(m.get("files"), list):
        raise ValueError("manifest: no files")
    taken = {n for r, _, _ in sources if r != repo for n in REPOS[r]} if repo == "titan" else set()
    files, notes, seen = [], [], set()
    for f in m["files"]:
        path, size, digest = (f.get(k) for k in ("path", "size", "sha256")) if isinstance(f, dict) else (None,) * 3
        if not (isinstance(path, str) and isinstance(digest, str) and SHA_RE.match(digest) and type(size) is int):
            raise ValueError(f"manifest: bad entry {str(path)[:100]!r}")
        if path.startswith(PLUGINS) and path.endswith(".smx"):
            name = path[len(PLUGINS):]
            if not NAME_RE.match(name) or f.get("asset") != name or name in seen or not 0 < size <= MAX_FILE:
                raise ValueError(f"manifest: bad entry {path[:100]!r}")
            seen.add(name)
            if not may_replace(repo, name):
                if repo == "titan":  # a new server plugin that is not in REPOS here yet: it waits for setup.sh
                    continue
                raise ValueError(f"manifest: {name} is not a plugin of {repo}")
            # Never adds a plugin: what is in neither plugins/ nor plugins/disabled/ is not on this server. The copy in
            # plugins/disabled/ is kept current too: map configs load it by hand (tf2x10 on FF2 maps, #1144). It stays
            # disabled; only its file is replaced. So do the copies in the folders of MODES (#1729, #2904, #3540).
            if name[:-4] not in taken:
                for rel in (name, f"disabled/{name}", *(f"disabled/{mode}/{name}" for mode in MODES)):
                    if os.path.isfile(os.path.join(plugins_dir, rel)):
                        files.append({"name": rel, "size": size, "sha256": digest, "url": f"{base}/{tag}/{name}"})
        elif ((re.match(r"^addons/sourcemod/(gamedata|translations)/[A-Za-z0-9][A-Za-z0-9._/-]*$", path) and ".." not in path)
                or (repo == "titan" and GOALS_RE.match(path) and os.path.isdir(os.path.join(plugins_dir, "..", GOALS)))
                or (repo == "titan" and boss_file(path, plugins_dir))
                or (repo == "titan" and CUSTOM_RE.match(path) and os.path.isfile(os.path.join(plugins_dir, "titan-tf2loadout.smx")))
                or (repo == "titan" and LISTS_RE.match(path)
                    and os.path.isfile(os.path.join(plugins_dir, "..", path[len("addons/sourcemod/"):])))):
            rel = path[len("addons/sourcemod/"):]
            local = os.path.join(plugins_dir, "..", rel)
            there = os.path.isfile(local)
            if there and hashlib.sha256(open(local, "rb").read()).hexdigest() == digest:
                continue
            own = PHRASES_RE.match(path)
            if (repo == "titan" and (own or any(r.match(path) for r in (EXTRA_RE, GOALS_RE, BOSSES_RE, CUSTOM_RE, LISTS_RE)))
                    and 0 < size <= MAX_FILE and rel not in seen and (own or not rel.startswith("translations/") or not there)):
                seen.add(rel)
                files.append({"name": rel, "size": size, "sha256": digest, "member": path})
            else:
                notes.append(rel)
    if any("member" in f for f in files):
        z = m.get("zip")
        if not (isinstance(z, dict) and isinstance(z.get("asset"), str) and ZIP_RE.match(z["asset"])
                and type(z.get("size")) is int and 0 < z["size"] <= MAX_ZIP and SHA_RE.match(str(z.get("sha256")))):
            if any(PHRASES_RE.match(f.get("member", "")) for f in files):  # its plugins would not find their texts
                raise ValueError("manifest: no zip to take the phrase files of its plugins from")
            notes += [f["name"] for f in files if "member" in f]  # no zip to take them from: setup.sh does
            files = [f for f in files if "member" not in f]
        else:
            cache = {}

            def member(path, size):
                """One file out of the release zip (sha256 of the zip checked against the manifest first)."""
                if "zip" not in cache:
                    data = get(f"{base}/{tag}/{z['asset']}", MAX_ZIP, timeout)
                    if len(data) != z["size"] or hashlib.sha256(data).hexdigest() != z["sha256"]:
                        raise ValueError(f"{z['asset']}: size or sha256 does not match the manifest")
                    cache["zip"] = zipfile.ZipFile(io.BytesIO(data))
                info = cache["zip"].getinfo(path)
                if info.file_size != size:
                    raise ValueError(f"{path}: size in the zip does not match the manifest")
                return cache["zip"].read(info)
            for f in files:
                if "member" in f:
                    f["get"] = lambda p=f["member"], s=f["size"]: member(p, s)

    def verify():
        if pin:
            return
        try:
            bundle = get(f"{base}/{tag}/{BUNDLE}", MAX_MANIFEST, timeout)
        except urllib.error.HTTPError as e:
            raise ValueError(f"no attestation: HTTP {e.code} for {BUNDLE} of {tag}") from None
        attested(repo, raw, bundle)
    return {"key": f"github/{repo}", "version": tag, "sha": sha, "files": files, "notes": notes, "pinned": bool(pin),
            "follows": channel == "stable" and not pin, "verify": verify, "base": f"{base}/{tag}", "extras": m.get("extras")}


def older(new, old):
    """Is release tag `new` older than `old`? Compared as numbers (.99 is older than .100). Raises when it cannot be told."""
    if new == old:
        return False
    a, b = VERSION_RE.fullmatch(new), VERSION_RE.fullmatch(old)
    if not a or not b or a[1] != b[1]:
        raise ValueError(f"cannot tell if {new[:80]} is older than {old[:80]}, the release installed here: not taken. To take "
                         "it, write its tag in place of stable in the sources file")
    x, y = ([int(n) for n in m[2].split(".")] for m in (a, b))
    size = max(len(x), len(y))  # 1.2 is 1.2.0
    return x + [0] * (size - len(x)) < y + [0] * (size - len(y))


def wait(seen, key, sha, delay):
    """Seconds this manifest still has to wait; the clock starts when this server first sees it."""
    if seen.get(key, {}).get("sha") != sha:
        seen[key] = {"sha": sha, "first": int(time.time())}
    return max(0, seen[key]["first"] + delay - int(time.time()))
