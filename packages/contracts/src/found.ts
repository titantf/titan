// The found-items inbox (TF2's "You have found a new item!"): items that reach
// a player outside a live game moment wait here until the website or the game
// shows them, and then never again. Shared by the server
// (apps/server/src/services/inventory/found), the web window
// (apps/web/src/components/notify) and the game claim (`items.found.claim`).
// Zod-free: client components import the wording from here.

/** How an item reached the player. */
export const FOUND_METHODS = [
	"drop",
	"crate",
	"gift",
	"birthday",
	"reward",
	"contract",
	"season",
	"staff",
	"legacy",
] as const;
export type FoundMethod = (typeof FOUND_METHODS)[number];

/** Where an entry was shown (and so claimed): only one surface ever claims it. */
export const FOUND_SURFACES = ["web", "game"] as const;
export type FoundSurface = (typeof FOUND_SURFACES)[number];

/**
 * What an entry points at: an inventory row (`item`; casino and giveaway
 * winnings land in the inventory) or a flair item id. `bank` is only on
 * entries written before the bank was retired (3 Dec 2026): winnings went
 * into a bank row then. Nothing writes it any more.
 */
export const FOUND_REF_KINDS = ["item", "bank", "flair"] as const;
export type FoundRefKind = (typeof FOUND_REF_KINDS)[number];

/** Unseen entries per read (the web window and the game claim). */
export const FOUND_LIST_LIMIT = 50;

/** Ids per `POST /api/inventory/found/seen`. */
export const FOUND_SEEN_MAX_IDS = FOUND_LIST_LIMIT;

/** One item waiting to be seen (`GET /api/inventory/found`). */
export interface FoundItem {
	/** The item's own colour (legacy item_function), for drawn titles and dyes. */
	color?: string | null;
	/** Who sent it, for gifts. */
	from?: string | null;
	/** The found entry, acknowledged by id. */
	id: string;
	image: string | null;
	/** The inventory or bank row (or the flair item id), for the backpack link. */
	itemId: string;
	method: FoundMethod;
	name: string;
	quality: string | null;
}

export interface FoundList {
	items: FoundItem[];
}

/** `POST /api/inventory/found/seen` body. */
export interface FoundSeenRequest {
	ids: string[];
}

/** How many of the given ids this call marked seen, and which (the rest were already seen). */
export interface FoundSeenResponse {
	ids: string[];
	seen: number;
}

/** The game's wording, per way of getting it (window headline and notification title). */
export const FOUND_HEADLINES: Readonly<Record<FoundMethod, string>> = {
	birthday: "Happy birthday! A gift for you",
	contract: "Contract complete! You earned",
	crate: "You unboxed",
	drop: "You have found a new item!",
	gift: "You received a gift!",
	legacy: "A medal from your history",
	reward: "You earned a reward!",
	season: "Season reward unlocked!",
	staff: "You have been given an item",
};

/** One plain line on where it came from, under the name. */
export const FOUND_LINES: Readonly<Record<FoundMethod, string>> = {
	birthday: "A birthday gift from Titan",
	contract: "Reward for a finished contract",
	crate: "Unboxed",
	drop: "Found while playing",
	gift: "A gift",
	legacy: "Earned on Titan before",
	reward: "A reward",
	season: "Season reward",
	staff: "Given by Titan staff",
};
