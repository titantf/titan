/**
 * Response schemas of /api/inventory/* (zod). The plain types live in
 * `./inventory` so client code can import them without pulling zod in; the
 * server documents its routes with these, and a type test below keeps the two
 * in step.
 */
import { z } from "zod";

import type {
	ChestReel,
	CraftBatchResult,
	FragmentOpenResult,
	ItemCopyDef,
	ItemDef,
} from "./inventory";
import { itemCopySchema } from "./item-copy";

export const itemDefSchema = z.object({
	/** `name` with its colour codes, when it has any (#1534, colour-codes). */
	colouredName: z.string().optional(),
	description: z.string(),
	function: z.string(),
	image: z.string(),
	itemId: z.string(),
	legacyId: z.number().nullable(),
	limited: z.boolean(),
	name: z.string(),
	price: z.number(),
	quality: z.string(),
	sale: z.number(),
	type: z.string(),
});

/** The same with the shown copy's own fields (./item-copy). */
export const itemCopyDefSchema = itemDefSchema.extend(itemCopySchema.shape);

/** `GET /api/inventory/chests/:id/reel`. */
export const chestReelSchema = z.object({
	items: z.array(itemDefSchema),
	upgradeChancePct: z.number(),
});

/** Body of `POST /api/inventory/items/:id/sell`. */
export const sellItemRequestSchema = z.object({
	/**
	 * The credits (cents) the seller was shown. When the shop pays less by now
	 * the answer is 409 `PRICE_CHANGED` and nothing is sold; when it pays more,
	 * the higher amount is paid.
	 */
	expectedPayout: z.number().int().nonnegative().optional(),
});
export type SellItemRequest = z.infer<typeof sellItemRequestSchema>;

/** `POST /api/inventory/collection/:id/take-out`. */
export const takeOutResultSchema = z.object({
	id: z.string(),
	item: itemDefSchema,
});

/** `POST /api/inventory/fragments/open`. */
export const fragmentOpenSchema = z.object({
	items: z.array(
		z.object({
			inventoryId: z.string(),
			name: z.string(),
			quality: z.string(),
			type: z.string(),
		})
	),
	message: z.string(),
});

const craftBatchItemSchema = z.object({
	item: itemCopyDefSchema,
	quantity: z.number().int(),
});

/** `POST /api/inventory/cards/craft-batch` (#1223). */
export const craftBatchResultSchema = z.object({
	crafted: z.number().int(),
	made: z.array(craftBatchItemSchema),
	message: z.string(),
	possible: z.number().int(),
	requested: z.number().int(),
	seriesId: z.number().int(),
	stop: z.enum(["cap"]).nullable(),
	title: z.string(),
	used: z.array(craftBatchItemSchema),
});

// Compile-time check: the schemas describe exactly the exported types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const INVENTORY_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof itemDefSchema>, ItemDef>,
	Same<z.infer<typeof itemCopyDefSchema>, ItemCopyDef>,
	Same<z.infer<typeof chestReelSchema>, ChestReel>,
	Same<z.infer<typeof fragmentOpenSchema>, FragmentOpenResult>,
	Same<z.infer<typeof craftBatchResultSchema>, CraftBatchResult>,
] = [true, true, true, true, true];
