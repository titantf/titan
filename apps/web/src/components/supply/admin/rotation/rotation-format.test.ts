/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { SupplyDropPlan } from "@hype/contracts/supply-drop";

import {
	addDays,
	afterSave,
	clockSkew,
	dayLabel,
	daysFrom,
	longDayLabel,
	pinBlock,
	planIds,
	planOf,
	soldLabel,
	unsavedDays,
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
		expect(planIds({ pins: [{ id: "a" }, { id: "b" }], skips: [] })).toEqual({
			pins: ["a", "b"],
			skips: [],
		});
	});

	test("the days with picks that are not saved", () => {
		const [hat, scarf] = ["hat", "scarf"].map((id) => ({
			id,
			image: "",
			name: id,
			quality: "Unique",
		})) as SupplyDropPlan["pins"];
		const plan = (
			day: string,
			pins: SupplyDropPlan["pins"] = [],
			skips: SupplyDropPlan["pins"] = []
		): SupplyDropPlan => ({ day, pins, skips });
		const plans = [plan("2026-12-20", [hat, scarf])];
		expect(unsavedDays({}, plans)).toEqual([]);
		expect(
			unsavedDays(
				{
					"2026-12-20": plan("2026-12-20", [scarf, hat]),
					"2026-12-21": plan("2026-12-21"),
				},
				plans
			)
		).toEqual([]);
		expect(
			unsavedDays(
				{
					"2026-12-22": plan("2026-12-22", [], [hat]),
					// Cleared, and not saved: that is a change too.
					"2026-12-20": plan("2026-12-20"),
				},
				plans
			)
		).toEqual(["2026-12-20", "2026-12-22"]);
	});

	test("after a save the window goes to a day that still waits (#6240)", () => {
		const plan = (day: string, ...ids: string[]) => ({
			day,
			pins: ids.map((id) => ({ id })),
			skips: [],
		});
		const first = plan("2026-12-20", "hat");
		const second = plan("2026-12-21", "scarf");
		const edits = { "2026-12-20": first, "2026-12-21": second };
		expect(afterSave(edits, [first], "2026-12-20")).toEqual({
			day: "2026-12-21",
			edits: { "2026-12-21": second },
		});
		expect(afterSave(edits, [first, second], "2026-12-20")).toBeNull();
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
