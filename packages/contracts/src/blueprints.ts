// Blueprints (#1658): items a player crafts out of other items they own. A
// recipe takes its blueprint, an item too (#1895, ./blueprint-items). The
// recipes come from the server (apps/server services/blueprints/recipes.ts),
// the rules both sides check are in ./blueprint-rules, and one craft is one
// transaction: everything goes in and the result comes out, or nothing changes.
import { z } from "zod";

import { itemStatSchema } from "./item-details";
import { weaponWearSchema } from "./weapon-wear-schema";

/** As much of an item definition as crafting shows. */
export const craftItemDefSchema = z.object({
	description: z.string().optional(),
	image: z.string(),
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
	/** Item type, as in the inventory filter ("Trail", "Custom Weapon", ...). */
	type: z.string(),
});
export type CraftItemDef = z.infer<typeof craftItemDefSchema>;

/** Why an owned item can not go into a blueprint now. */
export type CraftLock =
	"uncraftable" | "equipped" | "listed" | "trade" | "favourite";

/** One item of the player's inventory (one row, never a stack). */
export const ownedItemSchema = craftItemDefSchema.extend({
	acquiredAt: z.string(),
	/** Only the player puts it in, one by one: "Fill for me" leaves it alone. */
	byHand: z.boolean().optional(),
	/** "Crafted by" mark: the name of the player who made it. */
	craftedBy: z.string().optional(),
	/** Worn in any loadout preset. */
	equipped: z.boolean(),
	favourite: z.boolean(),
	id: z.string(),
	/** Part of an open trade offer or trade post. */
	inTrade: z.boolean(),
	/** Listed on the market. */
	listed: z.boolean(),
	/** A Shiny copy (#313): "Fill for me" takes the plain ones first. */
	shiny: z.boolean().optional(),
	/** A copy with stats of its own: always shown by itself, never in a stack. */
	single: z.boolean().optional(),
	/** A custom weapon's stats in TF2's words, good ones first. */
	stats: z.array(itemStatSchema).optional(),
	tradable: z.boolean(),
	/** The item attribute "Not usable in crafting". */
	uncraftable: z.boolean(),
	/** How worn a custom weapon is; null when it never wears. */
	wear: weaponWearSchema.nullable().optional(),
	/** Credits (cents) it counts for in a trade-up (#342). */
	worth: z.number().int().optional(),
});
export type OwnedItem = z.infer<typeof ownedItemSchema>;

/** What one row of slots accepts. Every field that is set must match. */
export const inputMatchSchema = z.object({
	itemId: z.string().optional(),
	quality: z.string().optional(),
	type: z.string().optional(),
});
export type InputMatch = z.infer<typeof inputMatchSchema>;

export const blueprintInputSchema = z.object({
	/** How many items this row takes. */
	count: z.number().int().min(1),
	/**
	 * Rows with the same group text are drawn as one row under that text
	 * (nine single cards read as "one of each card").
	 */
	group: z.string().optional(),
	id: z.string(),
	/** The exact item, when `match.itemId` is set (to draw its outline). */
	item: craftItemDefSchema.optional(),
	match: inputMatchSchema,
	/** All items of the row must be copies of one item. */
	same: z.boolean().optional(),
});
export type BlueprintInput = z.infer<typeof blueprintInputSchema>;

export const poolEntrySchema = z.object({
	item: craftItemDefSchema,
	/** Relative weight. The chance is weight / sum of weights. */
	weight: z.number(),
});
export type PoolEntry = z.infer<typeof poolEntrySchema>;

export const blueprintOutputSchema = z.discriminatedUnion("kind", [
	z.object({
		item: craftItemDefSchema,
		kind: z.literal("fixed"),
		quantity: z.number().int().min(1),
	}),
	z.object({
		/** Average shop price of a result, in credits (cents): see `tradeUpFee`. */
		average: z.number().int(),
		entries: z.array(poolEntrySchema),
		kind: z.literal("pool"),
		/** The result is never the item that was put in (a re-roll). */
		noRepeat: z.boolean().optional(),
		/** Every entry of a pool has this quality. */
		quality: z.string(),
	}),
]);
export type BlueprintOutput = z.infer<typeof blueprintOutputSchema>;

export const BLUEPRINT_CATEGORIES = [
	"tools",
	"scrap",
	"upgrade",
	"reroll",
	"sets",
] as const;
export type BlueprintCategory = (typeof BLUEPRINT_CATEGORIES)[number];

export const blueprintSchema = z.object({
	category: z.enum(BLUEPRINT_CATEGORIES),
	/** Crafts per player and day, or null for no limit. */
	dailyLimit: z.number().int().nullable(),
	description: z.string(),
	/** The last part of its page's address. */
	id: z.string(),
	inputs: z.array(blueprintInputSchema),
	name: z.string(),
	/** Sheet number, shown as "No. 06". */
	number: z.number().int(),
	output: blueprintOutputSchema,
});
export type Blueprint = z.infer<typeof blueprintSchema>;

/** GET /api/blueprints: every recipe, for everyone. */
export const blueprintsSchema = z.object({
	blueprints: z.array(blueprintSchema),
});
export type Blueprints = z.infer<typeof blueprintsSchema>;

/** Who is looking. Null when signed out. */
export const craftViewerSchema = z.object({
	name: z.string(),
	userId: z.string(),
});
export type CraftViewer = z.infer<typeof craftViewerSchema>;

/** One finished craft, for "Your last crafts". */
export const craftRecordSchema = z.object({
	blueprintId: z.string(),
	blueprintName: z.string(),
	craftedAt: z.string(),
	/** The items that were destroyed. */
	destroyed: z.array(craftItemDefSchema),
	id: z.string(),
	quantity: z.number().int(),
	result: craftItemDefSchema,
	/** False when any destroyed item was untradable. */
	tradable: z.boolean(),
});
export type CraftRecord = z.infer<typeof craftRecordSchema>;

/** GET /api/blueprints/me: what the page needs of a signed-in player. */
export const craftingStateSchema = z.object({
	/** Crafts done today, by blueprint id (only limited blueprints). */
	craftedToday: z.record(z.string(), z.number().int()),
	/** The last crafts, newest first. */
	history: z.array(craftRecordSchema),
	/** The copies that fit any recipe, locked ones too. */
	inventory: z.array(ownedItemSchema),
	viewer: craftViewerSchema,
});
export type CraftingState = z.infer<typeof craftingStateSchema>;

/** Most slots one recipe can have; bounds the craft request. */
export const CRAFT_SLOTS_MAX = 50;

/** POST /api/blueprints/:id/craft: the picked inventory row ids, by slot key (`slotsOf`). */
export const craftBodySchema = z.object({
	/** Credits (cents) the player agreed to pay; none for a recipe without a fee. */
	fee: z.number().int().min(0).optional(),
	inputs: z
		.record(z.string().max(64), z.string().regex(/^[a-f\d]{24}$/i))
		.refine((inputs) => Object.keys(inputs).length <= CRAFT_SLOTS_MAX),
});
export type CraftBody = z.infer<typeof craftBodySchema>;

export interface CraftRequest extends CraftBody {
	blueprintId: string;
}

export const craftResponseSchema = z.object({
	/** The new copy's inventory id. */
	inventoryId: z.string(),
	message: z.string(),
	record: craftRecordSchema,
});
export type CraftResponse = z.infer<typeof craftResponseSchema>;

/** Refused: the fee went up since the page was loaded. Nothing was crafted. */
export const CRAFT_FEE_CHANGED = "CRAFT_FEE_CHANGED";

/** Refused: a picked item was used, sold or locked meanwhile. Nothing was crafted. */
export const CRAFT_INPUTS_CHANGED = "CRAFT_INPUTS_CHANGED";
