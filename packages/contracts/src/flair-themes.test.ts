// Profile themes (#1616) and their pieces (#1850): what a theme covers, that
// every piece is an item worn in its own slot, and how a whole set goes on and
// off.
import { describe, expect, test } from "bun:test";
import { flairLoadoutSchema } from "./flair";
import {
	COMING_FLAIR,
	COMING_THEMES,
	cleanLoadout,
	FLAIR,
	FLAIR_KINDS,
	type FlairLoadout,
	findFlairItem,
	flairOfKind,
	flairPriceCents,
	flairTradeable,
	shownFlair,
	THEME_FLAIR,
	THEME_PIECE_FLAIR,
	THEME_PIECE_KINDS,
	takeOffFlairSet,
	themeHides,
	themeOfSetItem,
	themePieceId,
	themeSetIds,
	wearFlair,
	wearFlairSet,
	wearsFlairSet,
} from "./flair-catalog";
import { siteItemLegacyId } from "./site-items";

const OWN: FlairLoadout = {
	backdrop: "backdrop-dusk",
	banner: "banner-dots",
	effect: "effect-snow",
	frame: "frame-ring",
	hat: "hat-party",
	nameStyle: "name-sunrise",
	nameplate: "plate-slate",
};

describe("profile themes", () => {
	test("31 for sale, 29 of them animated, over 5 qualities", () => {
		expect(flairOfKind("theme")).toEqual([...THEME_FLAIR]);
		expect(THEME_FLAIR).toHaveLength(31);
		expect(THEME_FLAIR.filter((i) => i.animated)).toHaveLength(29);
		expect(new Set(THEME_FLAIR.map((i) => i.quality)).size).toBe(5);
		expect(new Set(THEME_FLAIR.map((i) => i.name)).size).toBe(31);
		for (const theme of THEME_FLAIR) {
			expect(theme.id).toStartWith("theme-");
			expect(flairTradeable(theme)).toBe(true);
		}
	});

	test("a theme that is not out yet can be drawn and nothing else (#1836)", () => {
		expect(COMING_FLAIR).toHaveLength(COMING_THEMES.length * 6);
		for (const theme of COMING_THEMES) {
			const set = themeSetIds(theme.id);
			expect(wearsFlairSet(wearFlairSet({}, set), set)).toBe(true);
			expect(themeOfSetItem(set[1] ?? "")).toBe(theme);
		}
		for (const item of COMING_FLAIR) {
			expect(findFlairItem(item.id)).toBe(item);
			expect(FLAIR).not.toContain(item);
			expect(flairPriceCents(item)).toBeNull();
			expect(flairTradeable(item)).toBe(false);
			expect(siteItemLegacyId({ id: item.id, source: "flair" })).toBeNull();
		}
	});

	test("every theme has five pieces, each an item of its own", () => {
		expect(THEME_PIECE_FLAIR).toHaveLength(155);
		for (const theme of THEME_FLAIR) {
			const set = themeSetIds(theme.id);
			expect(set[0]).toBe(theme.id);
			expect(set).toHaveLength(6);
			for (const kind of THEME_PIECE_KINDS) {
				const id = themePieceId(theme.id, kind) ?? "";
				const piece = findFlairItem(id);
				expect(set).toContain(id);
				expect(piece).toMatchObject({ kind, quality: theme.quality });
				expect(piece?.name).toStartWith(`${theme.name} `);
				expect(piece && flairTradeable(piece)).toBe(true);
				expect(themeOfSetItem(id)).toBe(theme);
				// Worn alone, without the theme.
				expect(cleanLoadout({ [kind]: id })).toEqual({ [kind]: id });
			}
			expect(themeOfSetItem(theme.id)).toBe(theme);
			for (const kind of ["hat", "badge", "effect", "theme"] as const) {
				expect(themePieceId(theme.id, kind)).toBeUndefined();
			}
		}
		expect(new Set(THEME_PIECE_FLAIR.map((i) => i.name)).size).toBe(155);
		expect(themeOfSetItem("frame-ring")).toBeUndefined();
	});

	test("a theme covers the effect only and comes off to it", () => {
		const themed = wearFlair(OWN, "theme", "theme-titan");
		expect(themed).toEqual({ ...OWN, theme: "theme-titan" });
		for (const kind of FLAIR_KINDS) {
			expect(themeHides(themed, kind)).toBe(kind === "effect");
			expect(themeHides(OWN, kind)).toBe(false);
		}
		const { effect: _effect, ...rest } = OWN;
		expect(shownFlair(themed)).toEqual({ ...rest, theme: "theme-titan" });
		expect(shownFlair(OWN)).toEqual(OWN);
		expect(wearFlair(themed, "theme", null)).toEqual(OWN);
	});

	test("an effect worn after the theme sits on top, until it is taken off", () => {
		const themed = wearFlair(OWN, "theme", "theme-mvm");
		const swapped = wearFlair(themed, "effect", "effect-hearts");
		expect(swapped).toEqual({
			...OWN,
			effect: "effect-hearts",
			theme: "theme-mvm",
			themeOver: ["effect"],
		});
		expect(themeHides(swapped, "effect")).toBe(false);
		expect(shownFlair(swapped)).toEqual(swapped);
		// Off again: the theme's own effect is back, and the piece stays stored.
		const back = wearFlair(swapped, "effect", null);
		expect(back).toEqual({
			...OWN,
			effect: "effect-hearts",
			theme: "theme-mvm",
		});
		// Another theme starts whole; no theme leaves no trace.
		expect(
			wearFlair(swapped, "theme", "theme-vault").themeOver
		).toBeUndefined();
		expect(wearFlair(swapped, "theme", null)).toEqual({
			...OWN,
			effect: "effect-hearts",
		});
	});

	test("pieces of different themes are worn together, with or without a theme", () => {
		const mixed = wearFlairSet({}, [
			"frame-theme-titan",
			"plate-theme-mvm",
			"banner-theme-vault",
		]);
		expect(mixed).toEqual({
			banner: "banner-theme-vault",
			frame: "frame-theme-titan",
			nameplate: "plate-theme-mvm",
		});
		const themed = wearFlair(mixed, "theme", "theme-midnight");
		expect(shownFlair(themed)).toEqual({ ...mixed, theme: "theme-midnight" });
		// A piece comes off for good: the theme has none of its own to show.
		expect(shownFlair(wearFlair(themed, "frame", null)).frame).toBeUndefined();
	});

	test("a whole set goes on and comes off in one go", () => {
		const set = themeSetIds("theme-titan");
		const swapped = wearFlair(
			wearFlair(OWN, "theme", "theme-mvm"),
			"effect",
			"effect-hearts"
		);
		const worn = wearFlairSet(swapped, set);
		expect(wearsFlairSet(worn, set)).toBe(true);
		expect(worn).toEqual({
			backdrop: "backdrop-theme-titan",
			banner: "banner-theme-titan",
			effect: "effect-hearts",
			frame: "frame-theme-titan",
			hat: "hat-party",
			nameStyle: "name-theme-titan",
			nameplate: "plate-theme-titan",
			theme: "theme-titan",
		});
		expect(takeOffFlairSet(worn, set)).toEqual({
			effect: "effect-hearts",
			hat: "hat-party",
		});
		// One piece of another set: not the whole set, and it stays on.
		const mixed = wearFlair(worn, "frame", "frame-theme-mvm");
		expect(wearsFlairSet(mixed, set)).toBe(false);
		expect(takeOffFlairSet(mixed, set)).toEqual({
			effect: "effect-hearts",
			frame: "frame-theme-mvm",
			hat: "hat-party",
		});
		expect(wearsFlairSet(OWN, set)).toBe(false);
		expect(wearsFlairSet(OWN, [])).toBe(false);
	});

	test("hats and medals are worn as always, and so is all without a theme", () => {
		const themed = wearFlair({}, "theme", "theme-vault");
		expect(wearFlair(themed, "hat", "hat-party")).toEqual({
			hat: "hat-party",
			theme: "theme-vault",
		});
		expect(wearFlair(OWN, "frame", null).frame).toBeUndefined();
		expect(wearFlair({}, "frame", "frame-ring")).toEqual({
			frame: "frame-ring",
		});
	});

	test("cleanLoadout keeps only swaps that mean something", () => {
		expect(
			cleanLoadout({
				effect: "effect-snow",
				frame: "frame-ring",
				hat: "hat-party",
				theme: "theme-titan",
				themeOver: ["effect", "effect", "frame", "hat", "nope", 4],
			})
		).toEqual({
			effect: "effect-snow",
			frame: "frame-ring",
			hat: "hat-party",
			theme: "theme-titan",
			themeOver: ["effect"],
		});
		expect(
			cleanLoadout({ effect: "effect-snow", themeOver: ["effect"] })
		).toEqual({ effect: "effect-snow" });
		expect(cleanLoadout({ theme: "theme-titan", themeOver: "x" })).toEqual({
			theme: "theme-titan",
		});
		expect(cleanLoadout({ theme: "theme-gone" })).toEqual({});
	});

	test("the API's loadout keeps the theme and its swaps", () => {
		const sent = wearFlair(
			wearFlair(OWN, "theme", "theme-titan"),
			"effect",
			"effect-hearts"
		);
		expect(flairLoadoutSchema.parse(sent)).toEqual(sent);
	});
});
