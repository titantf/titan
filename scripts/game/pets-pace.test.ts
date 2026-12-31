// pets_tf2 (#2023): a walking pet goes to its spot in one way, slower and slower, and stays there. The real numbers of
// space-pure.sp steer a model of a NextBot here: it thinks every fourth tick, speeds up by 2000 a second and has no
// brake: it only stops when nothing told it to go for a quarter of a second. The real one is in the workflow "Pets walk on a server". `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadSpace } from "./pets-pure";

type Vec = [x: number, y: number, z: number];
interface Pace {
	SPACE_NORMAL: number;
	Space_Aside: (
		pos: Vec,
		owner: Vec,
		ownerVel: Vec,
		least: number,
		going: boolean,
		side: number,
		goal: Vec
	) => boolean;
	Space_Grow: (least: number) => number;
	Space_Turn: (pos: Vec, to: Vec, turn: number) => void;
	WALK_KEEPS: number;
	WALK_REST: number;
	WALK_START: number;
	Walk_Brake: (left: number) => number;
	Walk_Fall: (
		left: number,
		high: number,
		down: number,
		gravity: number,
		slows: number
	) => number;
	Walk_Leaves: (pos: Vec, owner: Vec, ownerVel: Vec) => number;
	Walk_Round: (longer: number, away: number) => number;
	Walk_Speed: (left: number, leaves: number, top: number) => number;
	Walk_Stands: (
		stood: boolean,
		away: number,
		rest: number,
		start: number,
		leaves: number,
		speed: number,
		came: boolean
	) => boolean;
	Walk_Steer: (vel: Vec, wayX: number, wayY: number, slower: number) => void;
}

const pace = loadSpace<Pace>();
const plugin = (file: string) =>
	readFileSync(
		join(import.meta.dir, "../../game/server/plugins/pets_tf2", file),
		"utf8"
	).replaceAll("\r\n", "\n");

const TICK = 0.015;
const THINK = 0.06;
const SLOWER = 2400 * TICK; // PACE_SLOWS
const PUSH = 2000; // flAcceleration
const STOPS = 0.25; // ILocomotion::IsAttemptingToMove: this long after its last step its speed is 0
const flat = (a: Vec, b: Vec) => Math.hypot(b[0] - a[0], b[1] - a[1]);

class Walker {
	goes = false;
	most = 1;
	nearest = Number.POSITIVE_INFINITY;
	owner: Vec = [0, 0, 0];
	pos: Vec;
	stands = false;
	starts = 0;
	backs = 0;
	readonly least: number;
	readonly rest: number;
	readonly start: number;
	private aside = false;
	private asked = 0;
	private goal: Vec | undefined;
	private moves = false;
	private part: Vec;
	private still = 0;
	private tick = 0;
	private readonly vel: Vec = [0, 0, 0];
	private way: [number, number] | undefined;

	constructor(least: number, mood: number, from: Vec) {
		const further = pace.SPACE_NORMAL * (pace.Space_Grow(least) - 1);
		this.least = least;
		this.rest = pace.WALK_REST + further;
		this.start = pace.WALK_START * mood + further;
		this.pos = [...from];
		this.part = [...from];
	}

	/** As Pace_Set. */
	private set(want: number, goal?: Vec) {
		const speed = Math.hypot(this.vel[0], this.vel[1]);
		this.most = Math.max(want, speed - SLOWER, 1);
		const way = goal ? flat(this.pos, goal) : 0;
		if (goal && way > 1) {
			const x = (goal[0] - this.pos[0]) / way;
			const y = (goal[1] - this.pos[1]) / way;
			pace.Walk_Steer(this.vel, x, y, SLOWER);
		}
		this.cut();
		this.goal = goal;
	}

	private cut() {
		const speed = Math.hypot(this.vel[0], this.vel[1]);
		if (speed > this.most) {
			this.vel[0] *= this.most / speed;
			this.vel[1] *= this.most / speed;
		}
	}

	/** As Npc_Think on a flat floor. */
	private think(vel: Vec) {
		const away = flat(this.pos, this.owner);
		const leaves = pace.Walk_Leaves(this.pos, this.owner, vel);
		const speed = Math.hypot(this.vel[0], this.vel[1]);
		const { least, owner, pos, rest, start } = this;
		this.stands = pace.Walk_Stands(
			this.stands,
			away,
			rest,
			start,
			leaves,
			speed,
			false
		);
		const goal: Vec = [0, 0, 0];
		this.aside = pace.Space_Aside(pos, owner, vel, least, this.aside, 1, goal);
		if (this.aside) {
			this.stands = away <= start;
			this.set(Math.min(450, 1.5 * pace.Walk_Brake(flat(pos, goal))), goal);
		} else if (this.stands) {
			this.set(0);
		} else {
			const top = Math.min(
				600,
				Math.max(450, Math.hypot(vel[0], vel[1]) * 1.15)
			);
			const left = away - rest - leaves * pace.WALK_KEEPS;
			this.set(pace.Walk_Speed(left, leaves, top), [...owner]);
		}
	}

	/** A think of the NextBot: it pushes itself on, and moves. */
	private step() {
		const { goal, pos, vel } = this;
		if (goal) {
			this.asked = this.tick;
		} else if ((this.tick - this.asked) * TICK >= STOPS) {
			vel[0] = 0;
			vel[1] = 0;
		}
		const way = goal ? flat(pos, goal) : 0;
		if (goal && way > 0.01) {
			const x = (goal[0] - pos[0]) / way;
			const y = (goal[1] - pos[1]) / way;
			const along = vel[0] * x + vel[1] * y;
			if (along < this.most) {
				const push = PUSH * (1 - (Math.max(along, 0) / this.most) ** 4);
				vel[0] += push * x * THINK;
				vel[1] += push * y * THINK;
			}
		}
		pos[0] += vel[0] * THINK;
		pos[1] += vel[1] * THINK;
		this.cut();
	}

	private look() {
		if (Math.hypot(this.vel[0], this.vel[1]) > 15) {
			this.starts += this.moves ? 0 : 1;
			this.moves = true;
			this.still = 0;
		} else {
			this.still += 1;
			this.moves &&= this.still < 3;
		}
		const part = flat(this.part, this.pos);
		if (part > 8) {
			const x = (this.pos[0] - this.part[0]) / part;
			const y = (this.pos[1] - this.part[1]) / part;
			if (this.way && this.way[0] * x + this.way[1] * y < -0.5) {
				this.backs += 1;
			}
			this.way = [x, y];
			this.part = [...this.pos];
		}
	}

	/** Its owner goes this way for some seconds; what the pet did meanwhile. */
	go(seconds: number, x: number, y: number) {
		this.starts = 0;
		this.backs = 0;
		this.way = undefined;
		this.moves = false;
		this.nearest = Number.POSITIVE_INFINITY;
		for (let i = 0; i < seconds / TICK; i += 1) {
			this.owner[0] += x * TICK;
			this.owner[1] += y * TICK;
			this.think([x, y, 0]);
			this.tick += 1;
			if (this.tick % 4 === 0) {
				this.step();
				this.look();
			}
			this.nearest = Math.min(this.nearest, flat(this.pos, this.owner));
		}
	}
}

/** Space_Least of a tiny, a normal and a big pet, and of the biggest. */
const SIZES = [45, 62, 130, 700];
const MOODS = [0.75, 1, 1.5];
const SPEEDS = [100, 240, 400, 520];
const every = SIZES.flatMap((least) =>
	MOODS.flatMap((mood) => SPEEDS.map((speed) => ({ least, mood, speed })))
);

describe("a walking pet comes to rest in one go", () => {
	test("from afar: one way, not too near, and it stays", () => {
		for (const { least, mood } of every) {
			const pet = new Walker(least, mood, [-1500, 200, 0]);
			pet.go(6, 0, 0);
			expect([least, mood, pet.starts, pet.backs]).toEqual([least, mood, 1, 0]);
			expect(pet.stands).toBe(true);
			expect(pet.nearest).toBeGreaterThan(pet.least);
			expect(Math.abs(pet.nearest - pet.rest)).toBeLessThan(8);
			pet.go(5, 0, 0);
			expect(pet.starts).toBe(0);
		}
	});

	test("its owner walks and stops, turns off and stops, and walks into it", () => {
		for (const { least, mood, speed } of every) {
			const pet = new Walker(least, mood, [-1500, 200, 0]);
			pet.go(6, 0, 0);
			for (const [seconds, x, y] of [
				[2, 1, 0],
				[1.5, -0.7, -0.7],
				[0.9, -1, 0.2],
				[1.2, 0.3, 1],
			] as const) {
				pet.go(seconds, x * speed, y * speed);
				pet.go(4, 0, 0);
				const what = [least, mood, speed, x];
				expect([...what, pet.backs, pet.starts > 1]).toEqual([
					...what,
					0,
					false,
				]);
				expect(pet.stands).toBe(true);
				expect(flat(pet.pos, pet.owner)).toBeGreaterThan(pet.least - 1);
				pet.go(4, 0, 0);
				expect([...what, pet.starts]).toEqual([...what, 0]);
			}
		}
	});

	test("it stays until its owner is clearly further away, and stops well before that", () => {
		for (const { least, mood } of every) {
			const { rest, start } = new Walker(least, mood, [0, 0, 0]);
			expect(start - rest).toBeGreaterThan(20);
			expect(rest).toBeGreaterThan(least);
			const stands = (
				stood: boolean,
				away: number,
				leaves: number,
				speed: number,
				came = false
			) => pace.Walk_Stands(stood, away, rest, start, leaves, speed, came);
			expect(stands(true, start - 1, 300, 0)).toBe(true);
			expect(stands(true, start + 1, 0, 0)).toBe(false);
			expect(stands(false, rest, 0, 200)).toBe(false);
			// It ran a bit too far (#5491): it stays there, and does not go back for a few units.
			expect(stands(false, start - 1, 0, 0)).toBe(false);
			expect(stands(false, start - 1, 0, 0, true)).toBe(true);
			expect(stands(false, start - 1, 0, 200, true)).toBe(false);
			expect(stands(false, start + 1, 0, 0, true)).toBe(false);
		}
	});
});

describe("its speed", () => {
	test("gets less all the way to its spot, and is that of its owner behind them", () => {
		let before = 0;
		for (let left = 0; left < 400; left += 1) {
			const speed = pace.Walk_Speed(left, 0, 450);
			expect(speed).toBeGreaterThanOrEqual(before);
			before = speed;
		}
		expect(before).toBe(450);
		expect(pace.Walk_Speed(0, 300, 450)).toBe(300);
		expect(pace.Walk_Speed(-1000, 300, 450)).toBe(0);
	});

	test("by its path: bends do not make it faster, a way round a wall does", () => {
		for (const { least, mood } of every) {
			const { rest, start } = new Walker(least, mood, [0, 0, 0]);
			const speed = (longer: number) =>
				pace.Walk_Speed(pace.Walk_Round(longer, rest), 0, 450);
			const stands = (longer: number) =>
				pace.Walk_Stands(false, rest, rest, start, 0, speed(longer), false);
			expect(pace.Walk_Round(-5, rest)).toBe(0);
			expect(stands(0.15 * rest)).toBe(true);
			expect(pace.Walk_Round(rest, rest)).toBe(rest);
			expect(stands(rest)).toBe(false);
			for (let longer = 0; longer < rest; longer += 1) {
				expect(speed(longer + 1)).toBeGreaterThanOrEqual(speed(longer));
			}
		}
	});

	test("down from a ledge it lands with room to stop, not past its spot (#5491)", () => {
		for (const left of [10, 100, 300]) {
			for (const high of [0, 40, 180, 400]) {
				for (const down of [0, 95, 400]) {
					const speed = pace.Walk_Fall(left, high, down, 800, 2400);
					const time = (Math.sqrt(down ** 2 + 1600 * high) - down) / 800;
					expect(speed * time + speed ** 2 / 4800).toBeCloseTo(left, 3);
				}
			}
		}
		expect(pace.Walk_Fall(-5, 180, 0, 800, 2400)).toBe(0);
	});

	test("turned aside, a place stays as far", () => {
		const to: Vec = [30, 0, 0];
		pace.Space_Turn([10, 0, 0], to, Math.PI / 2);
		expect(to.map(Math.round)).toEqual([10, 20, 0]);
	});

	test("the plugin says it on every tick, also when the pet stands", () => {
		const walk = plugin("walk.sp");
		const file = plugin("walk-pace.sp");
		expect(walk).toContain("Walk_Stands(wasThere, away, rest, start, leaves");
		expect(walk).toContain("\tPace_Stand(client, npc, loco, pet, pos, owner);");
		expect(file).toContain("Pace_Set(npc, loco, 0.0, pos, owner, false);");
		expect(file).toContain("npc.flRunSpeed = most;");
		expect(file).toContain("left + Pace_Round(client, path, pos), leaves");
		expect(file).toContain("Walk_Steer(vel, x / length, y / length, slower);");
	});
});
