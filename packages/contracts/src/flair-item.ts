// One flair item: its kind, its season and how it is built. The builder
// gives every item its source: a season item is a season reward, a medal is a
// legacy medal, an id in the earned table is earned, anything else is sold at
// its quality's price.
import {
	EARNED_SOURCES,
	type FlairSource,
	flairShopCents,
} from "./flair-source";
import type { ItemQuality } from "./items";

export const FLAIR_KINDS = [
	"hat",
	"frame",
	"backdrop",
	"nameplate",
	"effect",
	"banner",
	"nameStyle",
	"badge",
] as const;
export type FlairKind = (typeof FLAIR_KINDS)[number];

/**
 * Kinds that may be sold in the shop. A badge (a legacy medal, see
 * ./flair-legacy) is never sold, traded or listed: the server reads who
 * holds one from the legacy roster.
 */
export type SoldFlairKind = Exclude<FlairKind, "badge">;

export const isSoldFlairKind = (kind: FlairKind): kind is SoldFlairKind =>
	kind !== "badge";

export const SOLD_FLAIR_KINDS: readonly SoldFlairKind[] =
	FLAIR_KINDS.filter(isSoldFlairKind);

/** One item of a kind, in plain words. */
export const FLAIR_KIND_LABEL: Record<FlairKind, string> = {
	backdrop: "Avatar backdrop",
	badge: "Medal",
	banner: "Profile banner",
	effect: "Profile effect",
	frame: "Avatar frame",
	hat: "Avatar hat",
	nameStyle: "Name style",
	nameplate: "Nameplate",
};

/** A whole kind, for filters and section titles. */
export const FLAIR_KIND_PLURAL: Record<FlairKind, string> = {
	backdrop: "Backdrops",
	badge: "Medals",
	banner: "Banners",
	effect: "Effects",
	frame: "Frames",
	hat: "Hats",
	nameStyle: "Name styles",
	nameplate: "Nameplates",
};

/**
 * When and under which name a season item is given. `from` is the first
 * moment of the season and `until` the first moment after it, both UTC
 * milliseconds.
 */
export interface FlairSeason {
	/** How many of the season's contracts a player turns in to earn its items. */
	contracts: number;
	/** What the season's contracts are called, for example "festive contracts". */
	contractsName: string;
	from: number;
	/** Stable id, for example "christmas-2026"; contracts name it to count. */
	id: string;
	/** Shown in place of a price, for example "Christmas 2026". */
	label: string;
	until: number;
}

export interface FlairItem {
	/** True when the art moves (on hover in lists, always on the profile). */
	animated: boolean;
	/** Set on a birthday hat: the year it is given on the player's birthday. Never sold. */
	birthday?: number;
	blurb: string;
	/**
	 * Set on an event item: the event's name. Earned in that event only, never
	 * sold, and listed only to its owners.
	 */
	event?: string;
	id: string;
	kind: FlairKind;
	name: string;
	/** Item quality colour of the tile (the site's item scale). */
	quality: ItemQuality;
	/** Set on a season item: earned with the season's contracts, never sold. */
	season?: FlairSeason;
	/** How a player gets it (shop, play time, battle pass, ...). */
	source: FlairSource;
}

/** How an item built by `flairItem` is got (see the file header). */
const sourceOf = (
	kind: FlairKind,
	id: string,
	quality: ItemQuality,
	season: FlairSeason | undefined,
	event: string | undefined
): FlairSource => {
	if (event) {
		return { kind: "event", label: event };
	}
	if (season) {
		return { kind: "season", label: season.label };
	}
	if (!isSoldFlairKind(kind)) {
		return { kind: "legacy" };
	}
	return EARNED_SOURCES[id] ?? { cents: flairShopCents(quality), kind: "shop" };
};

/** Build one catalogue entry (used by the item lists only). */
export const flairItem = (
	kind: FlairKind,
	id: string,
	name: string,
	blurb: string,
	{
		animated = false,
		event,
		quality = "Common",
		season,
	}: {
		animated?: boolean;
		event?: string;
		quality?: ItemQuality;
		season?: FlairSeason;
	} = {}
): FlairItem => ({
	animated,
	blurb,
	...(event ? { event } : {}),
	id,
	kind,
	name,
	quality,
	...(season ? { season } : {}),
	source: sourceOf(kind, id, quality, season, event),
});

/** Christmas 2026: 1 Dec 2026 00:00 UTC up to (not including) 16 Jan 2027, so it runs through 15 January. */
export const CHRISTMAS_2026: FlairSeason = {
	contracts: 5,
	contractsName: "festive contracts",
	from: Date.UTC(2026, 11, 1),
	id: "christmas-2026",
	label: "Christmas 2026",
	until: Date.UTC(2027, 0, 16),
};
