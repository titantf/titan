import { describe, expect, test } from "bun:test";
import type {
	MyServerBoost,
	ServerBoostMark,
	ServerBoostPlayer,
} from "@hype/contracts/server-boosts-rules";

import {
	boostBadgeText,
	boostedBy,
	boostServerLabel,
	boostSlotState,
	boostTip,
	boostXpText,
	levelFills,
	nextLevelText,
	PLACE_TEXT,
	takeOffText,
} from "./boosts-model";

const NOW = Date.parse("2027-01-10T12:00:00.000Z");
const inHours = (hours: number) =>
	new Date(NOW + hours * 3_600_000).toISOString();

const player = (name: string): ServerBoostPlayer => ({
	avatar: "",
	badge: null,
	level: 1,
	name,
	nameColor: "",
	plus: true,
	steamId: "76561198000000001",
});
const slot = (over: Partial<MyServerBoost> = {}): MyServerBoost => ({
	freeAt: null,
	placedAt: null,
	server: null,
	slot: 1,
	...over,
});
const mark = (over: Partial<ServerBoostMark> = {}): ServerBoostMark => ({
	boosts: 1,
	level: 1,
	mode: "play",
	players: [player("Ann")],
	xpEndsAt: inHours(28),
	...over,
});
const server = {
	id: "64b7f0c2a1b2c3d4e5f60718",
	name: "Dustbowl",
	online: true,
	region: "HK",
};

describe("who boosts a server", () => {
	test("names two players and counts the rest", () => {
		expect(boostedBy([player("Ann")])).toBe("Boosted by Ann");
		expect(boostedBy([player("Ann"), player("Ben")])).toBe(
			"Boosted by Ann and Ben"
		);
		expect(
			boostedBy([player("Ann"), player("Ben"), player("Cat"), player("Dan")])
		).toBe("Boosted by Ann, Ben and 2 more");
		expect(boostedBy([player("")])).toBe("Boosted by 76561198000000001");
	});

	test("the badge says how long the XP runs, or that it is over", () => {
		expect(boostTip(mark(), NOW)).toBe(
			"Boosted by Ann. +20% XP for everyone here, 1 d 4 h left. 3 more boosts for Level 2."
		);
		for (const xpEndsAt of [null, inHours(-1)]) {
			expect(boostXpText(mark({ xpEndsAt }), NOW)).toContain("are over");
		}
	});
});

describe("the level of a server", () => {
	test("the badge has the level, and the XP of that level while it runs", () => {
		expect(boostBadgeText(mark())).toBe("Level 1 +20% XP");
		expect(boostBadgeText(mark({ boosts: 5, level: 2 }))).toBe(
			"Level 2 +25% XP"
		);
		expect(boostBadgeText(mark({ boosts: 8, level: 3 }))).toBe(
			"Level 3 +30% XP"
		);
		expect(
			boostBadgeText(mark({ boosts: 8, level: 3, mode: "dodgeball" }))
		).toBe("Level 3 +35% XP");
		// The level stays when the 48 hours are over.
		expect(boostBadgeText(mark({ boosts: 5, level: 2, xpEndsAt: null }))).toBe(
			"Level 2"
		);
	});

	test("says what is missing for the next level", () => {
		expect(nextLevelText(0)).toBe("1 boost for Level 1");
		expect(nextLevelText(1)).toBe("3 more boosts for Level 2");
		expect(nextLevelText(3)).toBe("1 more boost for Level 2");
		expect(nextLevelText(4)).toBe("4 more boosts for Level 3");
		expect(nextLevelText(8)).toBe("The highest level");
		expect(nextLevelText(20)).toBe("The highest level");
	});

	test("fills one part of the bar per level", () => {
		const fills = (boosts: number) => levelFills(boosts).map(({ pct }) => pct);
		expect(fills(0)).toEqual([0, 0, 0]);
		expect(fills(1)).toEqual([100, 0, 0]);
		expect(fills(6)).toEqual([100, 100, 50]);
		expect(fills(20)).toEqual([100, 100, 100]);
	});
});

describe("a member's boost", () => {
	const plus = { now: NOW, plus: true };

	test("free, on a server or not: it can be placed", () => {
		expect(boostSlotState(slot(), plus)).toMatchObject({
			canPlace: true,
			placeLabel: "Place boost",
		});
		expect(boostSlotState(slot({ server }), plus)).toMatchObject({
			canPlace: true,
			placeLabel: "Place again",
		});
		// The wait ended while the page was open.
		expect(
			boostSlotState(slot({ freeAt: inHours(-1), server }), plus).canPlace
		).toBe(true);
	});

	test("within the 7 days it waits, on a server or taken off", () => {
		for (const on of [server, null]) {
			expect(
				boostSlotState(slot({ freeAt: inHours(100), server: on }), plus)
			).toMatchObject({
				canPlace: false,
				line: "You can place it again in 4 d 4 h.",
			});
		}
	});

	test("without Titan+ it sleeps and cannot be placed", () => {
		const state = boostSlotState(slot({ server }), { now: NOW, plus: false });
		expect(state.canPlace).toBe(false);
		expect(state.line).toBe("Sleeping until you have Titan+ again.");
	});

	test("the list to pick from says where a server is, and that it is off", () => {
		expect(boostServerLabel(server, "Hong Kong")).toBe("Dustbowl, Hong Kong");
		expect(boostServerLabel({ ...server, online: false }, "Hong Kong")).toBe(
			"Dustbowl, Hong Kong, offline"
		);
	});

	test("the confirm steps say the numbers", () => {
		expect(PLACE_TEXT).toContain("+20% XP for 48 hours");
		expect(PLACE_TEXT).toContain("7 days");
		expect(takeOffText(slot({ server }), plus)).toContain("level can drop");
		expect(takeOffText(slot({ freeAt: inHours(25), server }), plus)).toContain(
			"again in 1 d 1 h."
		);
		expect(takeOffText(slot({ server }), plus)).toContain("at any time");
		// Without Titan+ it cannot be placed, whatever is left of the 7 days.
		for (const freeAt of [null, inHours(25)]) {
			expect(
				takeOffText(slot({ freeAt, server }), { now: NOW, plus: false })
			).toBe("You need Titan+ to place the boost again.");
		}
	});
});
