"""What every asset tool here shares: where the game, Blender and
gltf-transform are, the environment Blender runs in, list files, Blender
runs in parallel chunks, the shrink step and a timestamped log. Used by
pipeline.py (items, icons), skins.py (BLU skins), anims.py (clips), maps.py,
items.py (the catalog and the lists) and trade_goods.py.
"""

import concurrent.futures
import os
import subprocess
import time

from vpk import Vpk, textures_vpk

DEFAULT_GAME = r"E:\SteamLibrary\steamapps\common\Team Fortress 2\tf"
# The web files the stage reads (link.ts serves this folder as /assets/tf).
DEFAULT_ASSETS = r"E:\party-tf\assets"
# The model and icon lists items.py and trade_goods.py make from the game's
# item schema. Like the assets they are Valve's data and change with every TF2
# item update, so they live next to the assets, outside git.
DEFAULT_LISTS = r"E:\party-tf\lists"


def add_tool_args(parser):
    """The options every tool takes, with this PC's defaults."""
    parser.add_argument("--game", default=DEFAULT_GAME)
    # A dedicated server ships tf2_textures_dir.vpk without its archives; then the
    # textures come from a full client install.
    parser.add_argument("--textures", default=DEFAULT_GAME)
    parser.add_argument("--work", default=r"E:\party-tf\work")
    parser.add_argument("--blender", default=r"E:\renown-3d\blender-4.5.17-windows-x64\blender.exe")
    parser.add_argument("--blender-scripts", default=r"E:\renown-3d\bscripts")
    # Node comes from nvm: NVM_SYMLINK (classic nvm-windows) or NVM_HOME\.nodejs.
    nvm_node = os.environ.get("NVM_SYMLINK") or os.path.join(os.environ.get("NVM_HOME", ""), ".nodejs")
    parser.add_argument("--node", default=nvm_node)
    # gltf-transform (npm @gltf-transform/cli): GLTF_TRANSFORM, else the one on PATH.
    parser.add_argument("--gltf", default=os.environ.get("GLTF_TRANSFORM", "gltf-transform"))


def open_game(args, textures=True):
    """The game's VPKs: misc (models, scripts), and textures if wanted."""
    dirs = [os.path.join(args.game, "tf2_misc_dir.vpk")]
    if textures:
        dirs.append(textures_vpk(args.game, args.textures))
    return Vpk(dirs)


def tool_env(args):
    """The environment Blender and gltf-transform run in: SourceIO from the
    Blender scripts folder, Node from nvm."""
    env = dict(os.environ)
    env["BLENDER_USER_SCRIPTS"] = args.blender_scripts
    env["PATH"] = args.node + os.pathsep + env.get("PATH", "")
    return env


def run_blender(args, env, script, script_args, log_path):
    """Runs a script in Blender without its UI, output to `log_path`."""
    with open(log_path, "w", encoding="utf-8", errors="replace") as out:
        subprocess.run(
            [args.blender, "-b", "--factory-startup", "--python", script, "--", *script_args],
            env=env,
            stdout=out,
            stderr=subprocess.STDOUT,
            check=False,
        )


def read_results(log_path, words, jobs):
    """What a Blender script printed per job: "OK <job>" or "FAIL <job>
    <why>", a job being `words` words. A job it never reached failed too.
    Answers the jobs done and {job: why} for the rest."""
    done, failed = set(), {}
    with open(log_path, encoding="utf-8", errors="replace") as handle:
        for line in handle:
            parts = line.rstrip().split(None, words + 1)
            if len(parts) <= words:
                continue
            job = " ".join(parts[1 : words + 1])
            if parts[0] == "OK":
                done.add(job)
            elif parts[0] == "FAIL":
                failed[job] = parts[words + 1] if len(parts) > words + 1 else "failed"
    for job in jobs:
        if job not in done and job not in failed:
            failed[job] = f"Blender stopped before it (see {os.path.basename(log_path)})"
    return done, failed


def optimize(args, env, src, dst, flags):
    """gltf-transform optimize from src to dst with these flags; the raw src
    is removed once dst is written. Answers None, or what went wrong."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    result = subprocess.run(
        ["cmd", "/c", args.gltf, "optimize", src, dst, *flags],
        env=env,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    if not os.path.exists(dst):
        return (result.stderr or result.stdout or "gltf-transform failed").strip()[-300:]
    os.remove(src)
    return None


def read_list(paths):
    """The lines of every list file in `paths`, blank ones and repeats left
    out, in first-seen order."""
    out = []
    for path in paths:
        if path:
            with open(path, encoding="utf-8") as handle:
                out += [line.strip() for line in handle if line.strip()]
    return list(dict.fromkeys(out))


def convert_items_chunk(args, env, chunk_dir, number, jobs, folders, texture_px):
    """Runs convert_items.py in Blender on one chunk of (kind, key) jobs.
    `folders` are its (tf dir, raw glb dir, image dir). Answers (count done,
    {"kind key": why})."""
    tf_dir, raw_dir, image_dir = folders
    list_path = os.path.join(chunk_dir, f"chunk-{number:04d}.txt")
    with open(list_path, "w", encoding="utf-8") as handle:
        handle.write("".join(f"{kind} {key}\n" for kind, key in jobs))
    log_path = os.path.join(chunk_dir, f"chunk-{number:04d}.log")
    script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "convert_items.py")
    run_blender(args, env, script, [tf_dir, list_path, raw_dir, image_dir, str(texture_px)], log_path)
    done, failed = read_results(log_path, 2, [f"{kind} {key}" for kind, key in jobs])
    return len(done), failed


def run_chunks(chunks, workers, run, log, label):
    """Runs `run(number, chunk)` for every chunk on `workers` threads and
    logs each as it ends; `run` answers (count done, {job: why}). Answers
    {job: why} for every job that failed."""
    failed = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        futures = [pool.submit(run, number, chunk) for number, chunk in enumerate(chunks)]
        for count, future in enumerate(concurrent.futures.as_completed(futures), 1):
            done, chunk_failed = future.result()
            failed.update(chunk_failed)
            log(f"{label} {count}/{len(chunks)}: {done} ok, {len(chunk_failed)} failed")
    return failed


def make_log():
    """A print that stamps each line with the seconds since the tool started."""
    started = time.time()

    def log(*parts):
        print(f"[{time.time() - started:7.1f}s]", *parts, flush=True)

    return log
