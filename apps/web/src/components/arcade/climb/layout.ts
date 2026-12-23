/**
 * Where the Climb's tower and climber stand in the stage, in metres: the
 * crates of every floor, the climber's hull (the upright box his drawn
 * model is held inside), and the way a hop moves him. One place for the
 * shapes, so the world draws exactly what the placement and the sweep test
 * check. No three.js and no drawing in here.
 */

import type { Box, Vec3 } from "./clearance";

/** A crate's height: the climber clears one per hop. */
export const CRATE_H = 0.95;

/** The two crates' sizes (x, y, z) as their models are drawn, before they
 * are scaled to one floor's height (models.ts CLIMB_CRATES, same order). */
export const CRATE_MODEL_SIZE = [
	[1.086, 0.984, 1.844],
	[1.315, 1.092, 1.158],
] as const;

/**
 * The climber's hull: an upright cylinder round his feet, as a radius and a
 * height. Every class, in every pose the Climb plays, with what it holds
 * and wears, is drawn inside it (world.ts scales a model down that would
 * reach out of it), so a hull that is clear means a model that is clear.
 * Class is only a look: every class has this same hull.
 */
export const HULL = { height: 2.05, radius: 0.62 } as const;

/** The camera's arm out from the climber: three-quarters on, a little
 * above (camera-rig.ts draws it, placement.ts keeps it clear of the map). */
export const CAMERA = { distance: 7.8, pitch: 0.3, yaw: 0.42 } as const;

/** The camera's way out from what it looks at, as a unit vector. */
export const ARM_WAY: Vec3 = [
	Math.sin(CAMERA.yaw) * Math.cos(CAMERA.pitch),
	Math.sin(CAMERA.pitch),
	Math.cos(CAMERA.yaw) * Math.cos(CAMERA.pitch),
];

/** Floors ahead that decide which way a tower leans on the start screen. */
export const LEAN_FLOORS = 4;

/**
 * How far right the scene stands while the start or the result panel covers
 * the left of a wide screen, as a share of its width. `lean` is where the
 * tower goes over the next floors, in tiles: one that climbs to the left
 * would stand behind the words, so it starts farther right; one that climbs
 * to the right already keeps clear.
 */
export function panelAside(lean: number): number {
	return Math.min(0.3, Math.max(0, 0.16 - lean * 0.04));
}

/** Room left between the hull and a crate it stands beside. */
const GAP = 0.06;

/** The control point cap on every tenth floor lifts the climber this much. */
export const CAP_LIFT = 0.06;

/** How high a hop lifts the climber over the crate he lands on. */
const HOP_LIFT = 0.25;

/** A crate's half width (x) and half depth (z) once scaled to a floor. */
export function crateHalf(pick: number): { x: number; z: number } {
	const [x, y, z] = CRATE_MODEL_SIZE[pick % 2] as (typeof CRATE_MODEL_SIZE)[0];
	const scale = CRATE_H / y;
	return { x: (x * scale) / 2, z: (z * scale) / 2 };
}

const HALVES = [crateHalf(0), crateHalf(1)];
const WIDEST = Math.max(...HALVES.map((half) => half.x));
const DEEPEST = Math.max(...HALVES.map((half) => half.z));

/** Sideways step between floors: the hull standing on one crate is clear
 * of the crate beside it. */
export const STEP_X = WIDEST + HULL.radius + GAP;
/** How far each floor stands back from the camera: the crate two floors up
 * (right over the climber when the path zigzags) is behind his hull. */
export const STEP_BACK = (DEEPEST + HULL.radius + GAP) / 2;

/** Which crate model a floor is built of. */
export function cratePick(x: number, floor: number): number {
	return Math.abs(x + floor) % 2;
}

/** The middle of a floor's crate, at its foot, in stage space. */
export function spot(x: number, floor: number): Vec3 {
	return [x * STEP_X, floor * CRATE_H, -floor * STEP_BACK];
}

/** The crate of a floor. */
export function crateBox(x: number, floor: number): Box {
	const [cx, cy, cz] = spot(x, floor);
	const half = HALVES[cratePick(x, floor)] as { x: number; z: number };
	return {
		max: [cx + half.x, cy + CRATE_H, cz + half.z],
		min: [cx - half.x, cy, cz - half.z],
	};
}

/** The hull with the climber's feet at `feet`. */
export function hullBox(feet: Vec3): Box {
	const r = HULL.radius;
	return {
		max: [feet[0] + r, feet[1] + HULL.height, feet[2] + r],
		min: [feet[0] - r, feet[1], feet[2] - r],
	};
}

/** The smallest box round two boxes. */
export function unionBox(a: Box, b: Box): Box {
	return {
		max: [
			Math.max(a.max[0], b.max[0]),
			Math.max(a.max[1], b.max[1]),
			Math.max(a.max[2], b.max[2]),
		],
		min: [
			Math.min(a.min[0], b.min[0]),
			Math.min(a.min[1], b.min[1]),
			Math.min(a.min[2], b.min[2]),
		],
	};
}

/** Where the climber's feet are on a floor's crate (a capped floor lifts
 * them onto the cap). */
export function feetOn(x: number, floor: number): Vec3 {
	const [cx, cy, cz] = spot(x, floor);
	const lift = floor > 0 && floor % 10 === 0 ? CAP_LIFT : 0;
	return [cx, cy + CRATE_H + lift, cz];
}

const ease = (k: number) => k * k * (3 - 2 * k);
const part = (k: number, from: number, to: number) =>
	Math.min(1, Math.max(0, (k - from) / (to - from)));

/**
 * The feet through a hop, `k` from 0 to 1. A hop never cuts a corner: it
 * rises first, clear of the crate it lands on, then moves across, then
 * back, then settles. The crate two floors up is behind the hull until the
 * move across is done, and the one beside is under it before it comes
 * down, so the hull never passes through a crate.
 */
export function hopFeet(from: Vec3, to: Vec3, k: number): Vec3 {
	const top = Math.max(from[1], to[1]) + HOP_LIFT;
	const rise = ease(part(k, 0, 0.35));
	const across = ease(part(k, 0.3, 0.7));
	const back = ease(part(k, 0.65, 0.88));
	const settle = ease(part(k, 0.82, 1));
	const y =
		k < 0.82 ? from[1] + (top - from[1]) * rise : top + (to[1] - top) * settle;
	return [
		from[0] + (to[0] - from[0]) * across,
		y,
		from[2] + (to[2] - from[2]) * back,
	];
}

/** Hop samples: close enough that the hull moves a few centimetres
 * between two. */
export const HOP_SAMPLES = 48;

/**
 * The boxes the hull sweeps through a hop, in `pieces` boxes that each
 * cover a run of samples and the way between them, so no thin wall can sit
 * between two samples. More pieces fit the path closer.
 */
export function hopSweep(from: Vec3, to: Vec3, pieces = HOP_SAMPLES): Box[] {
	const boxes: Box[] = [];
	const per = HOP_SAMPLES / pieces;
	let box = hullBox(from);
	for (let i = 1; i <= HOP_SAMPLES; i += 1) {
		box = unionBox(box, hullBox(hopFeet(from, to, i / HOP_SAMPLES)));
		if (i % per === 0 || i === HOP_SAMPLES) {
			boxes.push(box);
			box = hullBox(hopFeet(from, to, i / HOP_SAMPLES));
		}
	}
	return boxes;
}
