#!/usr/bin/env python3
"""nav_link.py on a small mesh: a room, a belt 272 units under its edge, and a floor far below.

    python3 game/tests/nav-mesh/nav_link_test.py
"""
import contextlib, io, os, struct, tempfile, unittest

import nav_link as nl

ROOM, EDGE, BELT, PIT = 2, 93, 278, 300
DOWN = ((825, 187, 264), (825, 237, -8))


def area(number, x0, y0, x1, y1, z, links=((), (), (), ())):
    body = struct.pack("<Ii8f", number, 0, x0, y0, z, x1, y1, z, z, z)
    for side in links:
        body += struct.pack(f"<I{len(side)}I", len(side), *side)
    body += struct.pack("<B", 1) + bytes(17)  # a hiding spot
    body += struct.pack("<I", 1) + bytes(10) + struct.pack("<B", 2) + bytes(10)  # an encounter path with two spots
    body += bytes(2) + struct.pack("<III", 1, 7, 0)  # place, a ladder up, none down
    body += bytes(24) + struct.pack("<I", 1) + bytes(5)  # times and light, one area in view
    return body + struct.pack("<II", 0, number)  # inherits no view, TF2's flags


def mesh(edge_links=((ROOM,), (), (), ()), version=16):
    areas = [area(ROOM, 600, -100, 875, 175, 264, ((), (), (EDGE,), ())), area(EDGE, 650, 175, 875, 200, 264, edge_links),
             area(BELT, 800, 225, 850, 250, -8), area(PIT, 800, 225, 850, 250, -900)]
    head = struct.pack("<IIIIB", nl.NAV_MAGIC, version, 2, 1234, 1) + struct.pack("<HH", 1, 5) + b"Room\0" + b"\1"
    return head + struct.pack("<I", len(areas)) + b"".join(areas) + struct.pack("<I", 1) + bytes(60)


def links(data):
    return {a.number: [list(numbers) for _, numbers in a.links] for a in nl.read_areas(data)}


class NavLink(unittest.TestCase):
    def test_adds_one_link_and_changes_nothing_else(self):
        after, what = nl.add_link(mesh(), *DOWN)
        self.assertEqual(after, mesh(((ROOM,), (), (BELT,), ())))
        self.assertEqual(what, "area 93 to area 278, south, -272 units")

    def test_goes_one_way(self):
        after, _ = nl.add_link(mesh(), *DOWN)
        self.assertEqual(links(after)[BELT], [[], [], [], []])

    def test_keeps_the_links_of_that_side(self):
        after, _ = nl.add_link(mesh(((ROOM,), (), (PIT,), ())), *DOWN)
        self.assertEqual(links(after)[EDGE], [[ROOM], [], [PIT, BELT], []])

    def test_a_link_that_is_there_stays_single(self):
        once, _ = nl.add_link(mesh(), *DOWN)
        twice, what = nl.add_link(once, *DOWN)
        self.assertEqual(twice, once)
        self.assertIn("was there already", what)

    def test_a_point_without_an_area_fails(self):
        for start, end in ((DOWN[0], (825, 400, -8)), ((825, 187, 100), DOWN[1])):
            with self.assertRaisesRegex(nl.LinkError, "no area of the mesh at 825"):
                nl.add_link(mesh(), start, end)

    def test_a_step_that_bots_refuse_fails(self):
        for start, end in ((DOWN[1], DOWN[0]), (DOWN[0], (825, 237, -900))):
            with self.assertRaisesRegex(nl.LinkError, "too far for a bot"):
                nl.add_link(mesh(), start, end)

    def test_another_kind_of_file_fails(self):
        for data in (mesh(version=15), mesh()[:-1], mesh() + b"\0", b""):
            with self.assertRaises(nl.LinkError):
                nl.read_areas(data)

    def test_a_slope_has_its_height_at_the_point(self):
        slope = nl.Area(1, (0, 0, 0, 100, 100, 100, 100, 0))  # rises to the east
        self.assertEqual(slope.floor(25, 80), 25)

    def test_the_list_is_read_by_map(self):
        text = "# a note\nmap_a 1 2 3 4 5 6 # why\n\nmap_b 1 2 3 4 5 -6.5\n"
        self.assertEqual(nl.links_of(text, "map_b"), [((1, 2, 3), (4, 5, -6.5))])
        self.assertEqual(nl.links_of(text, "map"), [])
        for bad in ("map_a 1 2 3 4 5", "map_a 1 2 3 4 5 x"):
            with self.assertRaisesRegex(nl.LinkError, "line 1 "):
                nl.links_of(bad, "map_b")

    def test_our_list_is_right(self):
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "links.txt"), encoding="utf-8") as f:
            self.assertEqual(len(nl.links_of(f.read(), "ach_idle_superbox_v1")), 1)

    def test_a_map_that_fails_keeps_its_file(self):
        with tempfile.TemporaryDirectory() as folder:
            nav, table = os.path.join(folder, "m.nav"), os.path.join(folder, "links.txt")
            for line, code, want in (("other 1 2 3 4 5 6", 0, mesh()),
                                     ("m 825 187 264 825 237 -8\nm 825 187 264 0 0 0", 1, mesh()),
                                     ("m 825 187 264 825 237 -8", 0, mesh(((ROOM,), (), (BELT,), ())))):
                with open(nav, "wb") as f:
                    f.write(mesh())
                with open(table, "w", encoding="utf-8") as f:
                    f.write(line)
                with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(nl.main(["nav_link.py", nav, "m", table]), code)
                with open(nav, "rb") as f:
                    self.assertEqual(f.read(), want)


if __name__ == "__main__":
    unittest.main()
