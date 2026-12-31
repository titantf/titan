/*
 * Shapes and colours for the family medals (medal-kit.ts): rims, emblems,
 * ribbons and metals in the legacy medal's 64 x 84 box. Pure data, no
 * imports, erasable TypeScript only: the 3D generator loads it with Node's
 * type stripping too.
 */

export type KitMetal =
	"steel" | "silver" | "gold" | "platinum" | "diamond" | "titan";

/** A struck piece of the face: metal (raised) or an enamel colour. */
export interface KitPart {
	d: string;
	evenodd?: boolean;
	/** "metal": the medal's metal. Otherwise a CSS colour. */
	paint: string;
	/** Stroked, this wide (round ends), instead of filled. */
	stroke?: number;
}

export interface KitText {
	size: number;
	spacing?: number;
	value: string;
	y: number;
}

/* --------------------------------- geometry -------------------------------- */

export const KIT_CX = 32;
export const KIT_CY = 60;
/** The disc's outer radius and the enamel field's. */
export const KIT_R = 22;
export const KIT_FIELD_R = 17.2;
/** The thin raised ring just inside the field's edge. */
export const KIT_RING_R = 15.6;

export const n2 = (n: number) => Number(n.toFixed(2));
export const pt = (x: number, y: number) => `${n2(x)} ${n2(y)}`;

export function polygon(
	count: number,
	radius: (i: number) => number,
	turn = 0
) {
	let d = "";
	for (let i = 0; i < count; i += 1) {
		const a = (2 * Math.PI * i) / count - Math.PI / 2 + turn;
		const r = radius(i);
		d += `${i === 0 ? "M" : "L"}${pt(KIT_CX + r * Math.cos(a), KIT_CY + r * Math.sin(a))}`;
	}
	return `${d}Z`;
}

/** A scalloped rim (the legacy medal's). */
export const scallop = (lobes: number, outer = KIT_R, inner = KIT_R - 1.4) =>
	polygon(lobes * 2, (i) => (i % 2 === 0 ? outer : inner));

/** A rosette: sharper points than the scallop. */
export const rosette = (
	points: number,
	outer = KIT_R + 0.6,
	inner = KIT_R - 2.2
) => polygon(points * 2, (i) => (i % 2 === 0 ? outer : inner));

/** A cog: square teeth round the rim. */
export function cog(teeth: number, outer = KIT_R, root = KIT_R - 2) {
	const pts: string[] = [];
	for (let t = 0; t < teeth; t += 1) {
		for (const [f, r] of [
			[0, root],
			[0.18, root],
			[0.28, outer],
			[0.72, outer],
			[0.82, root],
		] as const) {
			const a = (2 * Math.PI * (t + f)) / teeth - Math.PI / 2;
			pts.push(pt(KIT_CX + r * Math.cos(a), KIT_CY + r * Math.sin(a)));
		}
	}
	return `M${pts.join("L")}Z`;
}

/** A plain round rim with a bead: two arcs. */
export const disc = (r = KIT_R) =>
	`M${pt(KIT_CX - r, KIT_CY)}A${r} ${r} 0 1 0 ${pt(KIT_CX + r, KIT_CY)}A${r} ${r} 0 1 0 ${pt(KIT_CX - r, KIT_CY)}Z`;

export type Seg =
	["M" | "L", number, number] | ["A", number, 0 | 1, 0 | 1, number, number];

/** Segments drawn round (0, 0), turned by `deg` and moved to (x, y). */
export function place(
	segs: Seg[],
	x: number,
	y: number,
	deg: number,
	size = 1
) {
	const a = (deg * Math.PI) / 180;
	const at = (px: number, py: number) =>
		pt(
			x + size * (px * Math.cos(a) - py * Math.sin(a)),
			y + size * (px * Math.sin(a) + py * Math.cos(a))
		);
	return `${segs
		.map((s) =>
			s[0] === "A"
				? `A${n2(s[1] * size)} ${n2(s[1] * size)} 0 ${s[2]} ${s[3]} ${at(s[4], s[5])}`
				: `${s[0]}${at(s[1], s[2])}`
		)
		.join("")}Z`;
}

/** TF2's Engineer wrench: an open-end head, a handle with a hanging hole. */
export function wrench(x: number, y: number, size: number) {
	const outline: Seg[] = [
		["M", 1.8, -10.88],
		["A", 5.2, 0, 1, 2.2, -1.29],
		["L", 2.2, 12],
		["A", 2.2, 0, 1, -2.2, 12],
		["L", -2.2, -1.29],
		["A", 5.2, 0, 1, -1.8, -10.88],
		["L", -1.8, -7.5],
		["A", 1.8, 0, 0, 1.8, -7.5],
	];
	const hole: Seg[] = [
		["M", -1, 10.6],
		["A", 1, 0, 1, 1, 10.6],
		["A", 1, 0, 1, -1, 10.6],
	];
	return `${place(outline, x, y, 45, size)}${place(hole, x, y, 45, size)}`;
}

export const HEART =
	"M32 67.5C24.6 62 20.6 58.2 20.6 53.7C20.6 50.5 23 48.2 26 48.2C28.6 48.2 30.5 49.7 32 51.8C33.5 49.7 35.4 48.2 38 48.2C41 48.2 43.4 50.5 43.4 53.7C43.4 58.2 39.4 62 32 67.5Z";
/** A shine cut into the heart's upper lobe. */
export const HEART_SHINE =
	"M25.4 51.2C24 51.6 23.2 52.8 23.3 54.3C23.4 55.2 24.4 55.3 24.6 54.4C24.8 53.4 25.3 52.6 26.1 52.2C26.9 51.8 26.4 50.9 25.4 51.2Z";

/** A six-armed snowflake, as strokes. */
export function snowflake(x: number, y: number, r: number) {
	let d = "";
	for (let k = 0; k < 6; k += 1) {
		const a = (k * Math.PI) / 3 - Math.PI / 2;
		const ux = Math.cos(a);
		const uy = Math.sin(a);
		d += `M${pt(x, y)}L${pt(x + ux * r, y + uy * r)}`;
		for (const [at, len] of [
			[0.48, 0.34],
			[0.74, 0.24],
		]) {
			const bx = x + ux * r * at;
			const by = y + uy * r * at;
			for (const side of [-1, 1]) {
				const b = a + side * (Math.PI / 4);
				d += `M${pt(bx, by)}L${pt(bx + Math.cos(b) * r * len, by + Math.sin(b) * r * len)}`;
			}
		}
	}
	return d;
}

/** A tick, as one stroke. */
export const TICK = "M24.6 58.4L29.6 63.4L40 51.6";

/* ---------------------------------- colours --------------------------------- */

/** Metal: shine, body, shadow. No bronze or Australium here: never orange. */
export const KIT_METALS: Record<KitMetal, [string, string, string]> = {
	diamond: [
		"oklch(0.99 0.02 225)",
		"oklch(0.88 0.06 228)",
		"oklch(0.6 0.09 240)",
	],
	gold: ["oklch(0.97 0.07 98)", "oklch(0.85 0.13 90)", "oklch(0.6 0.11 80)"],
	platinum: [
		"oklch(0.98 0.015 210)",
		"oklch(0.88 0.03 205)",
		"oklch(0.62 0.035 220)",
	],
	silver: [
		"oklch(0.98 0.004 250)",
		"oklch(0.85 0.008 250)",
		"oklch(0.58 0.012 255)",
	],
	steel: [
		"oklch(0.9 0.01 245)",
		"oklch(0.7 0.015 245)",
		"oklch(0.46 0.02 250)",
	],
	titan: [
		"oklch(0.95 0.05 225)",
		"oklch(0.73 0.137 236.2)",
		"oklch(0.47 0.13 252)",
	],
};

/** How rough and gritty each metal is struck. */
export const KIT_FINISH: Record<KitMetal, { grit: number; rough: number }> = {
	diamond: { grit: 0.03, rough: 0.12 },
	gold: { grit: 0.07, rough: 0.26 },
	platinum: { grit: 0.04, rough: 0.16 },
	silver: { grit: 0.06, rough: 0.22 },
	steel: { grit: 0.12, rough: 0.4 },
	titan: { grit: 0.04, rough: 0.2 },
};

export const NAVY: [string, string] = [
	"oklch(0.42 0.12 262)",
	"oklch(0.24 0.07 266)",
];
export const BLUE: [string, string] = [
	"oklch(0.58 0.13 240)",
	"oklch(0.36 0.1 252)",
];
export const PINE: [string, string] = [
	"oklch(0.46 0.09 155)",
	"oklch(0.27 0.06 160)",
];
export const CRANBERRY: [string, string] = [
	"oklch(0.5 0.15 18)",
	"oklch(0.32 0.11 15)",
];
export const SLATE: [string, string] = [
	"oklch(0.36 0.03 255)",
	"oklch(0.2 0.02 260)",
];

/** TF2's team colours and Titan's, for the ribbons. */
export const C = {
	blu: "oklch(0.5 0.06 235)",
	cream: "oklch(0.94 0.025 90)",
	cranberry: "oklch(0.47 0.16 18)",
	navy: "oklch(0.3 0.08 262)",
	pine: "oklch(0.4 0.08 155)",
	red: "oklch(0.52 0.16 25)",
	titan: "oklch(0.66 0.14 240)",
	white: "oklch(0.97 0.005 250)",
};

/** Even stripes from a list of [colour, weight]. */
export function stripes(list: [string, number][]): [string, number][] {
	const total = list.reduce((s, [, w]) => s + w, 0);
	return list.map(([c, w]) => [c, n2(w / total)]);
}

/** Thin white bars, `count` of them in the middle: one per tier. */
export function tierBars(
	base: string,
	bar: string,
	count: number
): [string, number][] {
	const list: [string, number][] = [[base, 10]];
	for (let i = 0; i < count; i += 1) {
		if (i > 0) {
			list.push([base, 1.4]);
		}
		list.push([bar, 1.4]);
	}
	list.push([base, 10]);
	return stripes(list);
}

export const XMAS: [string, number][] = stripes([
	[C.pine, 6],
	[C.cranberry, 3.5],
	[C.cream, 1.6],
	[C.pine, 7],
	[C.cream, 1.6],
	[C.cranberry, 3.5],
	[C.pine, 6],
]);
export const SANTA: [string, number][] = stripes([
	[C.cranberry, 7],
	[C.cream, 2],
	[C.pine, 2],
	[C.cranberry, 6],
	[C.pine, 2],
	[C.cream, 2],
	[C.cranberry, 7],
]);

export const ROMAN = ["I", "II", "III", "IV", "V", "VI"];

/** A rank numeral or count struck small under the emblem. */
export const under = (value: string): KitText => ({
	size: 5.6,
	spacing: 0.4,
	value,
	y: 73.8,
});

/** Gems sit only on a medal's last step. */
export const top = (tier: number, of: number) => tier === of;

export const PRESENT: KitPart[] = [
	{ d: "M23.5 55H40.5V66.5H23.5Z", paint: "metal" },
	{ d: "M22 50.5H42V55.4H22Z", paint: "metal" },
	{ d: "M30.6 50.5H33.4V66.5H30.6Z", paint: C.cream },
	{
		d: "M32 50.6C29.6 46 25.2 45.6 25.6 48.6C25.9 50.4 28.6 50.8 32 50.6Z",
		paint: C.cream,
	},
	{
		d: "M32 50.6C34.4 46 38.8 45.6 38.4 48.6C38.1 50.4 35.4 50.8 32 50.6Z",
		paint: C.cream,
	},
];

/**
 * Laurel leaves up both sides of the field (the legacy medal's leaf, set
 * higher so the rank struck under the emblem stays clear).
 */
export const KIT_LEAVES = Array.from({ length: 6 }, (_, i) => {
	const deg = 128 + i * 15;
	const a = (deg * Math.PI) / 180;
	return {
		deg,
		x: n2(KIT_CX + 13.6 * Math.cos(a)),
		y: n2(KIT_CY + 13.6 * Math.sin(a)),
	};
});

/** Where the gems sit: four on the rim's diagonals. */
export const KIT_GEMS: [number, number][] = [45, 135, 225, 315].map((deg) => {
	const a = (deg * Math.PI) / 180;
	return [n2(KIT_CX + 19.4 * Math.cos(a)), n2(KIT_CY + 19.4 * Math.sin(a))];
});

/* -------------------------------- card sets -------------------------------- */

/** A trading card's outline, 13 x 18, round corners, centred on (0, 0). */
const CARD: Seg[] = [
	["M", -5, -9],
	["L", 5, -9],
	["A", 1.5, 0, 1, 6.5, -7.5],
	["L", 6.5, 7.5],
	["A", 1.5, 0, 1, 5, 9],
	["L", -5, 9],
	["A", 1.5, 0, 1, -6.5, 7.5],
	["L", -6.5, -7.5],
	["A", 1.5, 0, 1, -5, -9],
];

const FRONT = place(CARD, 32, 56.4, 0);

/** Two struck cards fanned out behind the front one, which carries the mark. */
export const CARD_FAN: KitPart[] = [
	// One piece with the front card's footing, so that card lies flat in 3D.
	{
		d: [place(CARD, 27, 57.6, -20), place(CARD, 37, 57.6, 20), FRONT].join(""),
		paint: "metal",
	},
	{ d: FRONT, paint: C.cream },
];

const spot = (x: number, y: number, r: number) =>
	`M${pt(x - r, y)}A${r} ${r} 0 1 0 ${pt(x + r, y)}A${r} ${r} 0 1 0 ${pt(x - r, y)}Z`;

/** A five-pointed star round (32, y). */
function star(y: number, r: number) {
	let d = "";
	for (let i = 0; i < 10; i += 1) {
		const a = (Math.PI * i) / 5 - Math.PI / 2;
		const at = i % 2 === 0 ? r : r * 0.44;
		d += `${i === 0 ? "M" : "L"}${pt(KIT_CX + at * Math.cos(a), y + at * Math.sin(a))}`;
	}
	return `${d}Z`;
}

/** The mark on each card series' front card, on a 13 x 18 card at (32, 56.4). */
export const CARD_MARKS: Record<number, string> = {
	// The Nine: nine pips.
	1: [52, 56.4, 60.8]
		.flatMap((y) => [28.3, 32, 35.7].map((x) => spot(x, y, 1.35)))
		.join(""),
	// Titan Maps: a map pin.
	2: `M32 63.6C29.6 60 27.2 57.4 27.2 54.4A4.8 4.8 0 1 1 36.8 54.4C36.8 57.4 34.4 60 32 63.6Z${spot(32, 54.3, 1.75)}`,
	// The Legends: a star.
	3: star(56.9, 5.5),
	// Titan EX: a bolt.
	4: "M33.9 49.4L27.4 57.9H31.3L29.7 63.6L36.6 54.9H32.6Z",
	// Return of the Legends: a star on its way back up.
	5: `${star(53.4, 4.4)}M27.8 61.1L32 57.9L36.2 61.1V63.5L32 60.3L27.8 63.5Z`,
	// Machine Attacks: a robot's head.
	6: `M31.3 50.1H32.7V52.3H35.6A1.4 1.4 0 0 1 37 53.7V60.4A1.4 1.4 0 0 1 35.6 61.8H28.4A1.4 1.4 0 0 1 27 60.4V53.7A1.4 1.4 0 0 1 28.4 52.3H31.3Z${spot(29.9, 55.6, 1.15)}${spot(34.1, 55.6, 1.15)}M29.2 58.4H34.8V59.8H29.2Z`,
};

/** Each card series' enamel, and the ink its mark and ribbon are in. */
export const CARD_COLOURS: Record<
	number,
	{ enamel: [string, string]; ink: string }
> = {
	1: {
		enamel: ["oklch(0.5 0.08 190)", "oklch(0.29 0.05 200)"],
		ink: "oklch(0.43 0.08 190)",
	},
	2: {
		enamel: ["oklch(0.5 0.17 285)", "oklch(0.3 0.13 285)"],
		ink: "oklch(0.47 0.19 283)",
	},
	3: { enamel: CRANBERRY, ink: C.red },
	4: { enamel: SLATE, ink: "oklch(0.3 0.03 260)" },
	5: {
		enamel: ["oklch(0.48 0.15 345)", "oklch(0.29 0.1 340)"],
		ink: "oklch(0.47 0.16 345)",
	},
	6: {
		enamel: ["oklch(0.5 0.08 235)", "oklch(0.3 0.06 245)"],
		ink: "oklch(0.45 0.09 238)",
	},
};
