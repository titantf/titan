// Loadout slots and presets of the items domain (§12): the slot table by
// snapshot key, and what `items.ts` checks a slot or a preset with.
import { z } from "zod";

/** Presets A–H (`Profile.gameSettings.loadoutPreset` 0–7). */
export const LOADOUT_PRESET_COUNT = 8;

export interface LoadoutSlotSpec {
	/** Substring matched against the item's `type` (legacy `LIKE %category%`). */
	readonly category: string;
	/** Legacy `store_loadout.loadoutid` / `LoadoutSlot.slot`. */
	readonly id: number;
	readonly label: string;
}

const numbered = (
	key: string,
	label: string,
	category: string,
	ids: readonly number[]
): [string, LoadoutSlotSpec][] =>
	ids.map((id, i) => [
		`${key}${i + 1}`,
		{ category, id, label: `${label} ${i + 1}` },
	]);

/** One slot whose label is its category. */
const same = (
	key: string,
	id: number,
	label: string
): [string, LoadoutSlotSpec] => [key, { category: label, id, label }];

/**
 * Slots of the text item types, equal to `ITEM_EFFECTS` of
 * @hype/contracts/item-effects (pinned by apps/server
 * services/inventory/item-effects.test.ts; this package does not depend on
 * @hype/contracts).
 */
const ITEM_EFFECT_SLOTS: [string, LoadoutSlotSpec][] = [
	same("prefixdivider", 61, "Prefix Divider"),
	same("hudtitle", 62, "Hud Title"),
	same("joinmessage", 63, "Join Message"),
	same("jointeammessage", 64, "Join Team Message"),
	same("leavemessage", 65, "Leave Message"),
	same("deathcard", 66, "Death Card"),
	same("spectatortag", 67, "Spectator Tag"),
	["deadtag", { category: "Dead Tag", id: 68, label: "*DEAD* Tag" }],
	...numbered(
		"chatbubble",
		"Chat Bubble",
		"Chat Bubble",
		[69, 70, 71, 72, 73, 74, 75, 76]
	),
	same("gravestone", 80, "Gravestone Message"),
];

/**
 * Every loadout slot by its snapshot key (`loadout.slots.<key>.*`), in the
 * legacy menu order (`titan/item/loadout/menu.sp`). Ids are the legacy
 * `loadoutid`s (`titan/item/variable.sp` enum `Loadout`).
 */
export const LOADOUT_SLOTS: Readonly<Record<string, LoadoutSlotSpec>> =
	Object.fromEntries([
		same("badge", 10, "Badge"),
		["nametag", { category: "Name Tag", id: 3, label: "Name Tag" }],
		// After the name (titan-chat prints `nametag` before it). Any name tag
		// fits either slot; the same item is never worn in both.
		[
			"nametagpost",
			{ category: "Name Tag", id: 60, label: "Name Tag (after name)" },
		],
		["namedye", { category: "Name Dye", id: 4, label: "Name Paint" }],
		["chatdye", { category: "Chat Dye", id: 5, label: "Chat Paint" }],
		["trail", { category: "Trail", id: 16, label: "Trail" }],
		["taunt", { category: "Taunt Reaction", id: 8, label: "Taunt Music" }],
		[
			"ubercharge",
			{ category: "Ubercharge Reaction", id: 9, label: "Ubercharge Music" },
		],
		same("charge", 23, "Charge Reaction"),
		["mediccry", { category: "Medic Cry", id: 7, label: "Medic Call" }],
		["deathcry", { category: "Death Cry", id: 15, label: "Death Cry" }],
		[
			"dispenser",
			{ category: "Dispenser Theme", id: 22, label: "Dispenser Music" },
		],
		["spawnmusic", { category: "Spawn Music", id: 78, label: "Spawn Music" }],
		same("upgrademusic", 81, "Upgrade Station Music"),
		// How a body looks (#1485, @hype/contracts/death-ragdolls): the owner's
		// own, and those of the players they kill. One item fits both.
		[
			"ragdoll",
			{ category: "Death Ragdoll", id: 82, label: "Death Ragdoll (you)" },
		],
		[
			"killragdoll",
			{ category: "Death Ragdoll", id: 83, label: "Death Ragdoll (kills)" },
		],
		...numbered(
			"battlecall",
			"Battle Cry",
			"Battle Call",
			[6, 11, 12, 13, 14, 34, 35, 36]
		),
		...numbered("rem", "REM", "REM", [24, 37, 38, 39, 40, 41, 42, 43]),
		...numbered("emote", "Emote", "Emote", [2, 18, 19, 20, 21, 31, 32, 33]),
		...numbered(
			"consumable",
			"Consumable",
			"Consumable",
			[1, 17, 25, 26, 27, 28, 29, 30]
		),
		...numbered("spray", "Spray", "Emote", [52, 53, 54, 55, 56, 57, 58, 59]),
		...numbered(
			"passivenametag",
			"Passive Name Tag",
			"Name Tag",
			[44, 45, 46, 47, 48, 49, 50, 51]
		),
		// Text item types (@hype/contracts/item-effects, slots 61-68). The
		// `function` of these slots is the effective `#RRGGBB|text`: the item's
		// own text or its owner's checked text, "" when nothing may show.
		...ITEM_EFFECT_SLOTS,
		// The title (#945, @hype/contracts/player-titles TITLE_SLOT_*): only
		// "Player Title" items fit, never random. Empty = no title anywhere;
		// `profile.title` carries what the chat tag and the HUD show.
		["title", { category: "Player Title", id: 77, label: "Title" }],
		// The title above the owner's Engineer buildings (#1346,
		// @hype/contracts/building-titles BUILDING_TITLE_SLOT_*), titan-hud.
		same("buildingtitle", 79, "Building Title"),
	]);

export const LOADOUT_SLOT_KEYS = Object.keys(LOADOUT_SLOTS);

export const LoadoutSlotKey = z
	.string()
	.refine((k) => Object.hasOwn(LOADOUT_SLOTS, k), "Unknown loadout slot");

export const LoadoutPreset = z
	.number()
	.int()
	.min(0)
	.max(LOADOUT_PRESET_COUNT - 1);

/** Snapshot key of a legacy slot id (`null` when unknown). */
export function loadoutSlotKeyOf(id: number): string | null {
	for (const [key, spec] of Object.entries(LOADOUT_SLOTS)) {
		if (spec.id === id) {
			return key;
		}
	}
	return null;
}
