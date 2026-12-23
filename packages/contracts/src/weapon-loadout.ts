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

import { weaponWearSchema } from "./weapon-wear";

/** TF2's classes as TFClassType numbers, in the loadout screen's order. */
export const WEAPON_CLASSES = [
	{ classType: 1, id: "scout", name: "Scout" },
	{ classType: 3, id: "soldier", name: "Soldier" },
	{ classType: 7, id: "pyro", name: "Pyro" },
	{ classType: 4, id: "demoman", name: "Demoman" },
	{ classType: 6, id: "heavy", name: "Heavy" },
	{ classType: 9, id: "engineer", name: "Engineer" },
	{ classType: 5, id: "medic", name: "Medic" },
	{ classType: 2, id: "sniper", name: "Sniper" },
	{ classType: 8, id: "spy", name: "Spy" },
] as const;
export type WeaponClass = (typeof WEAPON_CLASSES)[number];
export type WeaponClassId = WeaponClass["id"];

/** The weapon slots a custom weapon replaces: TF2's slot numbers. */
export const LOADOUT_WEAPON_SLOTS = [
	{ label: "Primary", slot: 0 },
	{ label: "Secondary", slot: 1 },
	{ label: "Melee", slot: 2 },
] as const;

export const weaponClassOf = (classType: number): WeaponClass | undefined =>
	WEAPON_CLASSES.find((c) => c.classType === classType);

export const weaponSlotLabel = (slot: number): string =>
	LOADOUT_WEAPON_SLOTS.find((s) => s.slot === slot)?.label ?? "Weapon";

/** First loadout slot id of a weapon pick (the other loadout slots stay below 100). */
export const WEAPON_SLOT_BASE = 100;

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
	attrs: z.array(weaponAttrSchema),
	classType: weaponClassTypeSchema,
	defindex: z.number().int(),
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
	/** Size it is drawn at, 1 to 3 (a giant's weapon is bigger). */
	scale: z.number().min(1).max(3),
	slot: weaponSlotSchema,
	/** Where it was kept from: robot, giant or legend. */
	source: z.string(),
	title: z.string(),
});
export type GameWeapon = z.infer<typeof gameWeaponSchema>;

export const gameWeaponsSchema = z.object({
	/** The player's active loadout preset. */
	preset: z.number().int(),
	weapons: z.array(gameWeaponSchema),
});
export type GameWeapons = z.infer<typeof gameWeaponsSchema>;

/* ------------------------------ attribute text ----------------------------- */

type AttrKind =
	/** Multiplier: 1.25 is "+25% <label>". */
	| { kind: "percent"; label: string }
	/** Multiplier of a time: 0.8 is "20% <faster>". */
	| { faster: string; kind: "time"; slower: string }
	/** Added amount: 15 is "+15 <label>". */
	| { kind: "add"; label: string }
	/** On when not 0. */
	| { kind: "flag"; label: string };

/** The attributes kept MvM weapons carry most, by TF2 attribute index. */
const ATTRS: Record<number, AttrKind> = {
	1: { kind: "percent", label: "damage" },
	2: { kind: "percent", label: "damage" },
	3: { kind: "percent", label: "clip size" },
	4: { kind: "percent", label: "clip size" },
	5: { faster: "faster firing", kind: "time", slower: "slower firing" },
	6: { faster: "faster firing", kind: "time", slower: "slower firing" },
	8: { kind: "percent", label: "heal rate" },
	10: { kind: "percent", label: "ÜberCharge rate" },
	16: { kind: "add", label: "health on hit" },
	26: { kind: "add", label: "max health" },
	37: { kind: "percent", label: "max primary ammo" },
	45: { kind: "percent", label: "bullets per shot" },
	54: { kind: "percent", label: "move speed" },
	57: { kind: "add", label: "health regenerated per second" },
	76: { kind: "percent", label: "max primary ammo" },
	96: { faster: "faster reload", kind: "time", slower: "slower reload" },
	97: { faster: "faster reload", kind: "time", slower: "slower reload" },
	99: { kind: "percent", label: "blast radius" },
	103: { kind: "percent", label: "projectile speed" },
	107: { kind: "percent", label: "move speed" },
	178: {
		faster: "faster weapon switch",
		kind: "time",
		slower: "slower weapon switch",
	},
	266: { kind: "flag", label: "Projectiles penetrate enemies" },
};

export interface WeaponAttrLine {
	/** True when it helps the holder (TF2 shows those blue, the rest red). */
	good: boolean;
	text: string;
}

const pct = (n: number) => Math.round(Math.abs(n) * 100);

/** One attribute as TF2 describes it, or null for one this list does not know. */
export function weaponAttrLine(attr: WeaponAttr): WeaponAttrLine | null {
	const known = ATTRS[attr.id];
	if (!known) {
		return null;
	}
	const v = attr.value;
	switch (known.kind) {
		case "percent": {
			const p = pct(v - 1);
			if (p === 0) {
				return null;
			}
			return {
				good: v > 1,
				text: `${v > 1 ? "+" : "-"}${p}% ${known.label}`,
			};
		}
		case "time": {
			const p = pct(v - 1);
			if (p === 0) {
				return null;
			}
			return v < 1
				? { good: true, text: `${p}% ${known.faster}` }
				: { good: false, text: `${p}% ${known.slower}` };
		}
		case "add": {
			const n = Math.round(v);
			if (n === 0) {
				return null;
			}
			return {
				good: n > 0,
				text: `${n > 0 ? "+" : ""}${n} ${known.label}`,
			};
		}
		case "flag":
			return v === 0 ? null : { good: true, text: known.label };
		default:
			return null;
	}
}

/** The attributes a screen shows, and how many others the weapon has. */
export function weaponAttrLines(attrs: readonly WeaponAttr[]): {
	lines: WeaponAttrLine[];
	more: number;
} {
	const lines: WeaponAttrLine[] = [];
	let more = 0;
	for (const attr of attrs) {
		const line = weaponAttrLine(attr);
		if (line) {
			lines.push(line);
		} else if (!ATTRS[attr.id]) {
			more += 1;
		}
	}
	return { lines, more };
}
