import { describe, expect, test } from "bun:test";

import { birthdayHatId } from "./flair-birthday";
import { FLAIR, findFlairItem, SEASON_FLAIR } from "./flair-catalog";
import type { FlairItem } from "./flair-item";
import { CHRISTMAS_2026 } from "./flair-item";
import type { FlairListingContext } from "./flair-listing";
import { flairListedFor, listFlair, publicListing } from "./flair-listing";

const SANTA = "hat-santa-2026";
const santa = findFlairItem(SANTA);
const NOW = Date.UTC(2026, 11, 7, 12);
const NOBODY: ReadonlySet<string> = new Set();

const context = (
	seasonProgress: FlairListingContext["seasonProgress"],
	owned: ReadonlySet<string> = NOBODY
): FlairListingContext => ({ now: NOW, owned, seasonProgress });

const ids = (c: FlairListingContext) => listFlair(FLAIR, c).map((i) => i.id);

describe("season items are listed only while they can be earned", () => {
	test("the catalogue has the season item this rule is about", () => {
		expect(santa?.season).toBeDefined();
		expect(SEASON_FLAIR.map((i) => i.id)).toContain(SANTA);
	});

	test("closed: no progress, a failed read or open false lists no season item", () => {
		for (const progress of [
			undefined,
			[],
			[{ itemId: SANTA, open: false }],
			// An entry of another item never opens this one.
			[{ itemId: "hat-party", open: true }],
		]) {
			const listed = listFlair(FLAIR, context(progress));
			expect(listed.some((i) => i.season !== undefined)).toBe(false);
			expect(listed.map((i) => i.id)).not.toContain(SANTA);
		}
		expect(ids(publicListing(NOW))).not.toContain(SANTA);
	});

	test("open: listed", () => {
		expect(ids(context([{ itemId: SANTA, open: true }]))).toContain(SANTA);
		// A Map's values (the web's progress by item id) work as well.
		const byId = new Map([[SANTA, { itemId: SANTA, open: true }]]);
		expect(ids(context(byId.values()))).toContain(SANTA);
	});

	test("every open season item of a list is listed, a Map's values read once", () => {
		const second: FlairItem = {
			...(santa as FlairItem),
			id: "hat-second-season",
			season: { ...CHRISTMAS_2026, id: "second-season" },
		};
		const items = [santa as FlairItem, second];
		const open = new Map(
			items.map((i) => [i.id, { itemId: i.id, open: true }] as const)
		);
		expect(listFlair(items, context(open.values())).map((i) => i.id)).toEqual([
			SANTA,
			second.id,
		]);
		const half = new Map([
			[SANTA, { itemId: SANTA, open: false }],
			[second.id, { itemId: second.id, open: true }],
		]);
		expect(listFlair(items, context(half.values())).map((i) => i.id)).toEqual([
			second.id,
		]);
	});

	test("owned: listed whether the season is open or not", () => {
		const owned = new Set([SANTA]);
		expect(ids(context(undefined, owned))).toContain(SANTA);
		expect(ids(context([{ itemId: SANTA, open: false }], owned))).toContain(
			SANTA
		);
		expect(ids(context([{ itemId: SANTA, open: true }], owned))).toContain(
			SANTA
		);
	});

	test("every item that is not a season item is untouched by the season", () => {
		const closed = ids(context(undefined));
		const open = ids(context([{ itemId: SANTA, open: true }]));
		expect(open.filter((id) => id !== SANTA)).toEqual(closed);
		expect(closed).toEqual(
			FLAIR.filter(
				(i) => i.season === undefined && (i.birthday ?? 0) <= 2026
			).map((i) => i.id)
		);
	});

	test("the birthday rule still holds: next year's hat stays hidden", () => {
		const next = findFlairItem(birthdayHatId(2027));
		expect(next).toBeDefined();
		if (next) {
			expect(flairListedFor(next, context(undefined))).toBe(false);
			expect(flairListedFor(next, context(undefined, new Set([next.id])))).toBe(
				true
			);
		}
	});
});
