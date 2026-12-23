/**
 * Item rewards of contracts (#1496): what an author sends, what a page shows,
 * and the items an author may offer. Used by workshop contracts and by the
 * campaign of an event. Staff pick from the reward catalogue; everyone else
 * offers copies from their own inventory, which are held until they are won
 * or go back.
 */
import { z } from "zod";

import type { RewardView } from "./challenges";
import { ITEM_REWARD_LIMITS } from "./item-reward-limits";

export * from "./item-reward-limits";

/** One item of a reward, as an author sends it. */
export const itemRewardInputSchema = z.object({
	itemId: z
		.string()
		.regex(/^[a-f\d]{24}$/i, "Invalid id")
		.toLowerCase(),
	quantity: z.number().int().min(1).max(ITEM_REWARD_LIMITS.quantityMax),
});
export type ItemRewardInput = z.infer<typeof itemRewardInputSchema>;

/** One item of a reward, as a page shows it. */
export const itemRewardViewSchema: z.ZodType<RewardView> = z.object({
	description: z.string(),
	image: z.string(),
	itemId: z.string(),
	label: z.string(),
	legacyItemId: z.number().nullable(),
	name: z.string(),
	quality: z.string(),
	quantity: z.number(),
	type: z.string(),
});

export const rewardItemsQuerySchema = z.object({
	q: z.string().max(100).default(""),
});

/** An item the author may offer. */
export const rewardItemChoiceSchema = z.object({
	/** Copies of it the author can give; null for staff (not from an inventory). */
	available: z.number().int().nullable(),
	id: z.string(),
	image: z.string(),
	legacyItemId: z.number().nullable(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
});
export type RewardItemChoice = z.infer<typeof rewardItemChoiceSchema>;

export const rewardItemsSchema = z.object({
	items: z.array(rewardItemChoiceSchema),
	/** Most copies of one item per player. */
	maxQuantity: z.number().int(),
	/** `inventory`: the author's own copies are held. `catalogue`: staff. */
	source: z.enum(["catalogue", "inventory"]),
});
export type RewardItems = z.infer<typeof rewardItemsSchema>;
