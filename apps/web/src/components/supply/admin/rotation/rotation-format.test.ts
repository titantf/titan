/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	addDays,
	clockSkew,
	dayLabel,
	daysFrom,
	longDayLabel,
	pinBlock,
	planOf,
	soldLabel,
} from "./rotation-format";

describe("rotation days", () => {
	test("days, labels and plans", () => {
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
		expect(daysFrom("2026-12-19", 2)).toEqual([
			"2026-12-19",
			"2026-12-20",
			"2026-12-21",
		]);
		expect(dayLabel("2026-12-19", "2026-12-19")).toBe("Today");
		expect(dayLabel("2026-12-20", "2026-12-19")).toBe("Tomorrow");
		expect(dayLabel("2026-12-18", "2026-12-19")).toBe("Yesterday");
		expect(dayLabel("2026-12-23", "2026-12-19")).toBe("Wed, Dec 23");
		expect(longDayLabel("2026-12-20", "2026-12-19")).toBe(
			"Tomorrow, Sun, Dec 20"
		);
		expect(longDayLabel("2026-12-23", "2026-12-19")).toBe("Wed, Dec 23");
		expect(planOf([], "2026-12-20")).toEqual({
			day: "2026-12-20",
			pins: [],
			skips: [],
		});
	});

	test("the server clock and the sales of a day", () => {
		expect(clockSkew("2026-12-19T00:00:05.000Z", Date.UTC(2026, 11, 19))).toBe(
			5000
		);
		expect(clockSkew("2026-12-19T00:00:05.000Z", 0)).toBe(0);
		const pick = { sold: 3, stockTotal: 20 };
		expect(soldLabel([pick, { ...pick, sold: 1 }])).toBe("4 of 40 sold");
	});
});

describe("pins", () => {
	const on = { enabled: true };
	const shop = { blocked: "Players can buy it in the shop", inPool: false };
	const pool = { blocked: null, dealBlock: "Not in the shop", inPool: true };
	test("a pool item pins to the drop", () => {
		expect(pinBlock(pool, on)).toBeNull();
	});

	test("why an item cannot be pinned", () => {
		expect(pinBlock({ ...pool, inPool: false }, on)).toBe(
			"Add it to the drop pool first"
		);
		expect(pinBlock(pool, { enabled: false })).toBe("The daily drop is off");
		expect(pinBlock({ ...shop, dealBlock: null }, on)).toBe(
			"Plan it with the shop's daily deals"
		);
		expect(pinBlock({ ...shop, dealBlock: "It is on sale" }, on)).toBe(
			"It is on sale"
		);
	});
});
