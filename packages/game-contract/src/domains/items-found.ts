// Domain contract: items, the found-items inbox in game (owned by the items
// domain, ARCHITECTURE.md §15.2).
//
// Items that reached a player while they were away (gifts, rewards, drops
// settled after they left, staff grants) wait in the found-items inbox until
// the website or the game shows them, exactly once. On join (`titan-players`,
// first live load) the plugin claims them with `items.found.claim`: the server
// marks the oldest unseen entries seen on "game" inside the event transaction
// and returns exactly those, and the plugin prints them the TF2 way
// ("You have found: <Item>", a gift "<Name> has sent you: <Item>"). What the
// website showed first is never returned. Servers without this call simply
// leave the entries for the website.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { LIMITS } from "../envelope/limits";
import { defineEvent } from "../registry";

/**
 * Entries per claim: `FOUND_LIST_LIMIT` of `@hype/contracts/found` (this
 * package does not depend on it; a server test keeps the two equal).
 */
export const FOUND_CLAIM_MAX = 50;

/** One item the game shows on join (display fields only). */
export const FoundClaimItem = z.object({
	/** Gifts: who sent it (website text: print with "%s" after sanitising). */
	from: z.string().nullable(),
	/** The found entry. */
	id: z.string(),
	/** How it reached the player: `FOUND_METHODS` of `@hype/contracts/found` (drop, gift, reward...). */
	method: z.string().max(16),
	/** Item name (keeps legacy `#RRGGBB` codes). */
	name: z.string(),
	/** Rarity (`ITEM_RARITY_ORDER`), "" for none. */
	quality: z.string(),
});

export const itemsFoundClaim = defineEvent({
	class: "value",
	description:
		"Claim the player's unseen found items on join and mark them seen in game (`claimFoundForGame`, one `updateMany` under `seenAt: null`, so an entry is shown on the website or in game, never both). Oldest first, at most 50. The server picks the entries; the payload carries nothing.",
	domain: "items",
	emitters: ["titan-players"],
	immediate: true,
	limits: { perPlayerPerMinute: 6 },
	maxLatencyMs: LIMITS.defaultMaxLatencyMs,
	payload: z.object({}).strict(),
	result: z.object({
		items: z.array(FoundClaimItem).max(FOUND_CLAIM_MAX),
	}),
	type: "items.found.claim",
});
