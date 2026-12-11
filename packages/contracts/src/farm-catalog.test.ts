// Titan Farm pure rules: drip math, stages, UTC days and weeks, and the
// economy bound (the farm can never print more than the weekly cap from a
// player's own drips, and alts gain nothing net).
import { describe, expect, test } from "bun:test";
import type { DripClock } from "./farm-catalog";
import {
	addBonusDrips,
	dripsAt,
	FARM_CROP_IDS,
	FARM_CROPS,
	FARM_RULES,
	farmCrop,
	farmDay,
	farmMaxOwnDripsPerWeek,
	farmProgress,
	farmStage,
	farmWeek,
	farmWeeklyBound,
	farmWeekResetsAt,
	fullInSeconds,
	nextDripInSeconds,
	spendDrips,
	waterToPour,
} from "./farm-catalog";

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 2, 10, 0, 0);
const clock = (drips: number, at = T0): DripClock => ({ at, drips });

describe("drips", () => {
	test("one drip every 4 minutes", () => {
		expect(dripsAt(clock(0), T0 + 4 * MIN - 1).drips).toBe(0);
		expect(dripsAt(clock(0), T0 + 4 * MIN).drips).toBe(1);
		expect(dripsAt(clock(10), T0 + 40 * MIN).drips).toBe(20);
		expect(nextDripInSeconds(clock(0), T0 + MIN)).toBe(180);
	});

	test("partial progress toward the next drip is kept", () => {
		const after = dripsAt(clock(0), T0 + 9 * MIN);
		expect(after).toEqual({ at: T0 + 8 * MIN, drips: 2 });
		const spent = spendDrips(after, 1, T0 + 9 * MIN);
		expect(dripsAt(spent, T0 + 12 * MIN).drips).toBe(2);
	});

	test("regen stops at 50, even after a long time offline", () => {
		expect(dripsAt(clock(0), T0 + 199 * 4 * MIN).drips).toBe(50);
		expect(dripsAt(clock(0), T0 + 365 * 24 * 60 * MIN).drips).toBe(50);
		expect(dripsAt(clock(49), T0 + 30 * 24 * 60 * MIN).drips).toBe(50);
		expect(nextDripInSeconds(clock(50), T0)).toBeNull();
		expect(fullInSeconds(clock(50), T0)).toBe(0);
	});

	test("time to full counts every missing drip", () => {
		expect(fullInSeconds(clock(0), T0)).toBe(50 * 240);
		expect(fullInSeconds(clock(48), T0 + MIN)).toBe(180 + 240);
	});

	test("bonus drips go above 50 up to 150; regen never adds above 50", () => {
		const bonus = addBonusDrips(clock(45), 20, T0);
		expect(bonus.drips).toBe(65);
		expect(dripsAt(bonus, T0 + 1000 * MIN).drips).toBe(65);
		expect(addBonusDrips(clock(140), 20, T0).drips).toBe(150);
		expect(addBonusDrips(clock(150), 2, T0).drips).toBe(150);
		// Spending back below the cap starts a fresh 4 minutes from the spend.
		const spent = spendDrips(dripsAt(bonus, T0 + 60 * MIN), 30, T0 + 60 * MIN);
		expect(spent.drips).toBe(35);
		expect(dripsAt(spent, T0 + 64 * MIN - 1).drips).toBe(35);
		expect(dripsAt(spent, T0 + 64 * MIN).drips).toBe(36);
	});

	test("a clock in the future never adds drips", () => {
		expect(dripsAt(clock(5, T0 + 60 * MIN), T0).drips).toBe(5);
	});
});

describe("stages", () => {
	test("Seedling 0%, Tree 30%, Fruit 70%, Harvest 100%", () => {
		const need = farmCrop("corn").water;
		expect(farmStage(0, need)).toBe(0);
		expect(farmStage(Math.ceil(need * 0.3) - 1, need)).toBe(0);
		expect(farmStage(Math.ceil(need * 0.3), need)).toBe(1);
		expect(farmStage(Math.ceil(need * 0.7) - 1, need)).toBe(1);
		expect(farmStage(Math.ceil(need * 0.7), need)).toBe(2);
		expect(farmStage(need - 1, need)).toBe(2);
		expect(farmStage(need, need)).toBe(3);
		expect(farmProgress(need / 2, need)).toBe(0.5);
	});

	test("watering pours the choice, never past the drips or the crop's need", () => {
		expect(waterToPour(1, 5, 100)).toBe(1);
		expect(waterToPour(10, 5, 100)).toBe(5);
		expect(waterToPour(10, 50, 3)).toBe(3);
		expect(waterToPour("all", 50, 30)).toBe(30);
		expect(waterToPour("all", 20, 30)).toBe(20);
		expect(waterToPour("all", 0, 30)).toBe(0);
	});
});

describe("days and weeks (UTC)", () => {
	test("weeks start on Monday 00:00 UTC", () => {
		// 2 Dec 2026 is a Wednesday.
		expect(farmWeek(new Date(T0))).toBe("2026-11-30");
		expect(farmWeek(new Date("2026-11-30T00:00:00Z"))).toBe("2026-11-30");
		expect(farmWeek(new Date("2026-11-29T23:59:59Z"))).toBe("2026-11-23");
		expect(farmWeekResetsAt(new Date(T0)).toISOString()).toBe(
			"2026-12-07T00:00:00.000Z"
		);
		expect(farmDay(new Date("2026-12-02T23:59:59Z"))).toBe("2026-12-02");
	});
});

describe("economy: the farm is never a credit printer", () => {
	test("the six crops, in data, with prices below their yield", () => {
		expect(FARM_CROPS.map((c) => c.id)).toEqual([...FARM_CROP_IDS]);
		expect(FARM_CROP_IDS).toEqual([
			"squash",
			"cabbage",
			"peppers",
			"corn",
			"wheat",
			"pumpkin",
		]);
		for (const c of FARM_CROPS) {
			expect(c.priceCents).toBeGreaterThan(0);
			expect(c.priceCents).toBeLessThan(c.creditsCents);
		}
	});

	test("max credits from a week of regen plus every bonus drip is at most the cap", () => {
		const weekTicks = (7 * 24 * 60) / 4;
		expect(farmMaxOwnDripsPerWeek()).toBe(
			weekTicks +
				FARM_RULES.bonusCap +
				7 * FARM_RULES.checkInDrips +
				7 * FARM_RULES.friendsPerDay * FARM_RULES.friendThanksDrips
		);
		expect(farmWeeklyBound()).toBeLessThanOrEqual(FARM_RULES.weeklyCapCents);
	});

	test("whatever they buy: every mix of crops stays under the bound", () => {
		// Exhaustive over how the week's water is split between the crops
		// (whole harvests, plus one crop carried in from last week).
		const drips = farmMaxOwnDripsPerWeek();
		let best = 0;
		const walk = (i: number, left: number, credits: number) => {
			const crop = FARM_CROPS[i];
			if (!crop) {
				best = Math.max(best, credits);
				return;
			}
			for (let n = 0; n * crop.water <= left; n += 1) {
				walk(i + 1, left - n * crop.water, credits + n * crop.creditsCents);
			}
		};
		for (const carried of FARM_CROPS) {
			walk(0, drips + carried.water - 1, 0);
		}
		expect(best).toBeLessThanOrEqual(farmWeeklyBound());
		expect(best).toBeLessThanOrEqual(FARM_RULES.weeklyCapCents);
	});

	test("alts gain nothing net: a ring of accounts pours no more water than its members own", () => {
		// Each account regens all week, checks in daily and waters up to 5
		// friends a day with 1 drip (the cheapest way to farm thanks).
		const accounts = 6;
		const r = FARM_RULES;
		let ownDrips = 0;
		let poured = 0;
		for (let a = 0; a < accounts; a += 1) {
			let meter = clock(r.regenCap);
			ownDrips += r.regenCap;
			for (let day = 0; day < 7; day += 1) {
				const start = T0 + day * 24 * 60 * MIN;
				meter = addBonusDrips(meter, r.checkInDrips, start);
				ownDrips += r.checkInDrips;
				for (let f = 0; f < Math.min(r.friendsPerDay, accounts - 1); f += 1) {
					meter = spendDrips(meter, 1, start);
					poured += 1;
					meter = addBonusDrips(meter, r.friendThanksDrips, start);
					ownDrips += r.friendThanksDrips;
				}
				// Spend the rest on their own crop; regen refills it all day.
				for (let m = 0; m < 24 * 60; m += 4) {
					const now = start + m * MIN;
					const held = dripsAt(meter, now).drips;
					poured += held;
					meter = spendDrips(meter, held, now);
				}
			}
			const end = T0 + 7 * 24 * 60 * MIN;
			poured += dripsAt(meter, end).drips;
		}
		// Every drip poured anywhere came from one of the accounts' own sources.
		const regenPerAccount = (7 * 24 * 60) / 4;
		expect(poured).toBeLessThanOrEqual(ownDrips + accounts * regenPerAccount);
		// And no account's own sources ever beat the weekly drip bound.
		expect(ownDrips / accounts + regenPerAccount).toBeLessThanOrEqual(
			farmMaxOwnDripsPerWeek()
		);
	});
});
