// Featured stats (#963): the checks of a choice before it is saved and the
// tiles the hero shows for a choice, the default set included. No database.
import { describe, expect, test } from "bun:test";
import {
	FEATURED_STAT_KEYS,
	FEATURED_STATS_DEFAULT,
	FEATURED_STATS_MAX,
	featuredKeysOf,
	featuredKeysToRead,
	featuredView,
} from "@hype/contracts/featured-stats";

import { DomainError } from "../../lib/errors";
import { levelValues, profileValues, streakToday } from "./featured-stats";
import { checkFeaturedPick } from "./featured-stats-pick";

const PUBLIC = { privateInventory: false };
const PRIVATE_INVENTORY = { privateInventory: true };

function failure(run: () => unknown): {
	code: string;
	details: unknown;
	status: number;
} {
	try {
		run();
	} catch (error) {
		if (error instanceof DomainError) {
			return {
				code: error.code,
				details: error.details,
				status: error.status,
			};
		}
		throw error;
	}
	throw new Error("expected a failure");
}

/** Every stat with a value, as if each were 7. */
const ALL_SEVEN = Object.fromEntries(FEATURED_STAT_KEYS.map((key) => [key, 7]));

describe("checkFeaturedPick", () => {
	test("keeps a valid choice in the player's order", () => {
		expect(checkFeaturedPick(["kills", "level", "robotKills"], PUBLIC)).toEqual(
			["kills", "level", "robotKills"]
		);
	});

	test("none is allowed: back to the default set", () => {
		expect(checkFeaturedPick([], PUBLIC)).toEqual([]);
	});

	test("six is the most", () => {
		const six = FEATURED_STAT_KEYS.slice(0, FEATURED_STATS_MAX);
		expect(checkFeaturedPick(six, PUBLIC)).toEqual([...six]);
		const seven = FEATURED_STAT_KEYS.slice(0, FEATURED_STATS_MAX + 1);
		expect(failure(() => checkFeaturedPick(seven, PUBLIC))).toMatchObject({
			code: "VALIDATION_ERROR",
			status: 400,
		});
	});

	test("an unknown key is refused and named", () => {
		expect(
			failure(() => checkFeaturedPick(["kills", "mvmWavesWon"], PUBLIC))
		).toEqual({
			code: "VALIDATION_ERROR",
			details: { keys: ["mvmWavesWon"] },
			status: 400,
		});
	});

	test("a stat picked twice is refused", () => {
		expect(
			failure(() => checkFeaturedPick(["kills", "kills"], PUBLIC))
		).toMatchObject({ code: "VALIDATION_ERROR", details: { keys: ["kills"] } });
	});

	test("a stat the privacy settings hide can't be featured", () => {
		expect(
			failure(() =>
				checkFeaturedPick(["level", "cardCollector"], PRIVATE_INVENTORY)
			)
		).toEqual({
			code: "STAT_PRIVATE",
			details: { keys: ["cardCollector"] },
			status: 403,
		});
		// The same stat with a public inventory is fine.
		expect(checkFeaturedPick(["cardCollector"], PUBLIC)).toEqual([
			"cardCollector",
		]);
	});
});

describe("default set", () => {
	test("nothing picked: six tiles from the default list, in its order", () => {
		const view = featuredView(undefined, PUBLIC, ALL_SEVEN);
		expect(view.picked).toBe(false);
		expect(view.tiles.map((tile) => tile.key)).toEqual(
			FEATURED_STATS_DEFAULT.slice(0, FEATURED_STATS_MAX)
		);
		expect(view.tiles.every((tile) => tile.label.length > 0)).toBe(true);
	});

	test("a stat with no value is left out, never an empty tile", () => {
		const view = featuredView([], PUBLIC, {
			...ALL_SEVEN,
			playtime: null,
			season: null,
		});
		expect(view.tiles).toHaveLength(FEATURED_STATS_MAX);
		expect(view.tiles.map((tile) => tile.key)).not.toContain("season");
		expect(view.tiles.map((tile) => tile.key)).not.toContain("playtime");
		expect(view.tiles.every((tile) => Number.isFinite(tile.value))).toBe(true);
	});

	test("a picked set whose stats all have no value falls back to the default", () => {
		const view = featuredView(["season"], PUBLIC, {
			...ALL_SEVEN,
			season: null,
		});
		expect(view.picked).toBe(false);
		expect(view.tiles).toHaveLength(FEATURED_STATS_MAX);
	});

	test("the default list is all known stats, none of them private", () => {
		expect(
			FEATURED_STATS_DEFAULT.every((key) => FEATURED_STAT_KEYS.includes(key))
		).toBe(true);
		expect(featuredKeysOf([], PRIVATE_INVENTORY).keys).toEqual([
			...FEATURED_STATS_DEFAULT,
		]);
	});
});

describe("Dodgeball rating", () => {
	const ratingOf = (stats: Record<string, number>) =>
		profileValues({ stats } as unknown as Parameters<typeof profileValues>[0])
			.dodgeballRating;

	test("the start rating of a player who never played is no value", () => {
		expect(ratingOf({ shDodgeballS2: 0, srDodgeballS2: 1600 })).toBeNull();
		expect(ratingOf({})).toBeNull();
	});

	test("a rating from play is shown", () => {
		expect(ratingOf({ shDodgeballS2: 1712, srDodgeballS2: 1600 })).toBe(1600);
		expect(ratingOf({ shDodgeballS2: 0, srDodgeballS2: 1592 })).toBe(1592);
	});
});

describe("season level (#1323)", () => {
	const LEVELS = {
		battlepass: null,
		cards: null,
		career: 120,
		items: null,
		season: 120,
	};

	test("no value in a player's first season: it repeats the career level", () => {
		expect(levelValues(LEVELS).season).toBeNull();
		const view = featuredView(["season", "level"], PUBLIC, {
			...ALL_SEVEN,
			...levelValues(LEVELS),
		});
		expect(view.tiles.map((tile) => tile.key)).toEqual(["level"]);
	});

	test("shown once the player has a past season", () => {
		expect(levelValues({ ...LEVELS, pastSeason: true }).season).toBe(120);
	});
});

describe("play streak (#4355)", () => {
	const played = (date: string, seconds = 600) => ({
		date,
		seconds,
		sessions: 1,
	});

	test("the streak of the profile's activity graph", () => {
		const days = [
			played("2026-12-22"),
			played("2026-12-23"),
			// Only XP that day: no play.
			played("2026-12-24", 0),
			played("2026-12-25"),
		];
		const from = "2025-12-23";
		// Two days, one off for the 24th, one more; today is no miss yet.
		expect(streakToday({ days, from, to: "2026-12-26" })).toBe(2);
		expect(streakToday({ days, from, to: "2026-12-27" })).toBe(1);
		expect(streakToday({ days: [], from, to: "2026-12-26" })).toBe(0);
	});
});

describe("a saved choice", () => {
	test("shows in its order, fewer than six is fine", () => {
		const view = featuredView(["kdr", "level"], PUBLIC, ALL_SEVEN);
		expect(view).toEqual({
			picked: true,
			tiles: [
				{ key: "kdr", label: "KDR", unit: "ratio", value: 7 },
				{ key: "level", label: "Level", unit: "level", value: 7 },
			],
		});
	});

	test("a stat made private later is dropped, never shown", () => {
		const view = featuredView(
			["cardCollector", "kills"],
			PRIVATE_INVENTORY,
			ALL_SEVEN
		);
		expect(view.tiles.map((tile) => tile.key)).toEqual(["kills"]);
		expect(
			featuredKeysToRead(["cardCollector"], PRIVATE_INVENTORY)
		).not.toContain("cardCollector");
	});

	test("keys a newer version removed are skipped", () => {
		expect(featuredKeysOf(["gone", "kills"], PUBLIC)).toEqual({
			keys: ["kills"],
			picked: true,
		});
	});

	test("a saved Quests completed shows Contracts completed (#1331)", () => {
		expect(featuredKeysOf(["quests", "kills"], PUBLIC)).toEqual({
			keys: ["contracts", "kills"],
			picked: true,
		});
		// Both saved: one tile.
		expect(featuredKeysOf(["contracts", "quests"], PUBLIC).keys).toEqual([
			"contracts",
		]);
		expect(checkFeaturedPick(["quests"], PUBLIC)).toEqual(["contracts"]);
		expect(FEATURED_STAT_KEYS).not.toContain("quests");
	});
});
