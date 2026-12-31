#!/usr/bin/env python3
"""Adds the links of links.txt to a navigation mesh that the game just made (titantf/titan#6147).

  nav_link.py <file.nav> <map> <links.txt>

The areas are found by a point on their floor, as their numbers change with each mesh. Nothing is written when one of the
map's links cannot be made: no area at a point, or a step that bots refuse. A map without a line keeps its mesh.
"""
import struct
import sys

NAV_MAGIC, NAV_VERSION, TF_SUB_VERSION = 0xFEEDFACE, 16, 2
FLOOR = 40.0  # units between a point and the floor of its area
# CTFBotLocomotion, Valve's source-sdk-2013: a bot's path never goes up or down more than this.
MAX_UP, MAX_DOWN = 72.0, 1000.0
SIDES = ("north", "east", "south", "west")  # in the order of the file; north is -y


class LinkError(Exception):
    pass


class Area:
    def __init__(self, number, corners):
        self.number = number
        self.x0, self.y0, self.nw, self.x1, self.y1, self.se, self.ne, self.sw = corners
        self.links = []  # one a side: (where its count is in the file, the numbers of the areas)

    def floor(self, x, y):
        """height of the floor at a point, as CNavArea::GetZ"""
        u = (x - self.x0) / ((self.x1 - self.x0) or 1.0)
        v = (y - self.y0) / ((self.y1 - self.y0) or 1.0)
        north = self.nw + u * (self.ne - self.nw)
        return north + v * (self.sw + u * (self.se - self.sw) - north)


def read_areas(data):
    """Every area of a TF2 mesh. The order of the fields is CNavMesh::Save and CNavArea::Save."""
    at = 0

    def take(form):
        nonlocal at
        values = struct.unpack_from("<" + form, data, at)
        at += struct.calcsize("<" + form)
        return values

    def skip(count, size):
        nonlocal at
        at += count * size

    try:
        head = take("III")
        if head != (NAV_MAGIC, NAV_VERSION, TF_SUB_VERSION):
            raise LinkError(f"not a TF2 navigation mesh of version {NAV_VERSION}.{TF_SUB_VERSION}: {head}")
        skip(1, 5)  # size of the map file, analyzed
        for _ in range(take("H")[0]):  # names of places
            skip(take("H")[0], 1)
        skip(1, 1)  # are there areas without a place
        areas = []
        for _ in range(take("I")[0]):
            number, _flags, *corners = take("Ii8f")
            area = Area(number, corners)
            for _ in SIDES:
                start = at
                area.links.append((start, take(f"{take('I')[0]}I")))
            skip(take("B")[0], 17)  # hiding spots
            for _ in range(take("I")[0]):  # encounter paths
                skip(1, 10)
                skip(take("B")[0], 5)
            skip(1, 2)  # place
            for _ in range(2):  # ladders up, down
                skip(take("I")[0], 4)
            skip(1, 24)  # earliest occupy times, light
            skip(take("I")[0], 5)  # areas it can see
            skip(1, 8)  # whose view it inherits, TF2's own flags
            areas.append(area)
        skip(take("I")[0], 60)  # ladders
    except struct.error as e:
        raise LinkError(f"the mesh ends too early: {e}") from e
    if at != len(data):
        raise LinkError(f"{len(data) - at} bytes left after the last ladder: the file is not read right")
    return areas


def area_at(areas, point):
    x, y, z = point
    under = [a for a in areas if a.x0 <= x <= a.x1 and a.y0 <= y <= a.y1 and abs(a.floor(x, y) - z) <= FLOOR]
    if not under:
        raise LinkError(f"no area of the mesh at {x:g} {y:g} {z:g}")
    return min(under, key=lambda a: abs(a.floor(x, y) - z))


def side_of(a, b):
    """the side of area a that area b is on"""
    gaps = (a.y0 - b.y1, b.x0 - a.x1, b.y0 - a.y1, a.x0 - b.x1)
    side = max(range(4), key=lambda i: gaps[i])
    if gaps[side] < 0:
        raise LinkError(f"areas {a.number} and {b.number} lie over each other")
    low, high = (max(a.x0, b.x0), min(a.x1, b.x1)) if side in (0, 2) else (max(a.y0, b.y0), min(a.y1, b.y1))
    if low >= high:
        raise LinkError(f"areas {a.number} and {b.number} do not face each other")
    return side


def add_link(data, start, end):
    """(the mesh with a one-way link from the area at start to the area at end, what was done)"""
    areas = read_areas(data)
    a, b = area_at(areas, start), area_at(areas, end)
    side = side_of(a, b)
    rise = b.floor(*end[:2]) - a.floor(*start[:2])
    what = f"area {a.number} to area {b.number}, {SIDES[side]}, {rise:+.0f} units"
    if rise >= MAX_UP or rise < -MAX_DOWN:
        raise LinkError(f"{what}: too far for a bot")
    at, linked = a.links[side]
    if b.number in linked:
        return data, what + ", was there already"
    end_of_list = at + 4 + 4 * len(linked)
    return b"".join((data[:at], struct.pack("<I", len(linked) + 1), data[at + 4:end_of_list],
                     struct.pack("<I", b.number), data[end_of_list:])), what


def links_of(text, name):
    """[(from, to)] of one map; a line that is not right is an error for every map"""
    found = []
    for number, line in enumerate(text.splitlines(), 1):
        words = line.split("#", 1)[0].split()
        if not words:
            continue
        try:
            points = [float(w) for w in words[1:]]
        except ValueError:
            points = []
        if len(points) != 6:
            raise LinkError(f"line {number} of the links is not <map> <from x y z> <to x y z>")
        if words[0] == name:
            found.append((tuple(points[:3]), tuple(points[3:])))
    return found


def main(argv):
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    _, path, name, links = argv
    try:
        with open(links, encoding="utf-8") as f:
            wanted = links_of(f.read(), name)
        if not wanted:
            return 0
        with open(path, "rb") as f:
            data = f.read()
        for start, end in wanted:
            data, what = add_link(data, start, end)
            print(f"Link: {what}")
    except LinkError as e:
        print(f"Link FAILED on {name}: {e}", file=sys.stderr)
        return 1
    with open(path, "wb") as f:
        f.write(data)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
