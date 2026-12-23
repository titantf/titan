// Staff Item Editor: the kinds of item, and how each kind is written into
// `StoreItem.function` (the string the game plugins and the site read).
// Pure data and functions, no zod: the web imports this file directly.
//
// Where the formats come from (checked against the code, 1 Dec 2026):
// - name tag, chat dye: 6 hex digits, no "#" (titan-chat/cache.sp Cache_Hex);
// - name dye: "RED,BLU", two 6 digit hex colours (titan-chat/cache.sp);
// - sounds: a file name of letters, digits, "_" and "-", at most 64
//   (titan-effects/voice.sp Voice_IsSafeName), played from
//   Titan2.1/Content/Items/<folder>/<name>.mp3;
// - dispenser theme, spawn and upgrade station music: "<sound>,<loop seconds>"
//   (titan-effects/cache.sp);
// - trail: a material path that ends in ".vmt" (titan-effects/trail.sp);
// - emote and spray: a sprite name (titan-effects/emote.sp);
// - gift card: Item_Gift<dollars>, EXP pack: Item_EXPPack<xp>
//   (services/inventory/use.ts);
// - consumables, chests and the special functions are fixed lists the server
//   builds from the game contract (services/inventory/staff-items/function-patterns.ts);
// - title, building title: 6 hex digits, no "#", like a name tag
//   (./staff-item-kind-title).

import { BUILDING_TITLE_ITEM_TYPE } from "./building-titles";
import {
	DEATH_RAGDOLL_FUNCTION_FORMAT,
	DEATH_RAGDOLL_ITEM_TYPE,
} from "./death-ragdolls";
import { TITLE_ITEM_TYPE } from "./player-titles";
import { MUSIC_ITEM_KINDS } from "./staff-item-kind-music";
import { DEATH_RAGDOLL_ITEM_KIND } from "./staff-item-kind-ragdoll";
import {
	BUILDING_TITLE_ITEM_KIND,
	TITLE_ITEM_KIND,
} from "./staff-item-kind-title";

export const ITEM_KIND_GROUPS = [
	"cosmetic",
	"sound",
	"consumable",
	"chest",
	"currency",
	"other",
] as const;
export type ItemKindGroup = (typeof ITEM_KIND_GROUPS)[number];

export const ITEM_KIND_GROUP_LABEL: Record<ItemKindGroup, string> = {
	chest: "Chests",
	consumable: "Consumables",
	cosmetic: "Cosmetics",
	currency: "Gift cards and EXP",
	other: "Other",
	sound: "Sounds",
};

export const ITEM_KIND_IDS = [
	"nameTag",
	"nameDye",
	"chatDye",
	"title",
	"buildingTitle",
	"deathRagdoll",
	"trail",
	"emote",
	"battleCall",
	"deathCry",
	"medicCry",
	"tauntReaction",
	"uberchargeReaction",
	"rem",
	"dispenserTheme",
	"spawnMusic",
	"upgradeMusic",
	"consumable",
	"chest",
	"giftCard",
	"expPack",
	"other",
] as const;
export type ItemKindId = (typeof ITEM_KIND_IDS)[number];

/** Which inputs the editor shows for a kind. */
export type ItemKindInput =
	| "color"
	| "twoColors"
	| "sound"
	| "soundSeconds"
	| "sprite"
	| "material"
	| "ragdoll"
	| "consumable"
	| "chest"
	| "giftCard"
	| "expPack"
	| "special";

export interface ItemKindDef {
	/**
	 * The function format of this kind when it differs from its input's
	 * (ITEM_FUNCTION_FORMATS): a title also takes a gradient spec (#1343).
	 */
	functionFormat?: RegExp;
	group: ItemKindGroup;
	/** One plain sentence: what the game does with the function. */
	hint: string;
	id: ItemKindId;
	input: ItemKindInput;
	label: string;
	/** Folder under Titan2.1/Content/Items for sound kinds. */
	soundDir?: number;
	/** Item types of this kind; the first is set when staff pick the kind. */
	types: readonly string[];
}

export const ITEM_KINDS: readonly ItemKindDef[] = [
	{
		group: "cosmetic",
		hint: 'The colour of the tag in chat. The tag text is the item name after "Name Tag: ".',
		id: "nameTag",
		input: "color",
		label: "Name tag",
		types: ["Name Tag", "Limited Name Tag", "Signature Name Tag"],
	},
	{
		group: "cosmetic",
		hint: "The colour of the player's name on RED and on BLU.",
		id: "nameDye",
		input: "twoColors",
		label: "Name paint",
		types: ["Name Dye"],
	},
	{
		group: "cosmetic",
		hint: "The colour of the player's chat messages.",
		id: "chatDye",
		input: "color",
		label: "Chat paint",
		types: ["Chat Dye"],
	},
	TITLE_ITEM_KIND,
	BUILDING_TITLE_ITEM_KIND,
	DEATH_RAGDOLL_ITEM_KIND,
	{
		group: "cosmetic",
		hint: "The sprite material drawn behind the player.",
		id: "trail",
		input: "material",
		label: "Trail",
		types: ["Trail"],
	},
	{
		group: "cosmetic",
		hint: "The sprite shown above the player's head, or sprayed on a wall.",
		id: "emote",
		input: "sprite",
		label: "Emote or spray",
		types: ["Emote"],
	},
	{
		group: "sound",
		hint: "Played when the player calls a battle cry.",
		id: "battleCall",
		input: "sound",
		label: "Battle cry",
		soundDir: 6,
		types: ["Battle Call"],
	},
	{
		group: "sound",
		hint: "Played when the player dies.",
		id: "deathCry",
		input: "sound",
		label: "Death cry",
		soundDir: 15,
		types: ["Death Cry"],
	},
	{
		group: "sound",
		hint: "Played when the player calls for a Medic.",
		id: "medicCry",
		input: "sound",
		label: "Medic call",
		soundDir: 7,
		types: ["Medic Cry"],
	},
	{
		group: "sound",
		hint: "Played when the player taunts.",
		id: "tauntReaction",
		input: "sound",
		label: "Taunt music",
		soundDir: 8,
		types: ["Taunt Reaction"],
	},
	{
		group: "sound",
		hint: "Played when the player's Medic uses an ubercharge.",
		id: "uberchargeReaction",
		input: "sound",
		label: "Ubercharge music",
		soundDir: 9,
		types: ["Ubercharge Reaction"],
	},
	{
		group: "sound",
		hint: "Music played at the end of a round.",
		id: "rem",
		input: "sound",
		label: "Round-end music",
		soundDir: 24,
		types: ["REM"],
	},
	...MUSIC_ITEM_KINDS,
	{
		group: "consumable",
		hint: "An effect the player triggers in the game. Only effects the plugin knows can be picked.",
		id: "consumable",
		input: "consumable",
		label: "Consumable",
		types: ["Consumable"],
	},
	{
		group: "chest",
		hint: "Opens into one random item. A plain chest drops items of its own quality.",
		id: "chest",
		input: "chest",
		label: "Chest",
		types: ["Chest"],
	},
	{
		group: "currency",
		hint: "Adds this many dollars of credits to the wallet when used.",
		id: "giftCard",
		input: "giftCard",
		label: "Gift card",
		types: ["Miscellaneous"],
	},
	{
		group: "currency",
		hint: "Adds this much EXP when used. EXP packs are priced in gems.",
		id: "expPack",
		input: "expPack",
		label: "EXP pack",
		types: ["Miscellaneous"],
	},
	{
		group: "other",
		hint: "No effect of its own, or one of the special site items.",
		id: "other",
		input: "special",
		label: "Other",
		types: ["Miscellaneous"],
	},
];

export const ITEM_KIND_BY_ID: Record<ItemKindId, ItemKindDef> =
	Object.fromEntries(ITEM_KINDS.map((kind) => [kind.id, kind])) as Record<
		ItemKindId,
		ItemKindDef
	>;

/** Most dollars a gift card made in the editor may add. */
export const ITEM_GIFT_MAX_DOLLARS = 1000;
/** Most EXP an EXP pack made in the editor may add. */
export const ITEM_EXP_MAX = 1_000_000;
export const ITEM_FUNCTION_MAX_LENGTH = 128;

const HEX = "[0-9A-Fa-f]{6}";
const SAFE_NAME = "[A-Za-z0-9_-]{1,64}";

/**
 * The format of the function string per input. `null`: the value must be one
 * of a fixed list the server knows (consumables, chests, special functions).
 */
export const ITEM_FUNCTION_FORMATS: Record<ItemKindInput, RegExp | null> = {
	chest: null,
	color: new RegExp(`^${HEX}$`),
	consumable: null,
	expPack: /^Item_EXPPack([1-9]\d{0,6})$/,
	giftCard: /^Item_Gift([1-9]\d{0,3})$/,
	material: /^(?!.*\.\.)[A-Za-z0-9_\-/.]{1,120}\.vmt$/,
	ragdoll: DEATH_RAGDOLL_FUNCTION_FORMAT,
	sound: new RegExp(`^${SAFE_NAME}$`),
	soundSeconds: new RegExp(`^(${SAFE_NAME}),(\\d{1,4}(?:\\.\\d{1,3})?)$`),
	special: null,
	sprite: new RegExp(`^${SAFE_NAME}$`),
	twoColors: new RegExp(`^(${HEX}),(${HEX})$`),
};

const GIFT_OR_EXP = /^Item_(Gift|EXPPack)/i;
const GIFT_CARD = /^Item_Gift\d+$/;
const EXP_PACK = /^Item_EXPPack\d+$/;
const CHEST = /chest/i;
const FRAGMENT = /fragment/i;
const STACK_OF_CHESTS = "Item_StackOfChests";
const REFUND = "Item_Refund";

/** `isChestFunction` of the inventory services: a chest a player can open. */
export const isChestItemFunction = (fn: string): boolean =>
	CHEST.test(fn) && fn !== STACK_OF_CHESTS && !FRAGMENT.test(fn);

/** The editor kind of an item, from its function first and its type second. */
export function itemKindOf(type: string, fn: string): ItemKindId {
	if (GIFT_CARD.test(fn)) {
		return "giftCard";
	}
	if (EXP_PACK.test(fn)) {
		return "expPack";
	}
	if (isChestItemFunction(fn)) {
		return "chest";
	}
	if (type.includes("Name Tag")) {
		return "nameTag";
	}
	const byType = ITEM_KINDS.find(
		(kind) =>
			kind.id !== "other" &&
			kind.id !== "giftCard" &&
			kind.id !== "expPack" &&
			kind.id !== "chest" &&
			kind.types.includes(type)
	);
	return byType?.id ?? "other";
}

/**
 * Whether a function of `kind` works on an item of `type`: a gift card is
 * used from a Miscellaneous item, a battle call is played from a Battle Call.
 * "Other" has no rule of its own.
 */
export function itemKindFitsType(kind: ItemKindId, type: string): boolean {
	if (kind === "other") {
		return true;
	}
	if (kind === "nameTag") {
		return type.includes("Name Tag");
	}
	if (kind === "chest") {
		return type === "Chest" || type === "Miscellaneous";
	}
	return ITEM_KIND_BY_ID[kind].types.includes(type);
}

const SOUND_TYPES: readonly string[] = [
	...ITEM_KINDS.filter((kind) => kind.group === "sound").flatMap(
		(kind) => kind.types
	),
	"Charge Reaction",
];
const COSMETIC_TYPES: readonly string[] = [
	"Name Dye",
	"Chat Dye",
	"Trail",
	"Emote",
	"Badge",
	TITLE_ITEM_TYPE,
	BUILDING_TITLE_ITEM_TYPE,
	DEATH_RAGDOLL_ITEM_TYPE,
];

/** Item types counted as sounds and as cosmetics by the list's kind filter. */
export const ITEM_GROUP_TYPES = {
	cosmetic: COSMETIC_TYPES,
	sound: SOUND_TYPES,
} as const;

/**
 * The group the Items list filters by. Function first (anything that turns
 * into credits, Titan Plus or EXP is "currency", a chest is a chest whatever
 * its type), then the item type.
 */
export function itemKindGroupOf(type: string, fn: string): ItemKindGroup {
	if (GIFT_OR_EXP.test(fn) || fn === REFUND) {
		return "currency";
	}
	if (isChestItemFunction(fn)) {
		return "chest";
	}
	if (type === "Consumable") {
		return "consumable";
	}
	if (SOUND_TYPES.includes(type)) {
		return "sound";
	}
	if (type.includes("Name Tag") || COSMETIC_TYPES.includes(type)) {
		return "cosmetic";
	}
	return "other";
}

/** The inputs of the kind picker, as the editor holds them. */
export interface ItemFunctionParts {
	/** Gift card dollars or EXP. */
	amount?: number;
	/** Name dye: BLU colour, 6 hex digits. */
	blu?: string;
	/** Name tag or chat dye colour, 6 hex digits. */
	color?: string;
	/** Sound, sprite, material, consumable, chest or special function. */
	name?: string;
	/** Name dye: RED colour, 6 hex digits. */
	red?: string;
	/** Dispenser theme, spawn and upgrade station music: length of one loop. */
	seconds?: number;
}

const LEADING_HASH = /^#/;
const hex = (value: string | undefined): string =>
	(value ?? "").trim().replace(LEADING_HASH, "").toUpperCase();

/** Write the function string of a kind from the editor's inputs. */
export function composeItemFunction(
	kind: ItemKindId,
	parts: ItemFunctionParts
): string {
	switch (ITEM_KIND_BY_ID[kind].input) {
		case "color":
			// A gradient spec ("sweep 7 RRGGBB ...") is kept as written.
			return (parts.color ?? "").includes(" ")
				? (parts.color ?? "").trim()
				: hex(parts.color);
		case "twoColors":
			// The game reads RED first, then BLU.
			return parts.red || parts.blu
				? `${hex(parts.red)},${hex(parts.blu)}`
				: "";
		case "soundSeconds": {
			const name = (parts.name ?? "").trim();
			return name ? `${name},${parts.seconds ?? 0}` : "";
		}
		case "giftCard":
			return parts.amount ? `Item_Gift${Math.trunc(parts.amount)}` : "";
		case "expPack":
			return parts.amount ? `Item_EXPPack${Math.trunc(parts.amount)}` : "";
		default:
			return (parts.name ?? "").trim();
	}
}

/** The function format the Item Editor accepts for a kind. */
export const itemFunctionFormat = (kind: ItemKindId): RegExp | null => {
	const def = ITEM_KIND_BY_ID[kind];
	return def.functionFormat ?? ITEM_FUNCTION_FORMATS[def.input];
};

/** Read a function string back into the editor's inputs (best effort). */
export function parseItemFunction(
	kind: ItemKindId,
	fn: string
): ItemFunctionParts {
	const { input } = ITEM_KIND_BY_ID[kind];
	const match = itemFunctionFormat(kind)?.exec(fn) ?? null;
	switch (input) {
		case "color":
			if (!match) {
				return { color: "" };
			}
			// A gradient spec keeps its words; a plain colour is upper case.
			return { color: fn.includes(" ") ? fn : fn.toUpperCase() };
		case "twoColors":
			return {
				blu: match?.[2]?.toUpperCase() ?? "",
				red: match?.[1]?.toUpperCase() ?? "",
			};
		case "soundSeconds":
			return match
				? { name: match[1] ?? "", seconds: Number(match[2]) }
				: { name: fn.split(",")[0] ?? "", seconds: 0 };
		case "giftCard":
		case "expPack":
			return { amount: match ? Number(match[1]) : 0 };
		default:
			return { name: fn };
	}
}

/** The file the game plays for a sound item, or null for other kinds. */
export function itemSoundPath(kind: ItemKindId, fn: string): string | null {
	const def = ITEM_KIND_BY_ID[kind];
	if (!(def.soundDir && fn)) {
		return null;
	}
	const name = def.input === "soundSeconds" ? (fn.split(",")[0] ?? "") : fn;
	return name ? `Titan2.1/Content/Items/${def.soundDir}/${name}.mp3` : null;
}
