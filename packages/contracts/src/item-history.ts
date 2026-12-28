// Item ownership history ("an item's papers") and the public drops feed.
// The server validates and documents its responses with these schemas; web
// and native import the inferred types.
import { z } from "zod";

import { bountyHeadSchema } from "./bounty-head";
import { itemCopySchema } from "./item-copy";
import { itemDetailsSchema } from "./item-details";
import { itemGiftSchema } from "./item-gift-schemas";
import {
	DROP_HOWS,
	type DropHow,
	NOTABLE_MIN_QUALITY,
} from "./item-history-limits";
import { itemSourceSchema } from "./item-source-schema";
import { ITEM_QUALITIES, normalizeQuality } from "./items";

// Serials, page sizes and the drop kinds live in ./item-history-limits
// (zod-free, for client bundles); re-exported here next to the schemas.
export {
	DROP_FEED_DAYS,
	DROP_HOWS,
	DROPS_BEST_LIMIT,
	DROPS_PAGE_SIZE,
	DROPS_POLL_MS,
	DROPS_SERVERS_LIMIT,
	type DropHow,
	FOUND_HOWS,
	formatSerial,
	HISTORY_PAGE_MAX,
	HISTORY_PAGE_SIZE,
	NOTABLE_MIN_QUALITY,
	OWNERS_LIMIT,
	parseSerial,
	RECENT_MOVES_LIMIT,
	SERIAL_MAX,
} from "./item-history-limits";

/* --------------------------------- events --------------------------------- */

/**
 * What can happen to one copy. `won` is a game handing it to another player
 * (coinflip, jackpot, lottery, safe, giveaway). A shop gift is a `created`
 * with origin `gift`: Titan has no gifting of an item somebody already owns.
 * `locked` / `unlocked` (a game, a giveaway, the lottery or a mystery box
 * takes a copy out of the inventory and holds it, or gives it back) are
 * recorded for staff; the public page leaves them out. `banked` / `unbanked`
 * are only in entries from before the bank was retired (3 Dec 2026), and in
 * the one `unbanked` that moved each banked copy back to its inventory.
 * `revoked`: the site took back a title a role or a result gave (#945), or a
 * Hunt Card went back into play (`hunt-return`, #2027).
 * `wrapped` / `unwrapped`: a Gift Wrap made the copy a present, and its
 * owner opened it (#1351); the copy stays in the same inventory row.
 * `broken`: a kept weapon wore out (#1599); it stays in the inventory for good.
 * `enchanted`: the copy went up a rarity (#298), `itemId` is the new item.
 * `combined`: duplicates went into it for XP (#265).
 */
export const ITEM_EVENTS = [
	"created",
	"listed",
	"unlisted",
	"sold",
	"traded",
	"won",
	"banked",
	"unbanked",
	"locked",
	"unlocked",
	"used",
	"destroyed",
	"revoked",
	"wrapped",
	"unwrapped",
	"broken",
	"enchanted",
	"combined",
] as const;
export type ItemEvent = (typeof ITEM_EVENTS)[number];

/** Events that hand the copy to an owner (the "owners" count of a serial). */
export const OWNER_EVENTS = [
	"created",
	"sold",
	"traded",
	"won",
] as const satisfies readonly ItemEvent[];
/** Recorded, but only staff see them: the public shows no more of a hold than "in a game". */
export const STAFF_ONLY_EVENTS = [
	"locked",
	"unlocked",
] as const satisfies readonly ItemEvent[];
/**
 * `via` of the entry with which the site hands a title's one item to its next
 * holder (#843): `traded`, or `unlocked` when its last holder won it again.
 */
export const TITLE_MOVE_VIA = "titlegrant";
/** `via` of the first entry of a pet that two pets had (#2017). */
export const BRED_VIA = "bred";
/** Events that move a copy between two players ("changed hands"). */
export const MOVE_EVENTS = [
	"sold",
	"traded",
	"won",
] as const satisfies readonly ItemEvent[];

/** How a copy came to exist. */
export const ITEM_ORIGINS = [
	"drop",
	"chest",
	"craft",
	"shop",
	"gift",
	"reward",
	"event",
	"staff",
	"refund",
	"import",
	"unknown",
] as const;
export type ItemOrigin = (typeof ITEM_ORIGINS)[number];

/**
 * Where a copy is after an event. `bank` is the stored name of "held by a
 * game, a giveaway, the lottery, a mystery box or its owner's collection book"
 * (entries are never rewritten, and the old bank used the same rows).
 */
export const ITEM_LOCATIONS = ["inventory", "bank", "market", "gone"] as const;
export type ItemLocation = (typeof ITEM_LOCATIONS)[number];

/* --------------------------------- players -------------------------------- */

/** Name shown instead of a player whose profile is private. */
export const PRIVATE_PLAYER_NAME = "A private player";

/** A player in a history or feed row. Private profiles carry no identity. */
export const historyPlayerSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	nameColor: z.string(),
	/** True when the profile is private: no name, no avatar, no link. */
	private: z.boolean(),
	steamId: z.string().nullable(),
});
export type HistoryPlayer = z.infer<typeof historyPlayerSchema>;

/** A store item as history and feed rows show it. */
export const historyItemSchema = z.object({
	/** `name` with its colour codes, when it has any (#1534, colour-codes). */
	colouredName: z.string().optional(),
	id: z.string(),
	image: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
	/** A text item's `#RRGGBB|text` (item-effects), null for other items. */
	effect: z.string().nullable().optional(),
});
export type HistoryItem = z.infer<typeof historyItemSchema>;

/** The same with what the shown copy has besides its item (./item-copy). */
export const historyCopySchema = historyItemSchema.extend(itemCopySchema.shape);
export type HistoryCopy = z.infer<typeof historyCopySchema>;

/* --------------------------------- history -------------------------------- */

/** Reference ids only staff (mod and up) receive. */
export const historyStaffRefSchema = z.object({
	actorId: z.string().nullable(),
	fromUserId: z.string().nullable(),
	refId: z.string().nullable(),
	refType: z.string().nullable(),
	rowId: z.string().nullable(),
	toUserId: z.string().nullable(),
});
export type HistoryStaffRef = z.infer<typeof historyStaffRefSchema>;

export const historyEventSchema = z.object({
	/** The buyer of a shop gift. Staff also see who made a staff grant. */
	actor: historyPlayerSchema.nullable(),
	at: z.string(),
	event: z.enum(ITEM_EVENTS),
	from: historyPlayerSchema.nullable(),
	id: z.string(),
	/** Only on `created`. */
	origin: z.enum(ITEM_ORIGINS).nullable(),
	/** Credits (cents) of a market sale or listing. Trades never carry one. */
	price: z.number().nullable(),
	/** More than 1 for an old stack that moves as one row. */
	quantity: z.number(),
	/** False for the first entry of a copy that existed before the log. */
	recorded: z.boolean(),
	seq: z.number(),
	/** The chest, bundle or fragment a copy came out of. */
	source: historyItemSchema.nullable(),
	staff: historyStaffRefSchema.nullable(),
	to: historyPlayerSchema.nullable(),
	/** Detail of the event: `listing`, `mysterybox`, `coinflip`, `shop-sell`, `worn-out`… */
	via: z.string().nullable(),
});
export type HistoryEvent = z.infer<typeof historyEventSchema>;

/**
 * Where a copy is now. `held`: in a player's inventory. `staked`: a game, a
 * giveaway, the lottery or a mystery box holds it (location `bank`).
 * `collected`: it is in its owner's collection book (`bank` too, #1821).
 * `away`: a pet on an expedition or in a stadium (`bank` too, #3612, #3613).
 * `revoked`: the site took a title back and nobody holds it now (#843).
 */
export const ITEM_STATES = [
	"held",
	"listed",
	"staked",
	"collected",
	"away",
	"used",
	"destroyed",
	"revoked",
] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const historyStatsSchema = z.object({
	/** False when the copy existed before the log started. */
	complete: z.boolean(),
	events: z.number(),
	foundAt: z.string(),
	owners: z.number(),
});
export type HistoryStats = z.infer<typeof historyStatsSchema>;

/**
 * One owner of a copy: who held it, from when and until when. Built from the
 * owner events (created, sold, traded, won); holds, listings and bank moves
 * do not change the owner. A title the site hands on (#843) ends with its
 * holder when it is taken back, so the days it rested belong to nobody.
 * Private players are masked as in the events.
 */
export const historyOwnerSchema = z.object({
	/** When the copy became theirs. */
	from: z.string(),
	/** The event that made it theirs; `title`: they won the title (#843). */
	how: z.enum([...OWNER_EVENTS, "title"]),
	player: historyPlayerSchema.nullable(),
	/** False when the copy is older than the log: theirs since at least `from`. */
	recorded: z.boolean(),
	/** When it left them (the next owner, or used up); null while it is still theirs. */
	until: z.string().nullable(),
});
export type HistoryOwner = z.infer<typeof historyOwnerSchema>;

export const itemHistorySchema = z.object({
	/** What can be done with this copy and what it is (#1651); null for a wrapped present. */
	details: itemDetailsSchema.nullable().optional(),
	events: z.array(historyEventSchema),
	/** Set when the copy came as a gift, a giveaway prize or a staff grant. */
	gift: itemGiftSchema.nullable().optional(),
	/** Whose head this is, when the copy is a Bounty Head (#52). */
	head: bountyHeadSchema.nullable().optional(),
	item: historyCopySchema.extend({ description: z.string() }),
	nextCursor: z.string().nullable(),
	/** Owners newest first, the latest OWNERS_LIMIT (`stats.owners` counts them all). */
	owners: z.array(historyOwnerSchema),
	serial: z.number(),
	state: z.object({
		/** The viewer's own copy in their inventory, by its id there (#2030). */
		copyId: z.string().nullable().optional(),
		holder: historyPlayerSchema.nullable(),
		kind: z.enum(ITEM_STATES),
		since: z.string(),
	}),
	stats: historyStatsSchema,
});
export type ItemHistory = z.infer<typeof itemHistorySchema>;

/** "6 owners, found 214 days ago" next to a listing or a trade item. */
export const historyBriefSchema = z.object({
	/** False when the copy existed before the log started. */
	complete: z.boolean(),
	foundAt: z.string(),
	owners: z.number(),
});
export type HistoryBrief = z.infer<typeof historyBriefSchema>;

export const recentMoveSchema = z.object({
	at: z.string(),
	event: z.enum(ITEM_EVENTS),
	from: historyPlayerSchema.nullable(),
	id: z.string(),
	price: z.number().nullable(),
	serial: z.number(),
	to: historyPlayerSchema.nullable(),
	via: z.string().nullable(),
});
export type RecentMove = z.infer<typeof recentMoveSchema>;

/** Latest movements of any copy of one store item. */
export const recentHistorySchema = z.object({
	/** Copies of this item received in the last 7 days (drops, unboxes, crafts, rewards). */
	droppedThisWeek: z.number(),
	item: historyItemSchema,
	items: z.array(recentMoveSchema),
	/** Sales, trades and wins of any copy in the last 7 days. */
	movedThisWeek: z.number(),
});
export type RecentHistory = z.infer<typeof recentHistorySchema>;

/* ---------------------------------- drops --------------------------------- */

/**
 * Which origins are feed rows found by luck or play, and as what. Purchases,
 * trades and refunds are not in the feed; gifts and staff grants are `gift`
 * rows, written from the copy's gift origin (#1061), not from this map.
 */
export const DROP_HOW_BY_ORIGIN: Partial<Record<ItemOrigin, DropHow>> = {
	chest: "unbox",
	craft: "craft",
	drop: "drop",
	event: "drop",
	reward: "reward",
};

/** Rank of a quality in ITEM_QUALITIES; unknown qualities rank as Common. */
export const qualityRankOf = (quality: string | null | undefined): number =>
	Math.max(
		0,
		(ITEM_QUALITIES as readonly string[]).indexOf(
			normalizeQuality(quality) ?? "Common"
		)
	);

/** Notable: NOTABLE_MIN_QUALITY and above, every unbox and every gift (#1061). */
export const isNotableDrop = (how: DropHow, quality: string): boolean =>
	how === "unbox" ||
	how === "gift" ||
	qualityRankOf(quality) >= qualityRankOf(NOTABLE_MIN_QUALITY);

export const dropServerSchema = z.object({
	id: z.string(),
	map: z.string(),
	name: z.string(),
});
export type DropServer = z.infer<typeof dropServerSchema>;

export const dropRowSchema = z.object({
	/** What the player was doing: `contract`, `quest`, `card-set`… */
	activity: z.string().nullable(),
	at: z.string(),
	/**
	 * What the player did for it, with its name or numbers (#1963). Only the
	 * kind for a private player, null when the row does not say.
	 */
	earned: itemSourceSchema.nullish(),
	/**
	 * Set on `gift` rows: a gift, a giveaway prize or a staff grant. `player`
	 * received it; the giver is named unless it is a staff grant (#1061).
	 */
	gift: itemGiftSchema.nullable(),
	how: z.enum(DROP_HOWS),
	id: z.string(),
	item: historyCopySchema,
	/** Who received it. */
	player: historyPlayerSchema,
	quantity: z.number(),
	/** Set when the row is one copy: links to its history. */
	serial: z.number().nullable(),
	/** Null for things that happened on the website. */
	server: dropServerSchema.nullable(),
	/** The chest, bundle or fragment it came out of. */
	source: historyItemSchema.nullable(),
});
export type DropRow = z.infer<typeof dropRowSchema>;

export const dropsPageSchema = z.object({
	items: z.array(dropRowSchema),
	nextCursor: z.string().nullable(),
});
export type DropsPage = z.infer<typeof dropsPageSchema>;

export const dropsQuerySchema = z.object({
	/** One kind of row; `gift` lists gifts, giveaway prizes and staff grants. */
	how: z.enum(DROP_HOWS).optional(),
	/** Store item id. */
	item: z.string().optional(),
	/** SteamID64 of the player. */
	player: z.string().optional(),
	/** Minimum quality. Without it the feed shows notable rows only. */
	quality: z.enum(ITEM_QUALITIES).optional(),
	/** Game server id. */
	server: z.string().optional(),
});
export type DropsQuery = z.infer<typeof dropsQuerySchema>;

/** Counts only items found by luck or play (FOUND_HOWS): gifts are left out. */
export const dropsSummarySchema = z.object({
	/** The rarest rows of the last 24 hours. */
	best: z.array(dropRowSchema),
	/** Items received since 00:00 UTC, per quality (highest first, zero counts left out). */
	byQuality: z.array(z.object({ count: z.number(), quality: z.string() })),
	/** The UTC day the counts are for, `YYYY-MM-DD`. */
	day: z.string(),
	notableMinQuality: z.string(),
	/** Servers with the most notable items in the last 24 hours. */
	servers: z.array(
		z.object({
			id: z.string(),
			name: z.string(),
			notable: z.number(),
			total: z.number(),
		})
	),
	/** Items received since 00:00 UTC. */
	today: z.number(),
});
export type DropsSummary = z.infer<typeof dropsSummarySchema>;

/**
 * The signed-in player's item drops of this week (#157): how many they had, and
 * how many they get for sure when they play. A goal of 0 = nothing to show.
 */
export const weeklyDropsSchema = z.object({
	count: z.number().int().min(0),
	goal: z.number().int().min(0),
});
export type WeeklyDrops = z.infer<typeof weeklyDropsSchema>;
