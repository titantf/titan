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
	THEME_BUNDLE_CENTS,
	THEME_FLAIR,
	themeBundleCents,
	themeOfSetItem,
	themeSetIds,
	wearFlair,
} from "./flair-catalog";
import {
	LEGEND_BANNER_IDS,
	LEGEND_CREST_BANNER_ID,
	LEGENDS_HUNT_EVENT,
} from "./flair-legends";
import { SLEIGH_HAT_FLAIR, sleighEvent } from "./flair-sleigh";
import {
	TITAN_BIRTHDAY_FLAIR,
	titanBirthdayEvent,
} from "./flair-titan-birthday";
import { flairBlurb } from "./flair-words";
import { ITEM_QUALITIES } from "./items";

const IMPORT_RE = /^(?:import|export)\s[^;]*?from\s+"([^"]+)";/gm;
/** Flair files, the lists of what a player wears on the site (#1781) and own themes (#1783), the site themes (#1784) and TF2's own looks (#1888). */
const FLAIR_FILE_RE =
	/^\.\/(?:flair-[a-z-]+|poses|site-flair-ids|site-items|site-look-kinds|site-themes|site-wardrobe-ids|theme-lettering|theme-look|theme-parts|theme-scenery|wardrobe-tf2)$/;
/** Only its type: the module itself would bring the titles into every page. */
const TITLE_TYPE = 'import type { TitleGradientMode } from "./title-gradient";';

/** Items on sale or earned by a goal: not a season or event item, a medal or a birthday hat. */
const regular = (i: FlairItem) =>
	!isSeasonFlair(i) &&
	i.source.kind !== "legacy" &&
	i.source.kind !== "birthday" &&
	i.source.kind !== "event";

/** The sold kinds with items to earn too: all but the themes. */
const SINGLE_KINDS = SOLD_FLAIR_KINDS.filter(
	(kind) => kind !== "theme" && kind !== "siteTheme"
);

describe("flair catalogue", () => {
	test("ids are unique, short and found by id", () => {
		expect(new Set(FLAIR.map((i) => i.id)).size).toBe(FLAIR.length);
		for (const i of FLAIR) {
			expect(i.id.length).toBeLessThanOrEqual(FLAIR_ITEM_ID_MAX);
			expect(findFlairItem(i.id)).toBe(i);
		}
		expect(findFlairItem("nope")).toBeUndefined();
	});

	test("counts per kind (399 items to buy or earn, 1 season item, 8 event banners, 4 Titan birthday hats, 10 sleigh caps, 3 medals, 5 birthday hats)", () => {
		const counts = Object.fromEntries(
			FLAIR_KINDS.map((kind) => [kind, flairOfKind(kind).length])
		);
		expect(counts).toEqual({
			backdrop: 61,
			banner: 71,
			effect: 30,
			frame: 61,
			badge: 3,
			hat: 52,
			nameStyle: 55,
			nameplate: 61,
			siteTheme: 5,
			theme: 31,
		});
		expect(FLAIR).toHaveLength(430);
		expect(FLAIR.filter(regular)).toHaveLength(399);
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
			event: 22,
			legacy: 3,
			// None since #438: those are sold now.
			playtime: 0,
			season: 1,
			shop: 367,
			// Players' own designs are in no list (flair-piece.test.ts).
			workshop: 0,
		});
		// Every single piece can be earned somewhere, not only bought.
		for (const kind of SINGLE_KINDS) {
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
			// A site theme is a whole look: it costs what a theme's bundle does.
			expect(flairPriceCents(i)).toBe(
				i.kind === "siteTheme"
					? themeBundleCents(i.quality)
					: flairShopCents(i.quality)
			);
		}
	});

	test("a theme's bundle costs more than one item and less than its six", () => {
		expect(THEME_BUNDLE_CENTS).toEqual({
			Epic: 48_000,
			Legendary: 90_000,
			Mythic: 150_000,
			Rare: 24_000,
			Uncommon: 12_000,
		});
		for (const { id, quality } of THEME_FLAIR) {
			const alone = themeSetIds(id).map((piece) => {
				const item = findFlairItem(piece);
				return item ? (flairPriceCents(item) ?? 0) : 0;
			});
			expect(alone).toHaveLength(6);
			expect(themeBundleCents(quality)).toBeGreaterThan(Math.max(...alone));
			expect(themeBundleCents(quality)).toBeLessThan(
				alone.reduce((sum, cents) => sum + cents, 0)
			);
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
			...SLEIGH_HAT_FLAIR.map((i) => i.id),
		]);
		const titan = new Set(TITAN_BIRTHDAY_FLAIR.map((i) => i.id));
		const caps = new Set(SLEIGH_HAT_FLAIR.map((i) => i.id));
		const eventOf = (id: string) => {
			const year = Number(id.slice(-4));
			if (titan.has(id)) {
				return titanBirthdayEvent(year);
			}
			return caps.has(id) ? sleighEvent(year) : LEGENDS_HUNT_EVENT;
		};
		for (const i of events) {
			const label = eventOf(i.id);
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

	test("qualities come from the item scale; every single kind has a rare, and a quarter or more are commons", () => {
		for (const i of FLAIR) {
			expect(ITEM_QUALITIES).toContain(i.quality);
		}
		for (const kind of SINGLE_KINDS) {
			// A theme's piece has the theme's rarity, so it counts for neither.
			const items = flairOfKind(kind).filter(
				(i) => regular(i) && !themeOfSetItem(i.id)
			);
			expect(
				items.filter((i) => i.quality === "Rare").length
			).toBeGreaterThanOrEqual(1);
			expect(
				items.filter((i) => i.quality === "Common").length
			).toBeGreaterThanOrEqual(items.length / 4);
		}
	});

	test("names and blurbs are plain text without em dashes", () => {
		for (const i of FLAIR) {
			expect(i.name).not.toContain("—");
			expect(flairBlurb(i).length).toBeGreaterThan(0);
			expect(flairBlurb(i)).not.toContain("—");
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

	test("a site theme alone is nothing other players see (#1784)", () => {
		expect(isEmptyLoadout({ siteTheme: "site-mann-co" })).toBe(true);
		expect(
			isEmptyLoadout({ hat: "hat-party", siteTheme: "site-mann-co" })
		).toBe(false);
	});

	test("a worn Unusual effect is kept, and is something others see (#1897)", () => {
		const unusual = "unusual-burning-flames";
		expect(cleanLoadout({ unusual })).toEqual({ unusual });
		expect(cleanLoadout({ unusual: "unusual-13" })).toEqual({
			unusual: "unusual-13",
		});
		for (const wrong of ["hat-party", "unusual-", "unusual-A b", 13, null]) {
			expect(cleanLoadout({ unusual: wrong })).toEqual({});
		}
		expect(isEmptyLoadout({ unusual })).toBe(false);
		// Another piece put on or taken off leaves it.
		expect(wearFlair({ unusual }, "hat", "hat-party")).toEqual({
			hat: "hat-party",
			unusual,
		});
	});

	test("only shop items can ever be traded or refunded", () => {
		for (const i of FLAIR) {
			expect(flairTradeable(i)).toBe(i.source.kind === "shop");
		}
		expect(flairTradeable(findFlairItem("hat-party") as FlairItem)).toBe(true);
		for (const id of [
			"hat-crown",
			"name-glow",
			"hat-santa-2026",
			"hat-birthday-2026",
		]) {
			expect(flairTradeable(findFlairItem(id) as FlairItem)).toBe(false);
		}
	});

	test("the catalogue modules stay zod free (flair files, the site item lists, the themes, TF2's own looks, ./number-format and a type import of ./items only)", () => {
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
				} else if (spec === "./title-gradient") {
					expect(source).toContain(TITLE_TYPE);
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
			"./flair-drawing.ts",
			"./flair-drawn-banners.ts",
			"./flair-drawn-effects.ts",
			"./flair-drawn-frames.ts",
			"./flair-drawn-names.ts",
			"./flair-drawn-plates.ts",
			"./flair-item.ts",
			"./flair-items-avatar.ts",
			"./flair-items-look.ts",
			"./flair-items-profile.ts",
			"./flair-legacy.ts",
			"./flair-legends.ts",
			"./flair-piece-id.ts",
			"./flair-piece.ts",
			"./flair-site-themes.ts",
			"./flair-sleigh.ts",
			"./flair-source.ts",
			"./flair-themes.ts",
			"./flair-titan-birthday.ts",
			"./poses.ts",
			"./site-flair-ids.ts",
			"./site-items.ts",
			"./site-look-kinds.ts",
			"./site-themes.ts",
			"./site-wardrobe-ids.ts",
			"./theme-lettering.ts",
			"./theme-look.ts",
			"./theme-parts.ts",
			"./theme-scenery.ts",
			"./wardrobe-tf2.ts",
			"flair-catalog.ts",
		]);
	});
});
