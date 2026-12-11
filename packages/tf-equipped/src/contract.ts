// What each class has equipped in TF2, read from the player's Steam
// backpack: the shape fromPlayerItems builds. It holds no item ids and no
// trade data. The server lays the site's item data over it and answers the
// routes' own contract (@hype/contracts/tf2-steam).

import { z } from "zod";

import { LOADOUT_POSITIONS, TF_CLASSES } from "./positions";
import { steamId64Schema } from "./steam-id";

/** Longest custom name kept, in characters. TF2's own limit is lower. */
export const CUSTOM_NAME_MAX = 100;

/** A colour as TF2 stores it: 0xRRGGBB. */
const colourSchema = z.number().int().min(0).max(0xff_ff_ff);

/** A paint's colour per team. Plain paints have the same colour for both. */
export const teamPaintSchema = z.object({
	blu: colourSchema,
	red: colourSchema,
});

export const wornItemSchema = z.object({
	/** Set when the item is an Australium weapon. */
	australium: z.literal(true).optional(),
	customName: z.string().min(1).max(CUSTOM_NAME_MAX).optional(),
	/** The item's definition index in TF2's item schema. */
	defindex: z.number().int().min(0),
	/** Unusual effect id (attribute 134). */
	effect: z.number().int().min(1).optional(),
	/** Set when the weapon is Festivized (attribute 2053). */
	festivized: z.literal(true).optional(),
	/** 1 Killstreak, 2 Specialized, 3 Professional (attribute 2025). */
	killstreak: z.number().int().min(1).max(3).optional(),
	paint: teamPaintSchema.optional(),
	/** TF2's quality number: 6 Unique, 11 Strange, 5 Unusual and so on. */
	quality: z.number().int().min(0),
	/** Killstreak sheen id (attribute 2014). */
	sheen: z.number().int().min(1).optional(),
	/** The style shown, for items with more than one. */
	style: z.number().int().min(0).optional(),
});

/** What one class wears, by loadout position. Empty positions are absent. */
export const classLoadoutSchema = z.partialRecord(
	z.enum(LOADOUT_POSITIONS),
	wornItemSchema
);

export const equippedSchema = z.object({
	/** Every class, each with what it wears. All empty for a private backpack. */
	classes: z.record(z.enum(TF_CLASSES), classLoadoutSchema),
	/** When the backpack was read from Steam. */
	fetchedAt: z.iso.datetime(),
	/** True when the backpack is private: Steam shows nothing equipped. */
	private: z.boolean(),
	steamId: steamId64Schema,
});

export type TeamPaint = z.infer<typeof teamPaintSchema>;
export type WornItem = z.infer<typeof wornItemSchema>;
export type ClassLoadout = z.infer<typeof classLoadoutSchema>;
export type Equipped = z.infer<typeof equippedSchema>;
