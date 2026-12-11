"""What a TF2 map's entity lump says that the stage needs, without Blender:
the places people know (spawns, intel, control points, the cart's start),
the sun and ambient light, the sky's name and where the 3D skybox is.
Used by maps.py; spot_placement.py then puts each spot on the floor.

A spot candidate is {"id", "name", "origin": [x, y, z] (Source units),
"yaw": degrees or None, "lift": how far above origin the floor search
starts}.
"""

import re

from source_space import gltf_direction, light_direction, parse_vector

TEAMS = {"2": "RED", "3": "BLU"}
# Spawns closer than this are one spawn room.
SPAWN_ROOM = 384.0
# Entity spots stand on or just above their floor.
ENTITY_LIFT = 40.0
BRIEFCASE = "models/flag/briefcase.mdl"
# The briefcase's skins: red, blue, neutral.
BRIEFCASE_SKINS = {"2": 0, "3": 1}
NEUTRAL_SKIN = 2
DEFAULT_AMBIENT = "#808080"
DEFAULT_SUN = {"color": "#ffffff", "direction": [0.0, -1.0, 0.0]}


def by_class(entities, classname):
    return [e for e in entities if e.get("classname", "").lower() == classname]


def origin(entity):
    return list(parse_vector(entity.get("origin")))


def yaw(entity):
    return parse_vector(entity.get("angles"))[1]


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def spot(name, where, facing=None, lift=ENTITY_LIFT, ident=None):
    return {"id": ident or slug(name), "lift": lift, "name": name, "origin": where, "yaw": facing}


def _enabled(entity):
    return entity.get("startdisabled", "0").strip() != "1"


def _close(a, b, limit):
    return sum((a[k] - b[k]) ** 2 for k in range(3)) <= limit * limit


def spawn_spots(entities):
    """One spot per team: the spawn point with the most enabled spawn
    points of its team around it, which is the team's first spawn room."""
    out = []
    spawns = [e for e in by_class(entities, "info_player_teamspawn") if _enabled(e)]
    for team, label in TEAMS.items():
        mine = [e for e in spawns if e.get("teamnum") == team]
        if not mine:
            continue
        points = [origin(e) for e in mine]
        crowd = [sum(1 for other in points if _close(point, other, SPAWN_ROOM)) for point in points]
        best = crowd.index(max(crowd))
        out.append(spot(f"{label} spawn", points[best], yaw(mine[best])))
    return out


def flag_spots(entities):
    out = []
    for flag in by_class(entities, "item_teamflag"):
        label = TEAMS.get(flag.get("teamnum", "0"))
        out.append(spot(f"{label} intel" if label else "Intel", origin(flag)))
    return out


def flag_props(entities):
    """The intel briefcases, which SourceIO does not place: model, origin,
    angles and skin per item_teamflag."""
    return [
        {
            "angles": list(parse_vector(flag.get("angles"))),
            "model": flag.get("flag_model") or BRIEFCASE,
            "origin": origin(flag),
            "skin": BRIEFCASE_SKINS.get(flag.get("teamnum", "0"), NEUTRAL_SKIN),
        }
        for flag in by_class(entities, "item_teamflag")
    ]


def cart_spots(entities):
    """Where each payload cart starts: its watcher's start_node path_track."""
    tracks = {e.get("targetname"): e for e in by_class(entities, "path_track")}
    starts = [tracks.get(w.get("start_node")) for w in by_class(entities, "team_train_watcher")]
    starts = [s for s in starts if s is not None]
    names = ["Cart start"] if len(starts) == 1 else [f"Cart start {n}" for n in range(1, len(starts) + 1)]
    return [spot(name, origin(start)) for name, start in zip(names, starts)]


def _point_order(entities, points):
    """Rounds in play order (cpr_priority, high first), each a list of its
    points by point_index; points of no round make a last round."""
    by_name = {p.get("targetname"): p for p in points}
    rounds = sorted(
        by_class(entities, "team_control_point_round"),
        key=lambda r: -float(parse_vector(r.get("cpr_priority"), 1)[0]),
    )
    out, seen = [], set()
    for entry in rounds:
        members = [by_name[n] for n in entry.get("cpr_cp_names", "").split() if n in by_name and n not in seen]
        seen.update(p.get("targetname") for p in members)
        if members:
            out.append(members)
    rest = [p for p in points if p.get("targetname") not in seen]
    if rest:
        out.append(rest)
    return [sorted(members, key=lambda p: float(parse_vector(p.get("point_index"), 1)[0])) for members in out]


def _symmetric_point_spots(middle, points):
    """A neutral middle point and each team's points by distance from it:
    second, third, ..., last."""
    out = [spot("Middle point", origin(middle))]
    centre = origin(middle)
    ranks = {}
    for team, label in TEAMS.items():
        mine = [p for p in points if p.get("point_default_owner") == team]
        mine.sort(key=lambda p: sum((origin(p)[k] - centre[k]) ** 2 for k in range(3)))
        words = ["second", "third", "fourth", "fifth"]
        for n, point in enumerate(mine):
            word = "last" if n == len(mine) - 1 else words[min(n, len(words) - 1)]
            ranks.setdefault(n, []).append(spot(f"{label} {word}", origin(point)))
    for n in sorted(ranks):
        out += ranks[n]
    return out


def point_spots(entities):
    """Control points named the way players say them: "Control point" for
    King of the Hill, "Middle point" and "RED second" ... "RED last" for
    symmetric maps, "Point A" ... in attack order otherwise, with the stage
    in front when the map plays in stages."""
    points = by_class(entities, "team_control_point")
    if len(points) == 1:
        return [spot("Control point", origin(points[0]))]
    neutral = [p for p in points if p.get("point_default_owner", "0") == "0"]
    if len(neutral) == 1 and len(points) > 1:
        return _symmetric_point_spots(neutral[0], points)
    stages = _point_order(entities, points)
    out = []
    for stage, members in enumerate(stages, 1):
        for n, point in enumerate(members):
            letter = chr(ord("A") + n)
            name = f"Stage {stage} point {letter}" if len(stages) > 1 else f"Point {letter}"
            out.append(spot(name, origin(point)))
    return out


def spot_candidates(entities, hand=()):
    """Every spot worth trying, most important first: spawns, intel, the
    cart's start, control points, then the list's hand-picked ones. The
    first spots that fit (up to the cap) are kept."""
    found = spawn_spots(entities) + flag_spots(entities) + cart_spots(entities) + point_spots(entities)
    out, ids = [], set()
    picked = [spot(h["name"], h["origin"], h.get("yaw"), 0.0, h["id"]) for h in hand]
    for entry in found + picked:
        if entry["id"] not in ids:
            ids.add(entry["id"])
            out.append(entry)
    return out


def _hex(text):
    rgb = parse_vector(text, 3)
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(v))) for v in rgb)


def light(entities):
    """The stage's map light from the first light_environment: ambient
    colour, sun colour and the direction its light travels (GLB space)."""
    found = by_class(entities, "light_environment")
    if not found:
        return {"ambient": DEFAULT_AMBIENT, "sun": dict(DEFAULT_SUN)}
    env = found[0]
    angles = parse_vector(env.get("angles"))
    pitch = parse_vector(env.get("pitch"), 1)[0] if env.get("pitch") else angles[0]
    return {
        "ambient": _hex(env.get("_ambient")),
        "sun": {"color": _hex(env.get("_light")), "direction": gltf_direction(light_direction(pitch, angles[1]))},
    }


def sky_name(entities):
    world = by_class(entities, "worldspawn")
    return (world[0].get("skyname") or "").strip().lower() if world else ""


def sky_camera(entities):
    """Where the 3D skybox's camera is, or None."""
    found = by_class(entities, "sky_camera")
    return origin(found[0]) if found else None
