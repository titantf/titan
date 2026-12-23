import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	CHRISTMAS_2026,
	cleanLoadout,
	EARNED_FLAIR_IDS,
	FLAIR,
	FLAIR_ITEM_ID_MAX,
	FLAIR_KINDS,
	FLAIR_SHOP_CENTS,
	FLAIR_SOURCE_KINDS,
	type FlairItem,
	findFlairItem,
	flairOfKind,
	flairOfSource,
	flairPriceCents,
	flairShopCents,
	flairSourceShort,
	flairSourceText,
	flairTradeable,
	isEmptyLoadout,
	isSeasonFlair,
	isSoldFlairKind,
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
	SEASON_FLAIR,
	SOLD_FLAIR_KINDS,
	seasonOpen,
} from "./flair-catalog";
import {
	LEGEND_BANNER_IDS,
	LEGEND_CREST_BANNER_ID,
	LEGENDS_HUNT_EVENT,
} from "./flair-legends";
import {
	TITAN_BIRTHDAY_FLAIR,
	titanBirthdayEvent,
} from "./flair-titan-birthday";
import { ITEM_QUALITIES } from "./items";

const IMPORT_RE = /^(?:import|export)\s[^;]*?from\s+"([^"]+)";/gm;
const FLAIR_FILE_RE = /^\.\/flair-[a-z-]+$/;

/** Items on sale or earned by a goal: not a season or event item, a medal or a birthday hat. */
const regular = (i: FlairItem) =>
	!isSeasonFlair(i) &&
	i.source.kind !== "legacy" &&
	i.source.kind !== "birthday" &&
	i.source.kind !== "event";

describe("flair catalogue", () => {
	test("ids are unique, short and found by id", () => {
		expect(new Set(FLAIR.map((i) => i.id)).size).toBe(FLAIR.length);
		for (const i of FLAIR) {
			expect(i.id.length).toBeLessThanOrEqual(FLAIR_ITEM_ID_MAX);
			expect(findFlairItem(i.id)).toBe(i);
		}
		expect(findFlairItem("nope")).toBeUndefined();
	});

	test("counts per kind (97 items to buy or earn, 1 season item, 8 event banners, 4 Titan birthday hats, 3 medals, 5 birthday hats)", () => {
		const counts = Object.fromEntries(
			FLAIR_KINDS.map((kind) => [kind, flairOfKind(kind).length])
		);
		expect(counts).toEqual({
			backdrop: 30,
			banner: 15,
			effect: 10,
			frame: 6,
			badge: 3,
			hat: 42,
			nameStyle: 6,
			nameplate: 6,
		});
		expect(FLAIR).toHaveLength(118);
		expect(FLAIR.filter(regular)).toHaveLength(97);
	});

	test("items are spread over every source", () => {
		const counts = Object.fromEntries(
			FLAIR_SOURCE_KINDS.map((kind) => [kind, flairOfSource(kind).length])
		);
		expect(counts).toEqual({
			achievement: 12,
			battlepass: 11,
			birthday: 5,
			contract: 9,
			event: 12,
			legacy: 3,
			playtime: 9,
			season: 1,
			shop: 56,
		});
		// Every sold kind can be earned somewhere, not only bought.
		for (const kind of SOLD_FLAIR_KINDS) {
			expect(flairOfKind(kind).some((i) => i.source.kind !== "shop")).toBe(
				true
			);
			expect(flairOfKind(kind).some((i) => i.source.kind === "shop")).toBe(
				true
			);
		}
	});

	test("every earned id is in the catalogue and is not also sold", () => {
		for (const id of EARNED_FLAIR_IDS) {
			const i = findFlairItem(id);
			expect(i).toBeDefined();
			expect(i?.source.kind).not.toBe("shop");
			expect(i && flairPriceCents(i)).toBeNull();
		}
	});

	test("shop items cost their quality's price in credits", () => {
		expect(FLAIR_SHOP_CENTS).toEqual({
			Common: 3000,
			Epic: 36_000,
			Legendary: 60_000,
			Rare: 15_000,
			Uncommon: 6000,
		});
		expect(flairShopCents("Mythic")).toBe(60_000);
		for (const i of flairOfSource("shop")) {
			expect(flairPriceCents(i)).toBe(flairShopCents(i.quality));
		}
	});

	test("earned goals are positive whole numbers that rise inside a ladder", () => {
		const goals: Record<string, number[]> = {};
		for (const i of FLAIR) {
			const s = i.source;
			let key: string | null = null;
			let n = 0;
			if (s.kind === "playtime") {
				[key, n] = ["playtime", s.hours];
			} else if (s.kind === "battlepass") {
				[key, n] = ["battlepass", s.level];
			} else if (s.kind === "contract") {
				[key, n] = ["contract", s.count];
			} else if (s.kind === "achievement") {
				[key, n] = [s.stat, s.goal];
			}
			if (key) {
				expect(Number.isSafeInteger(n) && n > 0).toBe(true);
				goals[key] = [...(goals[key] ?? []), n];
			}
		}
		// No two items share one rung, so each goal gives one new item.
		for (const list of Object.values(goals)) {
			expect(new Set(list).size).toBe(list.length);
		}
		const passLevels = FLAIR.flatMap((i) =>
			i.source.kind === "battlepass" ? [i.source.level] : []
		);
		expect(Math.max(...passLevels)).toBeLessThanOrEqual(50);
	});

	test("how-to-get text is plain, with no em dashes", () => {
		expect(flairSourceShort({ cents: 3000, kind: "shop" })).toBe("$30.00");
		expect(flairSourceShort({ hours: 1000, kind: "playtime" })).toBe(
			"Play 1,000 h"
		);
		expect(
			flairSourceShort({ goal: 25_000, kind: "achievement", stat: "kills" })
		).toBe("Get 25,000 kills");
		expect(
			flairSourceShort({ goal: 100, kind: "achievement", stat: "level" })
		).toBe("Reach level 100");
		expect(flairSourceShort({ count: 1, kind: "contract" })).toBe("1 contract");
		expect(flairSourceText({ cents: 6000, kind: "shop" })).toBe(
			"Sold in the Shop for $60.00 credits."
		);
		for (const i of FLAIR) {
			expect(flairSourceShort(i.source)).not.toContain("—");
			expect(flairSourceText(i.source)).not.toContain("—");
		}
	});

	test("event items are not sold, carry their event and are listed to owners only", () => {
		const events = flairOfSource("event");
		expect(events.map((i) => i.id)).toEqual([
			...LEGEND_BANNER_IDS,
			LEGEND_CREST_BANNER_ID,
			...TITAN_BIRTHDAY_FLAIR.map((i) => i.id),
		]);
		const titan = new Set(TITAN_BIRTHDAY_FLAIR.map((i) => i.id));
		for (const i of events) {
			const label = titan.has(i.id)
				? titanBirthdayEvent(Number(i.id.slice(-4)))
				: LEGENDS_HUNT_EVENT;
			expect(i.source).toEqual({ kind: "event", label });
			expect(i.event).toBe(label);
			expect(flairPriceCents(i)).toBeNull();
			expect(flairTradeable(i)).toBe(false);
		}
	});

	test("season items are not sold and carry their season", () => {
		expect(SEASON_FLAIR.map((i) => i.id)).toEqual(["hat-santa-2026"]);
		for (const i of SEASON_FLAIR) {
			expect(i.source).toEqual({ kind: "season", label: "Christmas 2026" });
			expect(flairPriceCents(i)).toBeNull();
			expect(i.season?.label).toBeTruthy();
			expect(i.season?.until ?? 0).toBeGreaterThan(i.season?.from ?? 0);
		}
		const santa = findFlairItem("hat-santa-2026");
		expect(santa?.season).toEqual(CHRISTMAS_2026);
		expect(new Date(CHRISTMAS_2026.from).toISOString()).toBe(
			"2026-12-01T00:00:00.000Z"
		);
		// 28 Feb 2027 23:59 SGT since #872.
		expect(new Date(CHRISTMAS_2026.until).toISOString()).toBe(
			"2027-02-28T15:59:00.000Z"
		);
	});

	test("medals are never sold: a legacy source, no price, not tradeable", () => {
		expect(flairOfKind("badge").map((i) => i.id)).toEqual([
			LEGACY_BADGE_TITAN1,
			LEGACY_BADGE_TITAN2,
			LEGACY_BADGE_TITAN3,
		]);
		expect(SOLD_FLAIR_KINDS).toEqual(FLAIR_KINDS.filter((k) => k !== "badge"));
		expect(isSoldFlairKind("badge")).toBe(false);
		for (const i of flairOfKind("badge")) {
			expect(i.source).toEqual({ kind: "legacy" });
			expect(flairPriceCents(i)).toBeNull();
			expect(flairTradeable(i)).toBe(false);
		}
	});

	test("birthday hats are given, never sold", () => {
		const hats = flairOfSource("birthday");
		expect(hats.length).toBeGreaterThan(0);
		for (const i of hats) {
			expect(i.kind).toBe("hat");
			expect(i.birthday).toBeNumber();
			expect(i.source).toEqual({ kind: "birthday", year: i.birthday ?? 0 });
			expect(flairPriceCents(i)).toBeNull();
		}
	});

	test("seasonOpen is true from the first to the last moment only", () => {
		const santa = findFlairItem("hat-santa-2026");
		const party = findFlairItem("hat-party");
		if (!(santa && party)) {
			throw new Error("catalogue items are missing");
		}
		expect(seasonOpen(santa, CHRISTMAS_2026.from - 1)).toBe(false);
		expect(seasonOpen(santa, CHRISTMAS_2026.from)).toBe(true);
		expect(seasonOpen(santa, CHRISTMAS_2026.until - 1)).toBe(true);
		expect(seasonOpen(santa, CHRISTMAS_2026.until)).toBe(false);
		expect(seasonOpen(party, CHRISTMAS_2026.from)).toBe(false);
	});

	test("qualities come from the item scale; every kind has commons and a rare", () => {
		for (const i of FLAIR) {
			expect(ITEM_QUALITIES).toContain(i.quality);
		}
		for (const kind of SOLD_FLAIR_KINDS) {
			const items = flairOfKind(kind).filter(regular);
			expect(
				items.filter((i) => i.quality === "Rare").length
			).toBeGreaterThanOrEqual(1);
			expect(
				items.filter((i) => i.quality === "Common").length
			).toBeGreaterThan(items.length / 2);
		}
	});

	test("names and blurbs are plain text without em dashes", () => {
		for (const i of FLAIR) {
			expect(i.name).not.toContain("—");
			expect(i.blurb).not.toContain("—");
			expect(i.name[0]).toBe(i.name[0]?.toUpperCase());
		}
	});

	test("every effect is animated", () => {
		expect(flairOfKind("effect").every((i) => i.animated)).toBe(true);
	});

	test("cleanLoadout keeps known ids of the right kind only", () => {
		expect(
			cleanLoadout({
				banner: "banner-dots",
				effect: 42,
				frame: "hat-party",
				hat: "hat-party",
				nameStyle: "gone",
				other: "frame-ring",
			})
		).toEqual({ banner: "banner-dots", hat: "hat-party" });
		expect(cleanLoadout(null)).toEqual({});
		expect(cleanLoadout("x")).toEqual({});
		expect(isEmptyLoadout({})).toBe(true);
		expect(isEmptyLoadout(null)).toBe(true);
		expect(isEmptyLoadout({ frame: "frame-ring" })).toBe(false);
	});

	test("cleanLoadout keeps a badge year only next to a worn Titan 2 Legacy medal", () => {
		expect(
			cleanLoadout({ badge: LEGACY_BADGE_TITAN2, badgeYear: 2020 })
		).toEqual({ badge: LEGACY_BADGE_TITAN2, badgeYear: 2020 });
		expect(
			cleanLoadout({ badge: LEGACY_BADGE_TITAN1, badgeYear: 2020 })
		).toEqual({ badge: LEGACY_BADGE_TITAN1 });
		expect(cleanLoadout({ badgeYear: 2020 })).toEqual({});
		expect(isEmptyLoadout(cleanLoadout({ badgeYear: 2020 }))).toBe(true);
		for (const badgeYear of [2017, 2020.5, "2020", 10_000, null]) {
			expect(cleanLoadout({ badge: LEGACY_BADGE_TITAN2, badgeYear })).toEqual({
				badge: LEGACY_BADGE_TITAN2,
			});
		}
		expect(cleanLoadout({ badge: "hat-party", badgeYear: 2020 })).toEqual({});
	});

	test("only shop items can ever be traded or refunded", () => {
		for (const i of FLAIR) {
			expect(flairTradeable(i)).toBe(i.source.kind === "shop");
		}
		expect(flairTradeable(findFlairItem("hat-party") as FlairItem)).toBe(true);
		for (const id of [
			"hat-crown",
			"hat-sprout",
			"hat-santa-2026",
			"hat-birthday-2026",
		]) {
			expect(flairTradeable(findFlairItem(id) as FlairItem)).toBe(false);
		}
	});

	test("the catalogue modules stay zod free (flair files, ./number-format and a type import of ./items only)", () => {
		const seen = new Set<string>();
		const walk = (file: string) => {
			if (seen.has(file)) {
				return;
			}
			seen.add(file);
			const source = readFileSync(new URL(file, import.meta.url), "utf8");
			for (const [, spec] of source.matchAll(IMPORT_RE)) {
				if (spec === "./items") {
					expect(source).toContain(
						'import type { ItemQuality } from "./items";'
					);
				} else if (spec === "./number-format") {
					// The site-wide number rule: plain Intl, no imports of its own.
					expect(
						readFileSync(new URL("./number-format.ts", import.meta.url), "utf8")
					).not.toMatch(IMPORT_RE);
				} else {
					expect(spec).toMatch(FLAIR_FILE_RE);
					walk(`${spec}.ts`);
				}
			}
		};
		walk("flair-catalog.ts");
		expect([...seen].sort()).toEqual([
			"./flair-birthday.ts",
			"./flair-item.ts",
			"./flair-items-avatar.ts",
			"./flair-items-look.ts",
			"./flair-items-profile.ts",
			"./flair-legacy.ts",
			"./flair-legends.ts",
			"./flair-source.ts",
			"./flair-titan-birthday.ts",
			"flair-catalog.ts",
		]);
	});
});
