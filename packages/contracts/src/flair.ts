/**
 * Flair: response and request schemas of `/api/flair`. The catalogue and its
 * helpers are zod free in ./flair-catalog (client bundles import them from
 * there).
 */
import { z } from "zod";

import {
	FLAIR_ITEM_ID_MAX,
	FLAIR_KINDS,
	FLAIR_STATS,
	LEGACY_BADGE_LAST_YEAR,
	TITAN2_FIRST_YEAR,
} from "./flair-catalog";
import { ITEM_QUALITIES } from "./items";

export {
	CHRISTMAS_2026,
	cleanBadgeYear,
	cleanLoadout,
	FLAIR,
	FLAIR_ITEM_ID_MAX,
	FLAIR_KIND_LABEL,
	FLAIR_KIND_PLURAL,
	FLAIR_KINDS,
	FLAIR_SHOP_CENTS,
	FLAIR_SOURCE_KINDS,
	FLAIR_SOURCE_LABEL,
	FLAIR_STATS,
	type FlairItem,
	type FlairKind,
	type FlairLoadout,
	type FlairSeason,
	type FlairSource,
	type FlairSourceKind,
	type FlairStat,
	findFlairItem,
	flairOfKind,
	flairOfSource,
	flairPriceCents,
	flairShopCents,
	flairSourceShort,
	flairSourceText,
	flairTradeable,
	formatFlairCredits,
	isEarnedFlairSource,
	isEmptyLoadout,
	isSeasonFlair,
	isSoldFlairKind,
	LEGACY_BADGE_LAST_YEAR,
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
	legacyBadgeOf,
	legacyBadgeYear,
	SEASON_FLAIR,
	SOLD_FLAIR_KINDS,
	type SoldFlairKind,
	seasonOpen,
	TITAN2_FIRST_YEAR,
} from "./flair-catalog";

export const flairKindSchema = z.enum(FLAIR_KINDS);

export const flairItemIdSchema = z.string().min(1).max(FLAIR_ITEM_ID_MAX);

/** A year on a Titan 2 Legacy medal. */
const badgeYearSchema = z
	.number()
	.int()
	.min(TITAN2_FIRST_YEAR)
	.max(LEGACY_BADGE_LAST_YEAR);

/**
 * What a player wears: one item id per kind, kinds with nothing are absent.
 * `badgeYear` is the year on a worn Titan 2 Legacy medal, written by the
 * server from the legacy roster (never taken from a request).
 */
export const flairLoadoutSchema = z.object({
	backdrop: z.string().optional(),
	badge: z.string().optional(),
	badgeYear: badgeYearSchema.optional(),
	banner: z.string().optional(),
	effect: z.string().optional(),
	frame: z.string().optional(),
	hat: z.string().optional(),
	nameStyle: z.string().optional(),
	nameplate: z.string().optional(),
});

/** How an item is got: bought in the shop, or earned (see the catalogue). */
export const flairSourceSchema = z.discriminatedUnion("kind", [
	z.object({ cents: z.number(), kind: z.literal("shop") }),
	z.object({ hours: z.number(), kind: z.literal("playtime") }),
	z.object({ kind: z.literal("battlepass"), level: z.number() }),
	z.object({
		goal: z.number(),
		kind: z.literal("achievement"),
		stat: z.enum(FLAIR_STATS),
	}),
	z.object({ count: z.number(), kind: z.literal("contract") }),
	z.object({ kind: z.literal("season"), label: z.string() }),
	z.object({ kind: z.literal("birthday"), year: z.number() }),
	// Given by a site event (Defeat the 7 Legends), never sold.
	z.object({ kind: z.literal("event"), label: z.string() }),
	z.object({ kind: z.literal("legacy") }),
]);

/**
 * One catalogue entry as the API serves it. `source` says how to get it;
 * `priceCents` is the shop price, null for an item that is not sold.
 * `season` names the season whose contracts earn a season item (null for
 * every other item).
 */
export const flairItemSchema = z.object({
	animated: z.boolean(),
	/** Birthday hat: the year it is given on the player's birthday, else null. */
	birthday: z.number().nullable(),
	blurb: z.string(),
	id: z.string(),
	kind: flairKindSchema,
	name: z.string(),
	priceCents: z.number().nullable(),
	quality: z.enum(ITEM_QUALITIES),
	season: z
		.object({
			contracts: z.number(),
			contractsName: z.string(),
			from: z.number(),
			id: z.string(),
			label: z.string(),
			until: z.number(),
		})
		.nullable(),
	source: flairSourceSchema,
});
export type FlairItemDto = z.infer<typeof flairItemSchema>;

/**
 * The player's numbers that earned items are measured against, so a locked
 * tile can show how far along they are. `battlepassLevel` is the best level in
 * a battle pass that is running (0 when none runs).
 */
export const flairProgressSchema = z.object({
	battlepassLevel: z.number(),
	contracts: z.number(),
	playtimeHours: z.number(),
	stats: z.object({
		assists: z.number(),
		deaths: z.number(),
		kills: z.number(),
		level: z.number(),
		questsCompleted: z.number(),
		roundsWon: z.number(),
	}),
});
export type FlairProgress = z.infer<typeof flairProgressSchema>;

/**
 * Progress toward a season item while its season is open: `done` of the
 * `need` season contracts turned in (capped at `need`).
 */
export const flairSeasonProgressSchema = z.object({
	done: z.number(),
	itemId: z.string(),
	need: z.number(),
	/**
	 * False while no contract of the season is enabled. Clients list the item
	 * only while true (or owned): @hype/contracts/flair-listing.
	 */
	open: z.boolean(),
});
export type FlairSeasonProgress = z.infer<typeof flairSeasonProgressSchema>;

/**
 * `GET /api/flair/mine`: the catalogue, what the player owns and wears.
 * `badgeYear` is the year on the player's own Titan 2 Legacy medal (from the
 * legacy roster), null when they hold the Titan 1 medal or none.
 */
export const flairMineSchema = z.object({
	badgeYear: badgeYearSchema.nullable(),
	/** Credit balance in cents, for the shop's Buy buttons. */
	credits: z.number(),
	equipped: flairLoadoutSchema,
	items: z.array(flairItemSchema),
	owned: z.array(z.string()),
	progress: flairProgressSchema,
	/** One entry per season item whose season is open now. */
	seasonProgress: z.array(flairSeasonProgressSchema),
});
export type FlairMine = z.infer<typeof flairMineSchema>;

/**
 * `POST /api/flair/:itemId/buy` answer (send an `Idempotency-Key`): the new
 * balance and the item now owned. `replayed` is true when a retry of the same
 * request answered the first purchase again.
 */
export const flairBuyResultSchema = z.object({
	credits: z.number(),
	itemId: z.string(),
	priceCents: z.number(),
	replayed: z.boolean(),
});
export type FlairBuyResult = z.infer<typeof flairBuyResultSchema>;

/** `PUT /api/flair/equip` body: wear `itemId` in `kind`, or take it off (null). */
export const flairEquipSchema = z.object({
	itemId: flairItemIdSchema.nullable(),
	kind: flairKindSchema,
});
export type FlairEquip = z.infer<typeof flairEquipSchema>;

/** `PUT /api/flair/equip` answer: the whole loadout after the change. */
export const flairEquipResultSchema = z.object({
	equipped: flairLoadoutSchema,
});
export type FlairEquipResult = z.infer<typeof flairEquipResultSchema>;
