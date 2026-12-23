// The rules of the daily shop deals: which items and how much off.
import { describe, expect, test } from "bun:test";

import { DAILY_SALE_DEFAULTS } from "@hype/contracts/daily-sales";

import {
	dayBounds,
	dayKey,
	discountSteps,
	pickDailySales,
	rollDiscount,
} from "./daily-sales-pick";

const first = () => 0;
const last = (n: number) => n - 1;
const items = (count: number, type: string) =>
	Array.from({ length: count }, (_, i) => ({
		id: `${type}-${i}`,
		quality: "Rare",
		type,
	}));

describe("the day", () => {
	test("runs from 00:00 UTC to the next 00:00 UTC", () => {
		expect(dayKey(new Date("2031-05-01T23:59:59.999Z"))).toBe("2031-05-01");
		expect(dayKey(new Date("2031-05-02T00:00:00.000Z"))).toBe("2031-05-02");
		const { endsAt, startsAt } = dayBounds("2031-05-31");
		expect(startsAt.toISOString()).toBe("2031-05-31T00:00:00.000Z");
		expect(endsAt.toISOString()).toBe("2031-06-01T00:00:00.000Z");
	});
});

describe("the discount", () => {
	test("is 15% to 40% by default", () => {
		expect(discountSteps(DAILY_SALE_DEFAULTS)).toEqual([
			15, 20, 25, 30, 35, 40,
		]);
	});

	test("the smallest is the most common, the largest the rarest", () => {
		const steps = [10, 15, 20, 25];
		const rolls = Array.from({ length: 10 }, (_, i) =>
			rollDiscount(steps, () => i)
		);
		expect(rolls).toEqual([10, 10, 10, 10, 15, 15, 15, 20, 20, 25]);
	});
});

describe("the items", () => {
	test("as many as asked, each once, the first with the largest discount", () => {
		const picks = pickDailySales(
			[...items(9, "Hat"), ...items(9, "Trail"), ...items(9, "Tag")],
			DAILY_SALE_DEFAULTS,
			last
		);
		expect(picks).toHaveLength(6);
		expect(new Set(picks.map((p) => p.id)).size).toBe(6);
		expect(picks[0]?.percent).toBe(40);
		for (const { percent } of picks) {
			expect(discountSteps(DAILY_SALE_DEFAULTS)).toContain(percent);
		}
	});

	test("one type takes a third at most while others are left", () => {
		const picks = pickDailySales(
			[...items(50, "Hat"), ...items(3, "Trail"), ...items(3, "Tag")],
			DAILY_SALE_DEFAULTS,
			first
		);
		expect(picks.filter((p) => p.id.startsWith("Hat"))).toHaveLength(2);
		// With only one type the day is still full.
		expect(
			pickDailySales(items(50, "Hat"), DAILY_SALE_DEFAULTS, first)
		).toHaveLength(6);
	});

	test("one rarity takes a third at most while others are left", () => {
		const rare = ["Hat", "Trail", "Tag", "Pet"].flatMap((t) => items(9, t));
		const other = ["Epic", "Common"].flatMap((quality) =>
			rare.map((c) => ({ ...c, id: `${quality}-${c.id}`, quality }))
		);
		const picks = pickDailySales(
			[...rare, ...other],
			DAILY_SALE_DEFAULTS,
			last
		);
		expect(picks).toHaveLength(6);
		for (const quality of ["Epic", "Common"]) {
			expect(picks.filter((p) => p.id.startsWith(quality))).toHaveLength(2);
		}
	});

	test("a recent deal never comes back by itself, not to fill the day", () => {
		const pool = items(8, "Hat");
		const recent = new Set(["Hat-0", "Hat-1", "Hat-2"]);
		const picks = pickDailySales(pool, DAILY_SALE_DEFAULTS, first, { recent });
		expect(picks).toHaveLength(5);
		expect(picks.some((p) => recent.has(p.id))).toBe(false);
		expect(pickDailySales([], DAILY_SALE_DEFAULTS, first)).toEqual([]);
	});

	test("pins come first, in their order, also a recent one", () => {
		const picks = pickDailySales(items(9, "Hat"), DAILY_SALE_DEFAULTS, first, {
			pins: ["Hat-7", "Hat-2", "gone"],
			recent: new Set(["Hat-7"]),
		});
		expect(picks).toHaveLength(6);
		expect(picks.slice(0, 2).map((p) => p.id)).toEqual(["Hat-7", "Hat-2"]);
		expect(picks[0]?.percent).toBe(40);
		expect(picks.map((p) => p.pinned)).toEqual([
			true,
			true,
			false,
			false,
			false,
			false,
		]);
	});

	test("more pins than deals: the day keeps its number", () => {
		const pool = items(9, "Hat");
		const pins = pool.map((c) => c.id);
		const settings = { ...DAILY_SALE_DEFAULTS, count: 3 };
		expect(pickDailySales(pool, settings, first, { pins })).toHaveLength(3);
	});
});
