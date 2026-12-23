// Domain contract: outpost (#1372, #1379). The Outpost of the website in game:
// titan trade posts and TF2 item listings in one list, newest or bumped first,
// for the `!outpost` menu, `!trade` and the Titan+ trade ads of titan-items.
// Reads only: a listing is made, bumped and closed on the website.
import { z } from "zod";

import { ObjectIdString, SteamId64, UnixSeconds } from "../common";

/** What a listing trades: items of titan.tf, or items of the Steam backpack. */
export const OUTPOST_KINDS = ["titan", "tf2"] as const;
export const OutpostKind = z.enum(OUTPOST_KINDS);
export type OutpostKind = z.infer<typeof OutpostKind>;

/** `GET /outpost` */
export const OutpostListQuery = z.object({
	/** `nextCursor` of the page before. */
	cursor: z.string().max(200).optional(),
	/** "1": only listings of the players who are on the calling server now. */
	here: z.enum(["0", "1"]).optional(),
	kind: z.enum(["all", ...OUTPOST_KINDS]).default("all"),
	limit: z.coerce.number().int().min(1).max(10).default(5),
	/** Only listings of this player. */
	trader: SteamId64.optional(),
	/** Longest Has text, price included; the Wants text gets 60% of it. */
	width: z.coerce.number().int().min(24).max(80).default(36),
});
export type OutpostListQuery = z.infer<typeof OutpostListQuery>;

const OutpostTrader = z.object({ name: z.string(), steamId: z.string() });

const outpostHead = {
	/** Posted or bumped last, unix seconds. */
	bumpedAt: UnixSeconds,
	id: z.string(),
	kind: OutpostKind,
	/** The listing's page, as a path of the website. */
	link: z.string(),
	/**
	 * The trader's Steam trade offer link. TF2 listings only: a titan listing
	 * takes its offers on the website, so it is empty there.
	 */
	steamOfferUrl: z.string(),
	trader: OutpostTrader,
};

export const OutpostListItem = z.object({
	...outpostHead,
	/** "Burning Flames Team Captain (65 keys)": a few items and what they are worth. */
	has: z.string(),
	wants: z.string(),
});
export type OutpostListItem = z.infer<typeof OutpostListItem>;

export const OutpostListResponse = z.object({
	/**
	 * Can be shorter than `limit` while `nextCursor` is set: a listing whose
	 * items were all sold since is left out.
	 */
	items: z.array(OutpostListItem),
	nextCursor: z.string().nullable(),
});
export type OutpostListResponse = z.infer<typeof OutpostListResponse>;

/** `GET /outpost/:kind/:id` */
export const OutpostListingParam = z.object({
	id: ObjectIdString,
	kind: OutpostKind,
});

/** One line of a side: an item with its Unusual effect in the name, credits, gems or "Offers". */
export const OutpostLine = z.object({
	name: z.string(),
	/** "65 keys", "$12.50", or "3 ref each" for several; empty when no price is known. */
	price: z.string(),
	quantity: z.number().int().min(1),
});
export type OutpostLine = z.infer<typeof OutpostLine>;

const OutpostSide = z.object({
	lines: z.array(OutpostLine),
	/** What the priced lines come to; empty when none has a price. */
	total: z.string(),
});
export type OutpostSide = z.infer<typeof OutpostSide>;

export const OutpostListingResponse = z.object({
	...outpostHead,
	has: OutpostSide,
	postedAt: UnixSeconds,
	wants: OutpostSide,
});
export type OutpostListingResponse = z.infer<typeof OutpostListingResponse>;
