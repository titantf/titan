/**
 * The Wardrobe: response and request schemas of `/api/wardrobe`. The
 * catalogue and its price helpers are zod-free in ./wardrobe-catalog (client
 * bundles import them from there).
 */
import { z } from "zod";

import { WARDROBE_ITEM_ID_MAX, WARDROBE_KINDS } from "./wardrobe-catalog";

export {
	CREDIT_CENTS_PER_HOUR,
	findWardrobeItem,
	formatPlay,
	HOURS,
	KIND_LABEL,
	priceCents,
	progressToward,
	WARDROBE,
	WARDROBE_ITEM_ID_MAX,
	WARDROBE_KINDS,
	type WardrobeItem,
	type WardrobeKind,
} from "./wardrobe-catalog";

export const wardrobeItemIdSchema = z.string().min(1).max(WARDROBE_ITEM_ID_MAX);

/** One catalogue entry as the API serves it (price in credit cents). */
export const wardrobeItemSchema = z.object({
	blurb: z.string(),
	clip: z.string().nullable(),
	hours: z.number(),
	id: z.string(),
	image: z.string(),
	kind: z.enum(WARDROBE_KINDS),
	name: z.string(),
	priceCents: z.number().int(),
});
export type WardrobeItemDto = z.infer<typeof wardrobeItemSchema>;

/**
 * `GET /api/wardrobe`: the catalogue, plus the player's owned item ids and
 * goal when signed in (`owned` is null when signed out).
 */
export const wardrobeResponseSchema = z.object({
	creditCentsPerHour: z.number().int(),
	goal: z.string().nullable(),
	items: z.array(wardrobeItemSchema),
	owned: z.array(z.string()).nullable(),
});
export type WardrobeResponse = z.infer<typeof wardrobeResponseSchema>;

/** `POST /api/wardrobe/:itemId/unlock` answer. */
export const wardrobeUnlockResultSchema = z.object({
	/** Credit balance (cents) after the unlock. */
	credits: z.number().int(),
	itemId: z.string(),
	priceCents: z.number().int(),
	/** True when this request was already processed (nothing charged again). */
	replayed: z.boolean(),
	unlockId: z.string(),
});
export type WardrobeUnlockResult = z.infer<typeof wardrobeUnlockResultSchema>;

/** `PUT /api/wardrobe/goal` body and answer: the pinned item, or null. */
export const wardrobeGoalSchema = z.object({
	itemId: wardrobeItemIdSchema.nullable(),
});
export type WardrobeGoal = z.infer<typeof wardrobeGoalSchema>;
