import { describe, expect, test } from "bun:test";

import {
	CLOCK_MAX,
	dailyNumber,
	dailySeed,
	drainRate,
	makeCourse,
	move,
	newRun,
	shareText,
	tick,
	zoneIndex,
} from "./climb-engine";

const sideTo = (from: number, to: number) => (to > from ? 1 : -1) as 1 | -1;

describe("the climb", () => {
	test("daily numbers start at 1 on launch day and roll over at UTC midnight", () => {
		expect(dailyNumber(new Date("2026-12-01T00:00:00Z"))).toBe(1);
		expect(dailyNumber(new Date("2026-12-01T23:59:59Z"))).toBe(1);
		expect(dailyNumber(new Date("2026-12-02T00:00:00Z"))).toBe(2);
	});

	test("the same day builds the same tower, other days differ", () => {
		const a = makeCourse(dailySeed(7));
		const b = makeCourse(dailySeed(7));
		const c = makeCourse(dailySeed(8));
		const path = (course: typeof a) =>
			Array.from({ length: 200 }, (_, i) => course.at(i).x).join(",");
		expect(path(a)).toBe(path(b));
		expect(path(a)).not.toBe(path(c));
	});

	test("every crate is one tile left or right of the last", () => {
		const course = makeCourse(123);
		for (let i = 1; i < 500; i += 1) {
			expect(Math.abs(course.at(i).x - course.at(i - 1).x)).toBe(1);
		}
	});

	test("the first floors are free of pickups", () => {
		const course = makeCourse(dailySeed(3));
		for (let i = 0; i <= 6; i += 1) {
			expect(course.at(i).pickup).toBeNull();
		}
	});

	test("the right side climbs, the wrong side falls", () => {
		const course = makeCourse(42);
		const run = newRun();
		const good = sideTo(course.at(0).x, course.at(1).x);
		expect(move(run, course, good).kind).toBe("step");
		expect(run.floor).toBe(1);
		const bad = sideTo(course.at(2).x, course.at(1).x);
		expect(move(run, course, bad)).toEqual({ kind: "fall", side: bad });
		expect(run.alive).toBe(false);
		expect(run.death).toBe("fall");
		expect(move(run, course, good).kind).toBe("ignored");
	});

	test("coins pay once and medkits refill the clock", () => {
		const course = makeCourse(9);
		const run = newRun();
		let coins = 0;
		let medkits = 0;
		for (let i = 1; i <= 400; i += 1) {
			const crate = course.at(i);
			run.clock = 0.2;
			move(run, course, sideTo(run.x, crate.x));
			if (crate.pickup === "coin") {
				coins += 1;
			}
			if (crate.pickup === "medkit") {
				medkits += 1;
				expect(run.clock).toBeGreaterThan(0.7);
			}
		}
		expect(run.alive).toBe(true);
		expect(run.coins).toBe(coins);
		expect(run.medkits).toBe(medkits);
		expect(coins).toBeGreaterThan(20);
		expect(medkits).toBeGreaterThan(3);
	});

	test("the clock waits for the first step, then runs out", () => {
		const run = newRun();
		expect(tick(run, 60)).toBe(false);
		expect(run.clock).toBe(CLOCK_MAX);
		run.started = true;
		expect(tick(run, 1)).toBe(false);
		expect(tick(run, 10)).toBe(true);
		expect(run.death).toBe("time");
	});

	test("the pace climbs with the tower but stays playable", () => {
		expect(drainRate(0)).toBeLessThan(drainRate(100));
		expect(drainRate(10_000)).toBeLessThan(1);
	});

	test("zones change every 50 floors", () => {
		expect(zoneIndex(0)).toBe(0);
		expect(zoneIndex(49)).toBe(0);
		expect(zoneIndex(50)).toBe(1);
		expect(zoneIndex(999)).toBe(3);
	});

	test("share text has no links beyond the arcade and no dashes", () => {
		const text = shareText({ coins: 4, day: 2, floor: 87 });
		expect(text).toBe(
			"Titan Climb, daily #2\nFloor 87, 4 coins\ntitan.tf/arcade"
		);
		expect(text).not.toContain("—");
	});
});
