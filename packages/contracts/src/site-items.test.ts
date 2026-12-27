/// <reference types="bun" />
// Site items (#933): everything a player wears on the site is a store item,
// bought or earned (#438). Only the medals, read from the roster, are none.
// The ids never collide or move.
import { describe, expect, test } from "bun:test";

import {
	FLAIR,
	findFlairItem,
	flairPriceCents,
	LEGACY_BADGE_TITAN2,
} from "./flair-catalog";
import { SHOP_CATEGORIES } from "./shop-categories";
import {
	madeFunctionPrefix,
	SITE_FLAIR_IDS,
	SITE_ITEM_KINDS,
	SITE_ITEM_TYPE,
	SITE_THEME_TYPE,
	SITE_WARDROBE_IDS,
	type SiteItemRef,
	siteFlairImage,
	siteFlairOfImage,
	siteItemFunction,
	siteItemLegacyId,
	siteItemOfFunction,
	siteItemOfLegacyId,
	siteLegacyIdAt,
	siteLegacyIdIndex,
	WEBSITE_THEME_TYPE,
} from "./site-items";
import { WARDROBE } from "./wardrobe-catalog";

const ALL: SiteItemRef[] = [
	...SITE_FLAIR_IDS.map((id) => ({ id, source: "flair" as const })),
	...SITE_WARDROBE_IDS.map((id) => ({ id, source: "wardrobe" as const })),
];

describe("site items", () => {
	test("list every Flair item but the medals", () => {
		const listed = FLAIR.filter((i) => i.kind !== "badge");
		expect([...SITE_FLAIR_IDS].sort()).toEqual(listed.map((i) => i.id).sort());
	});
	test("list every Wardrobe cosmetic", () => {
		expect([...SITE_WARDROBE_IDS].sort()).toEqual(
			WARDROBE.map((i) => i.id).sort()
		);
	});
	test("every kind that is sold has a chip", () => {
		const kinds = new Set<string>([
			...FLAIR.filter((i) => flairPriceCents(i) !== null).map((i) => i.kind),
			...WARDROBE.map((i) => i.kind),
		]);
		expect([...kinds].sort()).toEqual([...SITE_ITEM_KINDS].sort());
	});
	test("each has its own legacy id, and it leads back", () => {
		const ids = ALL.map(siteItemLegacyId);
		expect(new Set(ids).size).toBe(ALL.length);
		for (const ref of ALL) {
			expect(siteItemOfLegacyId(siteItemLegacyId(ref))).toEqual(ref);
			expect(siteItemOfFunction(siteItemFunction(ref))).toEqual(ref);
		}
	});
	test("ids given out once stay where they are", () => {
		expect(siteItemLegacyId({ id: "hat-party", source: "flair" })).toBe(4300);
		expect(siteItemLegacyId({ id: "stance-1", source: "wardrobe" })).toBe(4500);
		expect(siteItemLegacyId({ id: "hat-santa-2026", source: "flair" })).toBe(
			4300 + SITE_FLAIR_IDS.indexOf("name-mono") + 1
		);
		expect(siteItemLegacyId({ id: "theme-badlands", source: "flair" })).toBe(
			4357
		);
		expect(
			siteItemLegacyId({ id: "frame-theme-badlands", source: "flair" })
		).toBe(4472);
		expect(
			siteItemLegacyId({ id: "name-theme-doomsday", source: "flair" })
		).toBe(10_016);
		expect(siteItemLegacyId({ id: "site-mann-co", source: "flair" })).toBe(
			10_017
		);
		expect(
			siteItemLegacyId({ id: "site-drawing-board", source: "flair" })
		).toBe(10_018);
		expect(
			siteItemLegacyId({ id: "theme-badwater-sundown", source: "flair" })
		).toBe(10_085);
		expect(
			siteItemLegacyId({ id: "theme-egypt-sandstorm", source: "flair" })
		).toBe(10_091);
		expect(
			siteItemLegacyId({ id: "theme-smissmas-eve", source: "flair" })
		).toBe(10_097);
		expect(
			siteItemLegacyId({ id: "theme-skull-island", source: "flair" })
		).toBe(10_103);
		expect(
			siteItemLegacyId({ id: "theme-carrier-down", source: "flair" })
		).toBe(10_109);
		expect(siteItemLegacyId({ id: "theme-space-base", source: "flair" })).toBe(
			10_115
		);
		expect(siteItemLegacyId({ id: "theme-hydro", source: "flair" })).toBe(
			10_121
		);
		expect(siteItemLegacyId({ id: "theme-sawmill", source: "flair" })).toBe(
			10_127
		);
		expect(
			siteItemLegacyId({ id: "theme-mannhattan-siege", source: "flair" })
		).toBe(10_133);
		expect(
			siteItemLegacyId({ id: "theme-gray-mann-factory", source: "flair" })
		).toBe(10_139);
		expect(
			siteItemLegacyId({ id: "theme-dovecote-surgery", source: "flair" })
		).toBe(10_145);
		expect(
			siteItemLegacyId({ id: "theme-mann-co-warehouse", source: "flair" })
		).toBe(10_151);
		expect(siteItemLegacyId({ id: "hat-sleigh-2026", source: "flair" })).toBe(
			10_157
		);
		expect(siteItemLegacyId({ id: "theme-eyeaduct", source: "flair" })).toBe(
			10_167
		);
		expect(siteItemLegacyId({ id: "theme-helltower", source: "flair" })).toBe(
			10_173
		);
		expect(
			siteItemLegacyId({ id: "theme-engineer-workshop", source: "flair" })
		).toBe(10_179);
		expect(
			siteItemLegacyId({ id: "theme-deep-sea-lab", source: "flair" })
		).toBe(10_185);
		expect(siteItemLegacyId({ id: "theme-pyroland", source: "flair" })).toBe(
			10_191
		);
		expect(
			siteItemLegacyId({ id: "theme-casino-night", source: "flair" })
		).toBe(10_197);
		expect(
			siteItemLegacyId({ id: "theme-mercenary-park", source: "flair" })
		).toBe(10_203);
		expect(
			siteItemLegacyId({ id: "theme-dodgeball-court", source: "flair" })
		).toBe(10_209);
		expect(siteItemLegacyId({ id: "theme-spy-rooftop", source: "flair" })).toBe(
			10_215
		);
		expect(
			siteItemLegacyId({ id: "theme-lantern-creek", source: "flair" })
		).toBe(10_221);
	});
	test("a full first block goes on in the second, on nobody else's ids", () => {
		expect(siteLegacyIdAt("flair", 199)).toBe(4499);
		expect(siteLegacyIdAt("flair", 200)).toBe(10_000);
		expect(siteLegacyIdAt("flair", 2199)).toBe(11_999);
		expect(siteLegacyIdAt("flair", 2200)).toBeNull();
		// The death ragdolls start at 4560.
		expect(siteLegacyIdAt("wardrobe", 59)).toBe(4559);
		expect(siteLegacyIdAt("wardrobe", 60)).toBe(12_000);
		expect(siteLegacyIdAt("flair", -1)).toBeNull();
		for (const source of ["flair", "wardrobe"] as const) {
			for (const index of [0, 59, 60, 199, 200, 201, 2059]) {
				const id = siteLegacyIdAt(source, index);
				expect(id).not.toBeNull();
				expect(siteLegacyIdIndex(source, id ?? 0)).toBe(index);
			}
		}
		expect(siteLegacyIdIndex("flair", 4500)).toBeNull();
		expect(siteLegacyIdIndex("wardrobe", 4560)).toBeNull();
		expect(siteLegacyIdIndex("wardrobe", 4499)).toBeNull();
	});
	test("a medal or unknown item has none", () => {
		const medal = LEGACY_BADGE_TITAN2;
		expect(findFlairItem(medal)).toBeDefined();
		expect(siteItemLegacyId({ id: medal, source: "flair" })).toBeNull();
		expect(siteItemOfFunction(`Site_Flair:${medal}`)).toBeNull();
		expect(siteItemOfFunction("Item_PartyPopper")).toBeNull();
		expect(siteItemOfFunction(null)).toBeNull();
		expect(siteItemOfLegacyId(3990)).toBeNull();
		expect(siteItemOfLegacyId(null)).toBeNull();
	});
	test("a Flair picture names its look, also behind a site address", () => {
		for (const id of SITE_FLAIR_IDS) {
			expect(siteFlairOfImage(siteFlairImage(id))).toBe(id);
		}
		const full = `https://titan.tf${siteFlairImage("hat-party")}`;
		expect(siteFlairOfImage(full)).toBe("hat-party");
		expect(siteFlairOfImage(`/site-look/${LEGACY_BADGE_TITAN2}`)).toBeNull();
		expect(siteFlairOfImage("/wardrobe/pose-1.webp")).toBeNull();
		expect(siteFlairOfImage(null)).toBeNull();
	});
	test("an accepted look of the Workshop is one, by the shape of its id", () => {
		const id = "plate-made:1.ffb347.100.stripes.none.none.none";
		expect(siteItemOfFunction(`Site_Flair:${id}`)).toEqual({
			id,
			source: "flair",
		});
		expect(siteFlairOfImage(siteFlairImage(id))).toBe(id);
		expect(siteItemLegacyId({ id, source: "flair" })).toBeNull();
		expect(madeFunctionPrefix("nameplate")).toBe("Site_Flair:plate-made:");
		expect(madeFunctionPrefix("hat")).toBeNull();
		// A player's own design is no item, and a Wardrobe look has none.
		const own = id.replace("made", "own");
		expect(siteItemOfFunction(`Site_Flair:${own}`)).toBeNull();
		expect(siteItemOfFunction(`Site_Wardrobe:${id}`)).toBeNull();
		expect(siteFlairOfImage(siteFlairImage(own))).toBeNull();
	});
	test("are a category of the shop", () => {
		expect(SHOP_CATEGORIES).toContain(SITE_ITEM_TYPE);
		expect(SHOP_CATEGORIES).toContain(SITE_THEME_TYPE);
		expect(SHOP_CATEGORIES).toContain(WEBSITE_THEME_TYPE);
	});
});
