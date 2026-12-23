// The one table of item functions the game and the site are known to handle.
// The Item Editor accepts a function only when it matches the row of the
// chosen kind (or is empty); anything else needs root's explicit
// `allowUnknownFunction`. Formats come from @hype/contracts/staff-item-kinds
// (checked against the plugins), the fixed lists from the game contract and
// the inventory services, so a new consumable or seasonal chest shows up here
// without touching this file.
import {
	ITEM_EXP_MAX,
	ITEM_FUNCTION_FORMATS,
	ITEM_FUNCTION_MAX_LENGTH,
	ITEM_GIFT_MAX_DOLLARS,
	ITEM_GROUP_TYPES,
	ITEM_KIND_BY_ID,
	ITEM_KINDS,
	type ItemKindGroup,
	type ItemKindId,
} from "@hype/contracts/staff-item-kinds";
import { CONSUMABLE_FUNCTIONS, FRAGMENT_ROLLS } from "@hype/game-contract";

import { SEASONAL_CHESTS } from "../catalog";

/** Chests `openChest` can open: the plain one and the seasonal pools. */
export const CHEST_FUNCTIONS: readonly string[] = [
	"Chest",
	...Object.keys(SEASONAL_CHESTS).sort(),
];

/** Site and game items with a handler of their own (use.ts, game store/use.ts). */
export const SPECIAL_FUNCTIONS: readonly { label: string; value: string }[] = [
	{ label: "Shelf Expander", value: "Item_BackpackExpander" },
	{ label: "Refund ($15.00 of credits)", value: "Item_Refund" },
	{ label: "Mystery bundle", value: "Item_Mystery" },
	{ label: "Titan Plus gift (31 days)", value: "Item_GiftPlus" },
	...Object.keys(FRAGMENT_ROLLS)
		.sort()
		.map((value) => ({
			label:
				value === "Chest_SupplyDrop_Fragment"
					? "Supply drop fragment"
					: "Supply chest fragment",
			value,
		})),
];

export interface ItemFunctionPattern {
	example: string;
	/** The format, or null when `values` lists every accepted function. */
	format: RegExp | null;
	kind: ItemKindId;
	label: string;
	/** Where the game or the site reads it. */
	source: string;
	values: readonly string[] | null;
}

const SOURCES: Record<ItemKindId, { example: string; source: string }> = {
	battleCall: { example: "1400", source: "titan-effects/battlecall.sp" },
	buildingTitle: { example: "E7B53B", source: "titan-hud/building-titles.sp" },
	chatDye: { example: "99CCFF", source: "titan-chat/cache.sp" },
	chest: { example: "Chest", source: "services/inventory/chests.ts" },
	consumable: {
		example: "Item_Nuke",
		source: "game-contract CONSUMABLE_FUNCTIONS",
	},
	deathCry: { example: "1395", source: "titan-effects/deathcry.sp" },
	deathRagdoll: { example: "Burning", source: "titan-cosmetics/ragdolls.sp" },
	dispenserTheme: { example: "2040,184", source: "titan-effects/dispenser.sp" },
	emote: { example: "kappa", source: "titan-effects/emote.sp" },
	expPack: { example: "Item_EXPPack1000", source: "services/inventory/use.ts" },
	giftCard: { example: "Item_Gift10", source: "services/inventory/use.ts" },
	medicCry: { example: "749", source: "titan-effects/mediccry.sp" },
	nameDye: { example: "B8383B,5885A2", source: "titan-chat/cache.sp" },
	nameTag: { example: "E7B53B", source: "titan-chat/cache.sp" },
	other: { example: "Item_Refund", source: "services/inventory/use.ts" },
	rem: { example: "2101", source: "titan-effects/rem.sp" },
	spawnMusic: {
		example: "xmas_jingle_bells,77.14",
		source: "titan-effects/spawnmusic.sp",
	},
	tauntReaction: { example: "1650", source: "titan-effects/reactions.sp" },
	title: { example: "E7B53B", source: "services/titles/grants.ts" },
	trail: {
		example: "materials/sprites/trails/rainbow.vmt",
		source: "titan-effects/trail.sp",
	},
	uberchargeReaction: { example: "1701", source: "titan-effects/reactions.sp" },
	upgradeMusic: {
		example: "tf_music_upgrade_machine,60.43",
		source: "titan-effects/upgrademusic.sp",
	},
};

function valuesOf(kind: ItemKindId): readonly string[] | null {
	switch (ITEM_KIND_BY_ID[kind].input) {
		case "consumable":
			return CONSUMABLE_FUNCTIONS;
		case "chest":
			return CHEST_FUNCTIONS;
		case "special":
			return SPECIAL_FUNCTIONS.map((special) => special.value);
		default:
			return null;
	}
}

/** One row per kind: the functions the Item Editor accepts for it. */
export const ITEM_FUNCTION_PATTERNS: readonly ItemFunctionPattern[] =
	ITEM_KINDS.map((kind) => ({
		example: SOURCES[kind.id].example,
		format: kind.functionFormat ?? ITEM_FUNCTION_FORMATS[kind.input],
		kind: kind.id,
		label: kind.label,
		source: SOURCES[kind.id].source,
		values: valuesOf(kind.id),
	}));

const PATTERN_BY_KIND = new Map(
	ITEM_FUNCTION_PATTERNS.map((pattern) => [pattern.kind, pattern])
);

/** Null when `fn` is a known function of `kind`; else why it is not. */
export function unknownFunctionReason(
	kind: ItemKindId,
	fn: string
): string | null {
	if (fn === "") {
		return null;
	}
	if (fn.length > ITEM_FUNCTION_MAX_LENGTH) {
		return "The function is too long.";
	}
	const pattern = PATTERN_BY_KIND.get(kind);
	if (!pattern) {
		return "Unknown kind.";
	}
	const label = pattern.label.toLowerCase();
	if (pattern.values) {
		return pattern.values.includes(fn)
			? null
			: `"${fn}" is not a known ${label} function.`;
	}
	const match = pattern.format?.exec(fn);
	if (!match) {
		return `"${fn}" does not have the format of a ${label} (for example ${pattern.example}).`;
	}
	if (kind === "giftCard" && Number(match[1]) > ITEM_GIFT_MAX_DOLLARS) {
		return `A gift card adds at most $${ITEM_GIFT_MAX_DOLLARS}.`;
	}
	if (kind === "expPack" && Number(match[1]) > ITEM_EXP_MAX) {
		return `An EXP pack adds at most ${ITEM_EXP_MAX} EXP.`;
	}
	return null;
}

const GIFT_OR_EXP = /^Item_(Gift|EXPPack)/i;
const CHEST = /chest/i;
const FRAGMENT = /fragment/i;
const NAME_TAG = /Name Tag/;

const currency = {
	$or: [{ function: GIFT_OR_EXP }, { function: "Item_Refund" }],
};
const chest = {
	$and: [
		{ function: CHEST },
		{ function: { $ne: "Item_StackOfChests" } },
		{ function: { $not: FRAGMENT } },
	],
};
const cosmeticType = {
	$or: [{ type: NAME_TAG }, { type: { $in: [...ITEM_GROUP_TYPES.cosmetic] } }],
};

/**
 * Mongo filter of a kind group: the same rules, in the same order, as
 * `itemKindGroupOf` (function first, then type).
 */
export function kindGroupFilter(group: ItemKindGroup): Record<string, unknown> {
	switch (group) {
		case "currency":
			return currency;
		case "chest":
			return { $and: [chest, { $nor: [currency] }] };
		case "consumable":
			return { $nor: [currency, chest], type: "Consumable" };
		case "sound":
			return {
				$nor: [currency, chest],
				type: { $in: [...ITEM_GROUP_TYPES.sound] },
			};
		case "cosmetic":
			return { $and: [cosmeticType, { $nor: [currency, chest] }] };
		default:
			return {
				$nor: [
					currency,
					chest,
					cosmeticType,
					{ type: "Consumable" },
					{ type: { $in: [...ITEM_GROUP_TYPES.sound] } },
				],
			};
	}
}
