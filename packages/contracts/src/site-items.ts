// Site items (#933, #1335): the looks a player wears on the website, sold in
// the item shop as ordinary items. A Flair item with a price
// (./flair-catalog) and a Wardrobe cosmetic (./wardrobe-catalog) each have
// one store item, and so has a season item (#1506), which is earned and never
// sold: the server adds it to the catalogue
// (apps/server/src/services/inventory/site-items.ts), and holding a copy is
// what lets a player wear it. This file only ties the two together, without
// either catalogue, so any client bundle can read it.

/** The stored item type, a shop category of its own. */
export const SITE_ITEM_TYPE = "Site Look";

/** The kinds of both catalogues, in the order the shop's chips show them. */
export const SITE_ITEM_KINDS = [
	"hat",
	"frame",
	"backdrop",
	"nameplate",
	"effect",
	"banner",
	"nameStyle",
	"stance",
	"taunt",
	"avatar",
	"unusual",
] as const;
export type SiteItemKind = (typeof SITE_ITEM_KINDS)[number];

export type SiteItemSource = "flair" | "wardrobe";

export interface SiteItemRef {
	/** Its id in its own catalogue ("hat-party", "taunt-kazotsky"). */
	id: string;
	source: SiteItemSource;
}

/**
 * Every Flair item sold for credits, and the season items. A legacy id is a
 * place in this list: new items go at the end, and nothing is ever moved or
 * taken out.
 */
export const SITE_FLAIR_IDS: readonly string[] = [
	"hat-party",
	"hat-beanie",
	"hat-cap",
	"hat-bowler",
	"hat-fedora",
	"hat-bucket",
	"hat-beret",
	"hat-headphones",
	"hat-cone",
	"hat-toque",
	"hat-fez",
	"hat-sombrero",
	"hat-cat-ears",
	"hat-stockpot",
	"hat-witch",
	"hat-top-hat",
	"frame-ring",
	"frame-double",
	"backdrop-dusk",
	"backdrop-mint",
	"backdrop-ember",
	"backdrop-night",
	"backdrop-woodland",
	"backdrop-dune",
	"backdrop-pixel",
	"backdrop-tiger",
	"backdrop-contour",
	"backdrop-big-cat",
	"backdrop-carbon",
	"backdrop-crate",
	"backdrop-bullseye",
	"backdrop-hazard",
	"backdrop-comic",
	"backdrop-checker",
	"backdrop-camo",
	"backdrop-badlands",
	"backdrop-sunburst",
	"backdrop-coldfront",
	"backdrop-stage",
	"backdrop-australium",
	"plate-slate",
	"plate-dusk",
	"plate-mint",
	"effect-sparkle",
	"effect-confetti",
	"effect-fireflies",
	"effect-hearts",
	"effect-bubbles",
	"banner-dusk",
	"banner-sea",
	"banner-sunset",
	"banner-dots",
	"banner-stripes",
	"name-sunrise",
	"name-display",
	"name-mono",
	"hat-santa-2026",
];

/** Every Wardrobe cosmetic, under the same rule. */
export const SITE_WARDROBE_IDS: readonly string[] = [
	"stance-1",
	"stance-2",
	"stance-3",
	"stance-4",
	"stance-5",
	"stance-6",
	"stance-7",
	"stance-8",
	"taunt-kazotsky",
	"avatar-laugh",
	"unusual-burning-flames",
	"unusual-circling-heart",
	"unusual-blizzardy-storm",
];

/** First legacy id of each list, clear of every other released item. */
const FIRST_LEGACY_ID: Readonly<Record<SiteItemSource, number>> = {
	flair: 4300,
	wardrobe: 4500,
};

/** Start of the store item's function; its catalogue id follows. */
const FUNCTION_PREFIX: Readonly<Record<SiteItemSource, string>> = {
	flair: "Site_Flair:",
	wardrobe: "Site_Wardrobe:",
};

const SOURCES: readonly SiteItemSource[] = ["flair", "wardrobe"];

/** Every id of one catalogue that has a store item. */
export const siteItemIds = (source: SiteItemSource): readonly string[] =>
	source === "flair" ? SITE_FLAIR_IDS : SITE_WARDROBE_IDS;

/** The store item's legacy id, or null when the look has no store item. */
export function siteItemLegacyId({ id, source }: SiteItemRef): number | null {
	const index = siteItemIds(source).indexOf(id);
	return index < 0 ? null : FIRST_LEGACY_ID[source] + index;
}

/** The site item a store item's legacy id stands for, if any. */
export function siteItemOfLegacyId(
	legacyId: number | null | undefined
): SiteItemRef | null {
	if (typeof legacyId !== "number") {
		return null;
	}
	for (const source of SOURCES) {
		const id = siteItemIds(source)[legacyId - FIRST_LEGACY_ID[source]];
		if (id) {
			return { id, source };
		}
	}
	return null;
}

/** The store item's function: "Site_Flair:hat-party". */
export const siteItemFunction = ({ id, source }: SiteItemRef): string =>
	`${FUNCTION_PREFIX[source]}${id}`;

const FLAIR_PICTURE = "/site-look/";

/**
 * The stored picture of a Flair item: a name, not a file. The website draws
 * the look itself wherever this picture is shown (ItemImg).
 */
export const siteFlairImage = (id: string): string => `${FLAIR_PICTURE}${id}`;

/** The Flair item a stored picture names, if it is one of these. */
export function siteFlairOfImage(
	image: string | null | undefined
): string | null {
	const at = image?.lastIndexOf(FLAIR_PICTURE) ?? -1;
	if (!image || at < 0) {
		return null;
	}
	const id = image.slice(at + FLAIR_PICTURE.length);
	return SITE_FLAIR_IDS.includes(id) ? id : null;
}

/** The site item a store item's function names, if any. */
export function siteItemOfFunction(
	fn: string | null | undefined
): SiteItemRef | null {
	for (const source of SOURCES) {
		const prefix = FUNCTION_PREFIX[source];
		if (fn?.startsWith(prefix)) {
			const id = fn.slice(prefix.length);
			return siteItemIds(source).includes(id) ? { id, source } : null;
		}
	}
	return null;
}
