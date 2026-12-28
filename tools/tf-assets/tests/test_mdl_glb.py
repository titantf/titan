"""mdl_mesh.py and mdl_glb.py on a tiny model written here byte by byte (game
files are Valve's and stay out of the repo): two bones, one material with
two skin families, one body group with a triangle and an empty choice, one
attachment."""

import io
import json
import struct
import unittest
from unittest import mock

from PIL import Image

import mdl_glb
import mdl_material
import mdl_mesh
import mdl_outline
import mdl_turn

HEADER = 408


class Blob:
    """A byte buffer with blocks appended at 4-byte steps."""

    def __init__(self, size):
        self.data = bytearray(size)

    def add(self, raw):
        while len(self.data) % 4:
            self.data.append(0)
        at = len(self.data)
        self.data += raw
        return at

    def put(self, fmt, at, *values):
        struct.pack_into(fmt, self.data, at, *values)


def make_mdl():
    m = Blob(HEADER)
    m.data[0:4] = b"IDST"
    m.put("<i", 4, 48)
    # Bones: root at the origin, child 10 up; poseToBone is the inverse rest.
    bones = m.add(bytes(216 * 2))
    for i, (name, parent, pos) in enumerate([("bip_pelvis", -1, (0, 0, 0)), ("bip_head", 0, (0, 10, 0))]):
        base = bones + i * 216
        text = m.add(name.encode() + b"\0")
        m.put("<i", base, text - base)
        m.put("<i", base + 4, parent)
        m.put("<3f", base + 32, *pos)
        m.put("<4f", base + 44, 0, 0, 0, 1)
        m.put("<12f", base + 96, 1, 0, 0, 0, 0, 1, 0, -sum(p[1] for p in [pos]), 0, 0, 1, 0)
    m.put("<2i", 156, 2, bones)
    # One material, looked for in one folder.
    texture = m.add(bytes(64))
    m.put("<i", texture, m.add(b"body\0") - texture)
    folder_name = m.add(b"models/test/\0")
    folders = m.add(struct.pack("<i", folder_name))
    m.put("<4i", 204, 1, texture, 1, folders)
    # Skin families: both use material 0.
    skins = m.add(struct.pack("<2h", 0, 0))
    m.put("<3i", 220, 1, 2, skins)
    # Body group "body": choice 0 a triangle, choice 1 empty.
    part = m.add(bytes(16))
    models = m.add(bytes(148 * 2))
    mesh = m.add(bytes(116))
    m.put("<i", part, m.add(b"body\0") - part)
    m.put("<3i", part + 4, 2, 1, models - part)
    m.data[models : models + 9] = b"tri.dmx\0\0"
    m.put("<4i", models + 72, 1, mesh - models, 3, 0)
    m.data[models + 148 : models + 148 + 6] = b"blank\0"
    m.put("<4i", mesh, 0, models - mesh, 3, 0)
    m.put("<2i", 232, 1, part)
    # Attachment "eyes" on the head.
    attachment = m.add(bytes(92))
    m.put("<i", attachment, m.add(b"eyes\0") - attachment)
    m.put("<i", attachment + 8, 1)
    m.put("<12f", attachment + 12, 1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3)
    m.put("<2i", 240, 1, attachment)
    return bytes(m.data)


def make_vvd():
    v = Blob(64)
    v.data[0:4] = b"IDSV"
    v.put("<i", 12, 1)
    v.put("<i", 16, 3)
    v.put("<i", 56, 64)
    for pos, bone in [((0, 0, 0), 0), ((4, 0, 0), 0), ((0, 12, 0), 1)]:
        v.add(struct.pack("<3f3BB3f3f2f", 1, 0, 0, bone, 0, 0, 1, *pos, 0, 0, 1, 0.5, 0.25))
    return bytes(v.data)


def make_vtx():
    t = Blob(36)
    t.put("<i", 0, 7)
    body = t.add(bytes(8))
    model = t.add(bytes(8))
    lod = t.add(bytes(12))
    mesh = t.add(bytes(9))
    group = len(t.data)
    t.data += bytes(25)
    verts = len(t.data)
    for i in range(3):
        t.data += struct.pack("<3BBH3b", 0, 0, 0, 1, i, 0, 0, 0)
    indices = len(t.data)
    t.data += struct.pack("<3H", 0, 1, 2)
    strip = len(t.data)
    t.data += struct.pack("<4ihB2i", 3, 0, 3, 0, 1, 0x01, 0, 0)
    t.put("<2i", 28, 1, body)
    t.put("<2i", body, 1, model - body)
    t.put("<2i", model, 1, lod - model)
    t.put("<2i", lod, 1, mesh - lod)
    t.put("<2i", mesh, 1, group - mesh)
    t.put("<6i", group, 3, verts - group, 3, indices - group, 1, strip - group)
    return bytes(t.data)


VMT = b'"VertexLitGeneric"\n{\n "$basetexture" "models/test/body"\n "$phong" "1"\n}\n'


def files():
    return {
        "models/test.mdl": make_mdl(),
        "models/test.vvd": make_vvd(),
        "models/test.dx90.vtx": make_vtx(),
        "materials/models/test/body.vmt": VMT,
    }


def parse(glb):
    length = struct.unpack_from("<I", glb, 12)[0]
    return json.loads(glb[20 : 20 + length]), glb[20 + length + 8 :]


class MdlMeshTest(unittest.TestCase):
    def test_reads_bones_groups_and_triangles(self):
        f = files()
        model = mdl_mesh.read(f["models/test.mdl"], f["models/test.vvd"], f["models/test.dx90.vtx"])
        self.assertEqual([b.name for b in model.bones], ["bip_pelvis", "bip_head"])
        self.assertEqual(model.bones[1].parent, 0)
        (name, choices), = model.bodygroups
        self.assertEqual(name, "body")
        self.assertEqual([c.name for c in choices], ["tri.dmx", "blank"])
        self.assertEqual(choices[1].parts, [])
        part, = choices[0].parts
        self.assertEqual(part.positions, [(0, 0, 0), (4, 0, 0), (0, 12, 0)])
        self.assertEqual(part.indices, [0, 1, 2])
        self.assertEqual(part.joints[2], (1, 0, 0, 0))
        self.assertEqual(part.weights[2], (1.0, 0.0, 0.0, 0.0))
        self.assertEqual(model.attachments[0]["bone"], "bip_head")


class MdlGlbTest(unittest.TestCase):
    def setUp(self):
        f = files()
        self.glb, self.warnings = mdl_glb.convert(f.get, "models/test.mdl")
        self.gltf, self.bin = parse(self.glb)

    def test_layout_of_the_class_models(self):
        g = self.gltf
        self.assertEqual(g["asset"]["generator"], "titan mdl2glb spike")
        self.assertEqual(g["nodes"][0]["name"], "source_root")
        self.assertEqual(g["nodes"][0]["scale"], [0.0254] * 3)
        self.assertEqual(g["nodes"][0]["children"], [1])
        self.assertEqual(g["nodes"][1]["children"], [2])
        self.assertEqual(g["nodes"][2]["translation"], [0, 10, 0])
        mesh_node = g["nodes"][3]
        self.assertEqual(mesh_node["name"], "body/0")
        self.assertEqual(mesh_node["extras"], {"bodygroup": "body", "choice": 0})
        self.assertEqual(g["scenes"][0]["nodes"], [0, 3])
        self.assertEqual(g["skins"][0]["joints"], [1, 2])

    def test_centre_puts_the_middle_on_the_origin(self):
        self.assertNotIn("translation", self.gltf["nodes"][0])
        glb, _ = mdl_glb.convert(files().get, "models/test.mdl", centre=True)
        root = parse(glb)[0]["nodes"][0]
        for found, middle in zip(root["translation"], (2, 6, 0)):
            self.assertAlmostEqual(found, -middle * 0.0254)

    def test_faces_are_turned_the_gltf_way(self):
        self.assertEqual(mdl_glb._outward([0, 1, 2, 3, 4, 5]), [0, 2, 1, 3, 5, 4])

    def test_bind_matrices_are_the_inverse_rest(self):
        acc = self.gltf["accessors"][self.gltf["skins"][0]["inverseBindMatrices"]]
        view = self.gltf["bufferViews"][acc["bufferView"]]
        head = struct.unpack_from("<16f", self.bin, view["byteOffset"] + 64)
        self.assertEqual(head[12:16], (0, -10, 0, 1))

    def test_glass_is_seen_through(self):
        read = {"materials/models/glass.vmt": VMT.replace(b"$phong", b"$additive")}.get
        glass = mdl_material.material_of("glass", ["models"], read, mdl_material.Textures(None, read, 64, []), [])
        self.assertEqual(glass["alphaMode"], "BLEND")
        self.assertEqual(glass["pbrMetallicRoughness"]["baseColorFactor"][3], mdl_material.GLASS_OPACITY)
        solid, = self.gltf["materials"]
        self.assertNotIn("baseColorFactor", solid["pbrMetallicRoughness"])

    def test_web_keeps_colour_as_webp_and_alpha_only_where_seen_through(self):
        image = Image.new("RGBA", (4, 4), (200, 40, 40, 90))
        for see_through, mode in ((False, "RGB"), (True, "RGBA")):
            glb = mdl_glb._Glb()
            glb.gltf.update(images=[], textures=[])
            textures = mdl_material.Textures(glb, {}.get, 64, [], web=True)
            mime, data, named = textures._source(image, see_through)
            self.assertEqual(mime, "image/webp")
            self.assertEqual(Image.open(io.BytesIO(data)).mode, mode)
            self.assertEqual(named(3), {"extensions": {"EXT_texture_webp": {"source": 3}}})

    def test_a_smaller_texture_keeps_the_colour_under_its_mask(self):
        small = mdl_material.at_most(Image.new("RGBA", (8, 4), (200, 40, 90, 0)), 4)
        self.assertEqual((small.size, small.getpixel((1, 1))), ((4, 2), (200, 40, 90, 0)))
        self.assertIs(mdl_material.at_most(small, 4), small)

    def test_web_gives_unused_materials_no_texture(self):
        read = {"materials/models/body.vmt": VMT}.get
        warnings = []
        textures = mdl_material.Textures(None, read, 64, warnings, web=True)
        mdl_material.material_of("body", ["models"], read, textures, [], drawn=False)
        self.assertEqual(warnings, [])
        mdl_material.material_of("body", ["models"], read, textures, [])
        self.assertEqual(warnings, ["missing texture models/test/body"])

    def test_only_a_web_file_for_the_worn_look_keeps_what_shapes_the_light(self):
        class Named:
            """Gives each texture its own name as its number."""

            web = True

            def get(self, name, *_, **__):
                return name

        def tex(params, light=True):
            vmt = VMT.replace(b' "$phong" "1"\n', params)
            read = {"materials/models/body.vmt": vmt}.get
            return mdl_material.material_of("body", ["models"], read, Named(), [], masks=True, light=light)["extras"]

        shiny = b' "$phong" "1"\n "$bumpmap" "n"\n "$phongexponenttexture" "e"\n "$envmap" "c"\n'
        self.assertEqual(tex(shiny)["tex"], {"bump": "n", "exponent": "e"})
        self.assertEqual(tex(shiny, light=False)["tex"], {})  # as a hat has it
        # Without highlights only its reflection lights it; the map's is no texture.
        self.assertEqual(tex(b' "$envmap" "c"\n')["tex"], {"env": "c"})
        self.assertEqual(tex(b' "$envmap" "env_cubemap"\n')["tex"], {})
        glow = b' "$selfillum" "1"\n "$selfillummask" "i"\n'
        self.assertEqual(tex(glow)["tex"], {"illum": "i"})
        self.assertNotIn("dyed", tex(glow))
        self.assertTrue(tex(b' "Proxies" { "ItemTintColor" { "resultVar" "$color2" } }\n')["dyed"])

    def test_a_look_leaves_materials_out(self):
        for without, meshes in ((("beam",), ["body/0"]), (("body",), [])):
            look = mdl_glb.Look(body=0, without=without)
            glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=look)
            self.assertEqual([mesh["name"] for mesh in parse(glb)[0]["meshes"]], meshes)

    def test_a_look_keeps_what_hangs_on_a_bone(self):
        # The triangle has two corners on the pelvis and one, 12 up, on the head
        # under it: of the head, only the top half of it is left.
        for bone, spots in (
            ("bip_pelvis", [[0, 0, 0], [4, 0, 0], [0, 12, 0]]),
            ("bip_head", [[2, 6, 0], [0, 12, 0], [0, 6, 0]]),
        ):
            glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=mdl_glb.Look(bone=bone))
            gltf, data = parse(glb)
            at = gltf["accessors"][gltf["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
            start = gltf["bufferViews"][at["bufferView"]]["byteOffset"]
            found = [list(struct.unpack_from("<3f", data, start + spot * 12)) for spot in range(at["count"])]
            self.assertCountEqual(found, spots)
        with self.assertRaises(ValueError):
            mdl_glb.convert(files().get, "models/test.mdl", look=mdl_glb.Look(bone="bip_tail"))

    def _primitive(self, look, number=0, centre=False):
        glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=look, centre=centre)
        gltf, data = parse(glb)
        at = gltf["accessors"][gltf["meshes"][0]["primitives"][number]["attributes"]["POSITION"]]
        start = gltf["bufferViews"][at["bufferView"]]["byteOffset"]
        return gltf, [list(struct.unpack_from("<3f", data, start + spot * 12)) for spot in range(at["count"])]

    def test_a_look_keeps_what_is_inside_a_box(self):
        _, spots = self._primitive(mdl_glb.Look(box=(-1, 6, -1, 5, 13, 1)))
        self.assertCountEqual(spots, [[2, 6, 0], [0, 12, 0], [0, 6, 0]])

    def test_a_turned_model_keeps_its_middle_on_the_origin(self):
        gltf, _ = self._primitive(mdl_glb.Look(turn=(-90, 0, 0)), centre=True)
        root, half = gltf["nodes"][0], 0.5**0.5
        for found, right in zip(root["rotation"], (-half, 0, 0, half)):
            self.assertAlmostEqual(found, right)
        for found, right in zip(root["translation"], (-2, 0, 6)):  # its middle is at 2, 6, 0
            self.assertAlmostEqual(found, right * 0.0254)

    def test_a_turn_goes_around_z_first(self):
        # A quarter around z takes x to y; one around x then takes y to z.
        spot = mdl_turn.rotated(mdl_turn.turned((90, 0, 90)), (1, 0, 0))
        for found, right in zip(spot, (0, 0, 1)):
            self.assertAlmostEqual(found, right)

    def test_an_outline_is_a_glowing_shell_inside_out(self):
        look = mdl_glb.Look(outline=("#ff0000", 0.5))
        gltf, spots = self._primitive(look, 1)
        self.assertCountEqual(spots, [[0, 0, 0.5], [4, 0, 0.5], [0, 12, 0.5]])
        body, shell = gltf["materials"]
        self.assertTrue(body["doubleSided"])
        self.assertNotIn("doubleSided", shell)
        self.assertEqual((shell["name"], shell["emissiveFactor"]), ("outline", [1, 0, 0]))
        self.assertEqual(gltf["extras"]["skins"], [[0, 1], [0, 1]])
        model = mdl_mesh.Part(0, [], [], [], [], [], [0, 1, 2])
        self.assertEqual(mdl_outline._shell(model, {}, 1, 0.5).indices, [0, 2, 1])

    def test_a_tint_goes_into_the_texture_where_the_mask_is(self):
        image = Image.new("RGBA", (2, 1), (255, 255, 255, 255))
        image.putpixel((1, 0), (255, 255, 255, 0))
        masked = mdl_material.as_tinted(image, "#a52d2d", True)
        self.assertEqual([masked.getpixel((x, 0))[:3] for x in (0, 1)], [(165, 45, 45), (255, 255, 255)])
        whole = mdl_material.as_tinted(image, "#a52d2d", False)
        self.assertEqual(whole.getpixel((1, 0)), (165, 45, 45, 0))
        dyed = VMT.replace(b"$phong", b"$color2").replace(b'"1"', b'"{165 45 45}"')
        read = {"materials/models/body.vmt": dyed}.get
        textures = mdl_material.Textures(None, read, 64, [])
        kept = mdl_material.material_of("body", ["models"], read, textures, [], tinted=True)["extras"]["kv"]
        self.assertNotIn("$color2", kept)

    def test_a_look_shows_one_choice_of_each_group(self):
        for body, meshes in ((0, ["body/0"]), (1, [])):
            glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=mdl_glb.Look(body=body))
            gltf = parse(glb)[0]
            self.assertEqual([mesh["name"] for mesh in gltf["meshes"]], meshes)
            self.assertFalse([node for node in gltf["nodes"] if "extras" in node])

    def test_a_look_poses_scales_and_turns(self):
        turn, pose = (0, 0, 1, 0), {"bip_head": ((1, 0, 0, 0), (0, 7, 1))}
        look = mdl_glb.Look(rotation=turn, scale=2, sequence="idle")
        with mock.patch.object(mdl_glb, "_pose", return_value=pose):
            glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=look)
        root, pelvis, head = parse(glb)[0]["nodes"][:3]
        self.assertEqual(root["scale"], [0.0508] * 3)
        self.assertEqual(root["rotation"], [0, 0, 1, 0])
        self.assertEqual(pelvis["translation"], [0, 0, 0])
        self.assertEqual(head["translation"], [0, 7, 1])
        self.assertEqual(head["rotation"], [1, 0, 0, 0])

    def test_a_part_hangs_on_the_bones_of_the_model(self):
        look = mdl_glb.Look(body=0, parts=(("models/test.mdl", None),))
        glb, _ = mdl_glb.convert(files().get, "models/test.mdl", look=look)
        gltf = parse(glb)[0]
        self.assertEqual([skin["joints"] for skin in gltf["skins"]], [[1, 2], [1, 2]])
        self.assertEqual([node["skin"] for node in gltf["nodes"] if "mesh" in node], [0, 1])
        self.assertEqual(gltf["extras"]["skins"], [[0, 1], [0, 1]])
        self.assertEqual(gltf["meshes"][1]["primitives"][0]["extras"], {"skinref": 1})

    def test_two_parts_with_bones_of_the_same_name_keep_their_own(self):
        model, part = files(), files()
        read = {
            **{path: raw.replace(b"bip_head", b"tank_top") for path, raw in model.items()},
            **{path.replace("test.", "part."): raw for path, raw in part.items()},
        }
        look = mdl_glb.Look(body=0, parts=(("models/part.mdl", None), ("models/part.mdl", None)))
        glb, _ = mdl_glb.convert(read.get, "models/test.mdl", look=look)
        gltf = parse(glb)[0]
        model, left, right = [skin["joints"] for skin in gltf["skins"]]
        names = [[gltf["nodes"][node]["name"] for node in part] for part in (left, right)]
        self.assertEqual(names, [["bip_pelvis", "bip_head"]] * 2)
        self.assertEqual((left[0], right[0]), (model[0], model[0]))
        self.assertNotEqual(left[1], right[1])
        self.assertTrue({left[1], right[1]} <= set(gltf["nodes"][model[0]]["children"]))

    def test_a_part_with_fewer_skins_keeps_its_first(self):
        self.assertEqual(mdl_glb._join_skins([[0, 1], [2, 1]], [[0]]), [[0, 1, 2], [2, 1, 2]])
        self.assertEqual(mdl_glb._join_skins([[0]], [[0], [1]]), [[0, 1], [0, 2]])

    def test_the_materials_of_more_skins_get_textures(self):
        f = files()
        model = mdl_mesh.read(f["models/test.mdl"], f["models/test.vvd"], f["models/test.dx90.vtx"])
        table = [[0], [3], [5]]
        self.assertEqual(mdl_glb._drawn_materials(model, table, ()), {0})
        self.assertEqual(mdl_glb._drawn_materials(model, table, (0, 1)), {0, 3})
        self.assertEqual(mdl_glb._drawn_materials(model, table, (0, 2)), {0, 5})

    def test_a_skin_can_have_bodygroups_of_its_own(self):
        look = mdl_glb.Look(skin_groups=((1, ("body", "star")),))
        glb, warnings = mdl_glb.convert(files().get, "models/test.mdl", look=look)
        gltf = parse(glb)[0]
        self.assertEqual(gltf["extras"]["skinGroups"], {"1": {"body": 1}})
        self.assertIn("no bodygroup star", warnings)
        self.assertEqual([n["extras"] for n in gltf["nodes"] if "mesh" in n], [{"bodygroup": "body", "choice": 0}])

    def test_what_glows_is_seen_as_far_as_it_is_bright(self):
        image = Image.new("RGBA", (2, 1), (51, 0, 0, 9))
        image.putpixel((1, 0), (0, 0, 0, 255))
        light = mdl_material.as_light(image)
        self.assertEqual([light.getpixel((x, 0)) for x in (0, 1)], [(255, 0, 0, 51), (0, 0, 0, 0)])

    def test_material_and_extras(self):
        mat, = self.gltf["materials"]
        self.assertEqual(mat["name"], "models/test/body")
        self.assertEqual(mat["extras"]["shader"], "vertexlitgeneric")
        self.assertEqual(mat["extras"]["kv"]["$phong"], "1")
        self.assertEqual(self.warnings, ["missing texture models/test/body"])
        extras = self.gltf["extras"]
        self.assertEqual(extras["source"], "test.mdl")
        self.assertEqual(extras["skins"], [[0], [0]])
        self.assertEqual(extras["bodygroups"], [{"name": "body", "choices": ["tri.dmx", ""]}])
        self.assertEqual(extras["attachments"][0]["name"], "eyes")
        prim = self.gltf["meshes"][0]["primitives"][0]
        self.assertEqual(prim["extras"], {"skinref": 0})
        self.assertEqual(self.gltf["accessors"][prim["attributes"]["POSITION"]]["max"], [4, 12, 0])


if __name__ == "__main__":
    unittest.main()
