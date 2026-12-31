/**
 * The wishlist (#4987): request and response shapes of
 * `/api/commerce/wishlist`. One list per player, with any item of the
 * catalog. The hearts of the shop are the same list.
 */
import { z } from "zod";

import { saleRulesSchema } from "./commerce";
import { catalogBriefSchema, howToGetSchema } from "./item-catalog-schemas";
import { SHOP_CURRENCIES } from "./shop-currency";

/** Most items on one wishlist. */
export const WISHLIST_MAX = 200;

/** Longest note on one item ("any level"). */
export const WISH_NOTE_MAX = 80;

/** How many items a friend's card in the gift shop shows. */
export const WISH_PREVIEW = 4;

/** Who may see a wishlist. Friends are two players who follow each other. */
export const WISHLIST_AUDIENCES = ["everyone", "friends", "private"] as const;
export type WishlistAudience = (typeof WISHLIST_AUDIENCES)[number];

/** Who sees a list that starts now. */
export const DEFAULT_WISHLIST_AUDIENCE: WishlistAudience = "friends";

export const wishItemIdSchema = z
	.string()
	.regex(/^[a-f0-9]{24}$/, "Invalid item id");

export const wishItemParamSchema = z.object({ id: wishItemIdSchema });

export const wishNoteBodySchema = z.object({
	/** Empty takes the note off. */
	note: z.string().max(WISH_NOTE_MAX * 2),
});

export const wishOrderBodySchema = z.object({
	/** The item ids from top to bottom. One that is not on the list is skipped. */
	itemIds: z.array(wishItemIdSchema).max(WISHLIST_MAX),
});

/** POST /wishlist/players/:steamId/gifts. */
export const wishGiftBodySchema = z.object({
	/** The currency of the price the buyer saw. */
	currency: z.enum(SHOP_CURRENCIES),
	/** The price the buyer saw. A higher one is refused, nothing is charged. */
	expectedPrice: z.number().int().nonnegative(),
	itemId: wishItemIdSchema,
	/** Keep this gift off the drops feed. */
	offFeed: z.boolean().default(false),
});
export type WishGiftBody = z.infer<typeof wishGiftBodySchema>;

/** What the shop asks for an item now. */
export const wishPriceSchema = z.object({
	currency: z.enum(SHOP_CURRENCIES),
	price: z.number().int(),
	/** The part of the price that is off: 0.2 is 20% off, 0 no sale. */
	sale: z.number(),
	salePrice: z.number().int(),
	saleRules: saleRulesSchema.optional(),
});

/** One item on a wishlist. */
export const wishSchema = z.object({
	addedAt: z.string(),
	/** It has a place in the player's collection book that is still empty. */
	fillsBook: z.boolean(),
	howToGet: howToGetSchema.nullable(),
	item: catalogBriefSchema.extend({
		/** `name` with its colour codes, when it has any. */
		colouredName: z.string().optional(),
		/** A text item's `#RRGGBB|text`, else null. */
		effect: z.string().nullable(),
	}),
	note: z.string(),
	/** What the shop asks for it now, null while the shop does not sell it. */
	shop: wishPriceSchema.nullable(),
});
export type Wish = z.infer<typeof wishSchema>;

/** GET /wishlist: my own list. */
export const ownWishlistSchema = z.object({
	/** True while the player has old hearts and has not said who may see them. */
	ask: z.boolean(),
	audience: z.enum(WISHLIST_AUDIENCES),
	items: z.array(wishSchema),
	max: z.number().int(),
});
export type OwnWishlist = z.infer<typeof ownWishlistSchema>;

/** GET /wishlist/ids: which hearts are filled, in the order of the list. */
export const wishIdsSchema = z.object({
	ids: z.array(z.string()),
	max: z.number().int(),
});
export type WishIds = z.infer<typeof wishIdsSchema>;

/** The answer of the writes on one item. */
export const wishResultSchema = z.object({
	itemId: z.string(),
	wished: z.boolean(),
});
export type WishResult = z.infer<typeof wishResultSchema>;

/** PUT /wishlist/sections/:key: a section of the collection book. */
export const wishSectionResultSchema = z.object({
	added: z.number().int(),
	/** Missing items that did not fit on the list. */
	left: z.number().int(),
});
export type WishSectionResult = z.infer<typeof wishSectionResultSchema>;

/** The spare copies the viewer can give for an item on somebody else's list. */
export const wishMineSchema = z.object({
	/** A copy may be given for nothing, and the player takes gifts. */
	canGive: z.boolean(),
	/** A copy may be swapped, and the player takes trade offers. */
	canTrade: z.boolean(),
	/** The copy to fill in: not worn, not a favourite, not on hold. */
	copyId: z.string(),
	/** How many such copies the viewer has. */
	spare: z.number().int().positive(),
});
export type WishMine = z.infer<typeof wishMineSchema>;

/** GET /wishlist/players/:steamId. */
export const playerWishlistSchema = z.object({
	/** `mine` is null while the viewer has nothing the player would take. */
	items: z.array(wishSchema.extend({ mine: wishMineSchema.nullable() })),
	/** The viewer's own list. */
	own: z.boolean(),
	/** Whom a trade offer goes to. */
	playerId: z.string(),
});
export type PlayerWishlist = z.infer<typeof playerWishlistSchema>;

/** GET /wishlist/players/:steamId/gaps: spare copies first. */
export const bookGapsSchema = z.object({
	/** Items a friend misses that the viewer can give or buy. */
	gaps: z.array(
		z.object({
			itemId: z.string(),
			mine: wishMineSchema.nullable(),
			shop: wishPriceSchema.nullable(),
		})
	),
	/** Whom a trade offer goes to. */
	playerId: z.string(),
});
export type BookGaps = z.infer<typeof bookGapsSchema>;

/** GET /wishlist/friends: friends with something on their list. */
export const friendWishlistsSchema = z.object({
	friends: z.array(
		z.object({
			/** While their birthday gift window is open, else null. */
			birthday: z
				.object({ daysLeft: z.number().int(), today: z.boolean() })
				.nullable(),
			/** How many of the items the viewer has a spare copy for. */
			canGive: z.number().int().nonnegative(),
			count: z.number().int().positive(),
			items: z.array(catalogBriefSchema).max(WISH_PREVIEW),
			player: z.looseObject({
				avatar: z.string(),
				level: z.number(),
				name: z.string(),
				steamId: z.string(),
			}),
		})
	),
});
export type FriendWishlists = z.infer<typeof friendWishlistsSchema>;
