// Domain contract: items, weapons kept from MvM robots, giants and Legends
// (#894, #1348; owned by the items domain, ARCHITECTURE.md §15.2).
//
// A player who picks up a weapon a robot, giant robot or Legend dropped
// (titan-robotweapons, titan-legends: TF2's dropped weapon, taken with the
// pickup key) keeps it. The plugin sends `items.weapon.keep` with the weapon
// exactly as it dropped: its TF2 item definition, the class and weapon slot it
// belongs to, its entity class and every item attribute with its value. The
// server adds a real inventory copy:
// - the catalog definition is one StoreItem per kept weapon name ("Giant
//   Heavy's Minigun"), type `KEPT_WEAPON_ITEM_TYPE`, found by `weaponKey`;
// - the weapon itself is per-copy data on the inventory row (`weapon`, shaped
//   as `KeptWeapon` below), carried with the copy like the serial, so two
//   copies of one name keep their own exact stats.
// The loadout (#1349) offers these copies per class and weapon slot; the game
// server builds the weapon from `weapon` (defindex, entityClass, attrs).
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { defineEvent } from "../registry";

/** Where a kept weapon came from. */
export const KEPT_WEAPON_SOURCES = ["robot", "giant", "legend"] as const;
export type KeptWeaponSource = (typeof KEPT_WEAPON_SOURCES)[number];

/** StoreItem `type` of every kept weapon definition. */
export const KEPT_WEAPON_ITEM_TYPE = "Custom Weapon";

/** Most item attributes one kept weapon carries. */
export const KEPT_WEAPON_ATTRS_MAX = 32;

/** Longest weapon name ("Giant Deflector Heavy's Minigun", a Legend's title). */
export const KEPT_WEAPON_TITLE_MAX = 96;

/** A weapon entity a player holds: `tf_weapon_*` (translated for the class) or the all-class `saxxy`. */
export const KEPT_WEAPON_CLASSNAME_RE = /^(tf_weapon_[a-z0-9_]{1,48}|saxxy)$/;

/** One item attribute: its TF2 attribute definition index and value. */
export const KeptWeaponAttr = z.object({
	id: z.number().int().min(1).max(65_535),
	value: z.number().min(-1_000_000).max(1_000_000),
});
export type KeptWeaponAttr = z.infer<typeof KeptWeaponAttr>;

/**
 * A kept weapon, exactly as it dropped. Also the per-copy `weapon` of its
 * inventory row (packages/db items model).
 */
export const KeptWeapon = z.object({
	/** Every item attribute of the dropped weapon, with its exact value (stock schema attributes come with `defindex`). */
	attrs: z.array(KeptWeaponAttr).max(KEPT_WEAPON_ATTRS_MAX),
	/** TF2 class (TFClassType): 1 Scout, 2 Sniper, 3 Soldier, 4 Demoman, 5 Medic, 6 Heavy, 7 Pyro, 8 Spy, 9 Engineer. */
	classType: z.number().int().min(1).max(9),
	/** TF2 item definition index. */
	defindex: z.number().int().min(0).max(65_535),
	/** Weapon entity class for `classType` ("tf_weapon_minigun"). */
	entityClass: z.string().regex(KEPT_WEAPON_CLASSNAME_RE),
	/** Weapon slot it replaces: 0 primary, 1 secondary, 2 melee. */
	slot: z.number().int().min(0).max(2),
	source: z.enum(KEPT_WEAPON_SOURCES),
	/** Plain-text name, no colour codes ("Giant Heavy's Minigun", "Legend II · The Larper's Rocket Launcher"). */
	title: z.string().min(1).max(KEPT_WEAPON_TITLE_MAX),
});
export type KeptWeapon = z.infer<typeof KeptWeapon>;

export const itemsWeaponKeep = defineEvent({
	class: "value",
	description:
		"A player picked up a weapon an MvM robot, giant robot or Legend dropped (titan-robotweapons, titan-legends): add it to their Titan inventory as a real copy. The definition is the StoreItem of `weaponKey` `<source>:<defindex>:<title>` (type `Custom Weapon`, created on first keep); the copy carries the weapon as dropped (`KeptWeapon`) as its per-copy `weapon`, and the found-items inbox shows it once. Returns the new inventory row and the name and rarity for the chat line.",
	domain: "items",
	emitters: ["titan-robotweapons", "titan-legends"],
	limits: { perPlayerPerMinute: 6 },
	payload: KeptWeapon.strict(),
	result: z.object({
		inventoryId: z.string(),
		name: z.string(),
		/** Rarity (`ITEM_RARITY_ORDER`). */
		quality: z.string(),
	}),
	type: "items.weapon.keep",
});
