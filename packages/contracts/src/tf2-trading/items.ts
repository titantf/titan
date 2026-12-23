// Items as the board returns them: a spec plus what a screen needs to draw
// it, a trader's backpack, and the item catalog (weapons, cosmetics, taunts,
// war paints and the trade goods: keys, metal, crates and tools).

import { z } from "zod";
import { EFFECT_KINDS, type EffectKind } from "../tf2-items/skin";
import { objectIdSchema, steamId64Schema } from "../tf2-shared/ids";
import { itemPriceSchema } from "./item-price";
import {
	defindexSchema,
	itemSpecSchema,
	type Quality,
	qualitySchema,
	tf2ClassSchema,
} from "./item-spec";
import { searchParamsSchema } from "./query";

/** A spec with its display name, icon and the classes that can use it. */
export const describedItemSchema = z.object({
	/** Empty for items no class equips (tools, paint, currency). */
	classes: z.array(tf2ClassSchema),
	iconUrl: z.string(),
	name: z.string(),
	/** What it usually trades for; left out when nobody knows (#1375). */
	price: itemPriceSchema.optional(),
	spec: itemSpecSchema,
});
export type DescribedItem = z.infer<typeof describedItemSchema>;

export const assetIdSchema = z.string().regex(/^\d{1,20}$/, "Not an asset id");

/** An item in a Steam backpack, as imported from the trader's backpack. */
export const ownedItemSchema = describedItemSchema.extend({
	assetId: assetIdSchema,
	tradable: z.boolean(),
});
export type OwnedItem = z.infer<typeof ownedItemSchema>;

export const inventorySchema = z.object({
	fetchedAt: z.iso.datetime(),
	items: z.array(ownedItemSchema),
	/**
	 * True when Steam could not be asked just now (rate limit, outage) and this
	 * is the last import, older than the cache period.
	 */
	stale: z.boolean(),
	steamId: steamId64Schema,
	/** Items in the backpack, including any the import could not map. */
	totalAssets: z.number().int(),
});
export type Inventory = z.infer<typeof inventorySchema>;

/**
 * Why a backpack is read. Steam's data is read for exactly two reasons: a
 * signed-in trader looks at their own backpack ("own"), or a visitor opens a
 * trader's listing and sees that trader's backpack ("listing"). Nobody can
 * read an arbitrary player's backpack by Steam id.
 */
export const BACKPACK_READ_REASONS = ["own", "listing"] as const;
export type BackpackReadReason = (typeof BACKPACK_READ_REASONS)[number];

/** `GET` of the signed-in trader's own backpack. */
export const inventoryQuerySchema = searchParamsSchema({
	/** Asks Steam again unless the last import is under a minute old. */
	refresh: z.boolean().optional(),
});
export type InventoryQuery = z.infer<typeof inventoryQuerySchema>;

/** A backpack read, with its reason: own (may refresh) or a listing's trader. */
export const backpackRequestSchema = z.discriminatedUnion("reason", [
	z.strictObject({
		reason: z.literal("own"),
		refresh: z.boolean().optional(),
	}),
	z.strictObject({ listingId: objectIdSchema, reason: z.literal("listing") }),
]);
export type BackpackRequest = z.infer<typeof backpackRequestSchema>;

export const CATALOG_SLOTS = [
	"primary",
	"secondary",
	"melee",
	"pda",
	"pda2",
	"building",
	"cosmetic",
] as const;
export type CatalogSlot = (typeof CATALOG_SLOTS)[number];

/**
 * Trade goods, from the game's item schema: keys, metal (Scrap, Reclaimed,
 * Refined), crates and cases, and tools (Name Tags, paint, Strange Parts,
 * Killstreak Kits, Tour of Duty Tickets and the rest).
 */
export const TRADE_GOOD_KINDS = ["key", "metal", "crate", "tool"] as const;
export type TradeGoodKind = (typeof TRADE_GOOD_KINDS)[number];

/** What a catalog item is: equipment, a taunt, a war paint or a trade good. */
export const CATALOG_KINDS = [
	"weapon",
	"cosmetic",
	"taunt",
	"warpaint",
	...TRADE_GOOD_KINDS,
] as const;
export const catalogKindSchema = z.enum(CATALOG_KINDS);
export type CatalogKind = z.infer<typeof catalogKindSchema>;

/** The unusual effects items of a kind can have; null when they have none. */
export function effectKindOf(kind: CatalogKind): EffectKind | null {
	switch (kind) {
		case "cosmetic":
			return "hat";
		case "taunt":
			return "taunt";
		case "warpaint":
		case "weapon":
			return "weapon";
		default:
			return null;
	}
}

/** Qualities a skinned item with an unusual effect has beside Unusual. */
const SKINNED_EFFECT_QUALITIES: ReadonlySet<Quality> = new Set([
	"decorated",
	"strange",
]);

/**
 * Whether an item of a kind can have an unusual effect in a quality (any
 * quality when none is given): hats and taunts only as Unusual.
 */
export function canHaveEffect(kind: CatalogKind, quality?: Quality): boolean {
	const effects = effectKindOf(kind);
	return quality === undefined || quality === "unusual"
		? effects !== null
		: effects === "weapon" && SKINNED_EFFECT_QUALITIES.has(quality);
}

export const catalogItemSchema = z.object({
	/** Empty for trade goods and war paints, which no class equips. */
	classes: z.array(tf2ClassSchema),
	defindex: defindexSchema,
	iconUrl: z.string(),
	kind: catalogKindSchema,
	name: z.string(),
	/** The loadout slot of a weapon or cosmetic; null for everything else. */
	slot: z.enum(CATALOG_SLOTS).nullable(),
});
export type CatalogItem = z.infer<typeof catalogItemSchema>;

export const MAX_CATALOG_RESULTS = 50;
/** Where the web origin serves catalog icons (the asset base of @hype/tf-stage). */
export const CATALOG_ICON_BASE = "/assets/tf/icons";

export const catalogSearchSchema = searchParamsSchema({
	class: tf2ClassSchema.optional(),
	kind: catalogKindSchema.optional(),
	limit: z.number().int().min(1).max(MAX_CATALOG_RESULTS).optional(),
	q: z.string().trim().min(1).max(60).optional(),
	slot: z.enum(CATALOG_SLOTS).optional(),
});
export type CatalogSearch = z.infer<typeof catalogSearchSchema>;

/** A defindex as it arrives in a URL path. */
export const defindexParamSchema = z
	.string()
	.regex(/^\d{1,7}$/, "Not a defindex")
	.transform(Number)
	.pipe(defindexSchema);

/** Everything a filter bar needs to offer: qualities, effects, paints. */
export const catalogAttributesSchema = z.object({
	/** One entry per name; a search for it finds every effect of that name. */
	effects: z.array(
		z.object({
			id: z.number().int(),
			kind: z.enum(EFFECT_KINDS),
			name: z.string(),
		})
	),
	killstreakTiers: z.array(
		z.object({ name: z.string(), tier: z.number().int() })
	),
	paints: z.array(
		z.object({
			blu: z.number().int().optional(),
			id: z.number().int(),
			name: z.string(),
		})
	),
	qualities: z.array(z.object({ id: z.number().int(), name: qualitySchema })),
});
export type CatalogAttributes = z.infer<typeof catalogAttributesSchema>;
