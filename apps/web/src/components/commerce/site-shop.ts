// The site looks as the shop lists them (#1140): the Flair items sold for
// credits (@hype/contracts/flair-catalog) and the Wardrobe's cosmetics
// (@hype/contracts/wardrobe-catalog). Each is an ordinary shop item of the
// type "Site Look" since #1335, a profile theme one of "Profile Theme"
// (#1616), a site theme one of "Site Theme" (#1784), all in
// @hype/contracts/site-items and in the shop's one Site Look category (#1781):
// the catalogue API lists and sells them. This list gives the category its
// kind chips and the Loadout's locked tiles the shop item they open
// (lookItemId in ./shop-filters).
//
// Only items with a price are here. Earned Flair (play time, battle pass,
// achievements, contracts), season rewards, event rewards, birthday hats and
// medals are never sold; the Loadout says how to earn them instead. Nor is a
// pose that looks the same as another one (#1968).
//
// The Titan+ perks a player sets in the Loadout's Website part (#933: name
// colour, banner, URL, badge, chat tag, target HUD, trails) are listed too.
// They are not sold one by one or for credits: each comes with Titan+, which
// its dialog links to (/plus). Wallet leather and the page background are
// free to everyone (every leather, and a scene you film in Studio), so they
// are not sold: nobody loses what they have.
import { plainText } from "@hype/contracts/colour-codes";
import {
	FLAIR,
	FLAIR_KIND_LABEL,
	type FlairItem,
	flairPriceCents,
} from "@hype/contracts/flair-catalog";
import { formatFlairCredits } from "@hype/contracts/flair-source";
import { isLookalike } from "@hype/contracts/pose-lookalikes";
import {
	listedKind,
	POSE_GROUPS,
	POSE_KIND,
	poseKindsOf,
} from "@hype/contracts/poses";
import {
	LISTED_LOOK_KINDS,
	listedLookKind,
} from "@hype/contracts/site-look-kinds";
import {
	KIND_LABEL,
	priceCents,
	WARDROBE,
	type WardrobeItem,
} from "@hype/contracts/wardrobe-catalog";

import { GAME_PERKS, type Perk, WEBSITE_PERKS } from "./plus-perks";
import { PLUS_KIND } from "./shop-filters";

interface SiteShopBase {
	/** Its kind on the shelf's chips (`hat`, `pose`, `plus`). */
	group: string;
	id: string;
	/** What it is, in a few words ("Avatar hat", "Moving pose"). */
	kindLabel: string;
	name: string;
	/** `flair:<id>`, `wardrobe:<id>` or `plus:<id>`: unique across all. */
	ref: string;
}

export type SiteShopItem =
	| (SiteShopBase & {
			flair: FlairItem;
			/** The price the Loadout shows, in credit cents. */
			priceCents: number;
			source: "flair";
	  })
	| (SiteShopBase & {
			priceCents: number;
			source: "wardrobe";
			wardrobe: WardrobeItem;
	  })
	| (SiteShopBase & { perk: Perk; priceCents?: undefined; source: "plus" });

/** A Titan+ perk of the Loadout's Website part. */
export type SitePerkItem = Extract<SiteShopItem, { source: "plus" }>;

export const siteShopRef = (source: SiteShopItem["source"], id: string) =>
	`${source}:${id}`;

const fromFlair = (item: FlairItem): SiteShopItem[] => {
	const cents = flairPriceCents(item);
	return cents === null
		? []
		: [
				{
					flair: item,
					group: item.kind,
					id: item.id,
					kindLabel: FLAIR_KIND_LABEL[item.kind],
					name: plainText(item.name),
					priceCents: cents,
					ref: siteShopRef("flair", item.id),
					source: "flair",
				},
			];
};

const fromWardrobe = (item: WardrobeItem): SiteShopItem => ({
	group: listedKind(item.kind),
	id: item.id,
	kindLabel: KIND_LABEL[item.kind],
	name: item.name,
	priceCents: priceCents(item),
	ref: siteShopRef("wardrobe", item.id),
	source: "wardrobe",
	wardrobe: item,
});

/** The Titan+ perks set in the Loadout's Website part (plus-settings.tsx). */
export const SITE_PERK_TITLES = [
	"Name color",
	"Custom banner",
	"Custom URL",
	"Your own theme",
	"Titan+ badge",
	"Custom tag",
	"Join message",
	"Target HUD",
	"Trails+",
] as const;

const SLUG_JUNK = /[^a-z0-9]+/g;
const EDGE_DASHES = /^-|-$/g;
const slug = (title: string) =>
	title.toLowerCase().replace(SLUG_JUNK, "-").replace(EDGE_DASHES, "");

const fromPerk = (perk: Perk): SitePerkItem => ({
	group: PLUS_KIND,
	id: slug(perk.title),
	kindLabel: "Titan+ perk",
	name: perk.title,
	perk,
	ref: siteShopRef("plus", slug(perk.title)),
	source: "plus",
});

const SITE_PERKS = [...WEBSITE_PERKS, ...GAME_PERKS].filter((perk) =>
	SITE_PERK_TITLES.some((title) => title === perk.title)
);

/** The Titan+ perks, in the order of the Titan+ page. */
export const SITE_PERK_ITEMS: readonly SitePerkItem[] =
	SITE_PERKS.map(fromPerk);

/**
 * Every site look item in the shop: Flair, then the Wardrobe, then the
 * Titan+ perks, each in catalogue order.
 */
export const SITE_SHOP_ITEMS: readonly SiteShopItem[] = [
	...FLAIR.flatMap(fromFlair),
	...WARDROBE.filter(({ id }) => !isLookalike(id)).map(fromWardrobe),
	...SITE_PERK_ITEMS,
];

/** A kind chip of the Site Look category. */
export interface SiteShopGroup {
	id: string;
	label: string;
}

const groupOf = ({ group, kindLabel }: SiteShopItem): SiteShopGroup => ({
	id: group,
	label:
		group === PLUS_KIND
			? "Titan+"
			: (listedLookKind(group)?.plural ?? kindLabel),
});

/** The order of the site's one list of kinds; the Titan+ perks come last. */
const groupRank = ({ id }: SiteShopGroup): number => {
	const index = LISTED_LOOK_KINDS.findIndex((kind) => kind.id === id);
	return index === -1 ? LISTED_LOOK_KINDS.length : index;
};

/** The chips under Poses (#1968): its two groups, each with its one price. */
export const POSE_CHIPS: readonly SiteShopGroup[] = POSE_GROUPS.map(
	({ id, kinds: [kind], label }) => ({
		id,
		label: kind
			? `${label} · ${formatFlairCredits(priceCents({ kind }))}`
			: label,
	})
);

/** The kind chip a shown kind is under: Still and Moving are under Poses. */
export const chipOfKind = (kind: string | null): string | null =>
	kind && poseKindsOf(kind).length > 0 ? POSE_KIND : kind;

/**
 * The kinds among `items`, in the order every list of the site has them
 * (@hype/contracts/site-look-kinds, #1781), Titan+ last.
 */
export function siteShopGroups(
	items: readonly SiteShopItem[]
): SiteShopGroup[] {
	const seen = new Map<string, SiteShopGroup>();
	for (const item of items) {
		if (!seen.has(item.group)) {
			seen.set(item.group, groupOf(item));
		}
	}
	return [...seen.values()].sort((a, b) => groupRank(a) - groupRank(b));
}

/**
 * The kind chips for `items` and the items of the kind chosen: all of
 * them when none is, or the kind is not among them. With `chips` off (a
 * search in another category) there are no chips and every item shows.
 */
export function pickSiteShopGroup(
	items: readonly SiteShopItem[],
	group: string | null,
	chips = true
): {
	group: string | null;
	groups: SiteShopGroup[];
	items: readonly SiteShopItem[];
} {
	const groups = chips ? siteShopGroups(items) : [];
	const shown = groups.some((g) => g.id === group) ? group : null;
	return {
		group: shown,
		groups,
		items: shown ? items.filter((item) => item.group === shown) : items,
	};
}

const BY_REF = new Map(SITE_SHOP_ITEMS.map((i) => [i.ref, i]));

/** The entry for `ref`, if it is for sale. */
export const findSiteShopItem = (
	ref: string | null | undefined
): SiteShopItem | undefined => (ref ? BY_REF.get(ref) : undefined);

const WORDS = /\s+/;

/**
 * Items whose name or kind holds every word of `search` (any case), in
 * `items` order. An empty search keeps them all.
 */
export function searchSiteShop<T extends SiteShopItem = SiteShopItem>(
	search: string,
	items: readonly T[] = SITE_SHOP_ITEMS as readonly T[]
): T[] {
	const words = search.toLowerCase().split(WORDS).filter(Boolean);
	return items.filter((item) => {
		const text = `${item.name} ${item.kindLabel}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
}
