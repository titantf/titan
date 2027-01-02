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
//   Heavy's Minigun") and rarity, type `KEPT_WEAPON_ITEM_TYPE`, found by
//   `weaponKey`;
// - the weapon itself is per-copy data on the inventory row (`weapon`, shaped
//   as `KeptWeapon` below), carried with the copy like the serial, so two
//   copies of one name keep their own exact stats.
// The loadout (#1349) offers these copies per class and weapon slot; the game
// server builds the weapon from `weapon` (defindex, entityClass, attrs).
//
// A robot's or giant's weapon wears down in use (#1599). The plugin counts it
// and saves it with `items.weapon.wear`, one report per copy at wave end, drop,
// death, class change and leaving. Reports may come late, twice or in any
// order: a copy's durability only goes down, so the lowest one stands. Only a
// report with `broken` and durability 0 breaks the copy: it stays in the
// inventory as Broken for good, and nothing can be done with it.
//
// A weapon can also come from the site itself (#1838): found while playing in
// any mode, or unboxed from a chest. The server rolls its stats once and saves
// it as the same `KeptWeapon`, with `source` `find` or `chest` and how good
// each stat was rolled in `rolls`. The plugin only reports active play with
// `items.weapon.find`; it never sends a stat, a chance or a name.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { ObjectIdString } from "../common";
import { defineEvent } from "../registry";
import { ITEM_RARITY_ORDER } from "./items";

/** What drops a weapon in Mann vs. Machine: the sources `items.weapon.keep` takes. */
export const DROPPED_WEAPON_SOURCES = ["robot", "giant", "legend"] as const;

/** Where a kept weapon came from; `find` and `chest` are rolled by the site (#1838). */
export const KEPT_WEAPON_SOURCES = [
	...DROPPED_WEAPON_SOURCES,
	"find",
	"chest",
] as const;
export type KeptWeaponSource = (typeof KEPT_WEAPON_SOURCES)[number];

/**
 * What a weapon brings along besides its own stats, rolled once when it drops
 * (#1656, #1657): base nothing, mythic the robot's attributes, exotic also the
 * robot's health, size and model.
 */
export const KEPT_WEAPON_TIERS = ["base", "mythic", "exotic"] as const;
export type KeptWeaponTier = (typeof KEPT_WEAPON_TIERS)[number];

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
 * The robot, giant or Legend that dropped the weapon, as it was when it died
 * (#1656). Sent for every tier; the tier decides what the holder gets from it.
 * A Mythic or Exotic weapon with random stats has one the site drew (#2929).
 */
export const KeptWeaponRobot = z.object({
	/** Its own player attributes (the mission's and its template's), not the weapon's. */
	attrs: z.array(KeptWeaponAttr).max(KEPT_WEAPON_ATTRS_MAX),
	/** Its full health. */
	health: z.number().int().min(1).max(10_000_000),
	/** Its player model ("models/bots/heavy_boss/bot_heavy_boss.mdl"). */
	model: z.string().min(1).max(160),
	/** Its name ("Giant Soldier"); only when the site drew it. */
	name: z.string().min(1).max(KEPT_WEAPON_TITLE_MAX).optional(),
	/** Its size: 1 is a normal player, most giants are 1.75. */
	scale: z.number().min(0.1).max(10),
});
export type KeptWeaponRobot = z.infer<typeof KeptWeaponRobot>;

/**
 * Where a weapon dropped (#1652), noted at the moment it drops: "Taken from a
 * Giant Soldier on Coal Town, mission Crash Course, wave 4". Raw file names;
 * the website shows the readable ones. The site adds the server itself.
 */
export const KeptWeaponFrom = z.object({
	/** Name of the robot or Legend that carried it ("Giant Soldier"). */
	carrier: z.string().min(1).max(KEPT_WEAPON_TITLE_MAX).optional(),
	/** Map file name ("mvm_coaltown"). */
	map: z.string().min(1).max(128),
	/** Mission file name without folder and `.pop` ("mvm_coaltown_advanced"). */
	mission: z.string().min(1).max(128).optional(),
	/** Wave it dropped in, from 1. */
	wave: z.number().int().min(1).max(999).optional(),
});
export type KeptWeaponFrom = z.infer<typeof KeptWeaponFrom>;

/**
 * One stat the site rolled (#1838), with the range it was rolled in on that
 * day, so a later change of a range never changes what a weapon shows. For the
 * website only: the game server never gets it.
 */
export const KeptWeaponRoll = z.object({
	/** The best value it could have had. */
	best: z.number(),
	/** It helps the player who holds the weapon. */
	good: z.boolean(),
	/** TF2 attribute definition index; its value is in `attrs`. */
	id: z.number().int().min(1).max(65_535),
	/** Where the value is between `worst` (0) and `best` (1). */
	quality: z.number().min(0).max(1),
	/** The rare special effect of an Exotic. */
	special: z.boolean().optional(),
	/** The worst value it could have had. */
	worst: z.number(),
});
export type KeptWeaponRoll = z.infer<typeof KeptWeaponRoll>;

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
	/** Durability left when it was kept (#1599); absent (older plugins): full. Ignored for a Legend's weapon, which never wears. */
	durability: z.number().int().min(0).optional(),
	/** Weapon entity class for `classType` ("tf_weapon_minigun"). */
	entityClass: z.string().regex(KEPT_WEAPON_CLASSNAME_RE),
	/** Where it dropped; absent: kept before #1652. */
	from: KeptWeaponFrom.optional(),
	/** Durability of the weapon when fresh (#1599); absent: its source's (@hype/contracts/weapon-wear). */
	maxDurability: z.number().int().min(0).optional(),
	/** Rarity decided when it dropped (#1656); absent (older plugins): worked out from its tier and stats. */
	rarity: z.enum(ITEM_RARITY_ORDER).optional(),
	/** The robot that dropped it; absent: kept before #1656. */
	robot: KeptWeaponRobot.optional(),
	/** The stats the site rolled (#1838); absent on a weapon that dropped in a mission. */
	rolls: z.array(KeptWeaponRoll).max(KEPT_WEAPON_ATTRS_MAX).optional(),
	/** Size it is drawn at, 1 to 3: a giant's weapon is bigger (#1599); absent: 1. */
	scale: z.number().min(1).max(3).optional(),
	/** Weapon slot it replaces: 0 primary, 1 secondary, 2 melee. */
	slot: z.number().int().min(0).max(2),
	source: z.enum(KEPT_WEAPON_SOURCES),
	/** Rolled once when it dropped (#1656); absent: base. */
	tier: z.enum(KEPT_WEAPON_TIERS).optional(),
	/** Plain-text name, no colour codes ("Giant Heavy's Minigun", "Legend II · The Larper's Rocket Launcher"). */
	title: z.string().min(1).max(KEPT_WEAPON_TITLE_MAX),
});
export type KeptWeapon = z.infer<typeof KeptWeapon>;

export const itemsWeaponKeep = defineEvent({
	class: "value",
	description:
		"A player picked up a weapon an MvM robot, giant robot or Legend dropped (titan-robotweapons, titan-legends): add it to their Titan inventory as a real copy. The definition is the StoreItem of `weaponKey` `<source>:<defindex>:<title>:<rarity>` (type `Custom Weapon`, created on first keep); the copy carries the weapon as dropped (`KeptWeapon`) as its per-copy `weapon`, and the found-items inbox shows it once. Returns the new inventory row and the name and rarity for the chat line.",
	domain: "items",
	emitters: ["titan-robotweapons", "titan-legends"],
	// Refused is final for a picked-up weapon, so more than anybody can pick up (#3690).
	limits: { perPlayerPerMinute: 30 },
	payload: KeptWeapon.omit({ rolls: true })
		.extend({ source: z.enum(DROPPED_WEAPON_SOURCES) })
		.strict(),
	result: z.object({
		inventoryId: z.string(),
		name: z.string(),
		/** Rarity (`ITEM_RARITY_ORDER`). */
		quality: z.string(),
	}),
	type: "items.weapon.keep",
});

/** What came of a block of active play (#1838). */
export const WEAPON_FIND_OUTCOMES = [
	"found",
	"nothing",
	"cap",
	"off",
	"early",
] as const;
export type WeaponFindOutcome = (typeof WEAPON_FIND_OUTCOMES)[number];

/** Most stats the chat line of a find names. */
export const WEAPON_FIND_STATS_MAX = 6;

export const itemsWeaponFind = defineEvent({
	class: "value",
	description:
		"A player finished a block of active play in any mode (#1838): the server rolls for a weapon with random stats. The chance, the daily cap, the length of a block and every stat are the site's; the plugin only counts active seconds. A find is saved at once as a normal kept weapon (`KeptWeapon`, source `find`), in the inventory, the found-items inbox and the drops feed. Sending the same event again answers with the same find.",
	domain: "items",
	emitters: ["titan-robotweapons"],
	limits: { perPlayerPerMinute: 2 },
	payload: z
		.object({
			/** The player's TF2 class now (TFClassType 1 to 9); 0: none yet. */
			classType: z.number().int().min(0).max(9),
			/** Game mode of the server ("mvm", "vsh"). */
			gamemode: z.string().max(64),
			/** Map file name. */
			map: z.string().min(1).max(128),
			/** Active seconds played since the last block. */
			seconds: z.number().int().min(0).max(86_400),
		})
		.strict(),
	result: z.object({
		/** The weapon's TF2 class; 0 without a find. */
		classType: z.number().int().min(0).max(9),
		/** The new inventory row; empty without a find. */
		inventoryId: z.string(),
		/** Finds left today. */
		left: z.number().int().min(0),
		/** Rolled name ("Rapid Rocket Launcher of Embers"). */
		name: z.string(),
		/** `early`: sooner than a block, nothing used up. `off`: no finds here now. */
		outcome: z.enum(WEAPON_FIND_OUTCOMES),
		/** Rarity (`ITEM_RARITY_ORDER`); empty without a find. */
		quality: z.string(),
		/** The robot that comes with a Mythic or Exotic weapon ("Giant Soldier", #2929). */
		robot: z.string().optional(),
		/** The weapon's slot. */
		slot: z.number().int().min(0).max(2),
		/** The rolled stats as the website words them. */
		stats: z
			.array(z.object({ good: z.boolean(), text: z.string() }))
			.max(WEAPON_FIND_STATS_MAX),
		tier: z.enum(KEPT_WEAPON_TIERS),
		/** Active seconds to play before the next ask. */
		waitSeconds: z.number().int().min(0),
	}),
	type: "items.weapon.find",
});

export const itemsWeaponLend = defineEvent({
	class: "value",
	description:
		"A kept weapon its owner dropped is out on this server (#7016): on the ground, or in the hands of a teammate who borrows it. `lent` true starts or renews a lease of 10 minutes; while it runs the copy stays the owner's and cannot be sold, traded, gifted, used up or deleted (`409 ITEM_LENT`). `lent` false ends it: the weapon is back with its owner. A server that stops tells nothing more, and the lease runs out. A copy the player no longer has is answered with `lent` false, nothing changed.",
	domain: "items",
	emitters: ["titan-robotweapons"],
	limits: { perPlayerPerMinute: 60 },
	payload: z
		.object({
			inventoryId: ObjectIdString,
			/** True while the weapon is out of its owner's hands, false once it is back. */
			lent: z.boolean(),
		})
		.strict(),
	result: z.object({
		/** True when the copy is held for its owner until the lease ends. */
		lent: z.boolean(),
	}),
	type: "items.weapon.lend",
});

export const itemsWeaponWear = defineEvent({
	class: "value",
	description:
		"The wear of a kept robot or giant weapon (#1599), one report per copy at wave end, drop, death, class change and leaving. A report never raises the copy's durability: a repeated, late or higher one changes nothing and answers with the current number. Neither does one whose `repairs` is not the copy's (#1658): it is from before a kit was used on it, also when it says `broken`. `broken` is valid only with durability 0 and marks the copy as Broken, once: it stays in the inventory for good, out of the loadout, and nothing can be done with it; durability 0 without it is stored as 1. A copy the player no longer has is answered with durability 0, nothing changed.",
	domain: "items",
	emitters: ["titan-robotweapons"],
	limits: { perPlayerPerMinute: 60 },
	payload: z
		.object({
			/** The weapon broke in the player's hands: the copy is Broken for good. */
			broken: z.boolean(),
			/** Durability left. */
			durability: z.number().int().min(0),
			inventoryId: ObjectIdString,
			/** The copy's repair number as the server last sent it; left out is 0. */
			repairs: z.number().int().min(0).optional(),
		})
		.strict()
		.refine((p) => !p.broken || p.durability === 0, {
			message: "`broken` needs durability 0",
		}),
	result: z.object({
		/** True for the report that broke the copy. */
		broken: z.boolean(),
		/** Durability of the copy after this report; 0 once it is gone. */
		durability: z.number().int().min(0),
	}),
	type: "items.weapon.wear",
});
