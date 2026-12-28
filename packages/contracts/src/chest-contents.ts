/**
 * What a chest can give, before it is opened (#125):
 * `GET /api/inventory/chests/contents/:itemId`. The server builds every pool
 * from the same rule the opening draws from, so the list never shows an item
 * the chest cannot give (or leaves out one it can).
 */
import { z } from "zod";

import type { ItemDef } from "./inventory";
import { itemDefSchema } from "./inventory-schemas";
import { RANDOM_WEAPON_TIERS, type RandomWeaponTier } from "./random-weapons";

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

/** The odds of an Unusual item (./unusual-effects.ts UNUSUAL_ITEM_TYPES). */
export interface ChestUnusualOdds {
	/** Chance in percent that one of those types from the chest comes out Unusual. */
	chancePct: number;
	/** How many effects it can come with, each equally likely. */
	effects: number;
}

/** The weapons with random stats a general chest can give instead of an item (#1838). */
export interface ChestRandomWeapon {
	/** Chance in percent that the weapon also has one bad stat. */
	badChancePct: number;
	/** Chance in percent that an opening gives a weapon. */
	chancePct: number;
	/** The robots a Mythic or Exotic one can come with (#2929). */
	robots?: string[] | undefined;
	/** Every stat it can have, with its range in TF2's words. */
	stats: { good: boolean; key: string; special: boolean; text: string }[];
	/** Chance in percent of each tier once it is a weapon, and its good stats. */
	tiers: {
		chancePct: number;
		goodStats: { max: number; min: number };
		tier: RandomWeaponTier;
	}[];
	/** How many TF2 weapons it can be. */
	weapons: number;
}

/** The Pet Eggs a plain rarity chest can give instead of an item (#3609). */
export interface ChestEggOdds {
	/** Chance in percent that an opening gives an egg. */
	chancePct: number;
	/** Each egg with its own chance per opening, the plainest first. */
	eggs: { chancePct: number; item: ItemDef }[];
	/** Chests made before this moment (ISO) give none. */
	since: string;
}

export interface ChestContents {
	chest: ItemDef;
	/** Null for a chest that gives none; the pools have the rest of the chance. */
	eggs: ChestEggOdds | null;
	/**
	 * Chance in percent that a paintable item from it comes out painted (#309);
	 * null when the chest holds none.
	 */
	paintedChancePct: number | null;
	pools: ChestContentsPool[];
	/** Null for a chest that gives none; the pools have the rest of the chance. */
	randomWeapon: ChestRandomWeapon | null;
	/** Null when the chest holds no title and no building title. */
	unusual: ChestUnusualOdds | null;
}

export const chestContentsSchema = z.object({
	chest: itemDefSchema,
	eggs: z
		.object({
			chancePct: z.number(),
			eggs: z.array(z.object({ chancePct: z.number(), item: itemDefSchema })),
			since: z.string(),
		})
		.nullable(),
	paintedChancePct: z.number().nullable(),
	pools: z.array(
		z.object({
			chancePct: z.number(),
			items: z.array(itemDefSchema),
			kind: z.enum(["base", "upgrade"]),
			total: z.number(),
		})
	),
	randomWeapon: z
		.object({
			badChancePct: z.number(),
			chancePct: z.number(),
			robots: z.array(z.string()).optional(),
			stats: z.array(
				z.object({
					good: z.boolean(),
					key: z.string(),
					special: z.boolean(),
					text: z.string(),
				})
			),
			tiers: z.array(
				z.object({
					chancePct: z.number(),
					goodStats: z.object({ max: z.number(), min: z.number() }),
					tier: z.enum(RANDOM_WEAPON_TIERS),
				})
			),
			weapons: z.number().int(),
		})
		.nullable(),
	unusual: z.object({ chancePct: z.number(), effects: z.number() }).nullable(),
});

// Compile-time check: the schema describes exactly the exported type.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const CHEST_CONTENTS_SCHEMA_MATCHES: Same<
	z.infer<typeof chestContentsSchema>,
	ChestContents
> = true;
