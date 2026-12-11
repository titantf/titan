/**
 * Where a zone's tower stands in its real TF2 map. The course of every run
 * is known, so before a zone is shown every crate, every place the climber
 * stands, every hop (the right side and the wrong one) is checked against
 * the map's clearance grid, and the tower is stood on the nearest flat
 * ground to the zone's own stand where none of it touches the map. Turns
 * are kept to quarter turns, so boxes stay upright in map space.
 */

import type { Course, Zone } from "@hype/contracts/climb-engine";
import { ZONES } from "@hype/contracts/climb-engine";
import type { Box, Clearance, Vec3 } from "./clearance";
import {
	boxBlocked,
	groundUnder,
	restingY,
	skyAbove,
	wayBlocked,
} from "./clearance";
import {
	ARM_WAY,
	CAMERA,
	CRATE_H,
	crateBox,
	feetOn,
	hopSweep,
	hullBox,
	spot,
	unionBox,
} from "./layout";

/** Floors shown over the climber (world.ts draws this many ahead). */
export const FLOORS_AHEAD = 22;
/** Farthest from a zone's own stand the tower may move, in metres. */
const SEARCH = 48;
/** Candidate spots are this far apart, in metres. */
const LATTICE = 1;
/** Ground under the foot crate may be this uneven, in metres. */
const FLAT = 0.12;
/** A candidate that turns the map pays this many metres in the ranking,
 * so the zone's own view wins when it fits nearby. */
const TURN_COST = 18;
/** Floors the view from the camera's arm is checked on: it is free when
 * nothing of the map is on the line from the climber out to it. */
const VIEW_FLOORS = [0, 3, 6, 9, 12] as const;

/** How a zone's map stands: the map point under the foot crate (on the
 * ground) and the way the stage's front looks in the map. */
export interface Placement {
	facing: number;
	position: Vec3;
}

/** The stage's spot (world space) the placement's map point lands on. */
export function zoneFoot(course: Course, zone: Zone): Vec3 {
	return spot(course.at(zone.from).x, zone.from);
}

interface Frame {
	at: Vec3;
	cos: number;
	position: Vec3;
	sin: number;
}

function frameOf(placement: Placement, at: Vec3): Frame {
	return {
		at,
		cos: Math.round(Math.cos(placement.facing)),
		position: placement.position,
		sin: Math.round(Math.sin(placement.facing)),
	};
}

/** A stage point in map space. */
export function toMap(frame: Frame, p: Vec3): Vec3 {
	const x = p[0] - frame.at[0];
	const z = p[2] - frame.at[2];
	return [
		frame.position[0] + x * frame.cos + z * frame.sin,
		frame.position[1] + p[1] - frame.at[1],
		frame.position[2] - x * frame.sin + z * frame.cos,
	];
}

/** A stage box in map space (quarter turns keep it upright). */
export function boxToMap(frame: Frame, box: Box): Box {
	const a = toMap(frame, box.min);
	const b = toMap(frame, box.max);
	return {
		max: [Math.max(a[0], b[0]), b[1], Math.max(a[2], b[2])],
		min: [Math.min(a[0], b[0]), a[1], Math.min(a[2], b[2])],
	};
}

/** The map frame of a placement for a run's zone. */
export function placementFrame(
	placement: Placement,
	course: Course,
	zone: Zone
): Frame {
	return frameOf(placement, zoneFoot(course, zone));
}

/** The last floor a zone's map is shown under: the next zone's first
 * floors stand in it until that map stands, and the last zone goes on
 * until the tower is over everything the map has. */
function lastFloor(zone: number, grid: Clearance): number {
	const next = ZONES[zone + 1];
	if (next) {
		return next.from + FLOORS_AHEAD;
	}
	const { from } = ZONES[zone] as Zone;
	const height = skyAbove(grid) - grid.origin[1];
	return from + Math.ceil(height / CRATE_H) + FLOORS_AHEAD;
}

/** Pieces a hop is cut into for the map: a cell is half a metre, so
 * coarser boxes than the crates' check are enough, and still sweep. */
const MAP_PIECES = 8;

/** One floor's boxes in stage space, with the box round them all first:
 * when that one is clear, so is every box in it. */
export interface FloorBoxes {
	all: Box;
	boxes: Box[];
}

/** Every box of a zone's tower and climber in stage space, floor by floor,
 * the foot crate apart (it stands on the ground, checked by its own rule).
 * The wrong side's hop is in: a hop into the air, then a straight drop
 * that stops on whatever of the map is under it (fallRest). */
export function zoneBoxes(
	course: Course,
	zone: number,
	last: number,
	pieces = MAP_PIECES
): FloorBoxes[] {
	const { from } = ZONES[zone] as Zone;
	const floors: FloorBoxes[] = [];
	for (let floor = from; floor <= last; floor += 1) {
		const here = course.at(floor);
		const next = course.at(floor + 1);
		const feet = feetOn(here.x, floor);
		const boxes = [
			hullBox(feet),
			...hopSweep(feet, feetOn(next.x, floor + 1), pieces),
			...hopSweep(feet, feetOn(wrongSide(course, floor), floor + 1), pieces),
		];
		if (floor > from) {
			boxes.push(crateBox(here.x, floor));
		}
		floors.push({ all: boxes.reduce(unionBox), boxes });
	}
	return floors;
}

/** The tile a wrong step from a floor lands over (no crate there). */
export function wrongSide(course: Course, floor: number): number {
	const here = course.at(floor).x;
	return here + (here - course.at(floor + 1).x);
}

/** The candidates round a zone's stand, best first. */
function candidates(
	zone: Zone
): { cost: number; facing: number; x: number; z: number }[] {
	const out: { cost: number; facing: number; x: number; z: number }[] = [];
	const [sx, , sz] = zone.stand.position;
	for (let turn = 0; turn < 4; turn += 1) {
		const facing = zone.stand.facing + (turn * Math.PI) / 2;
		const turnCost = turn === 0 ? 0 : TURN_COST + (turn === 2 ? 2 : 0);
		for (let dx = -SEARCH; dx <= SEARCH; dx += LATTICE) {
			for (let dz = -SEARCH; dz <= SEARCH; dz += LATTICE) {
				const far = Math.hypot(dx, dz);
				if (far <= SEARCH) {
					out.push({ cost: far + turnCost, facing, x: sx + dx, z: sz + dz });
				}
			}
		}
	}
	return out.sort((a, b) => a.cost - b.cost);
}

/** The ground under the foot crate at a candidate, when it is flat. */
function footGround(grid: Clearance, frame: Frame, foot: Box): number | null {
	const flat = boxToMap(frame, foot);
	const ground = groundUnder(grid, flat);
	if (!ground || ground.high - ground.low > FLAT) {
		return null;
	}
	return ground.high;
}

/** Whether the camera sees the climber on the zone's first floors. */
function viewFree(grid: Clearance, frame: Frame, course: Course, from: number) {
	const d = CAMERA.distance;
	const arm: Vec3 = [ARM_WAY[0] * d, ARM_WAY[1] * d, ARM_WAY[2] * d];
	return VIEW_FLOORS.every((ahead) => {
		const floor = from + ahead;
		const feet = feetOn(course.at(floor).x, floor);
		const focus: Vec3 = [feet[0], feet[1] + 0.9, feet[2]];
		const eye: Vec3 = [focus[0] + arm[0], focus[1] + arm[1], focus[2] + arm[2]];
		return !wayBlocked(grid, toMap(frame, focus), toMap(frame, eye));
	});
}

/** The foot crate's box from the first cell over the ground's: the
 * ground's own cell is checked by the flatness rule instead. */
function overGround(grid: Clearance, box: Box, ground: number): Box {
	const cell = Math.floor((ground - grid.origin[1]) / grid.cell) + 1;
	const y = grid.origin[1] + cell * grid.cell;
	return {
		max: box.max,
		min: [box.min[0], Math.max(box.min[1], y), box.min[2]],
	};
}

/** Whether every floor's boxes are clear of the map. */
function floorsClear(grid: Clearance, frame: Frame, floors: FloorBoxes[]) {
	return floors.every(
		({ all, boxes }) =>
			!boxBlocked(grid, boxToMap(frame, all)) ||
			boxes.every((box) => !boxBlocked(grid, boxToMap(frame, box)))
	);
}

/** Candidates checked between two yields of `searchPlacement`. */
const SLICE = 40;

/**
 * Finds a zone's placement for a run, yielding every few candidates so a
 * browser can spread the work over idle time. The best clear candidate
 * with a free view wins; else the best clear one; else (never seen in the
 * sweep test) the tower stands over the top of the map, where nothing can
 * touch it.
 */
export function* searchPlacement(
	grid: Clearance,
	course: Course,
	zoneIndex: number
): Generator<undefined, Placement> {
	const zone = ZONES[zoneIndex] as Zone;
	const at = zoneFoot(course, zone);
	const floors = zoneBoxes(course, zoneIndex, lastFloor(zoneIndex, grid));
	const foot = crateBox(course.at(zone.from).x, zone.from);
	let clear: Placement | null = null;
	let checked = 0;
	for (const candidate of candidates(zone)) {
		checked += 1;
		if (checked % SLICE === 0) {
			yield;
		}
		const probe: Placement = {
			facing: candidate.facing,
			position: [candidate.x, 0, candidate.z],
		};
		const ground = footGround(grid, frameOf(probe, at), foot);
		if (ground === null) {
			continue;
		}
		const placement: Placement = {
			facing: candidate.facing,
			position: [candidate.x, ground, candidate.z],
		};
		const frame = frameOf(placement, at);
		if (
			boxBlocked(grid, overGround(grid, boxToMap(frame, foot), ground)) ||
			!floorsClear(grid, frame, floors)
		) {
			continue;
		}
		if (viewFree(grid, frame, course, zone.from)) {
			return placement;
		}
		clear ??= placement;
	}
	if (clear) {
		return clear;
	}
	return {
		facing: zone.stand.facing,
		position: [
			zone.stand.position[0],
			skyAbove(grid) + 1,
			zone.stand.position[2],
		],
	};
}

/** Runs a search to its end at once (tests, and a browser out of time). */
export function placeNow(
	grid: Clearance,
	course: Course,
	zoneIndex: number
): Placement {
	const search = searchPlacement(grid, course, zoneIndex);
	for (;;) {
		const step = search.next();
		if (step.done) {
			return step.value;
		}
	}
}

/** Where a climber who fell from `feet` (stage space) comes to rest on
 * the map, as the stage y of his feet. */
export function fallRest(grid: Clearance, frame: Frame, feet: Vec3): number {
	const rest = restingY(grid, boxToMap(frame, hullBox(feet)));
	return rest - frame.position[1] + frame.at[1];
}

export type { Frame as PlacementFrame };
