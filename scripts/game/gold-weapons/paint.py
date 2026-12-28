"""The gold Shotgun's texture and material (titantf/titan#3640), painted from the shape of the model alone: no TF2
texture is read. Colour is in rgb and the shine in alpha, as the game's own Australium materials have it.

Places are pixels of a 1024 picture; the picture is painted at twice that and then made small.
"""

import math
import struct

import numpy as np
from PIL import Image, ImageDraw

SIZE, FINE = 1024, 2
N = SIZE * FINE
SKY, SKY_WAYS, SKY_VIEW = 512, 220, 420  # the shade: its picture, the directions, the pixels of each view

# The parts of the texture, by a box in which each lies: left, top, right, bottom.
STEEL = (
    (36, 56, 120, 104), (118, 56, 207, 110), (230, 56, 320, 110),  # clamp screws, trigger
    (0, 84, 217, 160), (70, 98, 250, 208), (20, 145, 112, 243), (112, 184, 197, 204),
    (470, 710, 529, 865), (684, 410, 912, 546),  # bolt, inner sleeve of the pump
)  # fmt: skip
WOOD = ((352, 2, 670, 336), (669, 0, 1024, 410), (562, 320, 676, 440))
SHELL = ((422, 442, 577, 596), (488, 358, 557, 427))
HOLE = ((254, 150, 342, 238), (580, 442, 626, 522), (428, 598, 536, 712))
PUMP, PUMP_RING = 669, 354.5  # below the ring's line the pump is metal
SCREWS = ((571, 680), (672, 680), (803, 680), (904, 680), (632, 986), (844, 986))
KINDS = {"steel": STEEL, "wood": WOOD, "shell": SHELL, "hole": HOLE}


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def step(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, radius):
    reach = int(3 * radius) + 1
    kernel = np.exp(-0.5 * (np.arange(-reach, reach + 1) / radius) ** 2)
    kernel /= kernel.sum()
    for _ in range(2):  # down, then across
        wide = np.pad(a, ((reach, reach), (0, 0)), "edge")
        wave = np.fft.rfft(np.roll(np.pad(kernel, (0, len(wide) - len(kernel))), -reach))
        a = np.fft.irfft(np.fft.rfft(wide, axis=0) * wave[:, None], len(wide), axis=0)[reach:-reach].T
    return a


def grow(a):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((N, N), Image.BICUBIC), float)


def noise(seed, wide, high=None):
    return grow(np.random.default_rng(seed).random((N // (high or wide) + 2, N // wide + 2)))


def raster(points, triangles, size):
    """For each pixel the nearest triangle (-1 is none), the place in it, and the depth."""
    depth, number = np.full((size, size), np.inf), np.full((size, size), -1)
    place = np.zeros((size, size, 3))
    for i, (a, b, c) in enumerate(points[triangles]):
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-9:
            continue
        (left, top), (right, low) = np.min((a, b, c), 0)[:2], np.max((a, b, c), 0)[:2]
        box = np.s_[max(0, int(top)) : min(size, int(low) + 2), max(0, int(left)) : min(size, int(right) + 2)]
        y, x = np.mgrid[box] + 0.5
        v = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area
        w = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area
        u = 1 - v - w
        z = u * a[2] + v * b[2] + w * c[2]
        seen = (u >= 0) & (v >= 0) & (w >= 0) & (z < depth[box])
        depth[box][seen], number[box][seen] = z[seen], i
        place[box][seen] = np.stack([u, v, w], -1)[seen]
    return number, place, depth


def openness(pos, normal, uv, triangles):
    """How much of the sky each pixel sees: 0 deep in a hollow, 1 in the open."""
    number, place, _ = raster(np.column_stack([uv * SKY, np.zeros(len(uv))]), triangles, SKY)
    on = number >= 0
    corner, share = triangles[number[on]], place[on][:, :, None]
    at, out = (pos[corner] * share).sum(1), unit((normal[corner] * share).sum(1))
    middle = (pos.min(0) + pos.max(0)) / 2
    reach = np.linalg.norm(pos - middle, axis=1).max() * 1.02
    seen, total, half = np.zeros(len(at)), np.zeros(len(at)), SKY_VIEW / 2
    for i in range(SKY_WAYS):
        z = 1 - (2 * i + 1) / SKY_WAYS
        turn = (i + 0.5) * math.pi * (3 - math.sqrt(5))
        way = np.array([math.sqrt(1 - z * z) * math.cos(turn), math.sqrt(1 - z * z) * math.sin(turn), z])
        side = unit(np.cross(way, (0, 1, 0) if abs(way[1]) < 0.9 else (1, 0, 0)))
        axes = np.column_stack([side, np.cross(way, side), -way])

        def view(p):
            return (p - middle) @ axes * (half / reach, half / reach, 1) + (half, half, 0)

        front = raster(view(pos), triangles, SKY_VIEW)[2]
        toward = out @ way
        x, y, deep = view(at + out * 0.12).T
        x, y = (np.clip(v.astype(int), 0, SKY_VIEW - 1) for v in (x, y))
        weight = np.where(toward > 0.05, toward, 0)
        seen += weight * (front[y, x] > deep - 0.12)
        total += weight
    sky, known = np.ones((SKY, SKY)), on.astype(float)
    sky[on] = seen / np.maximum(total, 1e-9)
    for _ in range(4):  # carry the shade over the borders of the parts
        near = blur(known, 1.2)
        sky = np.where(known > 0, sky, blur(sky * known, 1.2) / np.maximum(near, 1e-6))
        known = np.maximum(known, near > 0.02)
    return np.clip(grow(sky), 0, 1)


def islands(uv, triangles):
    """The number of the loose piece of the texture in which each triangle lies."""
    key = np.unique(np.round(uv * 4096).astype(int), axis=0, return_inverse=True)[1].reshape(-1)
    parent = np.arange(key.max() + 1)

    def top(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b, c in key[triangles]:
        parent[top(a)] = top(b)
        parent[top(b)] = top(c)
    return np.unique([top(k) for k in key[triangles[:, 0]]], return_inverse=True)[1]


def materials(uv, triangles):
    """What each pixel is made of: 0 gold, then the KINDS from 1; 255 is unused."""
    piece = islands(uv, triangles)
    picture = Image.new("L", (N, N), 255)
    draw = ImageDraw.Draw(picture)
    pieces = []
    for i in range(piece.max() + 1):
        corners = uv[triangles[piece == i]]
        low, high = corners.min((0, 1)) * SIZE, corners.max((0, 1)) * SIZE
        kind = 0
        for k, boxes in enumerate(KINDS.values(), 1):
            if any(low[0] >= b[0] and low[1] >= b[1] and high[0] <= b[2] and high[1] <= b[3] for b in boxes):
                kind = k
        pieces.append((-np.prod(high - low), kind, corners * N))
    pieces.sort(key=lambda p: p[0])  # a small piece may lie inside the box of a large one
    for wide in (13, 0):  # first a border around each piece, so that the small mipmaps do not mix in black
        for _, kind, corners in pieces:
            for triangle in corners:
                q = [tuple(p) for p in triangle]
                if wide:
                    draw.line(q + q[:1], fill=kind, width=wide)
                else:
                    draw.polygon(q, fill=kind)
    return np.asarray(picture)


def edges(pos, normal, uv, triangles):
    """Lines where two faces meet at an angle: the inner corners, and the outer edges that wear shiny."""
    place = np.unique(np.round(pos, 2), axis=0, return_inverse=True)[1].reshape(-1)
    face = unit(np.cross(pos[triangles[:, 1]] - pos[triangles[:, 0]], pos[triangles[:, 2]] - pos[triangles[:, 0]]))
    face *= np.where((face * normal[triangles].sum(1)).sum(1) < 0, -1, 1)[:, None]
    middle = pos[triangles].mean(1)
    sides = {}
    for f, corner in enumerate(triangles):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            pair = tuple(sorted((place[corner[a]], place[corner[b]])))
            sides.setdefault(pair, []).append((f, corner[a], corner[b]))
    pictures = [Image.new("L", (N, N)) for _ in range(2)]
    draws = [ImageDraw.Draw(p) for p in pictures]
    for side in sides.values():
        if len(side) != 2:
            continue
        f, g = side[0][0], side[1][0]
        same = face[f] @ face[g]
        if same < 0.9:
            inner = int(face[f] @ (middle[g] - middle[f]) > 0)
            for _, a, b in side:
                line = [tuple(uv[a] * N), tuple(uv[b] * N)]
                draws[1 - inner].line(line, fill=int(min(255, 110 + 200 * (0.9 - same))), width=7)
    inner, outer = (np.asarray(p) / 255 for p in pictures)
    return np.clip(blur(inner, 4) * 1.5, 0, 1), np.clip(blur(outer, 1) * 1.15, 0, 1)


def scratches(seed, count):
    rng = np.random.default_rng(seed)
    picture = Image.new("L", (N, N))
    draw = ImageDraw.Draw(picture)
    for _ in range(count):
        x, y = rng.random(2) * N
        turn, long = rng.normal(1.2, 0.5), rng.uniform(12, 70)
        end = (x + math.cos(turn) * long, y + math.sin(turn) * long)
        draw.line([(x, y), end], fill=int(rng.uniform(60, 200)), width=int(rng.integers(1, 4)))
    return blur(np.asarray(picture) / 255, 0.8)


def wood(x, y, sky, edge):
    """Dark wood with its grain along y, and the pump's grooves across it."""
    grain = noise(7, 5, 90) * 0.6 + noise(8, 14, 200) * 0.4
    groove = np.zeros((N, N))
    for i in range(14):
        groove = np.maximum(groove, 1 - step(1, 3.4, np.abs(y - 89 - 13.2 * i)))
    groove *= step(742, 762, x) * (1 - step(932, 952, x))
    lip = np.clip(np.roll(groove, 7, 0) - groove, 0, 1)
    light = (0.4 + 0.6 * step(0.1, 0.9, sky)) * (0.84 + 0.3 * grain) * (1 - 0.6 * groove + 0.22 * lip + 0.25 * edge)
    return light[..., None] * (60, 41, 34)


def screws(rgb, shine, x, y):
    """Steel screws with a slot, each turned its own way."""
    for i, (left, top) in enumerate(SCREWS):
        dx, dy, turn = x - left, y - top, 1.1 * i + 0.4
        far = np.hypot(dx, dy)
        head, ring = 1 - step(9.6, 10.4, far), 1 - step(0.6, 2, np.abs(far - 10.6))
        slot = 1 - step(1.1, 2.1, np.abs(dx * math.cos(turn) + dy * math.sin(turn)))
        grey = (62 - 2.2 * dy + 14 * step(7, 9, far)) * (1 - 0.8 * slot)
        rgb = rgb * (1 - 0.75 * ring[..., None])
        rgb = rgb * (1 - head[..., None]) + (head * grey)[..., None] * (0.97, 1, 1.04)
        shine = shine * (1 - np.maximum(ring, head))
    return rgb, shine


def paint(pos, normal, uv, triangles):
    """The picture: rgb and shine, 0 to 255."""
    sky = openness(pos, normal, uv, triangles)
    corner, edge = edges(pos, normal, uv, triangles)
    made_of = materials(uv, triangles)
    y, x = np.mgrid[:N, :N] / FINE
    grain, cloud = noise(1, 6) * 0.5 + noise(2, 24) * 0.5, blur(noise(3, 150), 20)

    # Gold everywhere first. Under a clamp or in the breech it ends in the dark, so no light leaks out there.
    hollow = step(0.04, 0.5, sky)
    light = (0.55 + 0.45 * step(0.2, 0.95, sky)) * hollow * (1 - 0.35 * corner) * (0.94 + 0.12 * cloud)
    rgb = (light * (1 + 0.3 * edge))[..., None] * (92, 60, 1)
    shine = 116 * light + ((grain - 0.5) * 7 + 75 * scratches(5, 260)) * hollow
    shine = np.maximum(shine, 238 * np.clip(edge * (0.6 + 0.8 * grain), 0, 1) * hollow)

    steel = ((0.35 + 0.65 * sky) * (1 + 0.5 * edge) * (0.95 + 0.1 * cloud))[..., None] * (40, 41, 43)
    shell = (0.4 + 0.6 * sky)[..., None] * (150, 34, 32)
    colours = {"steel": steel, "wood": wood(x, y, sky, edge), "shell": shell, "hole": np.full((N, N, 3), 4.0)}
    ring = (x > PUMP) & (y > PUMP_RING)
    for i, kind in enumerate(KINDS, 1):
        here = made_of == i
        if kind == "wood":
            here &= ~ring
        rgb[here], shine[here] = colours[kind][here], 0
    unused = made_of == 255
    rgb[unused], shine[unused] = 0, 0

    rgb, shine = screws(rgb, shine, x, y)
    slot = np.hypot((x - 980) / 11, np.maximum(np.abs(y - 896) - 17, 0) / 11)  # behind the trigger guard
    slot = 1 - step(0.85, 1.1, slot)
    out = np.dstack([rgb * (1 - 0.92 * slot[..., None]), shine * (1 - slot)])
    out = out.reshape(SIZE, FINE, SIZE, FINE, 4).mean((1, 3))
    return np.floor(np.round(np.clip(out, 0, 255), 3) + 0.5).astype(np.uint8)


def alpha_blocks(alpha):
    """The alpha half of DXT5: per 4x4 block the highest and lowest value and six between them."""
    high, wide = alpha.shape
    blocks = alpha.reshape(high // 4, 4, wide // 4, 4).transpose(0, 2, 1, 3).reshape(-1, 16).astype(int)
    top, low = blocks.max(1), blocks.min(1)
    seventh = np.round((top[:, None] - blocks) * 7 / np.maximum(top - low, 1)[:, None]).astype(int)
    pick = np.array([0, 2, 3, 4, 5, 6, 7, 1])[np.where((top > low)[:, None], seventh, 0)]
    bits = (pick.astype(np.uint64) << (3 * np.arange(16, dtype=np.uint64))).sum(1, dtype=np.uint64)
    ends = top.astype(np.uint64) | low.astype(np.uint64) << np.uint64(8)
    return (ends | bits << np.uint64(16)).astype("<u8")


def vtf(pixels, dxt1):
    """A version 7.2 .vtf in DXT5: header, a small preview, then the mipmaps from the smallest up."""
    mips = [pixels]
    while len(mips[-1]) > 1:
        half = len(mips[-1]) // 2
        mips.append((mips[-1].reshape(half, 2, half, 2, 4).mean((1, 3)) + 0.5).astype(np.uint8))

    def dxt5(p):
        p = np.pad(p, ((0, max(4 - len(p), 0)), (0, max(4 - len(p), 0)), (0, 0)), "edge")
        both = np.column_stack([alpha_blocks(p[..., 3]), np.frombuffer(dxt1(p[..., :3]), "<u8")])
        return both.tobytes()

    small = next(m for m in mips if len(m) == 16)
    glow = (pixels[..., :3] / 255).mean((0, 1))
    flags = 0x4 | 0x8 | 0x2000  # does not repeat, eight bits of alpha
    head = struct.pack(
        "<4s3I2HI2H4x3f4xfIBI2BH",
        b"VTF\0", 7, 2, 80, len(pixels), len(pixels), flags, 1, 0, *glow, 1.0, 15, len(mips), 13, 16, 16, 1,
    )  # fmt: skip
    return head.ljust(80, b"\0") + dxt1(small[..., :3]) + b"".join(dxt5(m) for m in reversed(mips))


# The values of the game's Australium weapons, without the war paint proxy: this is a skin of its own.
VMT = """"VertexLitGeneric"
{
	"$basetexture" "models/%s"
	"$basemapalphaphongmask" "1"

	"$envmap" "cubemaps/cubemap_gold001"
	"$envmaptint" "[2.5 2.5 1.15]"

	"$phong" "1"
	"$phongexponent" "90"
	"$phongboost" "10"
	"$phongfresnelranges" "[.5 .5 3]"
	"$lightwarptexture" "models/lightwarps/weapon_lightwarp"
	"$halflambert" "1"

	"$rimlight" "1"
	"$rimlightexponent" "50"
	"$rimlightboost" "0"

	// Crit glow, Jarate
	"$glowcolor" "1"
	"$yellow" "0"

	// Cloak
	"$cloakPassEnabled" "1"

	// Killstreak sheen
	"$sheenPassEnabled" "1"
	"$sheenmap" "cubemaps/cubemap_sheen001"
	"$sheenmapmask" "Effects/AnimatedSheen/animatedsheen0"
	"$sheenmaptint" "[1 1 1]"
	"$sheenmapmaskframe" "0"
	"$sheenindex" "0"

	"Proxies"
	{
		"AnimatedWeaponSheen"
		{
			"animatedtexturevar" "$sheenmapmask"
			"animatedtextureframenumvar" "$sheenmapmaskframe"
			"animatedtextureframerate" "40"
		}
		"invis"
		{
		}
		"ModelGlowColor"
		{
			"resultVar" "$glowcolor"
		}
		"Equals"
		{
			"srcVar1" "$glowcolor"
			"resultVar" "$selfillumtint"
		}
		"Equals"
		{
			"srcVar1" "$glowcolor"
			"resultVar" "$color2"
		}
		"YellowLevel"
		{
			"resultVar" "$yellow"
		}
		"Multiply"
		{
			"srcVar1" "$color2"
			"srcVar2" "$yellow"
			"resultVar" "$color2"
		}
	}
}
"""
