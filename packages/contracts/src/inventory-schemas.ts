/**
 * Response schemas of /api/inventory/* (zod). The plain types live in
 * `./inventory` so client code can import them without pulling zod in; the
 * server documents its routes with these, and a type test below keeps the two
 * in step.
 */
import { z } from "zod";

import type { ChestReel, ItemDef } from "./inventory";

export const itemDefSchema = z.object({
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

/** `GET /api/inventory/chests/:id/reel`. */
export const chestReelSchema = z.object({
	items: z.array(itemDefSchema),
	upgradeChancePct: z.number(),
});

// Compile-time check: the schemas describe exactly the exported types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const INVENTORY_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof itemDefSchema>, ItemDef>,
	Same<z.infer<typeof chestReelSchema>, ChestReel>,
] = [true, true];
