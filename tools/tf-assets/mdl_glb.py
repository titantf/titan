"""A TF2 model as the GLB the worn look viewer reads, in plain Python (no
Blender, runs in seconds on any PC):

  python -I mdl_glb.py --game <folder with models/ and materials/> \
      --out <folder> models/bots/headless_hatman.mdl [more .mdl ...]
  python -I mdl_glb.py --vpk <TF2>/tf/tf2_misc_dir.vpk --vpk <TF2>/tf/tf2_textures_dir.vpk ...

Writes <out>/<model path with "/" as "__">.glb, the layout of the class models
on the Play page (generator "titan mdl2glb spike", apps/web worn-look):

- Node 0 "source_root" scales inches to metres; the bones hang under it with
  their rest place exactly as the model stores it. One skin binds them.
- One mesh node per body group choice, named "<group>/<choice>", with extras
  {bodygroup, choice}; a primitive per material, extras {skinref}.
- One material per model texture in the model's order, extras {vmt, shader,
  kv, tex: {bump, warp, exponent}}, eye: true for eyes, dyed: true where the
  game tints it with $colortint_base; PNG textures, the longest side at most
  --size.
- Root extras: source, skins (the skin table: material numbers per family),
  bodygroups, attachments, warnings; skinGroups where a skin has bodygroups of
  its own: {skin number: {bodygroup: choice}}.

--centre puts the middle of the model on the origin, for a loose piece such as
a robot's head, which turns on the spot in the viewer.

--bone keeps only what hangs on one bone, such as the head of a player model.
--box keeps only what is inside a box, for a model without such a bone, and
--turn turns the model (degrees around x, y and z, z first).
--outline draws the edge of a model that is all black, as the game does.
--tinted puts the colour the game gives a hat without paint into its texture.
--skins gives more skins than the first their textures in a --web file, and
--without leaves out what has a material with one of these words in its name.

--web keeps only what the site's 3D stage draws, so a phone loads it fast: the
colour textures of the RED skin as WebP, and see-through only where the
material is (the game reads other alpha as a paint or shine mask). With the
`masks` of a Look it keeps those. With its `light` it keeps the textures of `tex`
too, and two more there: illum (where it glows) and env (the six faces of its
reflection in a row). Only the worn look viewer draws them, so only pets do.

pet_models.py uses `convert` with a Look: more skins, one choice of each body
group, a still frame of an animation, and other models on the same bones.

No animations: the viewer plays the class's own (as `!skins` does in game).
Game files are Valve's: the output is served to players, never committed.
"""

import argparse
import json
import os
import struct
import sys
from array import array
from dataclasses import dataclass

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import mdl_anim  # noqa: E402
import mdl_mesh  # noqa: E402
import mdl_outline  # noqa: E402
import mdl_turn  # noqa: E402
from mdl_material import Textures, material_of  # noqa: E402

GENERATOR = "titan mdl2glb spike"
INCH = 0.0254
FLOAT, UBYTE, USHORT, UINT = 5126, 5121, 5123, 5125
ARRAY_BUFFER, INDEX_BUFFER = 34962, 34963


def _skin_table(data):
    refs, families, index = struct.unpack_from("<3i", data, 220)
    return [
        list(struct.unpack_from(f"<{refs}h", data, index + f * refs * 2)) for f in range(families)
    ]


def _ibm(m):
    """A 3x4 row-by-row matrix as a glTF 4x4, column by column."""
    return [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1]


class _Glb:
    def __init__(self):
        self.bin = bytearray()
        self.gltf = {
            "asset": {"version": "2.0", "generator": GENERATOR},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [],
            "meshes": [],
            "materials": [],
            "textures": [],
            "images": [],
            "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
            "accessors": [],
            "bufferViews": [],
            "buffers": [],
        }

    def view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        view = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            view["target"] = target
        self.bin += data
        self.gltf["bufferViews"].append(view)
        return len(self.gltf["bufferViews"]) - 1

    def accessor(self, values, kind, width, component=FLOAT, target=ARRAY_BUFFER, bounds=False):
        flat = [x for v in values for x in v] if width > 1 else list(values)
        code = {FLOAT: "f", UBYTE: "B", USHORT: "H", UINT: "I"}[component]
        acc = {
            "bufferView": self.view(array(code, flat).tobytes(), target),
            "componentType": component,
            "count": len(values),
            "type": kind,
        }
        if bounds:
            acc["min"] = [min(v[k] for v in values) for k in range(width)]
            acc["max"] = [max(v[k] for v in values) for k in range(width)]
        self.gltf["accessors"].append(acc)
        return len(self.gltf["accessors"]) - 1

    def write(self):
        g = self.gltf
        g["buffers"] = [{"byteLength": len(self.bin)}]
        for key in ("textures", "images"):
            if not g[key]:
                del g[key]
        text = json.dumps(g, separators=(",", ":")).encode()
        text += b" " * (-len(text) % 4)
        data = bytes(self.bin) + b"\0" * (-len(self.bin) % 4)
        total = 12 + 8 + len(text) + 8 + len(data)
        return b"".join(
            [
                struct.pack("<4sII", b"glTF", 2, total),
                struct.pack("<I4s", len(text), b"JSON"),
                text,
                struct.pack("<I4s", len(data), b"BIN\0"),
                data,
            ]
        )


def _centre(gltf):
    """The middle of every vertex of the model, in the model's inches."""
    bounds = [
        gltf["accessors"][primitive["attributes"]["POSITION"]]
        for mesh in gltf["meshes"]
        for primitive in mesh["primitives"]
    ]
    return [
        (min(b["min"][axis] for b in bounds) + max(b["max"][axis] for b in bounds)) / 2
        for axis in range(3)
    ]


def _outward(indices):
    """The triangles the glTF way round: the game lists a face clockwise, glTF
    counter-clockwise, and a viewer hides the faces that are the wrong way."""
    return [indices[at + corner] for at in range(0, len(indices), 3) for corner in (0, 2, 1)]


@dataclass(frozen=True)
class Look:
    """How a model stands in its file, when not as the game stores it."""

    # The numbers of the skins that get textures, besides the first one.
    skins: tuple = ()
    # The bodygroups that are on with a skin: (skin number, names).
    skin_groups: tuple = ()
    # Degrees around x, y and z (z first) that stand the model up. None: as it is.
    turn: tuple | None = None
    # The bodygroup number: only these choices, always shown. None: all of them.
    body: int | None = None
    # Only the triangles on this bone and those under it. None: all of them.
    bone: str | None = None
    # Only what is inside this box: its low and its high corner. None: all of it.
    box: tuple | None = None
    # A glowing outline around it: its colour and its width in inches. None: none.
    outline: tuple | None = None
    # The colour textures have the tint of the game in them, for a picture.
    tinted: bool = False
    # The sequence whose first frame the bones stand in. None: at rest.
    sequence: str | None = None
    # Other models that hang on the bones of the same name: (path, sequence).
    parts: tuple = ()
    # How big, and what turns the game's axes (x ahead, z up) to the viewer's.
    scale: float = 1
    rotation: tuple | None = None
    # The colour textures keep the alpha that the viewer reads as a mask.
    masks: bool = False
    # A web file keeps the textures that shape the light, for the worn look viewer.
    light: bool = False
    # No triangles of the materials with one of these in their name.
    without: tuple = ()


def _drawn_materials(model, table, skins):
    """The numbers of the materials the model's triangles use in the first skin and in `skins`."""
    used = {
        part.material for _, choices in model.bodygroups for choice in choices for part in choice.parts
    }
    return {row[ref] for number, row in enumerate(table) if number in (0, *skins) for ref in used}


def _parts_of(model, table, number):
    """The parts of the model that show a material in its first skin."""
    return [
        part
        for _, choices in model.bodygroups
        for choice in choices
        for part in choice.parts
        if (table[0][part.material] if table else part.material) == number
    ]


def _chosen(bodygroups, body):
    """The body groups with only the choice that a bodygroup number shows."""
    out, base = [], 1
    for group, choices in bodygroups:
        out.append((group, [choices[body // base % len(choices)]] if choices else []))
        base *= max(1, len(choices))
    return out


def _leave_out(bodygroups, names, without):
    """Takes the parts away whose material has a word of `without` in its name."""
    for _, choices in bodygroups:
        for choice in choices:
            choice.parts = [
                part for part in choice.parts if not any(word in names[part.material].lower() for word in without)
            ]


def _find_sequence(read, model_path, data, name):
    """(model data, ani, animation number) of a sequence, in the model or in
    the animation models it includes."""
    for path in [model_path, *(include.replace("\\", "/").lower() for include in mdl.includes(data))]:
        found = data if path == model_path else read(path)
        for sequence in mdl.sequences(found) if found else ():
            if sequence["name"].lower() == name.lower() and sequence["anim"]:
                number = mdl_anim.animation_index(found)[sequence["anim"]]
                return found, read(path[: -len(".mdl")] + ".ani"), number
    raise ValueError(f"{model_path} has no sequence {name}")


def _pose(read, model_path, data, name):
    """{bone name: (quat, pos)} of the first frame of a sequence."""
    found, ani, number = _find_sequence(read, model_path, data, name)
    names = mdl_anim.bones(found)
    decoded = mdl_anim.frame_pose(found, ani, number)
    return {bone.name: pose for bone, pose in zip(names, mdl_anim.local_pose(names, decoded))}


def _add_bones(glb, model, pose, known):
    """The model's bones as nodes and as a skin; the node numbers by bone name.
    `known`: those of the model whose bones this one hangs on."""
    g = glb.gltf
    joints = []
    for bone in model.bones:
        if bone.name in known:
            joints.append(known[bone.name])
            continue
        quat, pos = pose.get(bone.name, (bone.quat, bone.pos))
        g["nodes"].append({"name": bone.name, "translation": list(pos), "rotation": list(quat)})
        joints.append(len(g["nodes"]) - 1)
    for bone, node in zip(model.bones, joints):
        if bone.name not in known:
            parent = g["nodes"][0 if bone.parent < 0 else joints[bone.parent]]
            parent.setdefault("children", []).append(node)
    ibm = [_ibm(bone.pose_to_bone) for bone in model.bones]
    g.setdefault("skins", []).append(
        {
            "joints": joints,
            "inverseBindMatrices": glb.accessor(ibm, "MAT4", 16, target=None),
            "skeleton": 0,
        }
    )
    return {bone.name: node for bone, node in zip(model.bones, joints)}


def _primitive(glb, part, first):
    """The triangles of one material; `first`: the number of the model's first."""
    attributes = {
        "POSITION": glb.accessor(part.positions, "VEC3", 3, bounds=True),
        "NORMAL": glb.accessor(part.normals, "VEC3", 3),
        "TEXCOORD_0": glb.accessor(part.uvs, "VEC2", 2),
        "JOINTS_0": glb.accessor(part.joints, "VEC4", 4, UBYTE),
        "WEIGHTS_0": glb.accessor(part.weights, "VEC4", 4),
    }
    wide = UINT if len(part.positions) > 65535 else USHORT
    return {
        "attributes": attributes,
        "indices": glb.accessor(_outward(part.indices), "SCALAR", 1, wide, INDEX_BUFFER),
        "material": first + part.material,
        "extras": {"skinref": first + part.material},
    }


def _add_meshes(glb, bodygroups, first, only):
    """A mesh node per body group choice; `only`: they are the shown ones."""
    g = glb.gltf
    for group, choices in bodygroups:
        for number, choice in enumerate(choices):
            if not choice.parts:
                continue
            name = f"{group}/{number}"
            primitives = [_primitive(glb, part, first) for part in choice.parts]
            g["meshes"].append({"name": name, "primitives": primitives})
            node = {"name": name, "mesh": len(g["meshes"]) - 1, "skin": len(g["skins"]) - 1}
            if not only:
                node["extras"] = {"bodygroup": group, "choice": number}
            g["nodes"].append(node)
            g["scenes"][0]["nodes"].append(len(g["nodes"]) - 1)


def _files(read, model_path):
    """The model's .mdl, .vvd and .dx90.vtx."""
    base = model_path[: -len(".mdl")]
    out = []
    for path in (model_path, base + ".vvd", base + ".dx90.vtx"):
        out.append(read(path))
        if out[-1] is None:
            raise FileNotFoundError(path)
    return out


def _skin_groups(skin_groups, groups, warnings):
    """{skin number: {name of the bodygroup in the model: 1}}."""
    known = {group["name"].lower(): group["name"] for group in groups}
    wanted = {name for _, names in skin_groups for name in names}
    warnings += [f"no bodygroup {name}" for name in sorted(wanted - known.keys())]
    return {str(skin): {known[name]: 1 for name in names if name in known} for skin, names in skin_groups}


def _join_skins(table, added):
    """The skin table with the material numbers of one more model behind it. Of
    the two, the one with fewer skins shows its first, as the game does."""
    if not table:
        return added
    first = len(table[0])
    skins = max(len(table), len(added))
    before = table + table[:1] * (skins - len(table))
    behind = (added or [[]]) + added[:1] * (skins - len(added))
    return [left + [first + number for number in right] for left, right in zip(before, behind)]


def convert(read, model_path, size=1024, centre=False, web=False, look=Look()):
    """The GLB of the model at game path `model_path` ("models/...mdl").
    `read(game_path)` answers a game file's bytes or None."""
    glb = _Glb()
    g = glb.gltf
    warnings = []
    textures = Textures(glb, read, size, warnings, web)
    root = {"name": "source_root", "scale": [INCH * look.scale] * 3, "children": []}
    if look.rotation:
        root["rotation"] = list(look.rotation)
    if look.turn:
        root["rotation"] = mdl_turn.turned(look.turn)
    g["nodes"].append(root)

    table, groups, attachments, known = [], [], [], {}
    for path, sequence in ((model_path, look.sequence), *look.parts):
        data, vvd, vtx = _files(read, path)
        model = mdl_mesh.read(data, vvd, vtx)
        if look.body is not None:
            model.bodygroups = _chosen(model.bodygroups, look.body if path == model_path else 0)
        if look.bone:
            mdl_mesh.keep_bone(model, look.bone)
        if look.box:
            mdl_mesh.keep_box(model, look.box)
        nodes = _add_bones(glb, model, _pose(read, path, data, sequence) if sequence else {}, known)
        # As in the game, a part hangs on the model alone: the two tracks of a
        # tank have links of the same names, each its own.
        known = known or nodes
        names, folders = mdl.materials(data)
        _leave_out(model.bodygroups, names, look.without)
        skins = _skin_table(data)
        drawn = _drawn_materials(model, skins, look.skins) if web else range(len(names))
        first = len(g["materials"])
        g["materials"] += [
            material_of(
                name,
                folders,
                read,
                textures,
                warnings,
                number in drawn,
                look.masks,
                look.light,
                _parts_of(model, skins, number),
                look.tinted,
            )
            for number, name in enumerate(names)
        ]
        if look.outline:
            # Seen through a cut, such as a neck, the inside is black, not the shell.
            for material in g["materials"][first:]:
                material["doubleSided"] = True
            mdl_outline.add(g, textures, model.bodygroups, *look.outline, material=len(names))
            skins = [[*row, len(names)] for row in skins]
        _add_meshes(glb, model.bodygroups, first, look.body is not None)
        table = _join_skins(table, skins)
        groups += [
            {"name": group, "choices": [c.name if c.parts else "" for c in choices]}
            for group, choices in model.bodygroups
        ]
        attachments += model.attachments

    if centre:
        middle = [part * INCH * look.scale for part in _centre(g)]
        root["translation"] = [-part for part in mdl_turn.rotated(root.get("rotation"), middle)]
    g["extras"] = {
        "source": model_path[len("models/") :] if model_path.startswith("models/") else model_path,
        "skins": table,
        "bodygroups": groups,
        "attachments": attachments,
        "warnings": warnings,
    }
    if look.skin_groups:
        g["extras"]["skinGroups"] = _skin_groups(look.skin_groups, groups, warnings)
    return glb.write(), warnings


def _reader(game, vpks):
    if vpks:
        from vpk import Vpk

        pack = Vpk(vpks)

        def read(path):
            try:
                return pack.read(path.lower())
            except (KeyError, FileNotFoundError, OSError):
                return None

        return read

    def read(path):
        full = os.path.join(game, *path.split("/"))
        if not os.path.isfile(full):
            return None
        with open(full, "rb") as handle:
            return handle.read()

    return read


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("models", nargs="+", help='game paths such as "models/bots/headless_hatman.mdl"')
    parser.add_argument("--game", help="folder holding the game's models/ and materials/")
    parser.add_argument("--vpk", action="append", default=[], help="a *_dir.vpk to read from")
    parser.add_argument("--out", required=True)
    parser.add_argument("--size", type=int, default=1024, help="longest texture side")
    parser.add_argument("--centre", action="store_true", help="the middle of the model on the origin")
    parser.add_argument("--web", action="store_true", help="only what the site's 3D stage draws, as WebP")
    parser.add_argument("--bone", help="only what hangs on this bone, such as bip_head")
    parser.add_argument("--box", type=float, nargs=6, help="only what is inside: its low and its high corner")
    parser.add_argument("--turn", type=float, nargs=3, help="degrees around x, y and z, z first")
    parser.add_argument("--outline", help="a glowing outline of this colour, such as #ff0000")
    parser.add_argument("--outline-width", type=float, default=0.3, help="how wide, in inches")
    parser.add_argument("--skins", type=int, nargs="+", default=[], help="skins that get textures too")
    parser.add_argument("--tinted", action="store_true", help="the tint of the game in the textures")
    parser.add_argument("--without", nargs="+", default=[], help="words of materials to leave out")
    args = parser.parse_args(argv)
    if not (args.game or args.vpk):
        parser.error("--game or --vpk")
    read = _reader(args.game, args.vpk)
    os.makedirs(args.out, exist_ok=True)
    look = Look(
        skins=tuple(args.skins),
        bone=args.bone,
        box=tuple(args.box) if args.box else None,
        turn=tuple(args.turn) if args.turn else None,
        outline=(args.outline, args.outline_width) if args.outline else None,
        tinted=args.tinted,
        without=tuple(args.without),
    )
    for path in args.models:
        glb, warnings = convert(read, path, args.size, args.centre, args.web, look)
        name = path[: -len(".mdl")].replace("/", "__") + ".glb"
        with open(os.path.join(args.out, name), "wb") as handle:
            handle.write(glb)
        print(f"{name}: {len(glb) // 1024} KB" + "".join(f"\n  {w}" for w in warnings))


if __name__ == "__main__":
    main()
