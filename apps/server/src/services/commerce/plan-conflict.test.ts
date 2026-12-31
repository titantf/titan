// Two staff members who plan the same day (#6245): the later save is refused
// and says what is planned now, for the daily deals and the daily drop.
import { describe, expect, test } from "bun:test";

import { getDailySalesAdmin, putSalePlan } from "./daily-sales-admin";
import { getDropAdmin, putDropPlan } from "./supply/daily-drop-admin";
import { makeItem, setupTestDb } from "./test-helpers";

setupTestDb("day-plan-conflict");

const NOW = new Date("2031-05-01T10:00:00.000Z");
const DAY = "2031-05-02";
const EMPTY = { pins: [] as string[], skips: [] as string[] };
const staff = { id: "a".repeat(24), name: "Staff" };

const KINDS = [
	{ name: "daily deals", put: putSalePlan, read: getDailySalesAdmin },
	{ name: "daily drop", put: putDropPlan, read: getDropAdmin },
];

describe.each(KINDS)("day plans of the $name", ({ put, read }) => {
	const planned = async () => {
		const { plans } = await read(NOW);
		return plans
			.find((plan) => plan.day === DAY)
			?.skips.map((item) => item.id)
			.sort();
	};

	test("a plan somebody else saved meanwhile is not replaced", async () => {
		const [first, second] = await Promise.all([
			makeItem({ name: "First Hat", price: 1000 }),
			makeItem({ name: "Second Hat", price: 1000 }),
		]);
		await put(staff, DAY, { ...EMPTY, seen: EMPTY, skips: [first] }, NOW);
		// Opened while the day was still empty.
		const late = put(
			staff,
			DAY,
			{ ...EMPTY, seen: EMPTY, skips: [second] },
			NOW
		);
		const stored = { pins: [], skips: [first] };
		await expect(late).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			details: { stored },
			message: expect.stringContaining("Skipped is now First Hat"),
			status: 409,
		});
		expect(await planned()).toEqual([first]);
		// Clearing the day is a save too.
		await expect(
			put(staff, DAY, { ...EMPTY, seen: { pins: [], skips: [second] } }, NOW)
		).rejects.toMatchObject({ code: "CHANGED_MEANWHILE" });
		// Saved again, now knowing what is stored.
		const both = [first, second].sort();
		await put(staff, DAY, { ...EMPTY, seen: stored, skips: both }, NOW);
		expect(await planned()).toEqual(both);
		// An older page does not say what it started from.
		await put(staff, DAY, EMPTY, NOW);
		expect(await planned()).toBeUndefined();
	});
});
