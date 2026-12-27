// What a player can do with one copy of an item, and what this copy is
// (#1651): the one details block the item page, the item window and the hover
// card show. The server works it out with the same rules the actions follow
// (apps/server services/inventory/item-details.ts), so a "yes" here is never
// refused by the button.
import { z } from "zod";

import { itemHoldSchema } from "./item-hold";
import { itemSourceSchema } from "./item-source-schema";
import { weaponWearSchema } from "./weapon-wear-schema";

/** The things a player may want to do with a copy, in the order shown. */
export const ITEM_USES = [
	"trade",
	"gift",
	"market",
	"shop",
	"craft",
	"delete",
] as const;
export type ItemUseKind = (typeof ITEM_USES)[number];

export const itemUseSchema = z.object({
	allowed: z.boolean(),
	kind: z.enum(ITEM_USES),
	/** Why not, or how. Only the owner is told about the copy's own state. */
	note: z.string().nullable(),
});
export type ItemUse = z.infer<typeof itemUseSchema>;

/** One stat line as TF2 writes it: good is blue, bad is red. */
export const itemStatSchema = z.object({
	text: z.string(),
	tone: z.enum(["good", "bad", "plain"]),
});
export type ItemStat = z.infer<typeof itemStatSchema>;

/** One rolled stat of a weapon with random stats (#1838). */
export const itemRollSchema = itemStatSchema.extend({
	/** How good the roll is in its range: 0 the worst, 1 the best. */
	quality: z.number(),
	/** "+5% to +20%"; null for a stat that is there or not. */
	range: z.string().nullable(),
	/** The rare effect only an Exotic weapon has. */
	special: z.boolean(),
});
export type ItemRoll = z.infer<typeof itemRollSchema>;

/** What dropped with a kept weapon (#1656): Mythic has the robot's stats, Exotic its body too. */
export const weaponTierSchema = z.enum(["base", "mythic", "exotic"]);
export type WeaponTier = z.infer<typeof weaponTierSchema>;

/** The robot's body an Exotic gives its holder (#1657), as the 3D player shows it (#1847). */
export const weaponBodySchema = z.object({
	/** The look of a giant robot. */
	giant: z.boolean(),
	/** The robot's name; only of a weapon with random stats (#2929). */
	name: z.string().optional(),
	/** Body size against robots: 1 is normal. */
	scale: z.number(),
});
export type WeaponBody = z.infer<typeof weaponBodySchema>;

/**
 * Where a kept weapon dropped (#1652), in names players read. A file name is
 * sent only as the address of a page that exists.
 */
export const weaponFromSchema = z.object({
	/** The robot or Legend that carried it; null when it had no name. */
	carrier: z.string().nullable(),
	map: z.object({
		/** The map's page (/maps/<name>); null for a map without one. */
		name: z.string().nullable(),
		picture: z.string().nullable(),
		title: z.string(),
	}),
	mission: z
		.object({
			/** The mission's page; null for a mission without one. */
			id: z.string().nullable(),
			name: z.string(),
		})
		.nullable(),
	server: z.string().nullable(),
	wave: z.number().nullable(),
});
export type WeaponFrom = z.infer<typeof weaponFromSchema>;

/** A weapon kept in MvM (#1348). */
export const itemWeaponSchema = z.object({
	/** Null for a weapon that is not an Exotic. */
	body: weaponBodySchema.nullish(),
	/** TF2's class number (./weapon-loadout, WEAPON_CLASSES). */
	classType: z.number(),
	/** The TF2 item definition it is drawn with; null when it was not stored. */
	defindex: z.number().nullable(),
	/** "Heavy primary". */
	fits: z.string(),
	/** Where it dropped; absent for a weapon kept before that was stored. */
	from: weaponFromSchema.optional(),
	/** What it gives the player while it is in their hands (#1657); empty for Base. */
	held: z.array(itemStatSchema),
	/** The rolled stats of a weapon with random stats, good ones first; they are in `stats` too. */
	rolls: z.array(itemRollSchema).optional(),
	/** TF2's weapon slot number: primary 0, secondary 1, melee 2. */
	slot: z.number(),
	/** Where it is from: robot, giant or legend, or find or chest (#1838). */
	source: z.string(),
	/** This copy's own stats, good ones first. */
	stats: z.array(itemStatSchema),
	tier: weaponTierSchema,
});
export type ItemWeapon = z.infer<typeof itemWeaponSchema>;

export const itemDetailsSchema = z.object({
	/** The collection book section it belongs to. */
	collection: z.string().nullable(),
	/** The name and the line its owner wrote on it (./item-tags, #1358). */
	customName: z.string().nullish(),
	customText: z.string().nullish(),
	/** What its owner did to get it (#1963); told to the owner only. */
	earned: itemSourceSchema.nullish(),
	/** Why and until when it cannot leave its owner (#483); told to the owner only. */
	hold: itemHoldSchema.nullable(),
	level: z.number().nullable(),
	/** Its XP inside that level (./item-xp, #300); null for a copy that gains none. */
	levelXp: z.number().nullish(),
	/** Name of the paint on it. */
	paint: z.string().nullable(),
	/** The kills of a Strange copy (./strange, #316). */
	strange: z.object({ kills: z.number().int() }).nullish(),
	/** The event season it comes from. */
	season: z.string().nullable(),
	/** Size of a resized title in percent (./title-size, #1676). */
	titleSize: z.number().nullable(),
	/** Name of an Unusual title's effect. */
	unusual: z.string().nullable(),
	/** Empty for a copy that no longer exists. */
	uses: z.array(itemUseSchema),
	weapon: itemWeaponSchema.nullable(),
	wear: weaponWearSchema.nullable(),
});
export type ItemDetails = z.infer<typeof itemDetailsSchema>;

/** GET /api/items/history/:serial/details. Null for a wrapped present. */
export const itemDetailsResponseSchema = z.object({
	details: itemDetailsSchema.nullable(),
});
export type ItemDetailsResponse = z.infer<typeof itemDetailsResponseSchema>;
