// Loadout presets and slots (loadout.php): what can be equipped where.
// Split out of catalog.ts, which re-exports every name here.
import { ITEM_EFFECT_SLOTS, itemEffectOf } from "@hype/contracts/item-effects";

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
		label: "Dispenser Theme",
		slot: 22,
	},
	{
		category: "Taunt Reaction",
		group: "Reactions",
		label: "Taunt Reaction",
		slot: 8,
	},
	{
		category: "Ubercharge Reaction",
		group: "Reactions",
		label: "Ubercharge Reaction",
		slot: 9,
	},
	{
		category: "Charge Reaction",
		group: "Reactions",
		label: "Charge Reaction",
		slot: 23,
	},
	{ category: "Death Cry", group: "Cries", label: "Death Cry", slot: 15 },
	{ category: "Medic Cry", group: "Cries", label: "Medic Cry", slot: 7 },
	{ category: "Name Tag", group: "Name", label: "Name Tag", slot: 3 },
	// The tag after the name (@hype/contracts/name-tags): any name tag fits
	// either slot, and one item is never worn in both (loadout.ts).
	{
		category: "Name Tag",
		group: "Name",
		label: "Name Tag (after name)",
		slot: 60,
	},
	{ category: "Name Dye", group: "Name", label: "Name Dye", slot: 4 },
	{ category: "Chat Dye", group: "Name", label: "Chat Dye", slot: 5 },
	...multi(
		"Passive Name Tags",
		"Passive Name Tag",
		"Name Tag",
		[44, 45, 46, 47, 48, 49, 50, 51]
	),
	...multi(
		"Battle Calls",
		"Battle Call",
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
	"Charge Reaction",
	"Badge",
]);

/** Whether an item of `type` fits a slot of `category` (legacy `item_type LIKE %category%`). */
export const fitsSlot = (type: string, category: string): boolean =>
	type.includes(category);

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
