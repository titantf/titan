// Loadout presets and slots (loadout.php): what can be equipped where.
// Split out of catalog.ts, which re-exports every name here.
import {
	BUILDING_TITLE_ITEM_TYPE,
	BUILDING_TITLE_SLOT_ID,
} from "@hype/contracts/building-titles";
import {
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_SLOT_ID,
	DEATH_RAGDOLL_SLOT_LABEL,
	KILL_RAGDOLL_SLOT_ID,
	KILL_RAGDOLL_SLOT_LABEL,
} from "@hype/contracts/death-ragdolls";
import { ITEM_EFFECT_SLOTS, itemEffectOf } from "@hype/contracts/item-effects";
import {
	TITLE_ITEM_TYPE,
	TITLE_SLOT_ID,
	TITLE_SLOT_KEY,
} from "@hype/contracts/player-titles";

export const LOADOUT_PRESETS = 8; // A-H → 0-7
export const presetLetter = (preset: number): string =>
	String.fromCharCode(65 + preset);

export interface LoadoutSlotDef {
	/** Substring matched against item_type for the picker (legacy `LIKE %category%`). */
	category: string;
	group: string;
	label: string;
	slot: number;
}

const multi = (
	group: string,
	label: string,
	category: string,
	slots: number[]
): LoadoutSlotDef[] =>
	slots.map((slot, i) => ({
		category,
		group,
		label: `${label} ${i + 1}`,
		slot,
	}));

/**
 * The title slot (#945): the one title a player shows (chat tag, level HUD,
 * the chip next to their name on the site). Only "Player Title" items fit
 * it (`fitsSlot`); it is never random, and an empty slot shows no title.
 */
export const TITLE_SLOT_DEF: LoadoutSlotDef & { key: string } = {
	category: TITLE_ITEM_TYPE,
	group: "Name",
	key: TITLE_SLOT_KEY,
	label: "Title",
	slot: TITLE_SLOT_ID,
};

/** Every loadout slot (loadout.php), in display order. */
export const LOADOUT_SLOTS: LoadoutSlotDef[] = [
	...multi(
		"Consumables",
		"Consumable",
		"Consumable",
		[1, 17, 25, 26, 27, 28, 29, 30]
	),
	{ category: "Badge", group: "Cosmetics", label: "Badge", slot: 10 },
	{ category: "Trail", group: "Cosmetics", label: "Trail", slot: 16 },
	{
		category: "Dispenser Theme",
		group: "Cosmetics",
		label: "Dispenser Music",
		slot: 22,
	},
	{
		category: "Spawn Music",
		group: "Cosmetics",
		label: "Spawn Music",
		slot: 78,
	},
	{
		category: "Upgrade Station Music",
		group: "Cosmetics",
		label: "Upgrade Station Music",
		slot: 81,
	},
	// How a body looks (#1485): the owner's own, and of the players they kill.
	{
		category: DEATH_RAGDOLL_ITEM_TYPE,
		group: "Cosmetics",
		label: DEATH_RAGDOLL_SLOT_LABEL,
		slot: DEATH_RAGDOLL_SLOT_ID,
	},
	{
		category: DEATH_RAGDOLL_ITEM_TYPE,
		group: "Cosmetics",
		label: KILL_RAGDOLL_SLOT_LABEL,
		slot: KILL_RAGDOLL_SLOT_ID,
	},
	{
		category: "Taunt Reaction",
		group: "Reactions",
		label: "Taunt Music",
		slot: 8,
	},
	{
		category: "Ubercharge Reaction",
		group: "Reactions",
		label: "Ubercharge Music",
		slot: 9,
	},
	{
		category: "Charge Reaction",
		group: "Reactions",
		label: "Charge Reaction",
		slot: 23,
	},
	{ category: "Death Cry", group: "Cries", label: "Death Cry", slot: 15 },
	{ category: "Medic Cry", group: "Cries", label: "Medic Call", slot: 7 },
	{ category: "Name Tag", group: "Name", label: "Name Tag", slot: 3 },
	// The tag after the name (@hype/contracts/name-tags): any name tag fits
	// either slot, and one item is never worn in both (loadout.ts).
	{
		category: "Name Tag",
		group: "Name",
		label: "Name Tag (after name)",
		slot: 60,
	},
	{ category: "Name Dye", group: "Name", label: "Name Paint", slot: 4 },
	{
		category: TITLE_SLOT_DEF.category,
		group: TITLE_SLOT_DEF.group,
		label: TITLE_SLOT_DEF.label,
		slot: TITLE_SLOT_DEF.slot,
	},
	// The title above the owner's Engineer buildings (#1346).
	{
		category: BUILDING_TITLE_ITEM_TYPE,
		group: "Cosmetics",
		label: "Building Title",
		slot: BUILDING_TITLE_SLOT_ID,
	},
	{ category: "Chat Dye", group: "Name", label: "Chat Paint", slot: 5 },
	...multi(
		"Passive Name Tags",
		"Passive Name Tag",
		"Name Tag",
		[44, 45, 46, 47, 48, 49, 50, 51]
	),
	...multi(
		"Battle Cries",
		"Battle Cry",
		"Battle Call",
		[6, 11, 12, 13, 14, 34, 35, 36]
	),
	...multi("REMs", "REM", "REM", [24, 37, 38, 39, 40, 41, 42, 43]),
	...multi("Emotes", "Emote", "Emote", [2, 18, 19, 20, 21, 31, 32, 33]),
	...multi("Sprays", "Spray", "Emote", [52, 53, 54, 55, 56, 57, 58, 59]),
	// Text item types (@hype/contracts/item-effects), one slot each.
	...ITEM_EFFECT_SLOTS.map((s) => ({
		category: s.spec.type,
		group: s.spec.group,
		label: s.label,
		slot: s.slot,
	})),
];

/** Whether a slot may be set to "Random Item": every slot but the title. */
export const canRandomizeSlot = (slot: number): boolean =>
	slot !== TITLE_SLOT_ID;

export const LOADOUT_SLOT_BY_ID = new Map(
	LOADOUT_SLOTS.map((s) => [s.slot, s])
);

/** Item types that can be equipped (load_inventory_item.php "Equip" button). */
const EQUIPPABLE_TYPES = new Set([
	"Consumable",
	"Trail",
	"Name Dye",
	"Chat Dye",
	"Emote",
	"Battle Call",
	"Medic Cry",
	"Taunt Reaction",
	"Ubercharge Reaction",
	"Death Cry",
	"REM",
	"Dispenser Theme",
	"Spawn Music",
	"Upgrade Station Music",
	"Charge Reaction",
	"Badge",
	TITLE_ITEM_TYPE,
	BUILDING_TITLE_ITEM_TYPE,
	DEATH_RAGDOLL_ITEM_TYPE,
]);

/**
 * Whether an item of `type` fits a slot of `category` (legacy `item_type LIKE
 * %category%`). The title slot takes "Player Title" only, never a "Hud Title".
 */
export const fitsSlot = (type: string, category: string): boolean =>
	category === TITLE_ITEM_TYPE
		? type === TITLE_ITEM_TYPE
		: type.includes(category);

export const isEquippableType = (type: string): boolean =>
	EQUIPPABLE_TYPES.has(type) ||
	type.includes("Name Tag") ||
	itemEffectOf(type) !== null;

/** Slots an item of `type` may be equipped into. */
export const slotsForType = (type: string): LoadoutSlotDef[] =>
	isEquippableType(type)
		? LOADOUT_SLOTS.filter((s) => fitsSlot(type, s.category))
		: [];

/** Item types with an in-game `/preview <id>` (load_inventory_item.php). */
const PREVIEW_TYPES = new Set([
	"Name Dye",
	"Chat Dye",
	"Battle Call",
	"Medic Cry",
	"Ubercharge Reaction",
	"Death Cry",
	"REM",
	"Dispenser Theme",
	"Charge Reaction",
]);
export const isPreviewableType = (type: string): boolean =>
	PREVIEW_TYPES.has(type) || type.includes("Name Tag");
