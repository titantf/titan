/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { FarmFriend, FarmState } from "@hype/contracts/farm";
import { FARM_CROPS } from "@hype/contracts/farm-catalog";
import { isValidElement } from "react";

import {
	checkInSeedText,
	friendRow,
	friendsNote,
	seedRows,
	shopRows,
	weekNote,
} from "./farm-rows";

/**
 * A seed bag with crops left out, as an API that does not know a newer crop
 * answers it; the rows must count such a crop as 0.
 */
const bag = (some: Partial<FarmState["seeds"]>) => some as FarmState["seeds"];

// Midday UTC, so the dates read the same in any time zone the test runs in.
const farm = (over: Partial<FarmState> = {}): FarmState => ({
	bonusCap: 150,
	canHarvest: false,
	checkIn: { done: false, nextAt: "2026-12-08T12:00:00.000Z" },
	crop: null,
	dripCap: 50,
	drips: 50,
	finds: { perDay: 3, today: 0 },
	friends: { perDay: 5, today: 2 },
	fullInSeconds: 0,
	harvests: 0,
	nextDripInSeconds: null,
	seeds: bag({ cabbage: 0, squash: 3 }),
	serverTime: "2026-12-07T12:00:00.000Z",
	week: {
		capCents: 150_000,
		paidCents: 1234,
		resetsAt: "2026-12-14T12:00:00.000Z",
	},
	...over,
});

const friend = (over: Partial<FarmFriend> = {}): FarmFriend => ({
	avatar: "https://avatars.example/a.jpg",
	crop: {
		id: "cabbage",
		name: "Med Cabbage",
		progress: 0.5,
		stage: 1,
		stageName: "Tree",
	},
	eligibleAt: null,
	name: "Kritzkrieg",
	steamId: "76561198860265736",
	wateredToday: false,
	...over,
});

describe("seedRows", () => {
	test("one row per catalogue crop, in catalogue order", () => {
		expect(seedRows(farm()).map((r) => r.id)).toEqual(
			FARM_CROPS.map((c) => c.id)
		);
	});

	test("counts come from the server's seed bag, 0 for a crop it leaves out", () => {
		const rows = seedRows(farm({ seeds: bag({ squash: 3 }) }));
		expect(rows.find((r) => r.id === "squash")?.count).toBe(3);
		expect(rows.find((r) => r.id === "pumpkin")?.count).toBe(0);
	});

	test("the note is the crop's water in words", () => {
		const squash = seedRows(farm()).find((r) => r.id === "squash");
		expect(squash).toMatchObject({
			name: "Sentry Squash",
			note: "60 drips to harvest",
		});
	});
});

describe("shopRows", () => {
	test("one row per catalogue crop, priced and owned from the server", () => {
		const rows = shopRows(farm({ seeds: bag({ cabbage: 2 }) }));
		expect(rows.map((r) => r.id)).toEqual(FARM_CROPS.map((c) => c.id));
		expect(rows.find((r) => r.id === "cabbage")?.owned).toBe(2);
		expect(rows.find((r) => r.id === "squash")?.owned).toBe(0);
	});

	test("facts and price of a crop", () => {
		const squash = shopRows(farm()).find((r) => r.id === "squash");
		expect(squash).toMatchObject({
			blurb: "Grows fast and fights back. A good first crop.",
			facts: ["60 drips to grow", "Pays $3.00 and 50 XP"],
			name: "Sentry Squash",
			price: 150,
		});
	});
});

describe("friendRow", () => {
	test("maps the server's friend to the sheet's row", () => {
		const row = friendRow(friend());
		expect(row).toMatchObject({
			crop: { id: "cabbage", name: "Med Cabbage" },
			id: "76561198860265736",
			lockedLabel: undefined,
			name: "Kritzkrieg",
			stageName: "Tree",
			watered: false,
		});
		expect(isValidElement(row.who)).toBe(true);
	});

	test("an empty plot has no crop and no stage", () => {
		const row = friendRow(friend({ crop: null, wateredToday: true }));
		expect(row.crop).toBeNull();
		expect(row.stageName).toBeUndefined();
		expect(row.watered).toBe(true);
	});

	test("a follow too new to water says from when", () => {
		const row = friendRow(friend({ eligibleAt: "2026-12-09T12:00:00.000Z" }));
		expect(row.lockedLabel).toBe("From Dec 9, 2026");
	});
});

describe("notes", () => {
	test("friends: today's count against the cap and the day's turn", () => {
		expect(friendsNote(2, 5)).toBe(
			"2 of 5 friends watered today. A new day starts at 00:00 UTC."
		);
		expect(friendsNote(1200, 5000)).toBe(
			"1,200 of 5,000 friends watered today. A new day starts at 00:00 UTC."
		);
	});

	test("week: farm pay against the cap and the reset day", () => {
		expect(weekNote(farm())).toBe(
			"Farm pay this week $12.34 of $1,500.00. Resets Dec 14, 2026."
		);
	});

	test("check-in seeds: singular and plural", () => {
		expect(checkInSeedText(1)).toEqual({
			count: "1 seed",
			lead: "Check in once a day for bonus drips and a seed.",
		});
		expect(checkInSeedText(2)).toEqual({
			count: "2 seeds",
			lead: "Check in once a day for bonus drips and 2 seeds.",
		});
	});
});
