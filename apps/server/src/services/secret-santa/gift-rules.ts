// What may go into a gift, and what an item is worth for the minimum.
//
// Ownership is the rule trade offers use (services/market/trades.ts): the
// catalogue flags isTradable / isGiftable are not enforced anywhere on the
// site (authz/targeted.test.ts pins that), so they are not used here either.
// On top of ownership a gift refuses favourites (like listings and the shop
// buy-back), currency stand-ins (SANTA_BLOCKED_FUNCTION_RE) and any item
// whose shop value is not above the event's minimum.
import type { PageResult } from "@hype/contracts/pagination";
import type { SantaGiftableItem } from "@hype/contracts/secret-santa";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { cleanItemName } from "../commerce/items";
import type { Id, ObjectId, ParcelItemDoc, Session } from "./common";
import { SANTA_BLOCKED_FUNCTION_RE } from "./common";

export interface GiftDef {
	_id: ObjectId;
	function?: string | null;
	image?: string | null;
	name: string;
	price?: number | null;
	quality?: string | null;
	type?: string | null;
}

const DEF_FIELDS = {
	function: 1,
	image: 1,
	name: 1,
	price: 1,
	quality: 1,
	type: 1,
} as const;

/** Gift cards, Titan+ passes, EXP packs, refund tickets: never giftable. */
export const isCurrencyLike = (def: Pick<GiftDef, "function">): boolean =>
	SANTA_BLOCKED_FUNCTION_RE.test(def.function ?? "");

const opts = (session?: Session | null) => (session ? { session } : {});

/**
 * Shop value per definition, in cents: the list price (a sale does not make
 * an item worth less as a gift). Titanium variants are staff grants with
 * price 0; like the market's listing cap they take the cheapest shop price
 * of the item they are a variant of (0 when it has none).
 */
export async function giftValues(
	defs: GiftDef[],
	session?: Session | null
): Promise<Map<string, number>> {
	const values = new Map<string, number>();
	const unpriced = defs.filter(
		(d) => (d.price ?? 0) <= 0 && d.quality === "Titanium"
	);
	const bases =
		unpriced.length > 0
			? await StoreItemModel.find(
					{
						name: { $in: [...new Set(unpriced.map((d) => d.name))] },
						price: { $gt: 0 },
						quality: { $ne: "Titanium" },
					},
					{ name: 1, price: 1 },
					opts(session)
				).lean<{ name: string; price: number }[]>()
			: [];
	const basePrice = new Map<string, number>();
	for (const base of bases) {
		const known = basePrice.get(base.name);
		if (known === undefined || base.price < known) {
			basePrice.set(base.name, base.price);
		}
	}
	for (const def of defs) {
		const own = Math.max(0, Math.round(def.price ?? 0));
		const value =
			own > 0 || def.quality !== "Titanium"
				? own
				: (basePrice.get(def.name) ?? 0);
		values.set(String(def._id), value);
	}
	return values;
}

export const loadGiftDefs = (
	ids: Id[],
	session?: Session | null
): Promise<GiftDef[]> =>
	StoreItemModel.find({ _id: { $in: ids } }, DEF_FIELDS, opts(session)).lean<
		GiftDef[]
	>();

export const toParcelItem = (
	item: Pick<ParcelItemDoc, "inventoryItemId" | "itemId" | "valueCents">,
	def: GiftDef | undefined
): SantaGiftableItem => ({
	id: String(item.inventoryItemId),
	image: def?.image ?? "",
	itemId: String(item.itemId),
	name: def ? cleanItemName(def.name) : "Unknown item",
	quality: def?.quality ?? "Common",
	type: def?.type ?? "Miscellaneous",
	valueCents: item.valueCents ?? 0,
});

/** Definitions worth more than `minCents` that are not currency stand-ins. */
async function qualifyingDefs(
	minCents: number
): Promise<Map<string, { def: GiftDef; value: number }>> {
	const priced = await StoreItemModel.find(
		{ function: { $not: SANTA_BLOCKED_FUNCTION_RE }, price: { $gt: minCents } },
		DEF_FIELDS
	).lean<GiftDef[]>();
	const titanium =
		priced.length > 0
			? await StoreItemModel.find(
					{
						function: { $not: SANTA_BLOCKED_FUNCTION_RE },
						name: { $in: [...new Set(priced.map((d) => d.name))] },
						price: { $lte: 0 },
						quality: "Titanium",
					},
					DEF_FIELDS
				).lean<GiftDef[]>()
			: [];
	const defs = [...priced, ...titanium];
	const values = await giftValues(defs);
	const out = new Map<string, { def: GiftDef; value: number }>();
	for (const def of defs) {
		const value = values.get(String(def._id)) ?? 0;
		if (value > minCents) {
			out.set(String(def._id), { def, value });
		}
	}
	return out;
}

/**
 * The viewer's copies that could go into a gift, newest first: owned, not a
 * favourite, not a currency stand-in, worth more than the minimum.
 */
export async function listGiftable(
	userId: Id,
	minCents: number,
	page: { limit: number; page: number; skip: number }
): Promise<PageResult<SantaGiftableItem>> {
	const defs = await qualifyingDefs(minCents);
	if (defs.size === 0) {
		return pageResult<SantaGiftableItem>([], 0, page);
	}
	const filter = {
		favourite: false,
		itemId: { $in: [...defs.values()].map((d) => d.def._id) },
		userId,
	};
	const [rows, total] = await Promise.all([
		InventoryItemModel.find(filter, { itemId: 1 })
			.sort({ _id: -1 })
			.skip(page.skip)
			.limit(page.limit)
			.lean<{ _id: ObjectId; itemId: ObjectId }[]>(),
		InventoryItemModel.countDocuments(filter),
	]);
	const items = rows.map((row) => {
		const hit = defs.get(String(row.itemId));
		return toParcelItem(
			{
				inventoryItemId: row._id,
				itemId: row.itemId,
				valueCents: hit?.value ?? 0,
			},
			hit?.def
		);
	});
	return pageResult(items, total, page);
}
