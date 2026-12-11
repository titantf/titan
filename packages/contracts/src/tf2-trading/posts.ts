// What listings and classifieds orders have in common: owner, status,
// bumping, moderation and the free text they carry. Both kinds are "posts"
// on the board. There are no fees, paid bumps or Titan+ perks: every trader
// gets the same caps and the same bump cooldown.

import { z } from "zod";

import { objectIdSchema, steamId64Schema } from "../tf2-shared/ids";
import { plainTextSchema } from "../tf2-shared/plain-text";
import { itemFilterSchema } from "./item-spec";
import { findForbiddenOffer, forbiddenOfferMessage } from "./offer-rule";
import { cursorShape, searchParamsSchema } from "./query";

export const POST_KINDS = ["listing", "classified"] as const;
export const postKindSchema = z.enum(POST_KINDS);
export type PostKind = z.infer<typeof postKindSchema>;

/** open and bumped posts are live; bumping moves a post back to the top. */
export const POST_STATUSES = ["open", "bumped", "closed"] as const;
export const postStatusSchema = z.enum(POST_STATUSES);
export type PostStatus = z.infer<typeof postStatusSchema>;
export const LIVE_STATUSES: readonly PostStatus[] = ["open", "bumped"];

/** A post can be bumped once per this period. */
export const BUMP_COOLDOWN_MS = 30 * 60 * 1000;

/**
 * Free text a trader writes (notes, wanted offers, comments): plain text
 * (../tf2-shared/plain-text; never rendered as Markdown or HTML, so links
 * stay inert text), and
 * refused when it offers real money, gift cards, crypto or titan.tf currency
 * (offer-rule.ts).
 */
export function tradeTextSchema(max: number, min = 0) {
	return plainTextSchema(max, { min }).superRefine((text, context) => {
		const offer = findForbiddenOffer(text);
		if (offer) {
			context.addIssue({
				code: "custom",
				message: forbiddenOfferMessage(offer),
				params: { offer: offer.kind },
			});
		}
	});
}

export const MAX_NOTE_LENGTH = 1000;
export const noteSchema = tradeTextSchema(MAX_NOTE_LENGTH);

/** The public face of a trader: the site user and their Steam account. */
export const traderSchema = z.object({
	id: objectIdSchema,
	image: z.string().nullable(),
	name: z.string(),
	steamId: steamId64Schema,
});
export type Trader = z.infer<typeof traderSchema>;

/** The head of a trader's page; their posts come from the browse lists with ownerId. */
export const traderPageSchema = z.object({
	liveClassifieds: z.number().int(),
	liveListings: z.number().int(),
	trader: traderSchema,
});
export type TraderPage = z.infer<typeof traderPageSchema>;

/** Fields every post carries in API responses. Dates are ISO strings. */
export const postSchema = z.object({
	bumpedAt: z.iso.datetime(),
	closedAt: z.iso.datetime().nullable(),
	/** Visible comments under the post. */
	commentCount: z.number().int(),
	createdAt: z.iso.datetime(),
	/**
	 * Public views never return hidden posts, so this is only ever true in the
	 * owner's own view and a moderator's, together with the moderator's reason.
	 */
	hidden: z.boolean(),
	hiddenReason: z.string().nullable(),
	id: objectIdSchema,
	note: z.string(),
	owner: traderSchema,
	status: postStatusSchema,
});
export type Post = z.infer<typeof postSchema>;

/** live (default) is open and bumped; closed shows finished posts. */
export const postStateSchema = z.enum(["live", "closed"]);
export type PostState = z.infer<typeof postStateSchema>;

/**
 * The order of a browse list: bumped (default) puts the latest bump first,
 * as the board reads; newest puts the latest written post first.
 */
export const POST_SORTS = ["bumped", "newest"] as const;
export const postSortSchema = z.enum(POST_SORTS);
export type PostSort = z.infer<typeof postSortSchema>;

/** The longest item name search; the catalog's own search takes the same. */
export const MAX_ITEM_QUERY_LENGTH = 60;

/** Filters shared by the listing and classifieds browse lists, with the cursor. */
export const postBrowseShape = {
	...itemFilterSchema.shape,
	...cursorShape,
	ownerId: objectIdSchema.optional(),
	/** Words of an item's name ("team captain"); joins the other item filters. */
	q: z.string().trim().min(1).max(MAX_ITEM_QUERY_LENGTH).optional(),
	sort: postSortSchema.optional(),
	state: postStateSchema.optional(),
};

/** A trader's own posts, hidden ones included; live by default. */
export const minePostsSchema = searchParamsSchema({
	...cursorShape,
	state: postStateSchema.optional(),
});
export type MinePosts = z.infer<typeof minePostsSchema>;

/** The answer to deleting one's own post: it is gone, with its thread. */
export const postDeletedSchema = z.object({
	deleted: z.literal(true),
	id: objectIdSchema,
});
export type PostDeleted = z.infer<typeof postDeletedSchema>;

export const bumpResultSchema = z.object({
	bumpedAt: z.iso.datetime(),
	nextBumpAt: z.iso.datetime(),
});
export type BumpResult = z.infer<typeof bumpResultSchema>;
