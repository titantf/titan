// Domain contract: items — owned by the items domain (ARCHITECTURE.md §15.2).
//
// Inventory, loadout and item effects (§12, §13):
// - events `items.delete` [value], `items.favourite`, `items.sell` (imm)
//   [value], `items.equip`, `items.unequip`, `items.unequipAll`,
//   `items.preset.set`, `items.loadout.reroll`, `items.tradeLink` (imm) [sso];
// - snapshot sections `inventory` (private, incl. `hasSteamTradeUrl`) and
//   `loadout` (public; random-from-favourites slots are persisted in
//   `GameLoadoutRoll`, so the loader is deterministic);
// - read endpoints `GET /players/:id/inventory`, `GET /players/:id/inventory/:inventoryId`
//   (private visibility) and `GET /items/:itemRef` (public item definition, `/preview`).
//
// Every credit of `items.sell` is granted through the foundation reward kernel.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { Cents, ObjectIdString, SteamId64 } from "../common";
import { defineEvent, defineSection } from "../registry";

/** Domain key. */
export const itemsDomain = "items" as const;

/* --------------------------------- loadout --------------------------------- */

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

/**
 * Slots of the text item types, equal to `ITEM_EFFECTS` of
 * @hype/contracts/item-effects (pinned by apps/server
 * services/inventory/item-effects.test.ts; this package does not depend on
 * @hype/contracts).
 */
const ITEM_EFFECT_SLOTS: [string, LoadoutSlotSpec][] = [
	[
		"prefixdivider",
		{ category: "Prefix Divider", id: 61, label: "Prefix Divider" },
	],
	["hudtitle", { category: "Hud Title", id: 62, label: "Hud Title" }],
	["joinmessage", { category: "Join Message", id: 63, label: "Join Message" }],
	[
		"jointeammessage",
		{ category: "Join Team Message", id: 64, label: "Join Team Message" },
	],
	[
		"leavemessage",
		{ category: "Leave Message", id: 65, label: "Leave Message" },
	],
	["deathcard", { category: "Death Card", id: 66, label: "Death Card" }],
	[
		"spectatortag",
		{ category: "Spectator Tag", id: 67, label: "Spectator Tag" },
	],
	["deadtag", { category: "Dead Tag", id: 68, label: "*DEAD* Tag" }],
	...numbered(
		"chatbubble",
		"Chat Bubble",
		"Chat Bubble",
		[69, 70, 71, 72, 73, 74, 75, 76]
	),
];

/**
 * Every loadout slot by its snapshot key (`loadout.slots.<key>.*`), in the
 * legacy menu order (`titan/item/loadout/menu.sp`). Ids are the legacy
 * `loadoutid`s (`titan/item/variable.sp` enum `Loadout`).
 */
export const LOADOUT_SLOTS: Readonly<Record<string, LoadoutSlotSpec>> =
	Object.fromEntries([
		["badge", { category: "Badge", id: 10, label: "Badge" }],
		["nametag", { category: "Name Tag", id: 3, label: "Name Tag" }],
		// After the name (titan-chat prints `nametag` before it). Any name tag
		// fits either slot; the same item is never worn in both.
		[
			"nametagpost",
			{ category: "Name Tag", id: 60, label: "Name Tag (after name)" },
		],
		["namedye", { category: "Name Dye", id: 4, label: "Name Dye" }],
		["chatdye", { category: "Chat Dye", id: 5, label: "Chat Dye" }],
		["trail", { category: "Trail", id: 16, label: "Trail" }],
		["taunt", { category: "Taunt Reaction", id: 8, label: "Taunt Reaction" }],
		[
			"ubercharge",
			{ category: "Ubercharge Reaction", id: 9, label: "Ubercharge Reaction" },
		],
		[
			"charge",
			{ category: "Charge Reaction", id: 23, label: "Charge Reaction" },
		],
		["mediccry", { category: "Medic Cry", id: 7, label: "Medic Call" }],
		["deathcry", { category: "Death Cry", id: 15, label: "Death Cry" }],
		[
			"dispenser",
			{ category: "Dispenser Theme", id: 22, label: "Dispenser Theme" },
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

/* ------------------------------ item references ---------------------------- */

/** `StoreItem` legacy id (digits) or `_id` (24 hex), as the kernel accepts. */
export const InventoryItemRef = z
	.string()
	.regex(/^(?:\d{1,12}|[a-f0-9]{24})$/iu, "Invalid item reference");

/**
 * Rarities (legacy `titan/item/function/rarity.sp`), lowest first. Equal to
 * ITEM_QUALITIES of @hype/contracts/items (pinned by the server's
 * quality-lists test; this package does not depend on contracts). Holy,
 * Divine and Grand are the Chemistry Set rarities.
 */
export const ITEM_RARITY_ORDER = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
	"Holy",
	"Divine",
	"Grand",
	"Sacred",
	"Exotic",
	"Corrupted",
	"Lost",
	"Titanium",
] as const;

/** Item definition fields the plugins display (name keeps legacy `#RRGGBB` codes). */
const ItemDefFields = {
	function: z.string(),
	itemRef: z.string(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
};

/* --------------------------------- events ---------------------------------- */

const DeleteResult = z.object({
	inventoryId: ObjectIdString,
	...ItemDefFields,
});

export const itemsDelete = defineEvent({
	class: "value",
	description:
		"Delete (trash) an owned, unfavourited inventory row (legacy `titan/item/inventory/delete.sp`). Ownership and the favourite guard are checked server-side (`deleteItem`).",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 60 },
	payload: z.object({ inventoryId: ObjectIdString }).strict(),
	result: DeleteResult,
	type: "items.delete",
});

export const itemsFavourite = defineEvent({
	class: "settings",
	description:
		"Favourite or unfavourite an owned inventory row (`allCopies`: every copy of the same item, the website's speed-favourite). Favourites are protected from sell/delete and feed random loadout slots: random slots of the active preset without a usable roll are rolled right away.",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 120 },
	payload: z
		.object({
			allCopies: z.boolean().default(false),
			favourite: z.boolean(),
			inventoryId: ObjectIdString,
		})
		.strict(),
	result: z.object({
		favourite: z.boolean(),
		inventoryId: ObjectIdString,
		updated: z.number().int().min(0),
	}),
	type: "items.favourite",
});

export const itemsSell = defineEvent({
	class: "value",
	description:
		"Sell an owned, unfavourited row back to the shop for 60 % of its current price, capped at 60 % of what was paid for a shop-bought row (`paidPrice`, website rule) (legacy `sell.sp`; items above $5 000, gifts and EXP packs are not bought back). The row leaves the loadout when it was the last copy. The server computes the payout and grants it through the reward kernel; `expectedPayoutCents` only turns a changed price into `PRICE_CHANGED`.",
	domain: "items",
	emitters: ["titan-items"],
	immediate: true,
	limits: { perPlayerPerMinute: 30 },
	payload: z
		.object({
			expectedPayoutCents: Cents.optional(),
			inventoryId: ObjectIdString,
		})
		.strict(),
	result: z.object({
		balanceCents: z.number().int(),
		inventoryId: ObjectIdString,
		payoutCents: Cents,
		...ItemDefFields,
	}),
	type: "items.sell",
});

const SlotResult = z.object({
	preset: LoadoutPreset,
	random: z.boolean(),
	slot: z.string(),
	...ItemDefFields,
});

export const itemsEquip = defineEvent({
	class: "settings",
	description:
		"Equip an owned item into a loadout slot of a preset (default: the active preset and the item's own slot), or set a slot to `random` (a favourite of the slot's category, rolled now and persisted in `GameLoadoutRoll`). Legacy `equip.sp`.",
	domain: "items",
	emitters: ["titan-items", "titan-store"],
	limits: { perPlayerPerMinute: 60 },
	payload: z
		.object({
			inventoryId: ObjectIdString.optional(),
			preset: LoadoutPreset.optional(),
			random: z.boolean().default(false),
			slot: LoadoutSlotKey.optional(),
		})
		.strict()
		.refine((p) => (p.random ? Boolean(p.slot) : Boolean(p.inventoryId)), {
			message: "random needs a slot; otherwise inventoryId is required",
		}),
	result: SlotResult,
	type: "items.equip",
});

export const itemsUnequip = defineEvent({
	class: "settings",
	description: "Clear one loadout slot of a preset (legacy `unequip.sp`).",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 60 },
	payload: z
		.object({ preset: LoadoutPreset.optional(), slot: LoadoutSlotKey })
		.strict(),
	result: z.object({ preset: LoadoutPreset, slot: z.string() }),
	type: "items.unequip",
});

export const itemsUnequipAll = defineEvent({
	class: "settings",
	description:
		"Clear every slot of a preset (legacy `Loadout_UnequipAll`, confirm dialog in game).",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ preset: LoadoutPreset.optional() }).strict(),
	result: z.object({
		cleared: z.number().int().min(0),
		preset: LoadoutPreset,
	}),
	type: "items.unequipAll",
});

export const itemsPresetSet = defineEvent({
	class: "settings",
	description:
		"Switch the active loadout preset (`Profile.gameSettings.loadoutPreset`, last-write-wins against `gameSettingsUpdatedAt.loadoutPreset`). Random slots of the new preset without a valid roll are rolled.",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 30 },
	payload: z.object({ preset: LoadoutPreset }).strict(),
	result: z.object({ applied: z.boolean(), preset: LoadoutPreset }),
	type: "items.preset.set",
});

export const itemsLoadoutReroll = defineEvent({
	class: "settings",
	description:
		"Re-roll every random-from-favourites slot of a preset (default: active) with the fair RNG and persist the choices in `GameLoadoutRoll`. Emitted by `titan-items` once per connection (legacy roll on connect) and by `!refresh`.",
	domain: "items",
	emitters: ["titan-items"],
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({ preset: LoadoutPreset.optional() }).strict(),
	result: z.object({
		preset: LoadoutPreset,
		/** slot key → rolled itemRef ("" = no favourite of that category). */
		rolled: z.record(z.string(), z.string()),
	}),
	type: "items.loadout.reroll",
});

export const itemsTradeLink = defineEvent({
	class: "sso",
	description:
		"After an in-game trade request was accepted, return the partner's website trade URL (secret generated server-side with `getOrCreateSecret`) and Steam trade-offer URL. Official servers only; both players must be present. The result is shown only to the requesting player and never broadcast.",
	domain: "items",
	emitters: ["titan-items"],
	immediate: true,
	limits: { perPlayerPerMinute: 6 },
	payload: z.object({ partnerSteamId: SteamId64 }).strict(),
	referencedPlayers: (p) => [p.partnerSteamId],
	result: z.object({
		partnerSteamId: SteamId64,
		steamUrl: z.string(),
		titanUrl: z.string(),
	}),
	type: "items.tradeLink",
});

/* -------------------------------- sections --------------------------------- */

export const InventorySectionSchema = z.object({
	/** Item count per consumable `itemRef` (read by `titan-consumables`). */
	consumables: z.record(z.string(), z.number().int().min(0)),
	/** Backpack size (`Profile.maxSlots`). */
	maxSlots: z.number().int().min(0),
	/** Item count per item type. */
	byType: z.record(z.string(), z.number().int().min(0)),
	/** Owned perk flags (legacy hard-coded item ids, e.g. 142 = Spoiler). */
	perks: z.object({ spoiler: z.boolean() }),
	/**
	 * Whether the player set a Steam trade-offer URL (`Profile.tradeUrl`). The
	 * URL itself (its token is a secret) is only handed out by
	 * `items.tradeLink` (`sso`, official servers).
	 */
	hasSteamTradeUrl: z.boolean(),
	/** Rows in the inventory. */
	used: z.number().int().min(0),
});
export type InventorySection = z.infer<typeof InventorySectionSchema>;

export const LoadoutSlotSchema = z.object({
	...ItemDefFields,
	random: z.boolean(),
});
export type LoadoutSlotView = z.infer<typeof LoadoutSlotSchema>;

export const LoadoutSectionSchema = z.object({
	preset: LoadoutPreset,
	/** Only filled (or random) slots of the active preset, keyed by `LOADOUT_SLOTS`. */
	slots: z.record(z.string(), LoadoutSlotSchema),
});
export type LoadoutSection = z.infer<typeof LoadoutSectionSchema>;

export const inventorySection = defineSection({
	description:
		"Inventory summary of the player: rows used, backpack size, counts per type and per consumable, perk flags and the Steam trade URL.",
	domain: "items",
	name: "inventory",
	schema: InventorySectionSchema,
	visibility: "private",
});

export const loadoutSection = defineSection({
	description:
		"Active loadout preset resolved to item definitions (`function` drives every effect). Random slots read their persisted roll (`GameLoadoutRoll`).",
	domain: "items",
	name: "loadout",
	schema: LoadoutSectionSchema,
	visibility: "public",
});

/* ------------------------------ read endpoints ------------------------------ */

export const INVENTORY_PAGE_MAX = 200;

/** `GET /players/:id/inventory` query. */
export const InventoryQuery = z.object({
	/** Rows of one item definition (legacy inspect by item id). */
	itemId: InventoryItemRef.optional(),
	/** `chest`: unopened chests only (legacy `chest.sp`). */
	kind: z.enum(["all", "chest"]).default("all"),
	limit: z.coerce.number().int().min(1).max(INVENTORY_PAGE_MAX).default(100),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	/** Preset used for the `equipped` flag (default: active preset). */
	preset: z.coerce.number().int().min(0).max(7).optional(),
	/** Search over "QUALITY NAME" and type (legacy `/si`). */
	q: z.string().trim().max(64).optional(),
	rarity: z.enum(ITEM_RARITY_ORDER).optional(),
	/** Type substring (legacy `item_type LIKE %type%`). */
	type: z.string().trim().max(64).optional(),
});

export const InventoryRowSchema = z.object({
	count: z.number().int().min(1),
	equipped: z.boolean(),
	favourite: z.boolean(),
	/** First copy (grouped per item like the legacy backpack). */
	inventoryId: ObjectIdString,
	...ItemDefFields,
});

export const InventoryPageSchema = z.object({
	items: z.array(InventoryRowSchema),
	page: z.number().int(),
	pages: z.number().int(),
	preset: LoadoutPreset,
	total: z.number().int(),
});

export const InventoryItemDetailSchema = z.object({
	count: z.number().int().min(1),
	description: z.string(),
	/** Slot keys of the active preset holding this item. */
	equippedSlots: z.array(z.string()),
	/** Slot keys this item fits (empty: not equippable). */
	equipSlots: z.array(z.string()),
	favourite: z.boolean(),
	inventoryId: ObjectIdString,
	/** This copy's level, rolled by the server at grant (0: the item has no level). */
	level: z.number().int().min(0).max(100).optional(),
	preset: LoadoutPreset,
	priceCents: z.number().int(),
	sellable: z.boolean(),
	sellPriceCents: z.number().int(),
	/** What every item of this type does (one shared text per type, "" when none). */
	typeExplanation: z.string().optional(),
	...ItemDefFields,
});

export const ItemDefSchema = z.object({
	description: z.string(),
	priceCents: z.number().int(),
	...ItemDefFields,
});
