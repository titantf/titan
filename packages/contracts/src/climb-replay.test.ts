import { describe, expect, test } from "bun:test";

import { dailyNumber, dailySeed, makeCourse, type Side } from "./climb-engine";
import {
	acceptDailyDay,
	CLIMB_LIMITS,
	type ClimbStep,
	checkStepTimes,
	earliestNextStep,
	replayClimb,
	runSeed,
} from "./climb-replay";

/** The right side for each of the first `count` floors of `seed`. */
function goodSides(seed: number, count: number): Side[] {
	const course = makeCourse(seed);
	return Array.from({ length: count }, (_, i) =>
		course.at(i + 1).x > course.at(i).x ? 1 : -1
	);
}

/** Steps `gapMs` apart, the first at 0. */
const paced = (sides: Side[], gapMs: number): ClimbStep[] =>
	sides.map((side, i) => ({ at: i * gapMs, side }));

describe("climb replay", () => {
	test("a clean climb counts every floor", () => {
		const seed = dailySeed(4);
		const result = replayClimb(seed, paced(goodSides(seed, 40), 250));
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.floor).toBe(40);
			expect(result.death).toBeNull();
			expect(result.climbMs).toBe(39 * 250);
		}
	});

	test("coins come from the tower, not the client", () => {
		const seed = 77;
		const sides = goodSides(seed, 120);
		const course = makeCourse(seed);
		let coins = 0;
		for (let i = 1; i <= 120; i += 1) {
			if (course.at(i).pickup === "coin") {
				coins += 1;
			}
		}
		const result = replayClimb(seed, paced(sides, 200));
		expect(result.ok && result.coins).toBe(coins);
		expect(coins).toBeGreaterThan(0);
	});

	test("a wrong step is a fall and nothing after it counts", () => {
		const seed = 5;
		const sides = goodSides(seed, 30);
		sides[10] = (sides[10] === 1 ? -1 : 1) as Side;
		const result = replayClimb(seed, paced(sides, 250));
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.floor).toBe(10);
			expect(result.death).toBe("fall");
			expect(result.climbMs).toBe(2500);
		}
	});

	test("steps after the clock ran out do not count", () => {
		const seed = 11;
		const sides = goodSides(seed, 20);
		const steps = paced(sides, 250);
		// A ten second pause after floor 5 drains the clock.
		for (let i = 5; i < steps.length; i += 1) {
			(steps[i] as ClimbStep).at += 10_000;
		}
		const result = replayClimb(seed, steps);
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.floor).toBe(5);
			expect(result.death).toBe("time");
		}
	});

	test("the wrong tower falls early", () => {
		const sides = goodSides(1, 50);
		const result = replayClimb(2, paced(sides, 250));
		expect(result.ok && result.floor).toBeLessThan(50);
	});

	test("an empty run is floor 0", () => {
		expect(replayClimb(3, [])).toEqual({
			climbMs: 0,
			coins: 0,
			death: null,
			floor: 0,
			ok: true,
		});
	});

	test("steps faster than a person are rejected", () => {
		const seed = 8;
		const sides = goodSides(seed, 30);
		expect(replayClimb(seed, paced(sides, 20))).toEqual({
			ok: false,
			reason: "too-fast",
		});
		// A quick burst of two is fine, a sustained one is not.
		const gap = Math.ceil(CLIMB_LIMITS.rateWindowMs / CLIMB_LIMITS.rateWindow);
		expect(checkStepTimes(paced(sides, gap))).toBeNull();
		expect(checkStepTimes(paced(sides, gap - 5))).toBe("too-fast");
	});

	test("the earliest next step is the first one the check lets through", () => {
		const steps: ClimbStep[] = [];
		for (let i = 0; i < CLIMB_LIMITS.rateWindow; i += 1) {
			expect(earliestNextStep(steps)).toBe(0);
			steps.push({ at: i, side: 1 });
		}
		const at = earliestNextStep(steps);
		expect(at).toBe(CLIMB_LIMITS.rateWindowMs);
		expect(checkStepTimes([...steps, { at, side: 1 }])).toBeNull();
		expect(checkStepTimes([...steps, { at: at - 1, side: 1 }])).toBe(
			"too-fast"
		);
	});

	test("times must start at 0 and never go back", () => {
		expect(
			checkStepTimes([
				{ at: 100, side: 1 },
				{ at: 400, side: 1 },
			])
		).toBe("out-of-order");
		expect(
			checkStepTimes([
				{ at: 0, side: 1 },
				{ at: 500, side: 1 },
				{ at: 400, side: 1 },
			])
		).toBe("out-of-order");
		expect(replayClimb(1, [{ at: 5, side: 1 }])).toEqual({
			ok: false,
			reason: "out-of-order",
		});
	});

	test("the daily tower is today's, with a short grace after midnight", () => {
		const noon = new Date("2026-12-09T12:00:00Z");
		const today = dailyNumber(noon);
		expect(acceptDailyDay(today, noon)).toBe(today);
		expect(acceptDailyDay(today - 1, noon)).toBeNull();
		expect(acceptDailyDay(today + 1, noon)).toBeNull();
		const justAfter = new Date("2026-12-10T00:02:00Z");
		expect(acceptDailyDay(today, justAfter)).toBe(today);
		expect(acceptDailyDay(today + 1, justAfter)).toBe(today + 1);
		const later = new Date("2026-12-10T00:10:00Z");
		expect(acceptDailyDay(today, later)).toBeNull();
	});

	test("a daily run climbs the day's seed, a free run its own", () => {
		expect(runSeed(9, 1234)).toBe(dailySeed(9));
		expect(runSeed(null, 1234)).toBe(1234);
	});
});
