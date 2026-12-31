// Weapons in the titan loadout (#1349), like Renown's: per loadout preset,
// each class's primary, secondary and melee is either the player's own TF2
// weapon (no pick) or one titan custom weapon they own: a copy of a kept MvM
// weapon (#1348, items type "Custom Weapon"), whose per-copy `weapon` holds
// the TF2 item definition, class, slot and attributes the game server builds
// it from (titan-robotweapons, loadout.sp).
//
// A pick is a loadout row (store_loadout) of its own slot id, from
// `WEAPON_SLOT_BASE` up, one per class and weapon slot, so a preset, Clear
// preset and the loadout's pruning carry it like any other slot. The row
// keeps the item definition (`itemId`) and the exact copy (`inventoryId`): it
// stands for that copy only, and once the copy is gone (worn out, #1599) for
// the TF2 weapon again, never for another copy of the same name.
//
// A robot's or giant's weapon wears down (./weapon-wear.ts); a Legend's never.
//
// Pure data and functions: web and the server import this file.
import { z } from "zod";

import { itemCopySchema } from "./item-copy";
import {
	itemStatSchema,
	weaponBodySchema,
	weaponFromSchema,
	weaponTierSchema,
} from "./item-details";
import { weaponWearSchema } from "./weapon-wear-schema";

export {
	WEAPON_CLASSES,
	type WeaponClass,
	type WeaponClassId,
	weaponClassOf,
} from "./weapon-classes";

/** The weapon slots a custom weapon replaces: TF2's slot numbers. */
export const LOADOUT_WEAPON_SLOTS = [
	{ label: "Primary", slot: 0 },
	{ label: "Secondary", slot: 1 },
	{ label: "Melee", slot: 2 },
] as const;

export const weaponSlotLabel = (slot: number): string =>
	LOADOUT_WEAPON_SLOTS.find((s) => s.slot === slot)?.label ?? "Weapon";

/**
 * First loadout slot id of a weapon pick. The other loadout slots stay below:
 * one slot id is one row per preset, so two kinds that share it take each
 * other off. Weapons began at 100 until the slots of round music, mini hats
 * and the mention sound got there (#5878).
 */
export const WEAPON_SLOT_BASE = 200;

/** The loadout slot id of one class's weapon slot. */
export const weaponSlotId = (classType: number, slot: number): number =>
	WEAPON_SLOT_BASE + (classType - 1) * 3 + slot;

/** Highest weapon slot id (Engineer melee). */
export const WEAPON_SLOT_ID_MAX = weaponSlotId(9, 2);

/** The class and weapon slot of a loadout slot id, or null for another slot. */
export function weaponOfSlotId(
	id: number
): { classType: number; slot: number } | null {
	if (
		!Number.isInteger(id) ||
		id < WEAPON_SLOT_BASE ||
		id > WEAPON_SLOT_ID_MAX
	) {
		return null;
	}
	const n = id - WEAPON_SLOT_BASE;
	return { classType: Math.floor(n / 3) + 1, slot: n % 3 };
}

export const weaponClassTypeSchema = z.number().int().min(1).max(9);
export const weaponSlotSchema = z.number().int().min(0).max(2);

/** One item attribute: TF2 attribute definition index and value. */
export const weaponAttrSchema = z.object({
	id: z.number().int(),
	value: z.number(),
});
export type WeaponAttr = z.infer<typeof weaponAttrSchema>;

/** One custom weapon copy the player owns. */
export const weaponCopySchema = z.object({
	...itemCopySchema.shape,
	attrs: z.array(weaponAttrSchema),
	/** The robot's body it gives; null for a weapon that is not an Exotic. */
	body: weaponBodySchema.nullish(),
	classType: weaponClassTypeSchema,
	defindex: z.number().int(),
	/** Where it dropped (#1652); absent for a weapon kept before that was stored. */
	from: weaponFromSchema.optional(),
	/** What it gives the player while it is in their hands (#1657). */
	held: z.array(itemStatSchema).optional(),
	/** TF2 backpack icon of `defindex` (the site's TF2 item data), or null. */
	icon: z.string().nullable(),
	inventoryId: z.string(),
	/** The item definition (StoreItem). */
	itemId: z.string(),
	name: z.string(),
	quality: z.string(),
	slot: weaponSlotSchema,
	/** Where it was kept from: robot, giant or legend. */
	source: z.string(),
	/** `attrs` in TF2's words (#1651), good ones first. */
	stats: z.array(itemStatSchema).optional(),
	tier: weaponTierSchema.optional(),
	/** How worn it is, or null for a weapon that never wears. */
	wear: weaponWearSchema.nullable(),
});
export type WeaponCopy = z.infer<typeof weaponCopySchema>;

/** One class slot of a preset that has a custom weapon picked. */
export const weaponPickSchema = z.object({
	classType: weaponClassTypeSchema,
	inventoryId: z.string(),
	slot: weaponSlotSchema,
});
export type WeaponPick = z.infer<typeof weaponPickSchema>;

/** GET /api/inventory/loadout/weapons. */
export const weaponLoadoutSchema = z.object({
	/** Every custom weapon copy the player owns, rarest first. */
	copies: z.array(weaponCopySchema),
	/** Per preset, the class slots with a custom weapon; the rest use their own TF2 weapon. */
	presets: z.array(
		z.object({
			picks: z.array(weaponPickSchema),
			preset: z.number().int(),
		})
	),
});
export type WeaponLoadout = z.infer<typeof weaponLoadoutSchema>;

/** PUT /api/inventory/loadout/:preset/weapons/:classType/:slot: a copy, or null for the player's own TF2 weapon. */
export const setWeaponBodySchema = z.object({
	inventoryId: z
		.string()
		.regex(/^[a-f\d]{24}$/i)
		.nullable(),
});

export const setWeaponResponseSchema = z.object({
	pick: weaponPickSchema.nullable(),
});
export type SetWeaponResponse = z.infer<typeof setWeaponResponseSchema>;

/** The robot a custom weapon came from, as it was when it died, or the one the site drew for it (#2929). */
export const weaponRobotSchema = z.object({
	/** Its own player attributes, not the weapon's. */
	attrs: z.array(weaponAttrSchema),
	/** Its full health. */
	health: z.number().int().min(1),
	/** Its player model ("models/bots/heavy_boss/bot_heavy_boss.mdl"). */
	model: z.string(),
	/** Its name; only on a weapon with random stats (#2929). */
	name: z.string().optional(),
	/** Its size: 1 is a normal player. */
	scale: z.number(),
});
export type WeaponRobot = z.infer<typeof weaponRobotSchema>;

/** One weapon the game server gives (GET /api/game/v1/players/:id/weapons). */
export const gameWeaponSchema = z.object({
	attrs: z.array(weaponAttrSchema),
	classType: weaponClassTypeSchema,
	defindex: z.number().int(),
	/** Durability left; 0 for a weapon that never wears. */
	durability: z.number().int().min(0),
	entityClass: z.string(),
	inventoryId: z.string(),
	/** Durability when fresh; 0 for a weapon that never wears. */
	maxDurability: z.number().int().min(0),
	quality: z.string(),
	/** Rarity of the copy, decided when it dropped (#1656). */
	rarity: z.string(),
	/** How often a kit changed its durability (#1658); the game sends it back with its wear. */
	repairs: z.number().int().min(0),
	/** The robot that dropped it (#1657), or null for a weapon kept before that was saved. */
	robot: weaponRobotSchema.nullable(),
	/** Size it is drawn at, 1 to 3 (a giant's weapon is bigger). */
	scale: z.number().min(1).max(3),
	slot: weaponSlotSchema,
	/** Where it was kept from: robot, giant or legend. */
	source: z.string(),
	/** What it brings along: base nothing, mythic the robot's attributes, exotic also its health, size and model. */
	tier: weaponTierSchema,
	title: z.string(),
});
export type GameWeapon = z.infer<typeof gameWeaponSchema>;

/**
 * Durability of one weapon a kit was used on (#1658), whatever loadout it is
 * in: the player may hold it in game, picked up, without having it equipped.
 */
export const gameWeaponWearSchema = z.object({
	durability: z.number().int().min(0),
	inventoryId: z.string(),
	repairs: z.number().int().min(1),
});
export type GameWeaponWear = z.infer<typeof gameWeaponWearSchema>;

/** Most entries of `wear` in one answer, the last changed weapons first. */
export const GAME_WEAPON_WEAR_MAX = 100;

export const gameWeaponsSchema = z.object({
	/** The player's active loadout preset. */
	preset: z.number().int(),
	/** The weapons a kit was used on. */
	wear: z.array(gameWeaponWearSchema).max(GAME_WEAPON_WEAR_MAX),
	weapons: z.array(gameWeaponSchema),
});
export type GameWeapons = z.infer<typeof gameWeaponsSchema>;
