// The town of the advent calendar, laid out from a seed: where each building
// stands, how tall it is, which way it leans, and which of its windows and
// doors are the 25 calendar doors. Pure arithmetic on whole numbers and one
// decimal (see `seededRandom`), so the server and the browser build the same
// scene. Drawn by ./scene-parts.tsx and ./door-art.tsx.
import { round1, seededRandom } from "../shared/season";

export const SCENE = { ground: 548, height: 640, width: 1200 } as const;

const FLOOR = 84;
const PLINTH = 12;
const WINDOW = { h: 48, w: 36 } as const;
const DOOR = { h: 66, w: 38 } as const;
const ATTIC = { h: 32, w: 28 } as const;
const GATE = { h: 84, w: 58 } as const;

export type SlotKind = "window" | "door" | "attic" | "gate";

/** An opening of a building, in scene coordinates before the building leans. */
export interface Slot {
	h: number;
	kind: SlotKind;
	w: number;
	x: number;
	y: number;
}

export type RoofKind = "gable" | "steep" | "mansard" | "spire";

export interface Building {
	/** Top of the walls. */
	bodyTop: number;
	/** X of a chimney, or null. */
	chimney: number | null;
	/** Openings that are not calendar doors: plain dark windows. */
	decor: Slot[];
	floors: number;
	id: number;
	kind: "house" | "shop" | "tower";
	/** Sideways lean: x moves by `lean` for every unit above the ground. */
	lean: number;
	roof: RoofKind;
	roofFill: string;
	roofHeight: number;
	trim: string;
	w: number;
	wall: string;
	x: number;
}

/** A calendar door: an opening with a number. */
export interface PlacedDoor extends Slot {
	/** Where it is on the scene after the lean (the button sits here). */
	box: { h: number; w: number; x: number; y: number };
	building: number;
	day: number;
	numberScale: number;
	/** Degrees the painted number is turned, and its size. */
	numberTilt: number;
}

export interface SceneLayout {
	backRow: { h: number; lit: boolean; roof: number; w: number; x: number }[];
	buildings: Building[];
	doors: PlacedDoor[];
	lamps: number[];
	tree: { height: number; x: number };
}

const WALLS = [
	{ trim: "#44567f", wall: "#2c3b60" },
	{ trim: "#594a6e", wall: "#3a2f4c" },
	{ trim: "#44646c", wall: "#28434b" },
	{ trim: "#6c4a4c", wall: "#4a2f34" },
	{ trim: "#5d5a48", wall: "#3c3a2f" },
	{ trim: "#4b4f78", wall: "#2f3352" },
] as const;
const ROOFS = ["#1a2138", "#221b2d", "#18272e", "#201a26"] as const;

const PLOTS: { kind: Building["kind"]; w: number; x: number }[] = [
	{ kind: "house", w: 128, x: 10 },
	{ kind: "house", w: 104, x: 142 },
	{ kind: "shop", w: 196, x: 250 },
	{ kind: "house", w: 112, x: 450 },
	{ kind: "tower", w: 118, x: 568 },
	// The square with the tree is between 690 and 880.
	{ kind: "house", w: 128, x: 880 },
	{ kind: "house", w: 104, x: 1012 },
	// The last house is cut by the frame: only its left column shows.
	{ kind: "house", w: 120, x: 1120 },
];

const floorY = (floor: number) =>
	SCENE.ground - PLINTH - (floor + 1) * FLOOR + 20;

function houseSlots(
	plot: { w: number; x: number },
	floors: number,
	attic: boolean,
	doorSide: 0 | 1,
	bodyTop: number
): Slot[] {
	const inset = plot.w >= 120 ? 20 : 12;
	const cut = plot.x + plot.w > SCENE.width;
	const columns = cut
		? [plot.x + inset]
		: [plot.x + inset, plot.x + plot.w - inset - WINDOW.w];
	const slots: Slot[] = [];
	for (let floor = floors - 1; floor >= 1; floor -= 1) {
		for (const x of columns) {
			slots.push({ ...WINDOW, kind: "window", x, y: floorY(floor) });
		}
	}
	for (const [column, x] of columns.entries()) {
		if (column === doorSide % columns.length) {
			slots.push({
				...DOOR,
				kind: "door",
				x: x - 1,
				y: SCENE.ground - DOOR.h - 2,
			});
		} else {
			slots.push({ ...WINDOW, kind: "window", x, y: floorY(0) });
		}
	}
	if (attic && !cut) {
		slots.push({
			...ATTIC,
			kind: "attic",
			x: round1(plot.x + plot.w / 2 - ATTIC.w / 2),
			y: bodyTop - 44,
		});
	}
	return slots;
}

function shopSlots(plot: { w: number; x: number }): Slot[] {
	return [
		...[22, 80, 138].map(
			(dx): Slot => ({
				...WINDOW,
				kind: "window",
				x: plot.x + dx,
				y: floorY(1),
			})
		),
		{
			h: DOOR.h,
			kind: "door",
			w: 40,
			x: plot.x + plot.w - 60,
			y: SCENE.ground - DOOR.h - 2,
		},
	];
}

function towerSlots(plot: { w: number; x: number }): Slot[] {
	const centre = plot.x + plot.w / 2;
	return [
		{ ...WINDOW, kind: "window", x: centre - WINDOW.w / 2, y: 268 },
		{ ...WINDOW, kind: "window", x: centre - WINDOW.w / 2, y: 352 },
		{
			...GATE,
			kind: "gate",
			x: centre - GATE.w / 2,
			y: SCENE.ground - GATE.h - 2,
		},
	];
}

/** Fisher-Yates with the seeded source. */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}

interface Draft {
	building: Building;
	slots: Slot[];
}

function draftBuildings(random: () => number): Draft[] {
	const tallFirst = random() < 0.5;
	let house = 0;
	return PLOTS.map((plot, id) => {
		const colours = WALLS[Math.floor(random() * WALLS.length)] ?? WALLS[0];
		const roofFill = ROOFS[Math.floor(random() * ROOFS.length)] ?? ROOFS[0];
		const base = { ...colours, decor: [], id, roofFill, w: plot.w, x: plot.x };
		if (plot.kind === "tower") {
			return {
				building: {
					...base,
					bodyTop: 172,
					chimney: null,
					floors: 4,
					kind: "tower",
					lean: 0,
					roof: "spire",
					roofHeight: 112,
					trim: "#535b7c",
					wall: "#343b57",
				},
				slots: towerSlots(plot),
			};
		}
		if (plot.kind === "shop") {
			return {
				building: {
					...base,
					bodyTop: SCENE.ground - PLINTH - 2 * FLOOR,
					chimney: plot.x + 40,
					floors: 2,
					kind: "shop",
					lean: 0,
					roof: "mansard",
					roofHeight: 52,
					trim: "#6a4f5c",
					wall: "#40303b",
				},
				slots: shopSlots(plot),
			};
		}
		const floors = (house % 2 === 0) === tallFirst ? 3 : 2;
		house += 1;
		const roll = random();
		let roof: RoofKind = "gable";
		if (roll > 0.72) {
			roof = "mansard";
		} else if (roll > 0.4) {
			roof = "steep";
		}
		const heights = { gable: 78, mansard: 58, spire: 0, steep: 104 };
		const roofHeight = heights[roof] + Math.floor(random() * 14);
		const bodyTop = SCENE.ground - PLINTH - floors * FLOOR;
		const doorSide = random() < 0.5 ? 0 : 1;
		return {
			building: {
				...base,
				bodyTop,
				chimney:
					random() < 0.7
						? round1(plot.x + plot.w * (random() < 0.5 ? 0.24 : 0.7))
						: null,
				floors,
				kind: "house",
				// Crooked, never falling over: up to about two degrees either way.
				lean: round1((random() - 0.5) * 0.7) / 10,
				roof,
				roofHeight,
				trim: colours.trim,
				wall: colours.wall,
			},
			slots: houseSlots(plot, floors, true, doorSide, bodyTop),
		};
	});
}

/** Take openings building by building until `count` are chosen. */
function pickSpread(
	drafts: Draft[],
	taken: Set<Slot>,
	count: number,
	random: () => number
): { building: Building; slot: Slot }[] {
	const pools = drafts.map((d) => ({
		building: d.building,
		slots: shuffled(
			d.slots.filter((s) => !taken.has(s)),
			random
		),
	}));
	const picked: { building: Building; slot: Slot }[] = [];
	while (picked.length < count && pools.some((p) => p.slots.length > 0)) {
		for (const pool of shuffled(pools, random)) {
			const slot = pool.slots.pop();
			if (slot && picked.length < count) {
				picked.push({ building: pool.building, slot });
			}
		}
	}
	return picked;
}

/**
 * The scene for a seed (the calendar's year). The tower's gate is door 25,
 * the shop's door is door 24; the other 23 numbers are scattered over the
 * remaining windows and doors, as on a paper advent calendar.
 */
export function buildScene(seed: number): SceneLayout {
	const random = seededRandom(seed);
	const drafts = draftBuildings(random);
	const fixed: { building: Building; day: number; slot: Slot }[] = [];
	for (const draft of drafts) {
		const gate = draft.slots.find((s) => s.kind === "gate");
		if (gate) {
			fixed.push({ building: draft.building, day: 25, slot: gate });
		}
		const shopDoor =
			draft.building.kind === "shop"
				? draft.slots.find((s) => s.kind === "door")
				: undefined;
		if (shopDoor) {
			fixed.push({ building: draft.building, day: 24, slot: shopDoor });
		}
	}
	const taken = new Set(fixed.map((f) => f.slot));
	const others = pickSpread(drafts, taken, 25 - fixed.length, random);
	const freeDays = shuffled(
		Array.from({ length: 25 }, (_, i) => i + 1).filter(
			(day) => !fixed.some((f) => f.day === day)
		),
		random
	);
	const numbered = [
		...fixed,
		...others.map((o, i) => ({ ...o, day: freeDays[i] ?? 0 })),
	];
	for (const n of numbered) {
		taken.add(n.slot);
	}
	const doors = numbered
		.map(({ building, day, slot }): PlacedDoor => {
			const lift = slot.y + slot.h / 2 - SCENE.ground;
			return {
				...slot,
				box: {
					h: slot.h,
					w: slot.w,
					x: round1(slot.x + building.lean * lift),
					y: slot.y,
				},
				building: building.id,
				day,
				numberScale: round1(1.05 + random() * 0.25),
				numberTilt: Math.round((random() - 0.5) * 14),
			};
		})
		.sort((a, b) => a.day - b.day);
	const buildings = drafts.map((d) => ({
		...d.building,
		decor: d.slots.filter((s) => !taken.has(s)),
	}));
	const backRow = Array.from({ length: 11 }, (_, i) => ({
		h: 70 + Math.floor(random() * 70),
		lit: random() < 0.6,
		roof: 26 + Math.floor(random() * 26),
		w: 70 + Math.floor(random() * 40),
		x: i * 112 - 20 + Math.floor(random() * 30),
	}));
	return {
		backRow,
		buildings,
		doors,
		lamps: [706, 872],
		tree: { height: 236, x: 790 },
	};
}
