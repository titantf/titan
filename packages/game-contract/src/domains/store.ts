// Domain contract: store — owned by the store domain (ARCHITECTURE.md §15.2).
//
// Store, purchases and consumables (§13 "store", §16 rows 25, 62–96, I4, I5):
// - `store.purchase` (imm): buy 1/5/10 of a shop item with credits; the server
//   prices it (sale + bulk discount), debits, grants and bumps `sold`;
// - `store.cart.add`: add one unit to the website cart (commerce `addToCart`);
// - `store.use` (imm): use a miscellaneous item (chests, fragments, gift cards,
//   Titan+ gift, EXP packs, refund, mystery bundle, Shelf Expander, quest
//   alter); the server consumes the unit and applies the effect;
// - `store.consume` (imm): use one equipped consumable; the server removes one
//   unit (auto-unequip honours `reloadConsumable`) and grants the consumable's
//   rewards through the kernel (stack of chests, basket of eggs, quest alter);
//   the plugin applies the in-game effect from `TitanAPI_OnEventResult`;
// - `store.consume.undelivered` (refund once within 120 s when the effect could
//   not be delivered);
// - server section `catalog` (rev) and `GET /catalog?since=` (paged, ETag);
// - cheat codes (`store.use` kind `cheatCode`): the player section `cheats`
//   (active personal codes) and the server section `cheats` (the server's
//   shared code and its cooldown); titan-cheats applies every effect.
//
// All events are class `value` with the default 20 s deadline when immediate,
// except `store.consume` (24 h, #1403).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";
import { EventId, ObjectIdString, SteamId64 } from "../common";
import { defineEvent, defineSection, defineServerSection } from "../registry";
import { CHEAT_CODE_KINDS, CHEAT_CODES } from "./store/cheat-codes";
import {
	CONSUMABLE_SLOT_IDS,
	CONSUME_MAX_LATENCY_MS,
	MAX_CONSUMABLE_RECIPIENTS,
} from "./store/consumables";

export * from "./store/cheat-codes";
export * from "./store/consumables";

/** Domain key. */
export const storeDomain = "store" as const;

/* -------------------------------- constants -------------------------------- */

/** `itemRef`: StoreItem `_id` (24 hex) or legacy `item_id` (digits). */
export const ItemRef = z
	.string()
	.regex(/^(?:[a-f0-9]{24}|\d{1,10})$/i, "Invalid itemRef");
export type ItemRef = z.infer<typeof ItemRef>;

/* ------------------------------- shared shapes ------------------------------ */

export const StoreItemRef = z.object({
	/** Legacy item id when the item has one, else the StoreItem `_id`. */
	itemRef: z.string(),
	itemId: ObjectIdString,
	name: z.string(),
	quality: z.string(),
	type: z.string(),
	function: z.string(),
});
export type StoreItemRef = z.infer<typeof StoreItemRef>;

export const GrantedItem = StoreItemRef.extend({
	inventoryId: ObjectIdString,
	/** Recipient (the actor unless the consumable grants every player). */
	steamId: SteamId64,
});
export type GrantedItem = z.infer<typeof GrantedItem>;

/* ---------------------------------- events --------------------------------- */

export const StorePurchasePayload = z.object({
	/** Only so the server can answer PRICE_CHANGED instead of charging a surprise price. */
	expectedUnitPriceCents: z.number().int().min(0).max(100_000_000).optional(),
	itemRef: ItemRef,
	quantity: z.union([z.literal(1), z.literal(5), z.literal(10)]),
});
export type StorePurchasePayload = z.infer<typeof StorePurchasePayload>;

export const StorePurchaseResult = z.object({
	balanceCents: z.number().int(),
	/** Offer "Equip …?" (not for Miscellaneous / Passive items). */
	equippable: z.boolean(),
	inventoryIds: z.array(ObjectIdString).max(10),
	item: StoreItemRef,
	quantity: z.number().int(),
	totalCents: z.number().int().min(0),
	unitPriceCents: z.number().int().min(0),
});
export type StorePurchaseResult = z.infer<typeof StorePurchaseResult>;

export const storePurchase = defineEvent({
	class: "value",
	description:
		"Buy 1, 5 or 10 units of a shop item with credits (legacy shop/inspect.sp + purchase.sp). The server prices it (sale price, bulk discount −5 %/−15 %), debits atomically (INSUFFICIENT_FUNDS), grants the units with the price paid per unit (`paidPrice`, which caps the buy-back), bumps `sold` and logs a ShopPurchase — the website's purchase path (commerce `executePurchase`) inside the event transaction. `expectedUnitPriceCents` ≠ current sale price → PRICE_CHANGED. Not a shop item (free, gift card, EXP pack) → NOT_PURCHASABLE.",
	domain: "store",
	emitters: ["titan-store"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: StorePurchasePayload,
	result: StorePurchaseResult,
	type: "store.purchase",
});

export const StoreCartAddPayload = z.object({ itemRef: ItemRef });
export const StoreCartAddResult = z.object({
	cartCount: z.number().int().min(0),
	name: z.string(),
});

export const storeCartAdd = defineEvent({
	class: "value",
	description:
		"Add one unit of a shop item to the website cart (legacy shop/cart.sp; commerce `addToCart`: NOT_PURCHASABLE, CART_FULL).",
	domain: "store",
	emitters: ["titan-store"],
	limits: { perPlayerPerMinute: 30, perServerPerMinute: 300 },
	payload: StoreCartAddPayload,
	result: StoreCartAddResult,
	type: "store.cart.add",
});

export const STORE_USE_KINDS = [
	"chest",
	"fragment",
	"giftCard",
	"plusGift",
	"expPack",
	"refund",
	"mystery",
	"expander",
	"questAlter",
	"cheatCode",
] as const;
export type StoreUseKind = (typeof STORE_USE_KINDS)[number];

export const StoreUsePayload = z.object({
	inventoryId: ObjectIdString,
	/**
	 * The server can run shared cheat codes now (titan-cheats loaded, its
	 * convar `titan_cheats_shared` on, not MvM, not dodgeball). `false` makes a
	 * shared cheat code `SHARED_DISABLED`; absent counts as allowed.
	 */
	sharedCheats: z.boolean().optional(),
});
export type StoreUsePayload = z.infer<typeof StoreUsePayload>;

/** What a `cheatCode` use switched on. */
export const CheatCodeUse = z.object({
	/** End of the effect (unix seconds). */
	expiresAt: z.number().int(),
	/** An active personal code of the same key was extended instead of started. */
	extended: z.boolean(),
	key: z.string(),
	kind: z.enum(CHEAT_CODE_KINDS),
	name: z.string(),
	/** Code word for the chat announcement. */
	word: z.string(),
});
export type CheatCodeUse = z.infer<typeof CheatCodeUse>;

export const StoreUseResult = z.object({
	/** Cheat code switched on (kind `cheatCode` only). */
	cheat: CheatCodeUse.optional(),
	/** Credits added (gift card, refund). */
	creditsCents: z.number().int().min(0),
	item: StoreItemRef,
	/** Items granted (chest reveal, fragment rolls, mystery bundle). */
	items: z.array(GrantedItem).max(20),
	kind: z.enum(STORE_USE_KINDS),
	/** Backpack size after an expander. */
	maxSlots: z.number().int().optional(),
	/** Player-facing summary (plain text). */
	message: z.string(),
	/** Titan+ expiry after a Plus gift (unix seconds). */
	plusUntil: z.number().int().optional(),
	/** Chest rolled the next rarity (3 %). */
	upgraded: z.boolean(),
	/** XP added to the score (EXP pack, boosted by the kernel). */
	xp: z.number().int().min(0),
});
export type StoreUseResult = z.infer<typeof StoreUseResult>;

export const storeUse = defineEvent({
	class: "value",
	description:
		"Use a miscellaneous item by inventory id (legacy item/type/misc.sp + misc/**): chests (inventory `openChest`, 3 % upgrade, seasonal pools), supply fragments (multi-roll), gift cards, Titan+ gift, refund, mystery bundle, Shelf Expander (inventory `applyItem`, market shelves), EXP packs (reward kernel, level-ups), quest alter (quests-law `alterQuest`) and cheat codes (`Item_CheatCode_<key>`, type Miscellaneous: a personal code starts or extends by its seconds up to 3600 s from now, CHEAT_CAPPED when already at the cap; a shared code is refused with SHARED_ACTIVE while one runs on the server, SHARED_COOLDOWN for 600 s after it ended, SHARED_DISABLED on MvM / dodgeball servers or when the plugin reports `sharedCheats: false`). One unit is consumed in the same transaction; NOT_USABLE and every rejection leave it untouched. 5 s per-player cooldown (COOLDOWN).",
	domain: "store",
	emitters: ["titan-store", "titan-consumables"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: StoreUsePayload,
	result: StoreUseResult,
	type: "store.use",
});

export const StoreConsumePayload = z.object({
	itemRef: ItemRef,
	/** Consumable slot 1–8 the unit is used from (auto-unequip when emptied). */
	slot: z.number().int().min(1).max(CONSUMABLE_SLOT_IDS.length),
});
export type StoreConsumePayload = z.infer<typeof StoreConsumePayload>;

export const StoreConsumeResult = z.object({
	/** Server-side rewards (stack of chests, basket of eggs), one row per recipient. */
	grants: z.array(GrantedItem).max(MAX_CONSUMABLE_RECIPIENTS),
	item: StoreItemRef,
	/** Quest replace cooldown was reset (Item_QuestAlter). */
	questAltered: z.boolean(),
	/** Units of this item left after the consume. */
	remaining: z.number().int().min(0),
	/** The effect is server-side only (never `undelivered`). */
	serverSide: z.boolean(),
	slot: z.number().int(),
	/** The slot was emptied on the active preset. */
	unequipped: z.boolean(),
});
export type StoreConsumeResult = z.infer<typeof StoreConsumeResult>;

export const storeConsume = defineEvent({
	class: "value",
	description:
		"Use one unit of an equipped consumable (legacy item/type/consumable.sp). The server removes one owned unit (NOT_OWNED), unequips the slot when it was the last unit or `reloadConsumable` is off, and grants server-side rewards through the reward kernel: Stack of Chests = one chest per player present on the server, Basket of Eggs = one random egg per player, Quest Alter = quest replace cooldown reset. The plugin applies every in-game effect from the `applied` result only.",
	domain: "store",
	emitters: ["titan-consumables"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	maxLatencyMs: CONSUME_MAX_LATENCY_MS,
	payload: StoreConsumePayload,
	result: StoreConsumeResult,
	type: "store.consume",
});

export const StoreConsumeUndeliveredPayload = z.object({
	consumeEventId: EventId,
	reason: z.string().max(64).default(""),
});
export type StoreConsumeUndeliveredPayload = z.infer<
	typeof StoreConsumeUndeliveredPayload
>;

export const StoreConsumeUndeliveredResult = z.object({
	inventoryId: ObjectIdString,
	item: StoreItemRef,
});

export const storeConsumeUndelivered = defineEvent({
	class: "value",
	description:
		"The plugin could not deliver an applied `store.consume` (player left, died, round ended, entity limit): refund the unit once. Same player, same install, within 120 s of the consume's `appliedAt`, never for server-side consumables (NOT_REFUNDABLE); a second refund of the same consume is ALREADY_REFUNDED.",
	domain: "store",
	emitters: ["titan-consumables"],
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 120 },
	payload: StoreConsumeUndeliveredPayload,
	result: StoreConsumeUndeliveredResult,
	type: "store.consume.undelivered",
});

/* ------------------------------ catalog (reads) ----------------------------- */

/** One shop item as served by `GET /catalog` (short keys: pages fit the plugin's 16 KB buffer). */
export const CatalogItem = z.object({
	/** createdAt (unix seconds): "Newest Items". */
	at: z.number().int(),
	/** Item function (Chest, Item_Gift…, ""). */
	f: z.string(),
	/** No longer sold (only in `since` deltas). */
	gone: z.boolean().optional(),
	/** itemRef (legacy id when present). */
	id: z.string(),
	/** Loadout slot id (`loadoutid`, 0 = none). */
	l: z.number().int(),
	/** Highest level a bought copy can roll (only when the item has a level). */
	lmax: z.number().int().min(1).max(100).optional(),
	/** Lowest level a bought copy can roll (only when the item has a level). */
	lmin: z.number().int().min(1).max(100).optional(),
	/** Name (hex colour codes kept; the plugin strips them). */
	n: z.string(),
	/** Base price in cents. */
	p: z.number().int(),
	/** itemRef of the base item when this is a rarity variant (TF2 style). */
	pid: z.string().optional(),
	/** Quality / rarity. */
	q: z.string(),
	/** Sale fraction 0..1. */
	s: z.number(),
	/** Units sold ("Hot"). */
	sold: z.number().int(),
	/** Item type. */
	t: z.string(),
});
export type CatalogItem = z.infer<typeof CatalogItem>;

export const CatalogQuery = z.object({
	limit: z.coerce.number().int().min(1).max(60).default(40),
	page: z.coerce.number().int().min(0).max(10_000).default(0),
	/** Catalog rev the plugin holds: only items changed at or after it (including `gone`). */
	since: z.coerce.number().int().min(0).max(4_102_444_800).optional(),
});

/** One Browse Shop category: the website shop's list, in its order (#1322). */
export const CatalogCategory = z.object({
	/** The name players see, only when it is not the type ("Battle Cry"). */
	n: z.string().optional(),
	/** Stored item type: an item is in the category when its `t` equals it. */
	t: z.string(),
});
export type CatalogCategory = z.infer<typeof CatalogCategory>;

export const CatalogPage = z.object({
	/** The shop's categories, without "Any" (page 0 only). */
	categories: z.array(CatalogCategory).optional(),
	items: z.array(CatalogItem),
	page: z.number().int(),
	pages: z.number().int(),
	/** Catalog rev (unix seconds of the newest change); store it and pass it as `since`. */
	rev: z.number().int(),
	total: z.number().int(),
});
export type CatalogPage = z.infer<typeof CatalogPage>;

export const CatalogItemDetail = z.object({
	description: z.string(),
	item: CatalogItem,
	/** What every item of this type does (one shared text per type, "" when none). */
	typeExplanation: z.string().optional(),
});

export const ChestContentsQuery = z.object({
	limit: z.coerce.number().int().min(1).max(60).default(40),
	page: z.coerce.number().int().min(0).max(10_000).default(0),
});

/** What a chest can give (`GET /catalog/chests/:itemRef/contents`, #125), in pages. */
export const ChestContentsPage = z.object({
	items: z.array(
		z.object({
			/** Chance of this item in one opening, ready to show ("0.32%"). */
			c: z.string(),
			/** Name (hex colour codes kept; the plugin strips them). */
			n: z.string(),
			/** Quality / rarity. */
			q: z.string(),
		})
	),
	/** Items on all pages together (a very large pool is listed in part). */
	listed: z.number().int(),
	page: z.number().int(),
	pages: z.number().int(),
	/** Items the chest can give. */
	total: z.number().int(),
	/** Chance of a title from it to come out Unusual (#1449), ready to show ("5%"); absent when it gives none. */
	unusual: z.string().optional(),
});
export type ChestContentsPage = z.infer<typeof ChestContentsPage>;

/** Server section `catalog`: the plugin refetches `GET /catalog?since=` when `rev` moves. */
export const CatalogSectionSchema = z.object({
	count: z.number().int(),
	rev: z.number().int(),
});
export type CatalogSection = z.infer<typeof CatalogSectionSchema>;

export const catalogSection = defineServerSection({
	description:
		"Shop catalog revision (unix seconds of the newest StoreItem change) and item count; `GET /catalog?since=<rev>` returns the delta.",
	domain: "store",
	name: "catalog",
	schema: CatalogSectionSchema,
});

/* ------------------------------ cheat sections ------------------------------ */

/** Player section `cheats`: the player's active personal cheat codes. */
export const CheatsSectionSchema = z.object({
	items: z
		.array(
			z.object({
				/** End of the effect (unix seconds). */
				expiresAt: z.number().int(),
				key: z.string(),
			})
		)
		.max(CHEAT_CODES.length),
});
export type CheatsSection = z.infer<typeof CheatsSectionSchema>;

export const cheatsSection = defineSection({
	description:
		"Active personal cheat codes of the player (key, `expiresAt` unix seconds), sorted by key. They follow the player across servers and map changes until they expire; titan-cheats applies them.",
	domain: "store",
	name: "cheats",
	schema: CheatsSectionSchema,
	visibility: "private",
});

/** Server section `cheats`: the server's shared cheat code and its cooldown. */
export const CheatsServerSectionSchema = z.object({
	/** The next shared code is refused until then (unix seconds, 0 = none). */
	cooldownUntil: z.number().int(),
	/** Active shared code; `key` "" and `expiresAt` 0 when none runs. */
	shared: z.object({
		expiresAt: z.number().int(),
		key: z.string(),
		/** Name of the player who used it. */
		name: z.string(),
		/** SteamID64 of the player who used it ("" when none). */
		steamId: z.string(),
	}),
});
export type CheatsServerSection = z.infer<typeof CheatsServerSectionSchema>;

export const cheatsServerSection = defineServerSection({
	description:
		"The shared cheat code running on the calling server (key, `expiresAt`, who used it) and `cooldownUntil`, the end of the 600 s pause after the last shared code. Read at bootstrap; a new shared code reaches the plugin at once through the `store.use` result.",
	domain: "store",
	name: "cheats",
	schema: CheatsServerSectionSchema,
});
