/**
 * What a chest can give, before it is opened (#125):
 * `GET /api/inventory/chests/contents/:itemId`. The server builds every pool
 * from the same rule the opening draws from, so the list never shows an item
 * the chest cannot give (or leaves out one it can).
 */
import { z } from "zod";

import type { ItemDef } from "./inventory";
import { itemDefSchema } from "./inventory-schemas";

/** One pool a chest roll draws from, uniformly. */
export interface ChestContentsPool {
	/** Chance in percent that a roll draws from this pool at all. */
	chancePct: number;
	/** The pool, rarest first (capped by the server; `total` counts all). */
	items: ItemDef[];
	/** "base": the chest's own pool; "upgrade": the next rarity. */
	kind: "base" | "upgrade";
	/** Items in the whole pool (each is drawn with chancePct / total). */
	total: number;
}

/** The odds of an Unusual title or building title (#1449). */
export interface ChestUnusualOdds {
	/** Chance in percent that a title from the chest comes out Unusual. */
	chancePct: number;
	/** How many effects it can come with, each equally likely. */
	effects: number;
}

export interface ChestContents {
	chest: ItemDef;
	pools: ChestContentsPool[];
	/** Null when the chest holds no title and no building title. */
	unusual: ChestUnusualOdds | null;
}

export const chestContentsSchema = z.object({
	chest: itemDefSchema,
	pools: z.array(
		z.object({
			chancePct: z.number(),
			items: z.array(itemDefSchema),
			kind: z.enum(["base", "upgrade"]),
			total: z.number(),
		})
	),
	unusual: z.object({ chancePct: z.number(), effects: z.number() }).nullable(),
});

// Compile-time check: the schema describes exactly the exported type.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const CHEST_CONTENTS_SCHEMA_MATCHES: Same<
	z.infer<typeof chestContentsSchema>,
	ChestContents
> = true;
