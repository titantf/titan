import { describe, expect, test } from "bun:test";

import type { Side } from "@hype/contracts/climb-engine";
import { checkStepTimes, replayClimb } from "@hype/contracts/climb-replay";

import { advance, climbMs, type Game, newGame, stepGame } from "./scene";

const SEED = 77;
/** The most a frame counts for, however long it took (use-climb.ts). */
const LONG_FRAME = 0.05;

/** Presses the right key for the next floor. */
function climb(g: Game) {
	const { floor, x } = g.run;
	const side: Side = g.course.at(floor + 1).x > x ? 1 : -1;
	stepGame(g, side);
}

describe("climb scene", () => {
	test("a run on a slow device is one the server accepts", () => {
		const g = newGame("free", "red", "playing", SEED);
		// Frames of half a second: four presses each, 8 a second for real,
		// while the climb's clock moves 50 ms.
		for (let frame = 0; frame < 10; frame += 1) {
			for (let press = 0; press < 4; press += 1) {
				climb(g);
			}
			advance(g, LONG_FRAME);
		}
		expect(g.run.floor).toBe(40);
		expect(checkStepTimes(g.steps)).toBeNull();
		const replay = replayClimb(SEED, g.steps);
		expect(replay.ok && replay.floor).toBe(40);
		expect(replay.ok && replay.coins).toBe(g.run.coins);
	});

	test("a normal pace keeps its own step times", () => {
		const g = newGame("free", "red", "playing", SEED);
		const times: number[] = [];
		for (let i = 0; i < 30; i += 1) {
			times.push(climbMs(g));
			climb(g);
			for (let frame = 0; frame < 10; frame += 1) {
				advance(g, 0.016);
			}
		}
		expect(g.steps.map((step) => step.at)).toEqual(times);
	});

	test("a press after the clock ran out while catching up does not count", () => {
		const g = newGame("free", "red", "playing", SEED);
		for (let i = 0; i < 8; i += 1) {
			climb(g);
		}
		g.run.clock = 0.001;
		climb(g);
		expect(g.run.alive).toBe(false);
		expect(g.run.death).toBe("time");
		expect(g.steps).toHaveLength(8);
		expect(g.run.floor).toBe(8);
	});
});
