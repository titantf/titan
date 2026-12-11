"""Inside Blender: one class's clips, from the game's sequences to one GLB of
animations on the class skeleton the stage already uses.

  blender -b --factory-startup --python convert_anims.py -- <tf dir> <job json> <raw glb>

anims.py writes the job:

  {"model": "player/soldier", "fps": 30, "clips": [
    {"clip": "cheer_primary", "anim": "@gesture_primary_cheer",
     "source": "player/soldier_animations.mdl",
     "base": {"anim": "@stand_PRIMARY", "source": "..."}, "post": true}, ...]}

SourceIO imports the class model with every sequence of it and its included
models. Before it makes Blender actions of them, only the job's are kept,
each renamed to its clip, its bones cut down to the class skeleton (the
retarget: TF2's animation models share the class's bone names), and each
gesture (a delta layer) baked onto the pose it plays over, the way the game
adds it: pose * delta with the POST flag, delta * pose without. The
skeleton is written in Source units under a root scaled to metres, as the
class models are, so each clip binds to the stage's merc by bone name.

Prints "OK <clip>" or "FAIL <clip> <why>" per clip.
"""

import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # Blender leaves this folder off the path.
from blender_sourceio import import_mdl, script_args, start_sourceio  # noqa: E402

tf_dir, job_path, out_path = script_args(3)[:3]
with open(job_path, encoding="utf-8") as handle:
    job = json.load(handle)

start_sourceio()

from SourceIO.blender_bindings.models import common  # noqa: E402
from SourceIO.library.models.mdl.load_animations import AnimationData  # noqa: E402

problems = {}
clip_fps = {}


def source_key(path):
    """A model path as SourceIO keys its animations: under models/, forward
    slashes, lower case."""
    clean = path.replace("\\", "/").lower()
    return clean[len("models/") :] if clean.startswith("models/") else clean


def animation_table(animations):
    """SourceIO's animations, by (model, name) and by name alone."""
    groups = animations.items() if isinstance(animations, dict) else [("", animations)]
    by_source, by_name = {}, {}
    for key, entries in groups:
        for entry in entries:
            by_source[(source_key(key), entry.name)] = entry
            by_name.setdefault(entry.name, entry)
    return by_source, by_name


def find(table, ref):
    """The animation `ref` names ({"anim", "source"}), delta or not."""
    by_source, by_name = table
    source = source_key(ref["source"])
    for name in (ref["anim"], "d." + ref["anim"]):
        for (key, entry_name), entry in by_source.items():
            if entry_name == name and (source.endswith(key) or key.endswith(source)):
                return entry
    return by_name.get(ref["anim"]) or by_name.get("d." + ref["anim"])


def quat_mul(a, b):
    """Hamilton products of xyzw quaternions, row by row."""
    ax, ay, az, aw = a[:, 0], a[:, 1], a[:, 2], a[:, 3]
    bx, by, bz, bw = b[:, 0], b[:, 1], b[:, 2], b[:, 3]
    out = np.stack(
        [
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz,
        ],
        axis=1,
    )
    return out / np.linalg.norm(out, axis=1, keepdims=True)


def baked(delta, base, post):
    """The delta laid over the base pose, frame by frame, at the delta's
    pace; the base loops under it."""
    count = delta.frame_count
    under = (np.arange(count) * (base.fps / delta.fps)).astype(int) % max(base.frame_count, 1)
    frames = {}
    for bone, pose in base.frames.items():
        posed = pose[np.minimum(under, len(pose) - 1)]
        layer = delta.frames.get(bone)
        if layer is not None:
            step = layer[np.minimum(np.arange(count), len(layer) - 1)]
            posed["pos"] = posed["pos"] + step["pos"]
            posed["rot"] = quat_mul(posed["rot"], step["rot"]) if post else quat_mul(step["rot"], posed["rot"])
        frames[bone] = posed
    return frames


def clip_animation(table, clip, bones):
    """The clip as one plain animation on the class skeleton, or None with
    the reason noted."""
    anim = find(table, clip)
    if anim is None:
        problems[clip["clip"]] = f"SourceIO did not load {clip['anim']}"
        return None
    frames = anim.frames
    if clip.get("base"):
        base = find(table, clip["base"])
        if base is None:
            problems[clip["clip"]] = f"SourceIO did not load the pose under it, {clip['base']['anim']}"
            return None
        frames = baked(anim, base, clip.get("post", False))
    elif anim.is_delta:
        problems[clip["clip"]] = "a layer with no pose to lay it over"
        return None
    # A bone held still is stored as one frame; every curve gets each frame.
    every = np.arange(anim.frame_count)
    frames = {bone: value[np.minimum(every, len(value) - 1)] for bone, value in frames.items() if bone in bones}
    if not frames:
        problems[clip["clip"]] = "no bone of the class skeleton"
        return None
    clip_fps[clip["clip"]] = anim.fps
    return AnimationData(
        name=clip["clip"],
        fps=anim.fps,
        frame_count=anim.frame_count,
        bone_names=list(frames),
        frames=frames,
        is_looping=anim.is_looping,
        is_delta=False,
    )


_import_animations = common.import_animations_to_armature


def import_clips(armature, model_path, animations, scale, compact):
    """Stands in for SourceIO's step from animations to actions: only the
    job's clips go on."""
    table = animation_table(animations)
    bones = {bone.name for bone in armature.data.bones}
    chosen = [clip_animation(table, clip, bones) for clip in job["clips"]]
    return _import_animations(armature, model_path, {"clips": [a for a in chosen if a]}, scale, compact)


common.import_animations_to_armature = import_clips


def fcurves(action):
    """An action's curves, in Blender 4.4's slotted actions or older ones."""
    if getattr(action, "layers", None):
        return [curve for layer in action.layers for strip in layer.strips for bag in strip.channelbags for curve in bag.fcurves]
    return list(action.fcurves)


def retime(action, ratio):
    """Spreads the action's keys by `ratio`: SourceIO keys one Blender frame
    per game frame, whatever the game's frame rate."""
    if abs(ratio - 1) < 1e-6:
        return
    for curve in fcurves(action):
        for key in curve.keyframe_points:
            key.co.x *= ratio
            key.handle_left.x *= ratio
            key.handle_right.x *= ratio


def export_clips():
    fps = int(job.get("fps", 30))
    scene = bpy.context.scene
    scene.render.fps = fps
    armature = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if armature is None:
        return "no skeleton"
    for o in list(bpy.data.objects):
        if o is not armature:
            bpy.data.objects.remove(o)
    armature.name = "source_root"
    armature.scale = (0.0254, 0.0254, 0.0254)
    data = armature.animation_data or armature.animation_data_create()
    data.action = None
    for track in list(data.nla_tracks):
        data.nla_tracks.remove(track)
    for clip in job["clips"]:
        action = bpy.data.actions.get(clip["clip"])
        if action is None:
            problems.setdefault(clip["clip"], "SourceIO made no action of it")
            continue
        retime(action, fps / (clip_fps.get(clip["clip"]) or fps))
        track = data.nla_tracks.new()
        track.name = clip["clip"]
        strip = track.strips.new(clip["clip"], 0, action)
        if getattr(action, "slots", None) and hasattr(strip, "action_slot"):
            strip.action_slot = action.slots[0]
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_optimize_animation_size=True,
        export_skins=False,
        export_morph=False,
        export_yup=True,
        export_lights=False,
        export_cameras=False,
    )
    return None if os.path.exists(out_path) else "export wrote nothing"


import_mdl(os.path.join(tf_dir, "models", *job["model"].split("/")) + ".mdl", animations=True)
failure = export_clips()
for clip in job["clips"]:
    name = clip["clip"]
    why = failure or problems.get(name)
    print(f"FAIL {name} {why}" if why else f"OK {name}", flush=True)
print("DONE", len(job["clips"]), flush=True)
