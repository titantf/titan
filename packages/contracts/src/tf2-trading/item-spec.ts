// The one item model of the TF2 trading board. An item spec names a TF2 item
// by its definition index plus the attributes traders price by. Backpack
// imports, listing haves and wants, classifieds orders and item search all
// use this schema.
//
// An attribute left out means "any value" when the spec is a requirement
// (a want, a buy order, a search filter). Items read from a Steam backpack
// are concrete: every attribute they have is set, and an absent effect or
// paint means the item has none.

import { z } from "zod";
import type { TfClass } from "../tf2-creations/common";
import { TF_CLASSES, tfClassSchema } from "../tf2-creations/common";

/** TF2 item qualities, keyed by the names the schema files use. */
export const QUALITIES = [
	"normal",
	"genuine",
	"vintage",
	"unusual",
	"unique",
	"community",
	"valve",
	"selfmade",
	"strange",
	"haunted",
	"collectors",
	"decorated",
] as const;
export type Quality = (typeof QUALITIES)[number];

/** Quality ids as they appear in items_game and Steam's GetPlayerItems answer. */
export const QUALITY_IDS: Readonly<Record<Quality, number>> = {
	collectors: 14,
	community: 7,
	decorated: 15,
	genuine: 1,
	haunted: 13,
	normal: 0,
	selfmade: 9,
	strange: 11,
	unique: 6,
	unusual: 5,
	valve: 8,
	vintage: 3,
};

/** Killstreak tiers: none, Killstreak, Specialized, Professional. */
export const KILLSTREAK_TIERS = [0, 1, 2, 3] as const;
export type KillstreakTier = (typeof KILLSTREAK_TIERS)[number];

export const KILLSTREAK_NAMES: Readonly<Record<KillstreakTier, string>> = {
	0: "",
	1: "Killstreak",
	2: "Specialized Killstreak",
	3: "Professional Killstreak",
};

/** TF2's nine classes: the one list of every TF2 area (../tf2-creations/common). */
export const TF2_CLASSES = TF_CLASSES;
export type Tf2Class = TfClass;

const MAX_DEFINDEX = 1_000_000;
const MAX_ID = 100_000_000;
/** The highest craft number a spec may name. */
export const MAX_CRAFT_NUMBER = 1_000_000_000;
/** The highest paint id: a paint's RED colour as a 24-bit number. */
export const MAX_PAINT_ID = 0xff_ff_ff;

export const defindexSchema = z.number().int().min(0).max(MAX_DEFINDEX);
export const qualitySchema = z.enum(QUALITIES);
export const tf2ClassSchema = tfClassSchema;

/** Attribute fields of a spec, each optional. Order here is the key order. */
const specAttributes = {
	australium: z.boolean().optional(),
	craftable: z.boolean().optional(),
	craftNumber: z.number().int().min(1).max(MAX_CRAFT_NUMBER).optional(),
	/** Unusual particle effect id (effects.json). */
	effect: z.number().int().min(1).max(MAX_ID).optional(),
	/** Strange as a second quality, as in "Strange Unusual". */
	elevatedStrange: z.boolean().optional(),
	festivized: z.boolean().optional(),
	killstreak: z.literal(KILLSTREAK_TIERS).optional(),
	/** Paint id: the paint's RED color as a decimal number (see paints.ts). */
	paint: z.number().int().min(1).max(MAX_PAINT_ID).optional(),
};

export const itemSpecSchema = z.strictObject({
	defindex: defindexSchema,
	quality: qualitySchema.optional(),
	...specAttributes,
});
export type ItemSpec = z.infer<typeof itemSpecSchema>;

/** Every attribute name of a spec except the defindex, in key order. */
export const SPEC_ATTRIBUTES = [
	"quality",
	...(Object.keys(specAttributes) as (keyof typeof specAttributes)[]),
] as const;
export type SpecAttribute = (typeof SPEC_ATTRIBUTES)[number];

/** A spec as a search filter: like a spec, but the defindex is optional too. */
export const itemFilterSchema = itemSpecSchema.partial().extend({
	class: tf2ClassSchema.optional(),
});
export type ItemFilter = z.infer<typeof itemFilterSchema>;

/**
 * A stable text key for a spec: same attributes, same key. Used to group the
 * classifieds order book and to compare specs.
 */
export function specKey(spec: ItemSpec): string {
	const parts = [`d${spec.defindex}`];
	for (const attribute of SPEC_ATTRIBUTES) {
		const value = spec[attribute];
		if (value !== undefined) {
			parts.push(`${attribute}=${String(value)}`);
		}
	}
	return parts.join(";");
}
