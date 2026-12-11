import { describe, expect, test } from "bun:test";

import { fromPlayerItems, headEffect, toItemPicks } from "../src";
import {
	DEEP_PURPLE,
	FIXTURE_STEAM_ID,
	playerItemsAnswer,
	TEAM_SPIRIT,
} from "./player-items.fixture";

const { classes } = fromPlayerItems(playerItemsAnswer, {
	steamId: FIXTURE_STEAM_ID,
});

describe("toItemPicks", () => {
	test("lists worn items in loadout order with the team's paint", () => {
		expect(toItemPicks(classes.soldier, "red")).toEqual([
			{ defindex: 205 },
			{ defindex: 378, paint: TEAM_SPIRIT.red },
		]);
		expect(toItemPicks(classes.soldier, "blu")).toEqual([
			{ defindex: 205 },
			{ defindex: 378, paint: TEAM_SPIRIT.blu },
		]);
	});

	test("keeps styles, including style 0, and one-colour paints on both teams", () => {
		expect(toItemPicks(classes.engineer, "blu")).toEqual([
			{ defindex: 332, paint: DEEP_PURPLE, style: 1 },
			{ defindex: 30_142, style: 2 },
		]);
		expect(
			toItemPicks({ head: { defindex: 1, quality: 6, style: 0 } }, "red")
		).toEqual([{ defindex: 1, style: 0 }]);
	});

	test("an empty loadout gives no picks", () => {
		expect(toItemPicks(classes.scout, "red")).toEqual([]);
	});
});

describe("headEffect", () => {
	test("is the first cosmetic's unusual effect", () => {
		expect(headEffect(classes.engineer)).toBe(13);
	});

	test("ignores effects on weapons and classes with no unusual", () => {
		expect(
			headEffect({ primary: { defindex: 1, effect: 701, quality: 5 } })
		).toBeUndefined();
		expect(headEffect(classes.soldier)).toBeUndefined();
	});
});
