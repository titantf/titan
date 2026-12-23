/**
 * The shop front page: today's deals, the newest items and what players
 * bought most this week. The daily drop comes from GET /api/commerce/supply.
 */
import { z } from "zod";

import { shopItemSchema } from "./commerce";

export const SHOP_FRONT_LIMITS = {
	/** Items of the New shelf. */
	newItems: 10,
	/** Popular items drawn at most. */
	popular: 6,
	/** The Popular shelf is left out below this many items. */
	popularMin: 3,
} as const;

/** GET /api/commerce/shop/front (public, the same for everyone) */
export const shopFrontSchema = z.object({
	/** Null when no deal runs right now. */
	deals: z
		.object({
			endsAt: z.string(),
			/** Biggest discount first. */
			items: z.array(
				shopItemSchema.extend({
					/** No other item has the same picture. */
					ownPicture: z.boolean(),
					/** Staff pinned it for today. */
					pinned: z.boolean(),
				})
			),
		})
		.nullable(),
	/** Newest first. */
	newItems: z.array(
		shopItemSchema.extend({
			/** The player who made it in the Workshop, or null. */
			creator: z.string().nullable(),
		})
	),
	/** Server time, for the countdown. */
	now: z.string(),
	/** Most buyers in the last 7 days first; empty when there are too few. */
	popular: z.array(shopItemSchema),
});
export type ShopFront = z.infer<typeof shopFrontSchema>;
