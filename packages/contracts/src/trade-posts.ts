// Trade posts (/api/market/posts/*): a board of "has / wants" posts that
// replaces selling in game chat. Request and response shapes shared by the
// server and the web client.
//
// A post never holds anything: items stay in the inventory, credits and gems
// stay in the wallet. Value only moves when a trade offer made from the post
// is accepted (the existing trade offer flow, tagged with the post id).
// Money: credits are integer cents in every response; request bodies take
// dollar amounts as typed in the UI, gems are integers.
import { z } from "zod";

import { flairLoadoutSchema } from "./flair";
import {
	dollarAmountSchema,
	inventoryEntrySchema,
	marketItemSchema,
	marketUserSchema,
	TRADE_STATUSES,
} from "./market";
import { ITEM_IDS_MAX, TRADE_MESSAGE_MAX } from "./market-limits";
import { AUTO_BUMP_STATES } from "./outpost-limits";
import {
	TRADE_POST_CLOSE_REASONS,
	TRADE_POST_MAX_GEMS,
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_WANTS,
	TRADE_POST_NOTES_MAX,
	TRADE_POST_SORTS,
	TRADE_POST_STATUSES,
	TRADE_POST_WANT_KINDS,
} from "./trade-post-limits";
import { tradeTaxPercentSchema } from "./trade-tax";

export {
	TRADE_POST_BROADCAST_MINUTES,
	TRADE_POST_BUMP_MINUTES,
	TRADE_POST_CLOSE_REASONS,
	TRADE_POST_EXPIRY_DAYS,
	TRADE_POST_MAX_CREDITS,
	TRADE_POST_MAX_GEMS,
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_OPEN,
	TRADE_POST_MAX_PENDING_OFFERS,
	TRADE_POST_MAX_POSTS_PER_ITEM,
	TRADE_POST_MAX_WANTS,
	TRADE_POST_NOTES_MAX,
	TRADE_POST_OFFERS_SHOWN,
	TRADE_POST_SORTS,
	TRADE_POST_STATUSES,
	TRADE_POST_WANT_KINDS,
	type TradePostCloseReason,
	type TradePostSort,
	type TradePostStatus,
	type TradePostWantKind,
} from "./trade-post-limits";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const postId = z.string().regex(OBJECT_ID_RE, "Invalid id");
const gemsAmount = z.number().int().min(0).max(TRADE_POST_MAX_GEMS);

/** Short share code of a post (`/market/posts/<code>`): 7 chars, no vowels. */
export const TRADE_POST_CODE_RE = /^[bcdfghjkmnpqrstvwxz2-9]{7}$/;

/* -------------------------------- requests -------------------------------- */

export const tradePostWantInputSchema = z.discriminatedUnion("kind", [
	z.object({ itemId: postId, kind: z.literal("item") }),
	z.object({ amount: dollarAmountSchema, kind: z.literal("credits") }),
	z.object({ amount: gemsAmount.min(1), kind: z.literal("gems") }),
	z.object({ kind: z.literal("offers") }),
]);
export type TradePostWantInput = z.input<typeof tradePostWantInputSchema>;

/** Create or replace a post (`POST /market/posts`, `PATCH /market/posts/:id`). */
export const tradePostBodySchema = z.object({
	/** Others may open a trade offer from this post for the items on it. */
	allowOffers: z.boolean().default(true),
	/**
	 * Only the poster's guild sees it (#6340). An edit ignores it: "Open to
	 * everyone" has a route of its own.
	 */
	guildOnly: z.boolean().default(false),
	hasCredits: dollarAmountSchema.default(0),
	hasGems: gemsAmount.default(0),
	/** Inventory item ids of the poster. */
	hasItems: z.array(postId).max(TRADE_POST_MAX_HAS).default([]),
	notes: z.string().max(TRADE_POST_NOTES_MAX).default(""),
	/** Tell the activity feed about a new post (#1369); an edit ignores it. */
	shareToFeed: z.boolean().default(true),
	wants: z.array(tradePostWantInputSchema).min(1).max(TRADE_POST_MAX_WANTS),
});
export type TradePostBody = z.input<typeof tradePostBodySchema>;

export const tradePostListQuerySchema = z.object({
	cursor: z.string().max(512).optional(),
	/** "1": only posts that want an item the caller owns (signed in). */
	fulfil: z.enum(["0", "1"]).optional(),
	/** "1": only what the caller's guild shows its own members (signed in). */
	guild: z.enum(["0", "1"]).optional(),
	/** Catalogue item id on the Has side. */
	has: postId.optional(),
	/** Catalogue item id on either side. */
	item: postId.optional(),
	limit: z.coerce.number().int().min(1).max(30).default(20),
	/** Item name, matched on Has and Wants. */
	q: z.string().trim().max(60).optional(),
	/** Quality of an item on the Has side. */
	quality: z.string().trim().min(1).max(32).optional(),
	sort: z.enum(TRADE_POST_SORTS).default("bumped"),
	/** SteamID64 of the poster. */
	user: z
		.string()
		.regex(/^\d{17}$/)
		.optional(),
	/** Catalogue item id on the Wants side. */
	wants: postId.optional(),
});
export type TradePostListQuery = z.input<typeof tradePostListQuerySchema>;

/** An offer made from a post: what the sender gives and which post items they ask for. */
export const sendPostOfferSchema = z.object({
	message: z
		.string()
		.max(TRADE_MESSAGE_MAX * 2)
		.default(""),
	myCredits: dollarAmountSchema.default(0),
	myGems: gemsAmount.default(0),
	/** The service refuses more than TRADE_MAX_ITEMS_PER_SIDE. */
	myItems: z.array(postId).max(ITEM_IDS_MAX).default([]),
	/** As in `sendOfferSchema` (#147). */
	taxPercent: tradeTaxPercentSchema.optional(),
	theirCredits: dollarAmountSchema.default(0),
	theirGems: gemsAmount.default(0),
	theirItems: z.array(postId).max(TRADE_POST_MAX_HAS).default([]),
});
export type SendPostOfferBody = z.input<typeof sendPostOfferSchema>;

/* -------------------------------- responses ------------------------------- */

/** The poster, in the shape of the site's user chip (`UserHit`). */
export const tradePostUserSchema = z.object({
	avatar: z.string(),
	flair: flairLoadoutSchema.nullable(),
	legacyId: z.number().nullable(),
	level: z.number(),
	name: z.string(),
	nameColor: z.string(),
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths: z.number().int().min(1).optional(),
	steamId: z.string(),
	userId: z.string(),
	username: z.string().nullable(),
});
export type TradePostUser = z.infer<typeof tradePostUserSchema>;

/**
 * What an item is worth on titan's own Market (#1375): the median of its
 * sales of the last 7 days, else the lowest price it is listed at.
 */
export const marketPriceSchema = z.object({
	cents: z.number().int().min(1),
	source: z.enum(["sales", "listing"]),
});
export type MarketPrice = z.infer<typeof marketPriceSchema>;

export const tradePostHasItemSchema = z.object({
	/** True when the item has left the poster's inventory. */
	gone: z.boolean(),
	inventoryItemId: z.string(),
	item: marketItemSchema.nullable(),
	/** Left out when it neither sold nor is listed. */
	marketPrice: marketPriceSchema.optional(),
	/** Why it can't be traded any more, in one line (absent: it can). */
	stopped: z.string().optional(),
});
export type TradePostHasItem = z.infer<typeof tradePostHasItemSchema>;

export const tradePostWantSchema = z.object({
	/** Cents for credits, a count for gems, null otherwise. */
	amount: z.number().nullable(),
	item: marketItemSchema.nullable(),
	kind: z.enum(TRADE_POST_WANT_KINDS),
	marketPrice: marketPriceSchema.optional(),
});
export type TradePostWant = z.infer<typeof tradePostWantSchema>;

export const tradePostSchema = z.object({
	allowOffers: z.boolean(),
	/** Auto-bump, for the owner of an open post only; absent when it is off. */
	autoBump: z.enum(AUTO_BUMP_STATES).optional(),
	bumpedAt: z.string(),
	closedAt: z.string().nullable(),
	closedReason: z.enum(TRADE_POST_CLOSE_REASONS).nullable(),
	code: z.string(),
	createdAt: z.string(),
	expiresAt: z.string(),
	/** Only the members of the poster's guild see it. Absent: everyone does. */
	guildOnly: z.boolean().optional(),
	has: z.object({
		credits: z.number(),
		gems: z.number(),
		items: z.array(tradePostHasItemSchema),
	}),
	id: z.string(),
	isOwner: z.boolean(),
	/** When the owner can bump again. */
	nextBumpAt: z.string(),
	notes: z.string(),
	/** Offers made from this post; null for everyone but the owner. */
	offerCount: z.number().nullable(),
	status: z.enum(TRADE_POST_STATUSES),
	user: tradePostUserSchema,
	wants: z.array(tradePostWantSchema),
});
export type TradePost = z.infer<typeof tradePostSchema>;

export const tradePostPageSchema = z.object({
	items: z.array(tradePostSchema),
	nextCursor: z.string().nullable(),
});
export type TradePostPage = z.infer<typeof tradePostPageSchema>;

/** One offer made from a post, as its owner sees it. */
export const tradePostOfferSchema = z.object({
	createdAt: z.string(),
	id: z.string(),
	ref: z.string(),
	sender: marketUserSchema,
	status: z.enum(TRADE_STATUSES),
});
export type TradePostOffer = z.infer<typeof tradePostOfferSchema>;

/** Why the viewer can or cannot make an offer from the post. */
export const TRADE_POST_OFFER_STATES = [
	"ok",
	"signed_out",
	"self",
	"closed",
	"offers_off",
	"pending",
	"stopped",
	/** A guild-only post, and the viewer (staff) is not in that guild. */
	"guild",
	/** The viewer or the poster blocked the other. */
	"blocked",
] as const;
export type TradePostOfferState = (typeof TRADE_POST_OFFER_STATES)[number];

export const tradePostDetailSchema = z.object({
	/** A moderator may close this post. */
	canModerate: z.boolean(),
	offerState: z.enum(TRADE_POST_OFFER_STATES),
	/** Offers made from this post, those that wait for an answer first, then newest first; null for everyone but the owner. */
	offers: z.array(tradePostOfferSchema).nullable(),
	post: tradePostSchema,
	/** Staff reason, shown to the owner and to staff when staff closed the post. */
	staffReason: z.string().nullable(),
});
export type TradePostDetail = z.infer<typeof tradePostDetailSchema>;

/** What the offer builder needs to open an offer from a post. */
export const tradePostOfferContextSchema = z.object({
	canRequestCredits: z.boolean(),
	canRequestGems: z.boolean(),
	/** Post items the poster still owns: the only items an offer may ask for. */
	items: z.array(inventoryEntrySchema),
	/** Most credits (cents) and gems an offer may ask for: the amounts on the post. */
	maxCredits: z.number(),
	maxGems: z.number(),
	partner: marketUserSchema,
	postId: z.string(),
	state: z.enum(TRADE_POST_OFFER_STATES),
	/** The trade tax of an offer sent now, in percent (#147). */
	taxPercent: tradeTaxPercentSchema.optional(),
});
export type TradePostOfferContext = z.infer<typeof tradePostOfferContextSchema>;

/** The caller's use of the posting limits (new post form). */
export const tradePostUsageSchema = z.object({
	/** Inventory items already on open posts, with the number of posts. */
	itemUse: z.array(
		z.object({ inventoryItemId: z.string(), posts: z.number() })
	),
	maxOpenPosts: z.number(),
	maxPostsPerItem: z.number(),
	openPosts: z.number(),
	/** The caller has Titan+ now: the higher limit, and auto-bump. */
	plus: z.boolean(),
});
export type TradePostUsage = z.infer<typeof tradePostUsageSchema>;

/** `GET /market/posts/count`: open posts on the board (tab badge). */
export const tradePostCountSchema = z.object({ open: z.number() });
export type TradePostCount = z.infer<typeof tradePostCountSchema>;

export const tradePostCatalogSchema = z.object({
	items: z.array(marketItemSchema),
});
export type TradePostCatalog = z.infer<typeof tradePostCatalogSchema>;
