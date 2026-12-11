// The shared regen tank: units per interval up to the cap, bonus units above
// it, and a clock that never trusts the future.
import { describe, expect, test } from "bun:test";
import type { RegenClock, RegenRules } from "./regen-clock";
import {
	addRegenBonus,
	nextRegenInSeconds,
	regenAt,
	regenFullInSeconds,
	regenSecondsToFull,
	spendRegen,
} from "./regen-clock";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 9, 10, 0, 0);
const RULES: RegenRules = { bonusCap: 30, regenCap: 10, regenMs: 5 * MIN };
const clock = (count: number, at = T0): RegenClock => ({ at, count });

describe("regen", () => {
	test("adds one unit per interval and keeps the partial interval", () => {
		expect(regenAt(clock(0), T0 + 5 * MIN - 1, RULES)).toEqual(clock(0));
		expect(regenAt(clock(0), T0 + 5 * MIN, RULES).count).toBe(1);
		const after = regenAt(clock(2), T0 + 12 * MIN, RULES);
		expect(after).toEqual({ at: T0 + 10 * MIN, count: 4 });
		expect(nextRegenInSeconds(clock(2), T0 + 12 * MIN, RULES)).toBe(180);
	});

	test("stops at the cap and restarts the clock there", () => {
		expect(regenAt(clock(8), T0 + 600 * MIN, RULES)).toEqual({
			at: T0 + 600 * MIN,
			count: 10,
		});
		expect(nextRegenInSeconds(clock(10), T0 + MIN, RULES)).toBeNull();
		expect(regenFullInSeconds(clock(10), T0 + MIN, RULES)).toBe(0);
	});

	test("a clock in the future gives nothing", () => {
		const future = clock(3, T0 + 60 * MIN);
		expect(regenAt(future, T0, RULES).count).toBe(3);
		expect(regenAt(future, T0 + 30 * MIN, RULES).count).toBe(3);
		expect(regenAt(future, T0, RULES).at).toBeLessThanOrEqual(T0);
	});

	test("bonus units pass the regen cap but never the bonus cap", () => {
		expect(addRegenBonus(clock(9), 5, T0, RULES)).toEqual(clock(14));
		expect(addRegenBonus(clock(28), 50, T0, RULES).count).toBe(30);
		// Above the cap nothing regenerates, however long the wait.
		expect(regenAt(clock(14), T0 + 600 * MIN, RULES).count).toBe(14);
	});

	test("a bonus never lowers the tank and a negative one adds nothing", () => {
		expect(addRegenBonus(clock(12), -5, T0, RULES).count).toBe(12);
		expect(addRegenBonus(clock(3), 0, T0, RULES).count).toBe(3);
	});

	test("a bonus below the cap keeps the running interval", () => {
		const after = addRegenBonus(clock(2), 3, T0 + 4 * MIN, RULES);
		expect(after).toEqual({ at: T0, count: 5 });
		expect(regenAt(after, T0 + 5 * MIN, RULES).count).toBe(6);
	});

	test("spending keeps the running interval, and starts one from the cap", () => {
		const spent = spendRegen(clock(5), 2, T0 + 4 * MIN, RULES);
		expect(spent).toEqual({ at: T0, count: 3 });
		const fromFull = spendRegen(clock(10), 1, T0 + 99 * MIN, RULES);
		expect(fromFull).toEqual({ at: T0 + 99 * MIN, count: 9 });
		expect(nextRegenInSeconds(fromFull, T0 + 99 * MIN, RULES)).toBe(300);
	});

	test("waiting and then spending never gives more than the intervals passed", () => {
		// 37 minutes from empty: 7 units, whatever the order of reads.
		let tank = clock(0);
		let spent = 0;
		for (let minute = 1; minute <= 37; minute += 1) {
			const now = T0 + minute * MIN;
			const have = regenAt(tank, now, RULES).count;
			if (have > 0) {
				tank = spendRegen(tank, have, now, RULES);
				spent += have;
			}
		}
		expect(spent).toBe(7);
	});

	test("seconds to full count the running interval once", () => {
		expect(regenSecondsToFull(10, null, RULES)).toBe(0);
		expect(regenSecondsToFull(9, 120, RULES)).toBe(120);
		expect(regenSecondsToFull(7, 120, RULES)).toBe(120 + 2 * 300);
		expect(regenFullInSeconds(clock(7), T0 + 3 * MIN, RULES)).toBe(720);
	});
});
