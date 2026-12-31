// pets_tf2 (#1861): a pet never stands inside its owner, whatever its size. pets_tf2/space-pure.sp has only
// numbers in it, so this file runs the real plugin code as JavaScript with owners who stand, walk, turn and run
// into their pet. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadSpace } from "./pets-pure";

const ROOT = join(import.meta.dir, "..", "..");
const read = (rel: string) =>
	readFileSync(join(ROOT, rel), "utf8").replaceAll("\r\n", "\n");

const CONFIG = read("game/server/plugins/pets_tf2/config.sp");
const SPACE = read("game/server/plugins/pets_tf2/space.sp");
const MOVE = read("game/server/plugins/pets_tf2/move.sp");
const WALK = read("game/server/plugins/pets_tf2/walk.sp");
const PACE = read("game/server/plugins/pets_tf2/walk-pace.sp");
const PLUGIN = read("game/server/plugins/pets_tf2.sp");

type Vec = [x: number, y: number, z: number];
type Flat = [x: number, y: number];
interface Space {
	Space_Aside: (
		pos: Vec,
		owner: Vec,
		ownerVel: Vec,
		least: number,
		going: boolean,
		side: number,
		goal: Vec
	) => boolean;
	Space_Beside: (ownerSpeed: number, now: number, from: number) => boolean;
	Space_Far: (grow: number) => number;
	Space_Grow: (least: number) => number;
	Space_Least: (reach: number, ownerScale: number) => number;
	Space_Look: (
		ownerSpeed: number,
		now: number,
		next: number,
		stood: boolean
	) => boolean;
	Space_Move: (
		pos: Vec,
		vel: Vec,
		owner: Vec,
		ownerVel: Vec,
		spot: Flat,
		least: number,
		side: number,
		top: number,
		step: number
	) => void;
	Space_Reach: (
		minX: number,
		minY: number,
		maxX: number,
		maxY: number
	) => number;
	Space_Spot: (
		owner: Vec,
		ownerVel: Vec,
		ahead: Flat,
		side: number,
		grow: number,
		behind: number,
		spot: Flat
	) => void;
	Space_Start: (grow: number) => number;
	Space_StartFar: (grow: number) => number;
	Space_Stays: (from: number, least: number, moved: number) => boolean;
	Space_Stop: (grow: number) => number;
}

const space = loadSpace<Space>();
const STEP = 3 / 66.67; // a flying pet moves every third tick
const TOP = 450; // MOVE_SPEED

/** Half a model's length and width at its own scale, as measured on a server, and the owner's `size`. */
const CASES: [name: string, long: number, wide: number, owner: number][] = [
	["Seal (Tiny)", 18.7, 11.3, 1],
	["a class pet", 10, 18, 1],
	["Seal", 62, 38, 1],
	["Seal (Mega), the biggest", 623, 377, 1],
	["Seal (Tiny) of a big owner", 18.7, 11.3, 2],
	["Seal (Mega) of a big owner", 623, 377, 2],
	["Seal of a small owner", 62, 38, 0.5],
];

const SMALL: [long: number, wide: number][] = [
	[18.7, 11.3],
	[10, 18],
	[14, 9],
];

interface Pet {
	grow: number;
	half: number;
	least: number;
	long: number;
	moving: boolean;
	pos: Vec;
	side: number;
	starts: number;
	vel: Vec;
	wide: number;
	yaw: number;
}

function distance(a: Flat | Vec, b: Flat | Vec) {
	return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function petBeside(long: number, wide: number, ownerScale: number): Pet {
	const least = space.Space_Least(
		space.Space_Reach(-long, -wide, long, wide),
		ownerScale
	);
	const grow = space.Space_Grow(least);
	const spot: Flat = [0, 0];
	space.Space_Spot([0, 0, 0], [0, 0, 0], [1, 0], 1, grow, 0, spot);
	return {
		least,
		grow,
		long,
		half: 24 * ownerScale,
		moving: false,
		pos: [spot[0], spot[1], 0],
		side: 1,
		starts: 0,
		vel: [0, 0, 0],
		wide,
		yaw: 0,
	};
}

/** The pet's box, turned to where it looks, and the owner's box, which never turns, have a line between them. */
function apart(pet: Pet, owner: Vec) {
	const x = pet.pos[0] - owner[0];
	const y = pet.pos[1] - owner[1];
	const cos = Math.cos(pet.yaw);
	const sin = Math.sin(pet.yaw);
	const { half, long, wide } = pet;
	const lines: [far: number, reach: number][] = [
		[x, half + Math.abs(long * cos) + Math.abs(wide * sin)],
		[y, half + Math.abs(long * sin) + Math.abs(wide * cos)],
		[x * cos + y * sin, long + half * (Math.abs(cos) + Math.abs(sin))],
		[-x * sin + y * cos, wide + half * (Math.abs(cos) + Math.abs(sin))],
	];
	return lines.some(([far, reach]) => Math.abs(far) >= reach);
}

/** One move, as Move_Think does it. */
function move(pet: Pet, owner: Vec, vel: Vec, ahead: Flat, behind = 0) {
	const x = pet.pos[0] - owner[0];
	const y = pet.pos[1] - owner[1];
	const beside = x * ahead[1] - y * ahead[0];
	if (beside * pet.side < -30 * pet.grow) {
		pet.side = -pet.side;
	}
	const spot: Flat = [0, 0];
	space.Space_Spot(owner, vel, ahead, pet.side, pet.grow, behind, spot);
	const gap = () => distance(spot, pet.pos);
	const away = Math.hypot(x - vel[0] * STEP, y - vel[1] * STEP);
	if (
		!pet.moving &&
		(gap() > space.Space_Start(pet.grow) ||
			away > space.Space_StartFar(pet.grow) ||
			away < pet.least - 1)
	) {
		pet.moving = true;
		pet.starts += 1;
	}
	if (!pet.moving) {
		return;
	}
	const speed = Math.hypot(vel[0], vel[1]);
	space.Space_Move(
		pet.pos,
		pet.vel,
		owner,
		vel,
		spot,
		pet.least,
		pet.side,
		Math.max(TOP, speed * 1.4),
		STEP
	);
	const pace = Math.hypot(pet.vel[0], pet.vel[1]);
	if (pace > 25) {
		pet.yaw = Math.atan2(pet.vel[1], pet.vel[0]);
	}
	if (speed < 20 && gap() < space.Space_Stop(pet.grow) && pace < 12) {
		pet.moving = false;
		pet.vel = [0, 0, 0];
	}
}

/** The owner goes `speed` for `seconds`, turning `turn` radians a second; every step must leave them free. */
function go(
	pet: Pet,
	owner: Vec,
	from: number,
	way: { behind?: number; seconds: number; speed: number; turn?: number }
) {
	let dir = from;
	let overlaps = 0;
	let nearest = Number.POSITIVE_INFINITY;
	for (let i = 0; i < way.seconds / STEP; i += 1) {
		dir += (way.turn ?? 0) * STEP;
		const ahead: Flat = [Math.cos(dir), Math.sin(dir)];
		const vel: Vec = [ahead[0] * way.speed, ahead[1] * way.speed, 0];
		move(pet, owner, vel, ahead, way.behind);
		owner[0] += vel[0] * STEP;
		owner[1] += vel[1] * STEP;
		overlaps += apart(pet, owner) ? 0 : 1;
		nearest = Math.min(nearest, distance(pet.pos, owner));
	}
	return { dir, nearest, overlaps };
}

/**
 * The owner walks and stops after 4 seconds, and the walls beside them end or begin (`into`) `last` seconds before that.
 * As Move_Think looks for them: every 0.3 s from `first` on, and for a second after the last one. How often the pet speeds up again
 * once it slowed down beside them.
 */
function pastWalls(
	pet: Pet,
	speed: number,
	last: number,
	into: boolean,
	first: number
) {
	const owner: Vec = [0, 0, 0];
	const stop = 4;
	if (!into) {
		pet.pos = [-pet.least, 0, 0];
	}
	let behind = into ? 0 : pet.least;
	let from = 0;
	let look = first;
	let stood = false;
	let slow = false;
	let again = 0;
	for (let now = 0; now < stop + 6; now += STEP) {
		const vel: Vec = [now < stop ? speed : 0, 0, 0];
		if (space.Space_Look(vel[0], now, look, stood)) {
			look = now + 0.3;
			const walls = into ? now >= stop - last : now < stop - last;
			from = walls ? now + 1 : from;
			if (walls || space.Space_Beside(vel[0], now, from)) {
				behind = walls ? pet.least : 0;
			}
		}
		stood = vel[0] <= 40;
		move(pet, owner, vel, [1, 0], pet.grow > 1 ? behind : 0);
		owner[0] += vel[0] * STEP;
		const pace = Math.hypot(pet.vel[0], pet.vel[1]);
		if (now >= stop) {
			again += slow && pace > 60 ? 1 : 0;
			slow = pace < 40 || (slow && pace <= 60);
		}
	}
	return again;
}

describe("the distance goes by the size", () => {
	test("small pets keep the place they had", () => {
		for (const [long, wide] of SMALL) {
			const pet = petBeside(long, wide, 1);
			expect(pet.grow).toBe(1);
			expect(pet.pos.map(Math.round)).toEqual([-30, -60, 0]);
			expect(space.Space_Start(pet.grow)).toBe(72);
			expect(space.Space_StartFar(pet.grow)).toBeCloseTo(120);
			expect(space.Space_Stop(pet.grow)).toBe(8);
			expect(space.Space_Far(pet.grow)).toBe(1024);
		}
	});

	test("a bigger pet or owner means further away, and the limits go along in order", () => {
		let before = 0;
		for (const long of [40, 80, 160, 320, 640]) {
			const { grow, least } = petBeside(long, long / 2, 1);
			const rest = 67 * grow;
			expect(rest).toBeGreaterThan(before);
			before = rest;
			// It rests outside the owner by more than the little it may be off when it stops, and starts, is
			// called back and put back at ever longer distances.
			expect(rest).toBeGreaterThanOrEqual(least + 4);
			const startFar = space.Space_StartFar(grow);
			expect(space.Space_Start(grow)).toBeGreaterThan(
				space.Space_Stop(grow) * 4
			);
			expect(startFar).toBeGreaterThan(rest + 50);
			expect(space.Space_Far(grow)).toBeGreaterThan(startFar + 500);
		}
		const { grow: normal } = petBeside(62, 38, 1);
		expect(petBeside(62, 38, 2).grow).toBeGreaterThan(normal);
		expect(petBeside(62, 38, 0.5).grow).toBeLessThan(normal);
	});
});

describe.each(CASES)("%s is never inside its owner", (_, long, wide, scale) => {
	test("standing: it rests, whichever way it looks", () => {
		const pet = petBeside(long, wide, scale);
		const owner: Vec = [0, 0, 0];
		expect(go(pet, owner, 0, { seconds: 5, speed: 0 }).overlaps).toBe(0);
		expect(pet.starts).toBe(0);
		for (let look = 0; look < 32; look += 1) {
			pet.yaw = (look / 32) * 2 * Math.PI;
			expect(apart(pet, owner)).toBe(true);
		}
	});

	test("walking, turning, turning back, and it comes to rest once", () => {
		for (const speed of [100, 230, 300, 400, 520]) {
			for (const turn of [0, 0.6, -0.6, 2.5, -2.5]) {
				const pet = petBeside(long, wide, scale);
				const owner: Vec = [0, 0, 0];
				let dir = 0;
				for (const part of [
					{ seconds: 3, speed },
					{ seconds: 4, speed, turn },
					{ seconds: 0.5, speed: 0 },
				]) {
					const { dir: next, overlaps } = go(pet, owner, dir, part);
					expect([speed, turn, overlaps]).toEqual([speed, turn, 0]);
					dir = next;
				}
				// Straight back, through where the pet is.
				const back = go(pet, owner, dir + Math.PI, { seconds: 4, speed });
				expect([speed, turn, back.overlaps]).toEqual([speed, turn, 0]);
				expect(back.nearest).toBeGreaterThan(pet.least - 1.01);
				go(pet, owner, back.dir, { seconds: 20, speed: 0 });
				expect([speed, turn, pet.moving]).toEqual([speed, turn, false]);
				const { starts } = pet;
				const rest = go(pet, owner, back.dir, { seconds: 10, speed: 0 });
				expect([pet.starts - starts, rest.overlaps]).toEqual([0, 0]);
			}
		}
	});

	test("its owner runs right into it from every side", () => {
		for (let from = 0; from < 24; from += 1) {
			const pet = petBeside(long, wide, scale);
			const angle = (from / 24) * 2 * Math.PI;
			const far = pet.least + 5;
			const owner: Vec = [
				pet.pos[0] - far * Math.cos(angle),
				pet.pos[1] - far * Math.sin(angle),
				0,
			];
			const { overlaps } = go(pet, owner, angle, { seconds: 5, speed: 320 });
			expect([from, overlaps]).toEqual([from, 0]);
		}
	});

	test("in a narrow place it goes behind them, not through them", () => {
		const pet = petBeside(long, wide, scale);
		const owner: Vec = [0, 0, 0];
		const behind = pet.least;
		const { nearest, overlaps } = go(pet, owner, 0, {
			behind,
			seconds: 6,
			speed: 200,
		});
		expect(overlaps).toBe(0);
		expect(nearest).toBeGreaterThan(pet.least - 1.01);
		expect(owner[0] - pet.pos[0]).toBeGreaterThan(pet.least * 0.9);
		// And when they turn round there, it goes round to their other side.
		const turned = go(pet, owner, Math.PI, { behind, seconds: 12, speed: 200 });
		expect(turned.overlaps).toBe(0);
		expect(pet.pos[0] - owner[0]).toBeGreaterThan(pet.least * 0.9);
	});

	test("it comes to rest once when they stop just in or out of a narrow place", () => {
		for (const speed of [100, 240, 400]) {
			for (let last = 0; last <= 1.5; last += 0.05) {
				for (const first of [0, 0.1, 0.2]) {
					for (const into of [false, true]) {
						const pet = petBeside(long, wide, scale);
						const again = pastWalls(pet, speed, last, into, first);
						const way = [speed, last, first, into];
						expect([...way, again]).toEqual([...way, 0]);
					}
				}
			}
		}
	});

	test("it looks at the walls while they walk, and once when they stand", () => {
		expect(space.Space_Look(200, 1, 1.2, false)).toBe(false);
		expect(space.Space_Look(200, 1.2, 1.2, false)).toBe(true);
		expect(space.Space_Look(0, 1, 1.2, false)).toBe(true);
		expect(space.Space_Look(0, 9, 1.2, true)).toBe(false);
	});

	test("a walking one steps aside for them, else stays", () => {
		const { least } = petBeside(long, wide, scale);
		const goal: Vec = [0, 0, 0];
		const still: Vec = [0, 0, 0];
		const aside = (at: Vec, vel: Vec, going = false) =>
			space.Space_Aside(at, still, vel, least, going, 1, goal);
		expect(aside([least + 5, 0, 0], still)).toBe(false);
		expect(aside([least - 5, 0, 0], still)).toBe(true);
		expect(goal[0]).toBeGreaterThan(least);
		// Walking to it: out of their way. Walking off: nothing.
		const pos: Vec = [least + 40, 10, 0];
		expect(aside(pos, [300, 0, 0])).toBe(true);
		expect(goal[1]).toBeGreaterThan(least);
		expect(aside(pos, [-300, 0, 0])).toBe(false);
		// Once it goes, it goes on a bit further than it must, so it does not start again at once.
		expect(aside([least + 5, 0, 0], still, true)).toBe(true);
		expect(aside([least + 20, 0, 0], still, true)).toBe(false);
	});

	test("with a wall behind it, it goes no second time while they stand (#5491)", () => {
		const { least } = petBeside(long, wide, scale);
		expect(space.Space_Stays(least - 5, least, 0)).toBe(true);
		// They moved, or it is still well inside them: it tries again.
		expect(space.Space_Stays(least - 5, least, 30)).toBe(false);
		expect(space.Space_Stays(least - 30, least, 0)).toBe(false);
		expect(PACE).toContain("going && !stands ? -1 : 0");
		expect(PACE).toContain("g_AsideEnded[client] && Space_Stays(");
	});
});

describe("the plugin uses it", () => {
	test("for flying and walking pets, new ones and ones that are put back", () => {
		expect(MOVE).toContain(
			"Space_Move(move.pos, move.vel, owner, ownerVel, spot, least"
		);
		expect(MOVE).toContain("> Space_Far(grow)");
		expect(MOVE).toContain("away < least - 1.0");
		expect(MOVE).toContain(
			"behind > 0.0 || Space_Beside(ownerSpeed, now, move.roomFrom)"
		);
		expect(MOVE).toContain("Space_Look(ownerSpeed, now, move.nextRoom, keeps)");
		expect(PACE).toContain("Space_Aside(pos, owner, ownerVel, least");
		expect(WALK).toContain("NPC_FAR + further");
		expect(read("game/server/plugins/pets_tf2/pet.sp")).toContain(
			"Space_Near(client, type, pos);"
		);
	});

	test("with the size of every pet read after the animation names, and the biggest in the log", () => {
		const names = CONFIG.indexOf("= Anim_CheckAll();");
		expect(names).toBeGreaterThan(-1);
		expect(CONFIG.indexOf("\tSpace_MeasureAll(); ")).toBeGreaterThan(names);
		expect(PLUGIN).toContain('#include "pets_tf2/space-pure.sp"');
		expect(SPACE).toContain('Prop_Send, "m_flModelScale"'); // the owner's own size
		expect(SPACE).toContain("[pets] distance: ");
	});
});
